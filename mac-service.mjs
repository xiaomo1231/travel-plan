// Optional foreground-user LaunchAgents. Nothing is installed by deploy.sh.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
const [, , name, task] = process.argv;
if (
  process.platform !== "darwin" ||
  !["server", "qq", "wechat"].includes(name) ||
  !["install", "remove", "status", "restart"].includes(task)
)
  throw Error(
    "仅在 Mac 上使用 node mac-service.mjs server|qq|wechat install|status|restart|remove",
  );
if (process.getuid() === 0)
  throw Error("请使用自己的 macOS 登录用户，勿用 sudo");
process.umask(0o077);
const root = dirname(fileURLToPath(import.meta.url));
const directory = join(homedir(), "Library", "LaunchAgents");
const label = "local.escape-trip." + name;
const file = join(directory, label + ".plist");
const domain = "gui/" + process.getuid();
const unit = domain + "/" + label;
const ctl = (...args) =>
  spawnSync("/bin/launchctl", args, { encoding: "utf8" });
const checked = (...args) => {
  const r = ctl(...args);
  if (r.status !== 0)
    throw Error(r.stderr || "无法更新服务，请检查此用户的登录状态");
};
const state = ctl("print", unit);
const ours =
  existsSync(file) &&
  readFileSync(file, "utf8").includes("<!-- escape-trip managed -->");
if (task === "status") {
  const status = state.stdout?.match(/^\s*state = (.*)$/m)?.[1];
  console.log(
    name + " · " + (status || (ours ? "已安装，当前未加载" : "当前未加载")),
  );
} else if (task === "remove") {
  if (!ours) throw Error("未找到本项目创建的服务文件");
  if (state.status === 0) checked("bootout", unit);
  unlinkSync(file);
  console.log("已移除 " + name + " 自启动。配置和旅行资料均保留。");
} else if (task === "restart") {
  if (!ours) throw Error("请先安装服务");
  if (state.status === 0) checked("bootout", unit);
  checked("bootstrap", domain, file);
  console.log("已请求重启 " + name);
} else {
  if (state.status === 0 || existsSync(file))
    throw Error("已有同名服务。更新代码后使用 restart，换路径请先 remove。");
  if (!existsSync(join(root, ".env")))
    throw Error("请先完成本机部署并设置 .env");
  const cfg = parseEnv(readFileSync(join(root, ".env"), "utf8"));
  if (name === "server" && !cfg.HOST_KEY)
    throw Error("请先设置创建口令 HOST_KEY，并确认没有运行 Docker 版");
  if (name !== "server") {
    if (
      !existsSync(
        join(
          root,
          name === "qq" ? ".travel-qq" : ".travel-chat",
          "state",
          "openclaw.json",
        ),
      ) ||
      !cfg.TRIP_GATEWAY_KEY
    )
      throw Error("请先完成所选网关的初始化、登录与授权");
  }
  const escape = (v) =>
    v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const args = [
    process.execPath,
    ...(name === "server"
      ? ["--env-file=.env", join(root, "server.js")]
      : [join(root, "chat.mjs"), name, "start"]),
  ];
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!-- escape-trip managed -->
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map((x) => "<string>" + escape(x) + "</string>").join("")}</array>
<key>WorkingDirectory</key><string>${escape(root)}</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>60</integer>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escape(dirname(process.execPath))}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
</dict></plist>`;
  mkdirSync(directory, { recursive: true });
  const tmp = file + ".new";
  writeFileSync(tmp, plist, { flag: "wx", mode: 0o600 });
  renameSync(tmp, file);
  try {
    checked("bootstrap", domain, file);
  } catch (e) {
    unlinkSync(file);
    throw e;
  }
  console.log("已为当前登录用户启用 " + name + "。请在网页确认服务可用。");
}
