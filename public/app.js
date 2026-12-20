import { day, days, leave, settle } from "./core.js";
const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  ls = localStorage;
let locked = false;
const hostField = () =>
  locked ? field("hostKey", "服务器创建口令", "", "password", "required") : "";
let trips = JSON.parse(ls.trips || "[]"),
  session = trips[0],
  t,
  page = 0,
  d = 0,
  offline = false,
  busy = false,
  toastTimer;
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (n) => (n ? ' <i data-lucide="' + n + '"></i>' : "");
const btn = (a, label, n = "", cls = "", id = "") =>
  `<button type="button" class="${cls}" data-a="${a}" data-id="${id}" aria-label="${esc(label || a)}">${icon(n)}${esc(label)}</button>`;
const join = (arr, f) => arr.map(f).join("");
const field = (k, l, v = "", type = "text", opts = "") =>
  `<label>${l}<input name="${k}" type="${type}" value="${esc(v)}" ${opts}></label>`;
const area = (k, l, v = "", req = "") =>
  `<label>${l}<textarea name="${k}" ${req}>${esc(v)}</textarea></label>`;
const select = (k, l, values, v) =>
  `<label>${l}<select name="${k}">${join(values, (x) => `<option ${v === x ? "selected" : ""}>${esc(x)}</option>`)}</select></label>`;
const row = (s) => '<div class="row">' + s + "</div>",
  grid = (s) => '<div class="grid">' + s + "</div>";
const name = (id) => esc(t.members.find((x) => x.id === id)?.name || "匿名");
const money = (c) =>
  (t.currency === "CNY" ? "¥" : t.currency + " ") +
  (c / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
const total = () => t.bills.reduce((a, b) => a + b.cents, 0);
const cap = (s) => (t.captain ? s : "");
function toast(s) {
  clearTimeout(toastTimer);
  $("output").textContent = s;
  toastTimer = setTimeout(() => ($("output").textContent = ""), 4600);
}
async function request(action, data = {}, image = false) {
  let r = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...session, rev: t?.rev, ...data, action }),
  });
  if (image && r.ok) return r.blob();
  let x = await r.json();
  if (!r.ok) throw Error(x.error);
  return x;
}
function modal(title, body, action = "", submit = "保存") {
  dialog.innerHTML = `<form><div class="line"><h2>${title}</h2>${btn("close", "", "x")}</div>${body}${action ? `<button class="primary submit" name="submitAction" value="${action}">${submit}</button>` : ""}<p role="alert"></p></form>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  lucide.createIcons();
}
function cache(x) {
  t = x;
  offline = false;
  session.title = t.title;
  ls.trips = JSON.stringify(trips);
  let { profile, privateNotes, sources, notes, history, plans, ...shared } = t;
  try {
    ls["trip" + session.code] = JSON.stringify({
      ...shared,
      privateNotes: [],
      sources: [],
      notes: [],
      history: [],
      plans: [],
    });
  } catch {
    toast("本机空间不足，未更新离线副本");
  }
}
async function enter(a, p) {
  const s = await request(a, p);
  session = s;
  trips = [s, ...trips];
  page = d = 0;
  dialog.close();
  await refresh(true);
}
async function refresh(force = false) {
  if (!session || (busy && !force)) return;
  const code = session.code;
  try {
    let x = await request("get");
    if (code !== session.code || (!force && (dialog.open || busy))) return;
    if (force || offline || x.rev !== t.rev) {
      cache(x);
      render();
    }
  } catch (e) {
    if (!ls["trip" + code]) {
      toast(e.message);
      return;
    }
    if (!offline || force) {
      offline = true;
      t = JSON.parse(ls["trip" + code]);
      render();
    }
  }
}
const tabs = [
  ["行程", "map"],
  ["路线工坊", "route"],
  ["小队", "users"],
  ["账本", "wallet"],
  ["清单", "list-checks"],
  ["回忆", "images"],
];
const tab = (i, l, n) => btn("tab", l, n, page === i ? "active" : "", i);
function render() {
  $("header").innerHTML =
    `<div class="bar"><strong>${icon("tent-tree")}出逃计划</strong>${btn("trips", "我的旅行", "chevron-down", "reverse")}<span></span>${offline ? "离线只读" : btn("ask", "旅行助手", "sparkles")}${cap(btn("config", "", "settings"))}${btn("create", "新建旅行", "plus", "primary")}</div>`;
  $("main").innerHTML =
    `<section class="cover"><div>${row(btn("invite", t.demo ? "重庆示例 · 试用中" : t.captain ? "队长 · 邀请同行" : "查看邀请码", "ticket", "stamp"))}<h1>${esc(t.title)}</h1><div class="meta">${icon("calendar-days")}${t.start.slice(5).replace("-", ".")} – ${t.end.slice(5).replace("-", ".")}　${days(t)} 天 ${days(t) - 1} 晚　${icon("users")}${t.members.length} / ${t.size} 人</div></div></section>
<nav>${join(tabs, ([l, n], i) => tab(i, l, n))}</nav>
<div class="layout"><article>${[timeline, studio, team, ledger, tasks, album][page]()}</article><aside>
<section><div class="line"><h3>${icon("users")}同行小队</h3>${btn("invite", "邀请", "user-plus", "link")}</div><div class="faces">${join(t.members, (m) => `<b title="${esc(m.name)}">${esc(m.name[0])}</b>`)}</div><p>${t.submitted.length} 人已填写偏好 · ${name(t.members[0].id)} 带队</p>${btn("profile", "我的出行需求", "sliders-horizontal", "wide")}</section>
<section><div class="line"><h3>${icon("wallet")}旅行账本</h3>${btn("tab", "查看", "arrow-up-right", "link", 3)}</div><h2>${money(total())}</h2><progress max="${t.budget * t.size || 1}" value="${total() / 100}"></progress><p>全队预算 ${money(t.budget * t.size * 100)}</p>${btn("bill", "记一笔", "plus", "wide")}</section>
<section><h3>${icon("flag")}集合地点</h3><p>${esc(t.meet || "待商定")}</p>${leave(t.profile || {}) ? "建议出门 " + leave(t.profile) : btn("profile", "倒推出门时间", "clock", "link")}</section></aside></div>`;
  lucide.createIcons();
  if (page === 5 && !offline)
    document.querySelectorAll("img").forEach(async (img) => {
      try {
        const url = URL.createObjectURL(
          await request("image", { id: img.dataset.id }, true),
        );
        img.onload = () => URL.revokeObjectURL(url);
        img.src = url;
      } catch {
        img.alt = "加载失败";
      }
    });
}
function forecast(date) {
  const w = t.weather,
    f = w?.forecast.find((x) => x.date === date);
  return `<div class="weather">${w ? `<small>${esc(w.place)} · ${f ? "最高 " + (f.high ?? "—") + "°C，降水概率 " + (f.rain ?? "—") + "%" : "所选日期暂无预报"} · Open-Meteo 更新于 ${new Date(w.date).toLocaleString()}</small>${f?.rain >= 50 ? `<p>可能下雨，户外安排可先保留。${btn("ask", "找室内备选", "umbrella", "link")}</p>` : ""}` : ""}${cap(btn("watch", w ? "更新天气" : "开启天气提醒", "cloud-sun", "link") + (w ? btn("unwatch", "关闭", "", "link") : ""))}</div>`;
}
function timeline() {
  let list = t.items
    .filter((x) => x.d === d)
    .sort((a, b) => a.time.localeCompare(b.time));
  let current = day(t, d);
  return `<div class="line"><h2>每日行程</h2>${row(cap(btn("history", "", "history")) + btn("tab", "规划路线", "wand-sparkles", "soft", 1))}</div>
<div class="days">${join(Array.from({ length: days(t) }), (_, i) => btn("day", "Day " + (i + 1) + "  " + day(t, i).slice(5).replace("-", "/"), "", d === i ? "chosen" : "", i))}</div>
<div class="line"><h3>${current.slice(5, 7)}月${current.slice(8)}日　周${"日一二三四五六"[new Date(current).getUTCDay()]}</h3><small>已完成 ${list.filter((x) => x.done).length} / ${list.length}</small></div>
${forecast(current)}${join(list, (x) => `<div class="stop ${x.done ? "done" : ""}"><time>${x.time}</time>${btn("done", "", x.done ? "check-circle-2" : "circle", "dot", x.id)}<div><h3>${esc(x.title)}</h3><p>${esc(x.note)} ${x.cost ? "· 约 " + money(x.cost * 100) + "/人" : ""}</p>${row(btn("map", "导航", "navigation", "link", x.id) + btn("idea", "提替代方案", "git-branch", "link", x.id) + cap(btn("edit", "编辑", "pencil", "link", x.id)))}</div></div>`) || "<p>今天还没有安排。可以先收集队员偏好，再去路线工坊生成草案。</p>"}
${cap(btn("edit", "添加安排", "plus", "wide"))}`;
}
function lodging() {
  let offers = (t.lodging || [])
    .map((x) => ({
      ...x,
      total: x.night * x.rooms * (days(t) - 1) + x.commute * t.size * days(t),
    }))
    .sort((a, b) => a.total - b.total);
  return `<details><summary>住宿与通勤比价 · ${offers.length} 个报价</summary><p>按全队房费与每日往返交通估算，时间单列。请填写同一币种的实际报价。</p>${cap(btn("lodging", "添加报价", "plus", "soft"))}${join(offers, (x) => `<div class="entry"><b>${esc(x.title)} · ${money(x.total * 100)}</b><p>${x.rooms} 间 × ${money(x.night * 100)} / 夜 · 每人每天交通 ${money(x.commute * 100)} · ${x.minutes} 分钟</p><p>${esc(x.note)}　比最低价多 ${money((x.total - offers[0].total) * 100)}</p>${cap(btn("dropOffer", "移除", "", "link", x.id))}</div>`)}</details>`;
}
function studio() {
  return `<h2>路线工坊</h2><p>${esc(t.origin)} → ${esc(t.city)}　·　${esc(t.style)}</p>
${cap(row(btn("generate", "生成候选路线", "sparkles", "primary") + btn("search", "联网查资料", "search")))}
<p>${t.ai ? "当前模型 " + esc(t.model) : "未连接 AI，快速规划使用本地模板。重庆以外需手动补充地点。"} 估价、交通和开放时间需复核。</p>
${join(t.plans, (plan, k) => `<details><summary>${esc(plan.name)} · ${plan.items.length} 项</summary>${cap(btn("adopt", "整套替换主线", "check", "soft", k))}${join(plan.items, (x, j) => `<div class="entry"><b>D${x.d + 1}　${x.time}　${esc(x.title)}</b><p>${esc(x.note)} ${x.cost ? money(x.cost * 100) : ""}</p>${cap(btn("pick", "单独加入", "plus", "link", k + "-" + j))}</div>`)}</details>`)}
${lodging()}<h3>攻略与资料</h3>${btn("note", "收藏文字或链接", "bookmark-plus")}${join(t.notes, (x) => `<p>${name(x.by)} · ${esc(x.text)}</p>`)}
${join([...t.sources].reverse(), (x) => `<div class="entry"><a href="${esc(x.url)}" rel="noreferrer" target="_blank">${esc(x.title)}</a><p>${x.date.slice(0, 10)} · ${esc(x.text)}</p></div>`)}`;
}
function team() {
  return `<div class="line"><h2>小队讨论</h2>${btn("profile", "填写需求", "edit", "soft")}</div>${join(t.members, (m) => `<p>${esc(m.name)}　${t.submitted.includes(m.id) ? "已填写" : "等待填写"}</p>`)}
${join(t.privateNotes, ([id, p]) => `<details><summary>仅队长可见 · ${name(id)}</summary>${esc(p.from)}　${esc(p.wish)}　${leave(p)}</details>`)}
<h3>备选支线</h3><p>在行程中提出替代方案，队长采纳后才会替换原安排。</p>
${join(t.ideas, (x) => `<div class="entry"><small>${name(x.by)} · ${x.status || "待决定"}</small><h3>${esc(x.old.title)} → ${esc(x.alt.title)}</h3><p>D${x.alt.d + 1} ${x.alt.time}　${esc(x.why)}　${esc(x.alt.note)}</p>${row(btn("vote", String(x.votes.length), "thumbs-up", x.votes.includes(t.me) ? "soft" : "", x.id) + btn("comment", "评论", "message-square", "", x.id) + cap(x.status ? "" : btn("yes", "采纳", "", "primary", x.id) + btn("no", "保留原计划", "", "", x.id)))}${join(x.comments, (c) => `<p>${name(c.by)}　${esc(c.text)}</p>`)}</div>`)}`;
}
function ledger() {
  const transfers = settle(t.members, t.bills);
  return `<div class="line"><h2>合计 ${money(total())}</h2>${btn("bill", "记一笔", "plus", "primary")}</div><h3>抵扣后的转账建议</h3>${join(transfers, (x) => `<p>${name(x.from)} → ${name(x.to)}　<b>${money(x.amount)}</b></p>`) || "<p>暂无待结算金额</p>"}<h3>消费明细</h3>${btn("export", "导出 CSV", "download", "link")}${join(t.bills, (b) => `<div class="entry"><div class="line"><b>${esc(b.title)}</b><b>${money(b.cents)}</b></div><p>${name(b.payer)} 付款 · ${b.who.map(name).join("、")} 分摊</p>${t.captain || b.by === t.me ? btn("removeBill", "删除", "trash-2", "link", b.id) : ""}</div>`)}`;
}
function tasks() {
  return `<div class="line"><h2>出发检查</h2>${btn("task", "加待办", "plus", "soft")}</div>${join(t.tasks, (x) => `<div class="entry">${btn("tick", x.title, x.done ? "square-check" : "square", x.done ? "done" : "", x.id)} ${x.done ? name(x.by) + " 已核对" : ""}</div>`)}`;
}
function album() {
  return `<div class="line"><h2>同行相册</h2>${btn("photo", "分享照片", "camera", "soft")}</div><p>已走过 ${t.items.filter((x) => x.done).length} 个地点 · ${t.photos.length} 张照片</p><p>${t.items
    .filter((x) => x.done)
    .map((x) => esc(x.title))
    .join(
      " → ",
    )}</p><div class="grid">${join(t.photos, (x) => `<figure><img data-id="${x.id}" alt="${esc(x.title)}"><p>${name(x.by)} · ${esc(x.title)}</p></figure>`)}</div>`;
}
function stopForm(x = {}) {
  return (
    grid(
      select(
        "date",
        "日期",
        Array.from({ length: days(t) }, (_, i) => day(t, i)),
        day(t, x.d ?? d),
      ) + field("time", "开始时间", x.time || "12:00", "time", "required"),
    ) +
    field("title", "地点或活动", x.title, "text", "required") +
    area("note", "交通、停留时间和说明", x.note) +
    field(
      "cost",
      "人均估价，未知填 0",
      x.cost || 0,
      "number",
      'min="0" step=".01"',
    )
  );
}
const hidden = (id) => '<input type="hidden" name="id" value="' + id + '">';
const choice = (k, x, v = false) =>
  `<label class="choice"><input type="checkbox" name="${k}" ${v ? "checked" : ""}>${x}</label>`;
function createForm() {
  let start = new Date().toISOString().slice(0, 10);
  modal(
    "新建旅行",
    hostField() +
      grid(
        field("name", "队长昵称", "", "text", "required") +
          field("title", "旅行名称", "", "text", "required"),
      ) +
      field("city", "目的地 · 可填多个城市", "", "text", "required") +
      grid(
        field("origin", "出发地、途经地与返程地") +
          field("meet", "集合地标或车站出口", "", "text", "required"),
      ) +
      grid(
        field("start", "出发日期", start, "date", "required") +
          field("end", "返程日期", day({ start }, 3), "date", "required"),
      ) +
      grid(
        field(
          "size",
          "总人数（含自己）",
          4,
          "number",
          'required min="1" max="100"',
        ) + field("budget", "每人预算", 2000, "number", 'required min="0"'),
      ) +
      select("currency", "记账币种", [
        "CNY",
        "HKD",
        "TWD",
        "CAD",
        "USD",
        "EUR",
        "JPY",
        "GBP",
        "AUD",
        "THB",
      ]) +
      area("style", "想怎么玩？", "每天 3 个地点，午餐开始，留足休息时间") +
      "<details><summary>玩法、住宿、餐饮和分组偏好</summary>" +
      field("rare", "热门地标 ← → 小众探索", 50, "range") +
      field("slow", "紧凑 ← → 松弛", 70, "range") +
      field("count", "每天最多几个地点", 3, "number", 'min="1" max="15"') +
      select("group", "同行方式", [
        "尽量一起",
        "可临时分组",
        "可加周边一日团",
      ]) +
      area("rooms", "房间分组、最低评分、民宿与通勤要求") +
      area("food", "餐次、忌口、评分例外及绕路上限") +
      "</details>",
    "create",
    "开始规划",
  );
}
async function act(a, id) {
  let x = t.items.find((i) => i.id === id);
  switch (a) {
    case "close":
      dialog.close();
      return;
    case "tab":
      page = +id;
      render();
      window.scrollTo(0, 0);
      return;
    case "day":
      d = +id;
      render();
      $(".chosen").scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    case "demo":
      modal("打开重庆示例", hostField(), "demo", "体验示例");
      return;
    case "redeem":
      modal(
        "连接已有身份",
        field(
          "ticket",
          "在原设备点「我的旅行 → 连接新设备」获取设备码",
          "",
          "text",
          "required",
        ),
        "redeem",
        "连接这趟旅行",
      );
      return;
    case "pair": {
      const { ticket } = await request("pair");
      modal(
        "连接新设备",
        field(
          "link",
          "本人专用设备码 · 10 分钟有效",
          ticket,
          "text",
          "readonly",
        ) +
          btn("copy", "复制设备码", "copy", "soft") +
          "<p>新设备访问同一服务器，选择「连接已有身份」。一次有效，继承当前旅行权限。请勿发到群里。</p>",
      );
      return;
    }
    case "create":
      createForm();
      return;
    case "trips":
      modal(
        "我的旅行",
        join(trips, (s, i) => btn("switch", s.title, "map", "wide", i)) +
          btn("create", "新建旅行", "plus", "wide") +
          btn("join", "加入朋友的旅行", "users", "wide") +
          btn("pair", "连接新设备", "smartphone", "wide") +
          btn("redeem", "连接已有身份", "key-round", "wide"),
      );
      return;
    case "switch":
      session = trips[+id];
      trips = [session, ...trips.filter((s) => s !== session)];
      page = d = 0;
      dialog.close();
      await refresh(true);
      return;
    case "invite":
      modal(
        "邀请朋友",
        field(
          "link",
          "复制链接发给朋友",
          location.origin + "/#" + session.code,
          "text",
          "readonly",
        ) +
          btn("copy", "复制链接", "copy", "soft") +
          field("code", "邀请码", session.code, "text", "readonly") +
          "<p>拿到邀请的人可加入并查看共享内容。localhost 和 127.0.0.1 仅限本机使用，跨设备需先部署到可访问的地址。</p>",
      );
      return;
    case "copy":
      $("input[name=link]").select();
      await navigator.clipboard.writeText($("input[name=link]").value);
      $("form [role=alert]").textContent = "已复制";
      return;
    case "join":
      modal(
        "加入旅行",
        field("code", "邀请码", location.hash.slice(1), "text", "required") +
          field("name", "你的昵称", "", "text", "required"),
        "join",
        "加入小队",
      );
      return;
    case "config":
      modal(
        "助手设置",
        "<p>服务端地址 " +
          esc(t.base) +
          "，可通过 AI_BASE 修改。密钥保存在服务端本地数据库，全队共用额度，留空保留。配置后需求和行程会发送给所选模型。</p>" +
          field(
            "model",
            "模型名称",
            t.model || "gpt-4o-mini",
            "text",
            "required",
          ) +
          field("key", "API Key " + (t.ai ? "已配置" : ""), "", "password") +
          field(
            "searchKey",
            "Tavily 搜索密钥 " + (t.search ? "已配置" : ""),
            "",
            "password",
          ),
        "config",
      );
      return;
    case "watch":
      modal(
        "天气提醒",
        field("city", "城市", t.weather?.city || t.city, "text", "required") +
          "<p>把城市名发送给 Open-Meteo。服务运行时每小时左右更新，行程页标出降水概率达到 50% 的日期。不会自动改动主线。</p>",
        "watch",
        "查询并持续更新",
      );
      return;
    case "lodging":
      modal(
        "住宿报价",
        field("title", "酒店、民宿或区域", "", "text", "required") +
          grid(
            field(
              "night",
              "每间每晚",
              "",
              "number",
              'min="0" step=".01" required',
            ) +
              field("rooms", "房间或套数", 1, "number", 'min="1" required') +
              field(
                "commute",
                "每人每天往返费用",
                0,
                "number",
                'min="0" step=".01" required',
              ) +
              field("minutes", "每日往返分钟", 0, "number", 'min="0" required'),
          ) +
          area("note", "房型、分房、评分、周边与查询日期"),
        "lodging",
      );
      return;
    case "profile": {
      let p = t.profile || {};
      modal(
        "我的出行需求",
        select("scope", "谁可以使用这些需求", ["队长", "AI"], p.scope) +
          "<p>选择 AI 时仅用于模型处理，队长界面看不到原文。服务器管理员有数据库访问权。</p>" +
          field("from", "个人出发地、到达车站与出口", p.from) +
          field(
            "meetTime",
            "集合或发车时间（当地）",
            p.meetTime,
            "datetime-local",
          ) +
          grid(
            field(
              "travel",
              "路上需要几分钟",
              p.travel ?? 30,
              "number",
              'min="0" required',
            ) +
              field(
                "buffer",
                "提前多久到达（分钟）",
                p.buffer ?? 40,
                "number",
                'min="0" required',
              ),
          ) +
          "<p>乘飞机可预留 120–180 分钟，请按实际要求调整。</p>" +
          row(
            [
              "热门地标",
              "胶片摄影",
              "本地小店",
              "自然徒步",
              "展览",
              "睡到自然醒",
              "夜宵",
              "古着",
              "动漫",
              "老街",
            ]
              .map((v) => btn("tag", v))
              .join(""),
          ) +
          area(
            "wish",
            "兴趣、预算、想去的地方与饮食需求",
            p.wish || ls.lastWish,
            "required",
          ) +
          choice(
            "remember",
            "在本设备记住以上兴趣文字，供下次旅行使用",
            !!ls.lastWish,
          ),
        "profile",
      );
      return;
    }
    case "tag":
      $("textarea").value += ($("textarea").value ? "、" : "") + eventLabel;
      return;
    case "generate":
      modal(
        "规划候选路线",
        select("depth", "规划深度", ["快速", "认真", "深度"]) +
          area("q", "这次需要特别注意什么？") +
          "<p>生成后先预览，主线保持不变。" +
          (t.search ? "认真与深度会检索并保存资料。" : "尚未配置联网搜索。") +
          (t.ai ? "" : "未配置 AI 时仅提供快速模板，无法理解补充要求。") +
          "</p>",
        "generate",
        "生成候选",
      );
      return;
    case "ask":
      modal(
        "旅行助手",
        area(
          "q",
          "问行程、总结已收藏的攻略或寻找替代方案",
          "今天人太多，附近有什么替代去处？",
          "required",
        ) +
          "<p>仅依据行程、已保存资料和模型知识回答，不会自动修改行程。" +
          (t.ai ? "" : "请队长先配置模型。") +
          "</p>",
        "ask",
        "提问",
      );
      return;
    case "search":
      modal(
        "联网查资料",
        field(
          "q",
          "搜索公开网页，可加 site: 限定平台",
          t.city + " 当地美食",
          "text",
          "required",
        ) + "<p>结果存入共享资料。价格和库存需在预订平台复核。</p>",
        "search",
        "搜索并保存",
      );
      return;
    case "note":
      modal(
        "收藏攻略",
        area(
          "text",
          "贴入正文、视频字幕或链接。链接仅收藏，不自动读取。",
          "",
          "required",
        ),
        "note",
      );
      return;
    case "receipt":
      modal(
        "识别付款截图",
        '<p>图片会发送到队长配置的视觉模型。请先遮挡账户等敏感信息，识别后核对付款人、金额和币种。</p><input type="file" name="file" required accept="image/*">',
        "receipt",
        "识别并核对",
      );
      return;
    case "bill":
      modal(
        "记一笔",
        btn("receipt", "识别付款截图", "scan-line", "soft") +
          field("title", "消费项目", "", "text", "required") +
          field(
            "amount",
            "金额 · " + esc(t.currency),
            "",
            "number",
            'min=".01" step=".01" required',
          ) +
          '<label>付款人<select name="payer">' +
          join(
            t.members,
            (m) =>
              `<option value="${m.id}" ${m.id === t.me ? "selected" : ""}>${esc(m.name)}</option>`,
          ) +
          "</select></label><h3>参与分摊</h3>" +
          row(
            join(
              t.members,
              (m) =>
                `<label class="choice"><input name="who" type="checkbox" checked value="${m.id}">${esc(m.name)}</label>`,
            ),
          ),
        "bill",
        "确认记账",
      );
      return;
    case "idea":
      modal(
        "提出替代方案",
        hidden(id) +
          field("why", "为什么想换？", "", "text", "required") +
          stopForm({ ...x, title: "", note: "" }) +
          choice("anon", "匿名展示"),
        "idea",
        "提交队长审核",
      );
      return;
    case "edit":
      modal(
        x ? "编辑安排" : "添加安排",
        hidden(id) +
          stopForm(x) +
          (x ? btn("delete", "删除这项", "trash-2", "", id) : ""),
        "edit",
      );
      return;
    case "pick": {
      let [k, j] = id.split("-");
      modal("加入主线", stopForm(t.plans[k].items[j]), "edit");
      return;
    }
    case "history":
      modal(
        "历史版本",
        join(
          t.history,
          (h, i) =>
            `<details><summary>${new Date(h.date).toLocaleString()} · ${h.items.length} 项</summary><p>${h.items.map((x) => esc(x.title)).join(" → ")}</p>${btn("restore", "恢复此版", "history", "soft", i)}</details>`,
        ) || "<p>修改前会自动保存，最多保留 25 版。</p>",
      );
      return;
    case "map": {
      let q = encodeURIComponent(t.city + " " + x.title);
      modal(
        "地图导航",
        `<h3>${esc(x.title)}</h3><a target="_blank" rel="noreferrer" href="https://uri.amap.com/search?keyword=${q}">在高德地图中查看</a><a target="_blank" rel="noreferrer" href="https://www.google.com/maps/search/?api=1&query=${q}">在 Google 地图中查看</a>`,
      );
      return;
    }
    case "export": {
      const lines = [
        ["消费项目", "币种", "金额", "付款人", "参与人"],
        ...t.bills.map((b) => [
          b.title,
          t.currency,
          (b.cents / 100).toFixed(2),
          t.members.find((m) => m.id === b.payer).name,
          t.members
            .filter((m) => b.who.includes(m.id))
            .map((m) => m.name)
            .join("、"),
        ]),
      ];
      const blob = new Blob(
        [
          "\ufeff" +
            lines
              .map((line) =>
                line
                  .map(
                    (v) =>
                      '"' +
                      (/^[=+@\-\t\r]/.test(v) ? "'" : "") +
                      v.replaceAll('"', '""') +
                      '"',
                  )
                  .join(","),
              )
              .join("\r\n"),
        ],
        { type: "text/csv;charset=utf-8" },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "出逃计划账本.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return;
    }
    case "task":
      modal(
        "添加待办",
        field("title", "检查事项", "", "text", "required"),
        "task",
      );
      return;
    case "comment":
      modal(
        "发表评论",
        hidden(id) + field("text", "你的想法", "", "text", "required"),
        "comment",
      );
      return;
    case "photo":
      modal(
        "分享照片",
        '<input name="file" required type="file" accept="image/*">' +
          field("title", "这一刻的故事") +
          "<p>分享压缩副本给全队，最长边 1800 像素。</p>",
        "photo",
      );
      return;
    case "yes":
    case "no":
      await mutate("decide", { id, accept: a === "yes" });
      return;
    case "adopt":
    case "restore":
      if (confirm("确认替换主线？当前版本会保存在历史中。"))
        await mutate(a, { index: id });
      return;
    case "removeBill":
    case "delete":
      if (!confirm("确认删除？")) return;
      break;
  }
  await mutate(a, { id });
}
async function mutate(a, p) {
  if (busy) return;
  busy = true;
  try {
    const x = await request(a, p);
    if (a === "ask") {
      modal("助手回复", "<p>" + esc(x.reply) + "</p>");
      return;
    }
    cache(x);
    dialog.close();
    if (a === "idea") page = 2;
    render();
    toast(
      a === "profile" && leave(t.profile)
        ? "建议出门 " + leave(t.profile)
        : "已保存",
    );
  } finally {
    busy = false;
  }
}
function error(e) {
  if (dialog.open) $("form [role=alert]").textContent = e.message;
  else toast(e.message);
}
let eventLabel;
document.onclick = (e) => {
  let b = e.target.closest("button[data-a]");
  if (b) {
    eventLabel = b.textContent.trim();
    act(b.dataset.a, b.dataset.id).catch(error);
  }
};
document.onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target,
    fd = new FormData(form),
    a = e.submitter.value,
    p = Object.fromEntries(fd);
  if (p.date) p.d = (Date.parse(p.date) - Date.parse(t.start)) / 86400000;
  if (a === "bill") p.who = fd.getAll("who");
  if (a === "create")
    p.style = [
      p.style,
      p.group,
      p.rooms,
      p.food,
      "小众偏好 " +
        p.rare +
        "/100，松弛偏好 " +
        p.slow +
        "/100，每天最多安排 " +
        p.count +
        " 个地点",
    ].join("；");
  e.submitter.disabled = true;
  $("form [role=alert]").textContent = "正在处理，请稍候…";
  try {
    if (a === "photo" || a === "receipt") {
      let img = await createImageBitmap(p.file),
        c = document.createElement("canvas"),
        ratio = Math.min(1, 1800 / Math.max(img.width, img.height));
      c.width = img.width * ratio;
      c.height = img.height * ratio;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      p.img = c.toDataURL("image/jpeg", 0.86);
      delete p.file;
    }
    if (a === "receipt") {
      let draft = await request(a, p);
      await act("bill");
      $("input[name=title]").value = draft.title;
      $("input[name=amount]").value = draft.amount;
      $("form [role=alert]").textContent =
        "请核对付款人（识别结果：" +
        (draft.payer || "未知") +
        "）、金额及参与人。";
      return;
    }
    if (["create", "join", "redeem", "demo"].includes(a)) {
      await enter(
        a === "demo" ? "create" : a,
        a === "demo" ? { ...p, demo: true } : p,
      );
      history.replaceState(null, "", "/");
    } else {
      await mutate(a, p);
      if (a === "profile") {
        if (p.remember) ls.lastWish = p.wish;
        else ls.removeItem("lastWish");
      }
    }
  } catch (err) {
    error(err);
  } finally {
    e.submitter.disabled = false;
  }
};
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
async function init() {
  if (session) await refresh(true);
  try {
    locked = (await (await fetch("/setup")).json()).locked;
  } catch {}
  if (!t) {
    $("main").innerHTML =
      '<section class="cover"><div><h1>出逃计划</h1><p>把朋友和想去的地方放进同一趟旅行。</p></div></section>' +
      row(
        btn("create", "新建旅行", "plus", "primary") +
          btn("join", "加入小队", "users", "soft") +
          btn("redeem", "连接已有身份", "key-round") +
          btn("demo", "体验重庆示例", "map"),
      );
    lucide.createIcons();
    if (!locked && !location.hash) await enter("create", { demo: true });
  }
  if (location.hash.length === 33) await act("join");
  setInterval(() => {
    if (!dialog.open && !document.hidden) refresh();
  }, 5000);
}
init().catch(error);
