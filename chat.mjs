// Run the official CLI in a dedicated state directory. QR prompts stay in the terminal.
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  renameSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";

const root = fileURLToPath(new URL(".", import.meta.url));
const qq = process.argv[2] === "qq";
const plugin = qq ? "openclaw-qqbot" : "openclaw-weixin",
  channel = qq ? "qqbot" : "openclaw-weixin";
const pkg = qq
  ? "@tencent-connect/openclaw-qqbot"
  : "@tencent-weixin/openclaw-weixin";
const base = join(root, qq ? ".travel-qq" : ".travel-chat"),
  state = join(base, "state"),
  config = join(state, "openclaw.json");
const modules = process.env.TRAVEL_CHAT_MODULES
  ? resolve(process.env.TRAVEL_CHAT_MODULES)
  : join(base, "node_modules");
const cli = join(modules, "openclaw", "openclaw.mjs"),
  provider = join(modules, pkg);
const task = process.argv[3] || "check";
if (
  !["init", "login", "check", "start", "health"].includes(task) &&
  !(
    qq &&
    ["allow-group", "remove-group", "allow-user", "remove-user"].includes(task)
  )
)
  throw Error("请选择 init、login、check、start 或 health");
process.umask(0o077);
mkdirSync(state, { recursive: true, mode: 0o700 });
const env = {};
for (const key of [
  "PATH",
  "Path",
  "SystemRoot",
  "COMSPEC",
  "PATHEXT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "TERM",
  "COLORTERM",
  "TERM_PROGRAM",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "HTTPS_PROXY",
  "NO_PROXY",
  "HTTP_PROXY",
])
  if (process.env[key]) env[key] = process.env[key];
Object.assign(env, {
  OPENCLAW_HOME: base,
  OPENCLAW_STATE_DIR: state,
  OPENCLAW_CONFIG_PATH: config,
  HOME: base,
  USERPROFILE: base,
  LOCALAPPDATA: join(base, "local"),
  APPDATA: join(base, "roaming"),
  OPENCLAW_NO_RESPAWN: "1",
});
function run(args, options = {}) {
  const result = spawnSync(process.execPath, args, {
    env,
    stdio: "inherit",
    cwd: base,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
  return result.stdout;
}
function writeConfig(cfg) {
  const tmp = config + "." + randomBytes(12).toString("hex");
  writeFileSync(tmp, JSON.stringify(cfg, null, 2), { flag: "wx", mode: 0o600 });
  renameSync(tmp, config);
}
if (task === "init") {
  if (!process.env.TRAVEL_CHAT_MODULES) {
    if (!process.env.npm_execpath) throw Error("请用 npm run 调用 init");
    if (!existsSync(join(base, "package.json")))
      writeFileSync(join(base, "package.json"), '{"private":true}');
    run([
      process.env.npm_execpath,
      "install",
      "--save-exact",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "openclaw@2026.12.16",
      pkg + "@" + (qq ? "2.0.4" : "2.4.10"),
    ]);
  }
  if (!existsSync(cli) || !existsSync(join(provider, "openclaw.plugin.json")))
    throw Error("缺少 OpenClaw 或腾讯通道插件");
  if (!existsSync(config)) {
    const cfg = {
      gateway: {
        mode: "local",
        bind: "loopback",
        port: qq ? 18795 : 18796,
        auth: { mode: "token", token: randomBytes(32).toString("hex") },
      },
      tools: { deny: ["*"] },
      plugins: {
        allow: ["escape-trip", plugin],
        load: { paths: [join(root, "plugins", "escape-trip"), provider] },
        entries: {
          "escape-trip": { enabled: true },
          [plugin]: { enabled: true },
        },
      },
      channels: {
        [channel]: qq
          ? {
              enabled: true,
              dmPolicy: "allowlist",
              allowFrom: ["openclaw:approval-disabled"],
              execApprovals: { enabled: false },
              defaultRequireMention: true,
              groupPolicy: "allowlist",
              groupAllowFrom: [],
            }
          : { enabled: true },
      },
    };
    writeConfig(cfg);
  } else {
    const cfg = JSON.parse(readFileSync(config, "utf8"));
    cfg.plugins.load.paths = [join(root, "plugins", "escape-trip"), provider];
    writeConfig(cfg);
  }
  if (!process.env.TRAVEL_CHAT_MODULES) {
    const file = join(root, ".env");
    const previous = existsSync(file) ? readFileSync(file, "utf8") : "";
    const vars = parseEnv(previous);
    if (!vars.TRIP_GATEWAY_KEY) {
      const host = vars.HOST_KEY
        ? ""
        : "HOST_KEY=" + randomBytes(20).toString("hex") + "\n";
      writeFileSync(
        file,
        "\n" +
          host +
          "TRIP_GATEWAY_KEY=" +
          randomBytes(32).toString("hex") +
          "\n",
        { flag: "a", mode: 0o600 },
      );
      console.log("已为旅行服务生成连接口令，需重启旅行服务生效。");
    }
  }
  console.log(
    process.env.TRIP_CONTAINER === "1"
      ? "已准备独立配置，检查后可用 sh gateway.sh " +
          (qq ? "qq" : "wechat") +
          " login 扫码。"
      : "已准备独立配置。通过检查后可运行 npm run " +
          (qq ? "qq" : "wechat") +
          " -- login 扫码。",
  );
}
if (!existsSync(cli) || !existsSync(config))
  throw Error("请先运行对应的 init 命令");
if (task === "check" || task === "init") {
  for (const id of [plugin, "escape-trip"]) {
    const output = run([cli, "plugins", "inspect", id, "--runtime"], {
      stdio: ["ignore", "pipe", "inherit"],
      encoding: "utf8",
    });
    if (!/CLI status:\s+loaded/.test(output))
      throw Error(
        id + " 未能加载，请确认运行环境支持创建插件所需的链接，再运行检查。",
      );
    console.log(id + " 运行时加载通过");
  }
} else if (task === "health") {
  run([cli, "health"]);
} else if (qq && /^(allow|remove)-(user|group)$/.test(task)) {
  const user = task.endsWith("-user");
  const gid = process.argv[4];
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(gid || "") || /^\d+$/.test(gid))
    throw Error(
      "需填写腾讯机器人收到的群或私聊用户 OpenID，不能使用普通号码或通配符",
    );
  const cfg = JSON.parse(readFileSync(config, "utf8"));
  const bot = cfg.channels.qqbot;
  const ids = new Set(
    ((user ? bot.allowFrom : bot.groupAllowFrom) || [])
      .filter((x) => x !== "*" && x !== "openclaw:approval-disabled")
      .map((x) => x.toUpperCase()),
  );
  if (task.startsWith("allow-")) ids.add(gid.toUpperCase());
  else ids.delete(gid.toUpperCase());
  Object.assign(
    bot,
    user
      ? {
          dmPolicy: "allowlist",
          allowFrom: ["openclaw:approval-disabled", ...ids],
        }
      : {
          groupPolicy: "allowlist",
          groupAllowFrom: [...ids],
          defaultRequireMention: true,
        },
  );
  writeConfig(cfg);
  console.log(
    "已更新 QQ " +
      (user ? "私聊" : "群") +
      "白名单，共 " +
      ids.size +
      " 个。请重启 QQ 网关。",
  );
} else if (task === "login") {
  if (!process.stdout.isTTY)
    throw Error("请本人在交互终端运行，勿将扫码内容写入日志");
  run([cli, "channels", "login", "--channel", channel]);
} else {
  const file = join(root, ".env");
  const settings = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  env.TRIP_GATEWAY_KEY =
    process.env.TRIP_GATEWAY_KEY || settings.TRIP_GATEWAY_KEY || "";
  env.TRIP_URL =
    process.env.TRIP_URL || settings.TRIP_URL || "http://127.0.0.1:4317";
  if (env.TRIP_GATEWAY_KEY.length < 24)
    throw Error("请在旅行服务 .env 中配置 TRIP_GATEWAY_KEY 并重启旅行服务");
  env.TRIP_CHAT_PUSH =
    (process.env.TRIP_CHAT_PUSH ?? settings.TRIP_CHAT_PUSH) === "1" ? "1" : "0";
  if (process.env.TRIP_CONTAINER === "1" && env.TRIP_URL === "http://trip:4317")
    env.TRIP_CONTAINER = "1";
  env.TRIP_RELAY_CHANNEL = channel;
  env.TRIP_RELAY_DIR = join(state, "travel-relay");
  env.TRIP_CLI = cli;
  run([cli, "gateway", "run"]);
}
