// Optional private graphical browser for the Linux bundle. No connection to the host display.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { connect } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";

export const virtual = process.env.TRAVEL_VIRTUAL_BROWSER === "1";
const owner = Buffer.from(process.env.TRAVEL_WINDOW_KEY || "");
if (
  virtual &&
  (process.platform !== "linux" ||
    owner.length < 32 ||
    process.env.HOST_KEY === process.env.TRAVEL_WINDOW_KEY)
)
  throw Error(
    "内置窗口需要 Linux 环境和独立的 TRAVEL_WINDOW_KEY，请使用部署脚本",
  );

const grants = new Map();
export async function createDisplay() {
  const dir = mkdtempSync("/tmp/escape-x-");
  const socket = join(dir, "browser.sock");
  const screen = ":" + randomInt(110, 50000);
  const env = { DISPLAY: screen, XAUTHORITY: join(dir, "session") };
  const childEnv = {
    PATH: process.env.PATH,
    HOME: dir,
    LANG: "C.UTF-8",
    ...env,
  };
  let child,
    ended = false,
    viewer;
  const display = {
    env,
    close() {
      if (ended) return;
      ended = true;
      for (const [key, entry] of grants)
        if (entry.display === display) grants.delete(key);
      viewer?.terminate();
      if (child?.pid && child.exitCode === null && child.signalCode === null)
        child.kill();
      else rmSync(dir, { recursive: true, force: true });
    },
    attach(ws) {
      if (ended) return ws.terminate();
      viewer?.terminate();
      viewer = ws;
      const upstream = connect(socket);
      ws.on("close", () => upstream.destroy());
      ws.on("error", () => upstream.destroy());
      upstream.on("close", () => ws.terminate());
      upstream.on("error", () => ws.terminate());
      upstream.on("data", (buf) => {
        if (ws.bufferedAmount > 6 * 1024 * 1024) return ws.terminate();
        if (ws.readyState === 1) ws.send(buf);
      });
      ws.on("message", (buf, binary) => {
        if (!binary || upstream.writableLength > 1024 * 1024)
          return ws.terminate();
        upstream.write(buf);
      });
    },
  };
  try {
    execFileSync("xauth", ["-f", env.XAUTHORITY, "source", "-"], {
      env: childEnv,
      stdio: ["pipe", "ignore", "ignore"],
      input: "add " + screen + " . " + randomBytes(16).toString("hex") + "\n",
    });
    child = spawn(
      "Xtigervnc",
      [
        screen,
        "-auth",
        env.XAUTHORITY,
        "-geometry",
        "1240x850",
        "-depth",
        "24",
        "-nolisten",
        "tcp",
        "-rfbport",
        "-1",
        "-rfbunixpath",
        socket,
        "-rfbunixmode",
        "0600",
        "-SecurityTypes",
        "None",
        "-AcceptCutText=0",
        "-SendCutText=0",
        "-SendPrimary=0",
        "-AcceptKeyEvents=0",
        "-AcceptSetDesktopSize=0",
        "-noreset",
      ],
      { env: childEnv, stdio: "ignore" },
    );
    let failed = false;
    child.on("error", () => {
      failed = true;
    });
    child.once("close", () => {
      failed = true;
      display.close();
      rmSync(dir, { recursive: true, force: true });
    });
    for (let n = 0; n < 100 && !failed; n++) {
      if (existsSync(socket)) return display;
      await delay(50);
    }
    throw Error();
  } catch {
    display.close();
    throw Error("无法启动独立窗口，请检查容器的虚拟显示组件");
  }
}

export function authorizeWindow(session, p) {
  if (
    !virtual ||
    !session?.display ||
    session.expires !== p.expires ||
    Date.now() >= session.expires
  )
    throw Error("窗口已关闭，请重新打开");
  if (
    session.kind === "login"
      ? session.account.platform.id !== p.id
      : session.id !== p.retry
  )
    throw Error("请先打开对应窗口");
  const key = Buffer.from(
    typeof p.key === "string" && p.key.length <= 512 ? p.key : "",
  );
  if (owner.length !== key.length || !timingSafeEqual(key, owner))
    throw Error("请核对部署时生成的窗口口令");
  const ticket = randomBytes(32).toString("hex");
  for (const [k, v] of grants)
    if (v.display === session.display) grants.delete(k);
  grants.set(ticket, {
    display: session.display,
    until: Math.min(session.expires, Date.now() + 15000),
  });
  setTimeout(() => grants.delete(ticket), 15000).unref();
  return { ticket };
}

export function installViewer(server) {
  if (!virtual) return;
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  server.on("upgrade", (req, socket, head) => {
    const host = req.headers.host,
      origin = req.headers.origin;
    const local = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
    if (
      req.url !== "/window" ||
      !host ||
      (!local && origin !== "https://" + host) ||
      (local && origin !== "http://" + host && origin !== "https://" + host) ||
      sockets.clients.size >= 10
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) => {
      ws.on("error", () => ws.terminate());
      const timer = setTimeout(() => ws.terminate(), 5000).unref();
      ws.once("close", () => clearTimeout(timer));
      ws.once("message", (data, binary) => {
        clearTimeout(timer);
        const ticket = data.toString();
        const grant = grants.get(ticket);
        if (binary || !grant || grant.until <= Date.now())
          return ws.terminate();
        grants.delete(ticket);
        grant.display.attach(ws);
      });
    });
  });
}
