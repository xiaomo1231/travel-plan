const options = {
  journey: "出发、集合与行程变化",
  brief: "每日简报和次日准备",
  weather: "降雨和高温",
  team: "小队投票和主线调整",
  price: "降价和目标价",
  private: "仅队长可见的待办",
  depart: "本人出门前 30 分钟（按个人需求里的出发地时区）",
  arrival: "本人接驳（可能迟到、到港或航班异常）",
};
function problem(state) {
  if (!state.enabled)
    return "请让部署者设置 WEB_PUSH_CONTACT 或 HTTPS 的 TRIP_PUBLIC_URL，并重启服务。";
  if (!window.isSecureContext) return "请用 HTTPS 打开旅行页，再开启系统通知。";
  if (
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
    !navigator.standalone &&
    !matchMedia("(display-mode: standalone)").matches
  )
    return "在 Safari 中点分享，选择「添加到主屏幕」。从桌面图标重新打开，连接自己的旅行身份，再开启提醒。需要 iOS 或 iPadOS 16.4 及以上版本。";
  if (!(
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  ))
    return "这个浏览器不支持网页推送。可换用系统浏览器，或继续在站内看提醒。";
  if (Notification.permission === "denied")
    return "通知权限已关闭。请在系统或浏览器的网站设置中允许通知，再回来刷新。";
}
function bytes(s) {
  return Uint8Array.from(
    atob(
      s
        .replaceAll("-", "+")
        .replaceAll("_", "/")
        .padEnd(Math.ceil(s.length / 4) * 4, "="),
    ),
    (c) => c.charCodeAt(0),
  );
}
export function phoneUI({
  get,
  esc,
  btn,
  row,
  modal,
  choice,
  dialog,
  remember,
  request,
}) {
  let state;
  function show(data, message = "") {
    const t = get(),
      issue = problem(data),
      active = data.active;
    state = { ...data, code: t.code, me: t.me };
    remember(data.tag || "");
    modal(
      "手机通知",
      `<section class="phonePrefs">
    <p><strong>${esc(t.title)}</strong> · ${active ? "本机已订阅" : "本机未订阅"}</p>
    <p>锁屏只显示提醒类别和条数。点击通知回到这趟旅行，其他设备需单独开启。</p>
    ${message ? `<p role="status">${esc(message)}</p>` : ""}
    ${data.issue ? `<p>${esc(data.issue)}，请检查网络或重新开启。</p>` : ""}
    ${
      issue
        ? `<p>${esc(issue)}</p>`
        : `<fieldset><legend>接收哪些提醒</legend>
    ${Object.entries(options)
      .filter(([k]) => k !== "private" || t.captain)
      .map(([k, v]) =>
        choice(
          k,
          v,
          data.topics
            ? data.topics.includes(k)
            : !["private", "depart", "arrival"].includes(k),
        ),
      )
      .join("")}</fieldset>
    <small>${data.quiet ? "免打扰时段 " + esc(data.quiet) + "，结束后再推送仍有效的未读消息。" : "开启后只推送新提醒，送达时间取决于网络和系统设置。"}</small>
    ${data.at ? `<small>推送服务最近接收于 ${esc(new Date(data.at).toLocaleString("zh-CN"))}</small>` : ""}`
    }
    ${row((issue ? btn("phoneSettings", "刷新状态", "refresh-cw", "soft") : btn("phoneOn", active ? "更新订阅" : "允许并开启", "bell", "primary") + (active ? btn("phoneSample", "试发一条", "", "soft") : "")) + (active ? btn("phoneOff", "关闭本趟通知", "", "link") : "") + btn("inbox", "返回提醒", "", "link"))}
    </section>`,
    );
  }
  return async function run(a) {
    if (!["phoneSettings", "phoneOn", "phoneOff", "phoneSample"].includes(a))
      return false;
    const t = get();
    if (a === "phoneSettings") {
      show(await request(a));
      return true;
    }
    if (state?.code !== t.code || state?.me !== t.me)
      throw Error("请重新打开手机通知");
    if (a === "phoneOff") {
      show(await request(a), "本趟旅行已关闭推送，其他旅行不受影响。");
      return true;
    }
    if (a === "phoneSample") {
      const r = await request(a);
      show(
        await request("phoneSettings"),
        r.accepted
          ? "推送服务已接收，请留意设备通知。"
          : "暂时无法试发，请稍后再试。",
      );
      return true;
    }
    const data = new FormData(dialog.querySelector("form"));
    const topics = Object.fromEntries(
      Object.keys(options).map((k) => [k, data.has(k)]),
    );
    if (!Object.values(topics).some(Boolean)) throw Error("请选择至少一类提醒");
    if (
      Notification.permission !== "granted" &&
      (await Notification.requestPermission()) !== "granted"
    ) {
      show(state, "没有获得系统权限，仍可在站内查看提醒。");
      return true;
    }
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error("离线服务尚未就绪，请重新打开页面")),
          10000,
        ),
      ),
    ]);
    const key = bytes(state.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub?.options.applicationServerKey) {
      const old = new Uint8Array(sub.options.applicationServerKey);
      if (old.length !== key.length || !key.every((c, i) => old[i] === c)) {
        if (
          !confirm(
            "部署的推送密钥有变化。重新连接后，本机其他旅行也要重新开启通知。继续吗？",
          )
        )
          return true;
        await sub.unsubscribe();
        sub = null;
      }
    }
    sub ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    show(
      await request(a, { topics, subscription: sub.toJSON() }),
      "已保存。可以试发一条，确认锁屏能收到。",
    );
    return true;
  };
}
