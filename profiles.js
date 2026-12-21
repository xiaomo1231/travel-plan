import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  renameSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";

// The browser owns its data. This module only handles the folder and a non-secret policy file.
export const platforms = [
  {
    id: "ctrip",
    name: "携程",
    home: "https://passport.ctrip.com/user/login?backurl=https%3A%2F%2Fwww.ctrip.com%2F",
  },
  {
    id: "meituan",
    name: "美团",
    home: "https://passport.meituan.com/useraccount/login?continue=https%3A%2F%2Fi.meituan.com%2Fawp%2Fh5%2Fhotel%2Fsearch%2Fsearch.html",
  },
  { id: "dianping", name: "大众点评", home: "https://www.dianping.com/" },
  { id: "douyin", name: "抖音", home: "https://www.douyin.com/" },
  { id: "red", name: "小红书", home: "https://www.xiaohongshu.com/explore" },
  { id: "bili", name: "B站", home: "https://www.bilibili.com/" },
];
export function platformFor(source) {
  return platforms.find(
    (s) =>
      s.name === source ||
      (s.id === "douyin" && ["旅行直播", "抖音直播"].includes(source)),
  );
}
export function profile(code, id) {
  const platform = platforms.find((s) => s.id === id);
  if (!platform || typeof code !== "string" || !code)
    throw Error("请选择支持的平台");
  const base = resolve(process.env.BROWSER_PROFILE_DIR || ".travel-browser");
  const team = createHash("sha256").update(code).digest("hex");
  const dir = join(base, team, id);
  const storage = join(dir, "profile");
  const policy = join(dir, "policy.json");
  function ensure() {
    mkdirSync(base, { recursive: true, mode: 0o700 });
    for (const sub of [dirname(dir), dir, storage]) {
      mkdirSync(sub, { recursive: true, mode: 0o700 });
      if (
        realpathSync(sub) !==
        join(realpathSync(base), sub.slice(base.length + 1))
      )
        throw Error("浏览器目录异常，请检查部署配置");
    }
    return storage;
  }
  function status() {
    let v = {};
    if (existsSync(policy)) {
      try {
        v = JSON.parse(readFileSync(policy, "utf8"));
      } catch {
        throw Error("登录配置损坏，请在部署机检查浏览器目录");
      }
    }
    return {
      id,
      name: platform.name,
      exists: existsSync(storage),
      saved: existsSync(storage) && !!v.saved,
      background: !!v.background,
      at: v.at || 0,
      blocked: v.blocked || 0,
      lastRead: v.lastRead || 0,
    };
  }
  function change(patch) {
    ensure();
    const v = { ...status(), ...patch };
    writeFileSync(policy + ".tmp", JSON.stringify(v), { mode: 0o600 });
    renameSync(policy + ".tmp", policy);
    return status();
  }
  return {
    platform,
    status,
    ensure,
    change,
    async forget() {
      if (!existsSync(dir)) return;
      ensure();
      change({ saved: false, background: false, blocked: 0 });
      if (
        dirname(dir) !== join(base, team) ||
        realpathSync(dir) !== join(realpathSync(base), team, id)
      )
        throw Error("无法核实目录");
      try {
        await rm(dir, {
          recursive: true,
          force: true,
          maxRetries: 4,
          retryDelay: 300,
        });
      } catch {
        throw Error("已停用，请关闭该平台专用窗口后再清除");
      }
    },
  };
}
