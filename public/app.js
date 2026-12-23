import { souvenirs } from "./souvenir.js";
import { possibleRepeat } from "./retrospect.js";
import { stopParty } from "./field.js";
import { liveTracks } from "./pulse.js";
import { recallChoices } from "./companion.js";
import { arrivalFields, setupArrival } from "./arrival-ui.js";
import { pulseUI } from "./pulse-ui.js";
import { pendingIdeas, lockedStop } from "./outing.js";
import { venueNotes, venueWarnings, sourceInfo } from "./review.js";
import { slipBook } from "./slips.js";
import { billKey, mine, period } from "./nights.js";
import { priceStay } from "./stay.js";
import { forecastFor, weatherPanel, exposures } from "./weather.js";
import { dailyBrief, sharedDay } from "./brief.js";
import { sharing } from "./access.js";
import { workshop } from "./studio.js";
import { stayUI, stayStrip } from "./stay-ui.js";
import { lodgingInputs, quoteState } from "./quotes.js";
import { onRoad } from "./onroad.js";
import { meetFor, tripClock } from "./field.js";
import { inboxUI, slip } from "./inbox.js";
import { companion } from "./companion.js";
import { describe, rhythmFields, paceTemplates } from "./rhythm.js";
import { bagResult } from "./bags.js";
import { extras } from "./extras.js";
import { plan, clock, names } from "./legs.js";
import { day, days, leave } from "./core.js";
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
  roadMode = false,
  activeTrip = "",
  shownDate = "",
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
    ...([
      "get",
      "dayAccess",
      "brief",
      "done",
      "pack",
      "bill",
      "syncProgress",
    ].includes(action) && typeof AbortSignal.timeout === "function"
      ? {
          signal: AbortSignal.timeout(
            action === "get" && session?.me && ls["trip" + session.code]
              ? 4000
              : 12000,
          ),
        }
      : {}),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...session,
      rev: t?.rev,
      personalRevision: t?.personalRevision,
      planningRevision: t?.planningRevision,
      ...data,
      action,
    }),
  });
  if (["get", "brief"].includes(action) && [502, 503, 504].includes(r.status))
    throw new TypeError("暂时连不上部署机");
  if (image && r.ok) return r.blob();
  let x = await r.json();
  if (!r.ok) throw Error(x.error);
  return x;
}
function modal(title, body, action = "", submit = "保存") {
  if (!$("output").querySelector(".undo")) $("output").textContent = "";
  dialog.innerHTML = `<form><div class="line"><h2>${title}</h2>${btn("close", "", "x")}</div>${body}${action ? `<button class="primary submit" name="submitAction" value="${action}">${submit}</button>` : ""}<p role="alert"></p></form>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  lucide.createIcons();
}
function doneToast(id, held) {
  clearTimeout(toastTimer);
  $("output").innerHTML =
    (held ? "打卡已暂存" : "已为全队打卡") +
    btn("undoStop", "撤销", "undo-2", "undo", id);
  lucide.createIcons();
  toastTimer = setTimeout(() => ($("output").textContent = ""), 6500);
}
function cache(x) {
  t = x;
  offline = false;
  session.title = t.title;
  session.me = t.me;
  ls.trips = JSON.stringify(trips);
  let {
    profile,
    privateNotes,
    discussion,
    sources,
    notes,
    history,
    plans,
    drafts,
    guideInbox,
    priceInbox,
    planning,
    guideBatch,
    jobStamp,
    personalRevision,
    planningRevision,
    round,
    hearts,
    links,
    ...shared
  } = t;
  try {
    ls["trip" + session.code] = JSON.stringify({
      ...shared,
      savedAt: Date.now(),
      watches: shared.watches?.map(
        ({
          observations,
          lead,
          attempts,
          change,
          candidates,
          personal,
          loginRequired,
          notice,
          ...w
        }) => ({
          ...w,
          pendingReview: !!(
            w.pendingReview ||
            candidates?.length ||
            loginRequired
          ),
        }),
      ),
      privateNotes: [],
      drafts: [],
      links: [],
      sources: [],
      notes: ls["saveGuides" + x.code + x.me] ? notes.slice(0, 60) : [],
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
  showMap = false;
  placing = "";
  dialog.close();
  await refresh(true);
}
let refreshId = 0,
  checking = false;
async function refresh(force = false) {
  if (!force && checking) return;
  const id = ++refreshId;
  checking = true;
  try {
    return await refreshOnce(force, id);
  } finally {
    if (id === refreshId) checking = false;
  }
}
async function refreshOnce(force, id) {
  if (!session || (busy && !force)) return;
  const code = session.code,
    identity = session.token;
  try {
    let x = await request(
      "get",
      !force && !offline && t
        ? { ifRev: t.rev, inbox: t.inbox, jobStamp: t.jobStamp }
        : {},
    );
    if (
      id !== refreshId ||
      identity !== session?.token ||
      code !== session?.code
    )
      return;
    if (x.unchanged) return true;
    if (!force && t && t.code === x.code && t.me === x.me && x.rev < t.rev)
      return false;
    if (
      identity !== session.token ||
      code !== session.code ||
      (!force && (dialog.open || busy))
    )
      return;
    if (
      force ||
      offline ||
      x.rev !== t.rev ||
      x.jobStamp !== t.jobStamp ||
      x.inbox?.top !== t.inbox?.top ||
      x.inbox?.count !== t.inbox?.count
    ) {
      const expanded =
        !force && page === 1
          ? new Set(
              [
                ...document.querySelectorAll("main details[data-fold][open]"),
              ].map((x) => x.dataset.fold),
            )
          : null;
      const scroll = window.scrollY;
      cache(x);
      render();
      if (expanded) {
        for (const el of document.querySelectorAll("main details[data-fold]"))
          if (expanded.has(el.dataset.fold)) el.open = true;
        window.scrollTo(0, scroll);
      }
    }
    return true;
  } catch (e) {
    if (
      id !== refreshId ||
      session?.token !== identity ||
      (!force && (dialog.open || busy))
    )
      return;
    if (e.message === "请重新加入") {
      trips = trips.filter((s) => s.token !== identity);
      ls.trips = JSON.stringify(trips);
      session = null;
      t = null;
      closeMap();
      $("header").innerHTML = "";
      $("main").className = "welcome";
      $("main").innerHTML =
        "<h2>这台设备已断开</h2><p>从自己仍在线的设备取得新设备码，即可重新连接。之前暂存的内容仍在本机。</p>" +
        row(
          btn("redeem", "连接已有身份", "key-round", "primary") +
            btn("join", "加入其他旅行", "users", "soft"),
        ) +
        join(trips, (s, i) => btn("switch", s.title, "map", "wide", i));
      dialog.close();
      lucide.createIcons();
      return;
    }
    const saved = JSON.parse(ls["trip" + code] || "null");
    if (
      !saved ||
      saved.me !== session.me ||
      !(e instanceof TypeError || e.name === "TimeoutError")
    ) {
      toast(e.message);
      return;
    }
    if (!offline || force) {
      offline = true;
      t = saved;
      kit.offlineView(t);
      render();
    }
  }
}
import { draw, closeMap, coords, focusStop, overview } from "./map.js";
let mapReturn = 0;
let showMap = false,
  placing = "",
  onlineMap = false,
  artTarget = "",
  draftPhoto,
  results = [];
const tabs = [
  ["行程", "map"],
  ["路线工坊", "layers"],
  ["小队", "users"],
  ["账本", "wallet"],
  ["清单", "list-checks"],
  ["回忆", "images"],
];
const extra = extras({
  get: () => ({ t, d, refresh }),
  btn,
  field,
  area,
  select,
  grid,
  row,
  cap,
  esc,
  modal,
  join,
  hidden: (id) => hidden(id),
  request,
  mutate,
  act,
  choice: (...args) => choice(...args),
});
const kit = companion({
  get: () => ({ t, d, offline, busy }),
  btn,
  field,
  area,
  select,
  grid,
  row,
  cap,
  esc,
  modal,
  join,
  request,
  mutate,
  act,
  name,
  money,
  render,
  toast,
  hydrate,
  choice: (...args) => choice(...args),
});
const tab = (i, l, n) => btn("tab", l, n, page === i ? "active" : "", i);
const listToday = () =>
  t.items.filter((x) => x.d === d).sort((a, b) => a.time.localeCompare(b.time));
const artIndex = (x) => {
  const index = [
    /北站|南站|火车|高铁|西站|东站|车站/,
    /解放碑/,
    /吃|餐|饭|小面|火锅|夜宵/,
    /洪崖洞/,
    /千厮门|大桥/,
    /索道|缆车/,
    /茶馆|茶室|咖啡|甜品|下午茶/,
    /爬山|自然|高山|徒步|山顶|登山/,
    /大学|美术|书店|博物|展览|画廊|艺术|会馆/,
    /巷|街|市场|古镇|广场|老城|商圈|小镇|老村|文创|观音桥/,
    /摄影|拍照|自由|打卡|集合/,
    /住宿|酒店|民宿|旅馆|入住|退房/,
    /公园|园林|花园|森林|绿道|植物园/,
    /机场|飞机|航空|航站楼/,
    /海|港口|岛|沙滩|滨江|湖边/,
  ].findIndex((re) => re.test(x.title));
  return index >= 0
    ? index
    : [5, 10, 9, 12, 6][
        (x.d + x.title.length + Number(x.time.slice(0, 2))) % 5
      ];
};
const art = (x) =>
  t.art?.[x.id] && !offline
    ? `<img class="custom" data-id="${t.art[x.id].id}" alt="配图">`
    : `<span class="print p${artIndex(x)}" aria-hidden="true"></span>`;
const artLabel = (x) => {
  const a = t.art?.[x.id];
  return a?.source
    ? `<a href="${esc(a.source)}" target="_blank" rel="noreferrer">${esc(a.credit)} · 来源</a>`
    : esc(a?.credit || "");
};
function hydrate() {
  lucide.createIcons();
  document
    .querySelectorAll("img[data-id]:not([src]):not([data-loading])")
    .forEach(async (img) => {
      if (offline) {
        img.alt = "离线";
        return;
      }
      try {
        img.dataset.loading = "1";
        let url = URL.createObjectURL(
          await request(
            img.classList.contains("custom") ? "art" : "image",
            { id: img.dataset.id },
            true,
          ),
        );
        if (!img.isConnected) {
          URL.revokeObjectURL(url);
          return;
        }
        img.onload = img.onerror = () => URL.revokeObjectURL(url);
        img.src = url;
      } catch {
        delete img.dataset.loading;
        img.alt = "加载失败";
      }
    });
}
function openDay(index, mode = roadMode) {
  if (!Number.isInteger(index) || index < 0 || index >= days(t))
    throw Error("这一天已不在行程内");
  dialog.close();
  page = 0;
  d = index;
  showMap = false;
  placing = "";
  roadMode = mode;
  render();
  $("article").scrollTop = 0;
  window.scrollTo(0, 0);
}
const road = onRoad({
  get: () => ({ t, d, page, offline, forecast }),
  request,
  btn,
  icon,
  esc,
  art,
  modal,
  row,
  grid,
  field,
  area,
  select,
  cap,
  join,
  money,
  dialog,
  mutate,
  act,
  openDay,
  toast,
  refresh,
  kit,
});
function render() {
  const changed = activeTrip !== t.code + t.me;
  if (changed) {
    activeTrip = t.code + t.me;
    roadMode = road.prefer(t);
    d = road.initialDay(t);
    shownDate = tripClock(t).date;
    clearTimeout(toastTimer);
    $("output").textContent = "";
  }
  d = Math.max(0, Math.min(d, days(t) - 1));
  const scroll =
    !changed && $("main")?.classList.contains("workspace")
      ? $("article")?.scrollTop || 0
      : 0;
  closeMap();
  const list = listToday(),
    next = list.find((x) => !x.done);
  const agenda = page === 0;
  const fieldView = agenda && roadMode;

  $("header").innerHTML =
    `<div class="bar"><button class="brand" type="button" data-a="trips" aria-label="我的旅行"><b>${icon("send")}</b>出逃计划${icon("chevron-down")}</button><nav aria-label="旅行功能">${join(tabs, ([l, n], i) => tab(i, l, n))}${btn("bill", "记一笔", "plus", "navSpend")}</nav><div class="tools">${offline ? "<small>离线 · 可暂存</small>" : btn("ask", "问助手", "message-circle", "ask")}${btn("bill", "记一笔", "plus", "primary headerBill")}${btn("settings", "更多", "menu", "iconOnly")}</div></div>`;
  const panel = `<div class="mast"><div class="line"><h1>${esc(t.title)}</h1>${t.demo ? '<small class="demo">示例</small>' : ""}<span class="fill"></span>${offline ? "" : notices.bell(t)}${btn("invite", "邀请", "user-plus", "simple")}</div>
<div class="line"><span>${t.start.replaceAll("-", ".")} — ${t.end.slice(5).replace("-", ".")}　·　${days(t)} 天</span><button class="crew" data-a="tab" data-id="2">${join(t.members.slice(0, 4), (m) => `<b>${esc(m.name[0])}</b>`)}<small>${t.members.length} 人</small></button></div></div>`;
  $("main").className =
    (agenda ? "workspace" : "sectionPage") +
    (fieldView ? " onTrip" : "") +
    (showMap ? " showing" : "");
  $("main").innerHTML =
    `<article>${panel}${agenda ? road.heading(t, d, roadMode) : ""}${kit.banner(t)}<div id="departNotice">${kit.nextAlert(t)}</div>${t.meetChanged ? btn("profile", "集合点已变更，请重新核对出门时间", "alert-circle", "priceAlert") : ""}${(t.watches || []).some((w) => (w.alert && !quoteState(w)) || (w.notice && w.checked + w.hours * 3600000 > Date.now())) ? btn("watches", "发现目标金额，查看时间与明细", "bell", "priceAlert") : ""}${cap(t.watches?.some((w) => w.active && w.loginRequired) ? btn("accounts", "网页监控等待登录，前往处理", "key-round", "priceAlert") : "")}${fieldView ? '<div id="roadPanel">' + road.panel(t, d) + "</div>" : [timeline, studio, team, ledger, tasks, album][page]()}</article>` +
    (agenda
      ? `<aside><div id="map"></div><div class="maptop">${btn("fit", "第 " + (d + 1) + " 天 · " + list.filter((x) => coords(x, t)).length + "/" + list.length + " 站已标记", "scan", "float")}${btn("layer", onlineMap ? "默认底图" : "在线地图", "layers", "float")}</div>
<div class="mapnote" id="mapnote">${placing ? `点击地图标记「${esc(list.find((x) => x.id === placing)?.title)}」 ${btn("cancelPin", "取消")}` : next ? `<small>下一站　${next.time}</small><div class="line"><b>${esc(next.title)}</b>${btn("map", "导航", "navigation", "primary", next.id)}</div><small>${coords(next, t) ? "实线为路网，虚线仅示意方向。" : "尚未定位，点地点详情可手动标记。"}</small>` : "今天没有待完成的安排"}</div></aside>${btn("toggleMap", showMap ? "看行程" : "看地图", showMap ? "list" : "map", "toggle")}`
      : "");
  hydrate();
  if (agenda) {
    if (showMap || !matchMedia("(max-width:850px)").matches)
      draw(
        $("#map"),
        t,
        list,
        (id) =>
          (id.startsWith("stayBase:")
            ? act("stayToday", id.slice(9))
            : act("stop", id)
          ).catch(error),
        async (loc) => {
          if (!placing) return;
          const id = placing;
          placing = "";
          try {
            await mutate("pin", { id, loc });
          } catch (e) {
            error(e);
          }
        },
        onlineMap,
        plan(t, d).legs,
        d,
      );
    $("article").scrollTop = scroll;
    const chosen = $(".chosen");
    if (chosen)
      chosen.parentElement.scrollLeft = Math.max(
        0,
        chosen.offsetLeft -
          chosen.parentElement.clientWidth / 2 +
          chosen.offsetWidth / 2,
      );
  }
}
function forecastRetry(w) {
  return w.retryAt > Date.now()
    ? " · " +
        new Date(w.retryAt).toLocaleString("zh-CN") +
        " 后重试（设备时间）"
    : "";
}
function forecast(date) {
  const w = forecastFor(t, date),
    f = w?.forecast.find((x) => x.date === date);
  return `<div class="weather">${w ? `<small>${esc(w.place)} · ${f ? "最高 " + (f.high ?? "—") + "°C，降水概率 " + (f.rain ?? "—") + "%" : "所选日期暂无预报"} · Open-Meteo 更新于 ${new Date(w.date).toLocaleString()}</small>${w.error ? '<p class="warn">预报更新失败，暂留上次结果' + forecastRetry(w) + "。</p>" : ""}${f ? weatherPanel(t, d, esc, btn) : ""}` : ""}${cap(btn("watch", w ? "更新天气" : "开启天气提醒", "cloud-sun", "link") + (w ? btn("unwatch", "关闭全部天气", "", "link") : ""))}</div>`;
}
function timeline() {
  const list = listToday(),
    advice = bagResult(t, list[0]),
    legs = plan(t, d).legs,
    current = day(t, d),
    found = list.filter((x) => x.done).length;
  return `<div class="days">${join(Array.from({ length: days(t) }), (_, i) => `<button data-a="day" data-id="${i}" class="${i === d ? "chosen" : ""}"><b>第 ${i + 1} 天</b><small>${day(t, i).slice(5).replace("-", "/")} 周${"日一二三四五六"[new Date(day(t, i)).getUTCDay()]}</small></button>`)}</div>
<div class="daily"><div class="line"><b>${list.length} 站　<small>已完成 ${found}</small></b><span class="fill"></span>${btn("gather", "集合", "users", "simple")}${btn("shareDay", "复制当天行程", "copy", "iconOnly")}${cap(btn("history", "历史版本", "history", "iconOnly"))}${btn("tab", "规划路线", "route", "simple", 1)}</div>
${stayStrip(t, d, btn)}${extra.summary(t, d)}${kit.schedule(t, d)}<div id="fieldReports">${kit.reports(t, d)}</div>${t.weather ? forecast(current) : ""}
${
  join(
    list,
    (
      x,
      i,
    ) => `<section class="stop ${x.done ? "done" : ""}"><div class="rail"><time>${x.time}</time>${btn("done", x.done ? "撤销打卡" : "完成打卡", x.done ? "check-circle-2" : "circle", "dot iconOnly", x.id)}</div>
<button class="place" data-a="stop" data-id="${x.id}">${art(x)}<span class="description"><b>${x.title ? esc(x.title) : "地点待定"}</b><span>${esc((!i && advice ? advice.title : x.note) || "查看地点详情")}</span>${x.cost ? `<small>约 ${money(x.cost * 100)} / 人</small>` : ""}</span></button>${btn("stop", "查看详情", "chevron-right", "iconOnly more", x.id)}</section>${extra.strip(legs[i])}`,
  ) || "<p>今天留白。先加个集合点，或去路线工坊选一条路线。</p>"
}
${cap(btn("edit", "添加安排", "plus", "wide"))}</div>`;
}
const stays = stayUI({
  get: () => ({ t, d, offline }),
  btn,
  icon,
  esc,
  money,
  grid,
  join,
  field,
  cap,
  modal,
  row,
  dialog,
  mutate,
  request,
  refresh,
});
const bench = workshop({
  get: () => ({ t }),
  esc,
  btn,
  icon,
  join,
  cap,
  area,
  choice: (...a) => choice(...a),
  modal,
  dialog,
  row,
  money,
  mutate,
  request,
  act,
  render,
  lodging: stays.lodging,
  art,
  name,
});
function studio() {
  return bench.view(t, offline);
}
function posts(x) {
  return (t.discussion || []).filter(
    (p) => p.stop === x.id && p.title === x.title && x.d === p.d,
  );
}
function thread(id, reply = "", draft = "") {
  const x = t.items.find((s) => s.id === id);
  if (!x) throw Error("站点已变更，请刷新");
  const rows = posts(x);
  const quote = (r) =>
    r
      ? "回复 " + name(r.by) + " · " + esc(r.text.slice(0, 48))
      : "原留言已撤回";
  const replyTo = rows.find((r) => r.id === reply);
  modal(
    "站点留言",
    "<h3>第 " +
      (x.d + 1) +
      " 天 · " +
      esc(x.title) +
      "</h3>" +
      "<small>全队可见，留言不会更改行程。想换站可在站点详情提出替代方案。</small>" +
      (replyTo
        ? "<p>" +
          quote(replyTo) +
          btn("endReply", "取消回复", "", "link") +
          "</p>"
        : "") +
      area(
        "text",
        replyTo ? "写回复" : "说说你的想法",
        draft,
        'required maxlength="350" rows="2"',
      ) +
      join(
        rows,
        (r) =>
          '<div class="entry"><b>' +
          name(r.by) +
          "</b> <small>" +
          esc(new Date(r.at).toLocaleString()) +
          "</small>" +
          (r.reply
            ? "<p><small>" +
              quote(rows.find((y) => y.id === r.reply)) +
              "</small></p>"
            : "") +
          "<p>" +
          esc(r.text) +
          "</p>" +
          btn("replyPost", "回复", "reply", "link", r.id) +
          (r.by === t.me ? btn("withdrawPost", "撤回", "", "link", r.id) : "") +
          "</div>",
      ),
    "stopMessage",
    "发送给小队",
  );
  dialog.querySelector("form").targetStop = {
    id,
    title: x.title,
    time: x.time,
    d: x.d,
    reply,
  };
}
function team() {
  return `<div class="line"><h2>小队讨论</h2>${btn("profile", "填写需求", "edit", "soft")}</div><div class="roster">${join(t.members, (m, i) => `<div><b>${esc(m.name)} ${!i ? "· 队长" : ""}</b><small>${t.submitted.includes(m.id) ? "已填写" : "等待填写"}</small></div>`)}</div>${!d && t.arrivalPlan ? `<p class="fieldAlert">${esc(t.arrivalPlan.until <= Date.now() ? "航班动态已过期，请联网核对到场时间。" : t.arrivalPlan.summary)}</p>` : ""}<h3>第 ${d + 1} 天集合</h3><p>${esc([meetFor(t, d).time, meetFor(t, d).place].filter(Boolean).join(" ") || "待定")} ${esc(!t.meetChanged && !t.profile?.zone && leave(t.profile || {}) ? " · 建议出门 " + leave(t.profile) : "")}</p>
${kit.departure(t)}${row(btn("gather", "查看集合进度", "users", "soft") + btn("roadPlans", "当天分组", "map", "link"))}
${
  !offline && t.discussion?.length
    ? join(
        t.items.filter((x) => posts(x).length),
        (x) =>
          btn(
            "stopThread",
            x.title + " · " + posts(x).length + " 条留言",
            "messages-square",
            "wide",
            x.id,
          ),
      )
    : ""
}
${join(t.privateNotes, ([id, p]) => `<details><summary>仅队长可见 · ${name(id)}</summary>${esc(p.from)}　${esc(p.wish)}　${esc(describe(p.rhythm))}　${p.plannedMeet && p.plannedMeet !== t.meet ? "出发时间待复核" : leave(p)}</details>`)}
${t.round && !t.round.closed ? btn("goPlans", "路线投票 · " + t.round.count + " 人已选", "layers", "wide") : ""}<h3>备选支线</h3><p>在行程中提出替代方案，队长采纳后才会替换原安排。</p>
${join(t.ideas, ideaRow)}`;
}
function savedOptions(x) {
  const votes = new Map((t.hearts || []).map((h) => [h.title, h.count]));
  const venues = venueNotes(t)
    .filter((v) => !t.items.some((s) => s.d === x.d && s.title === v.title))
    .map((v) => ({
      ...v,
      votes: votes.get(v.title) || 0,
      warning: venueWarnings(t, { ...x, title: v.title }, v)[0],
    }))
    .sort(
      (a, b) => Number(!!a.warning) - Number(!!b.warning) || b.votes - a.votes,
    );
  if (!venues.length) return "";
  return `<details class="guideSwap"><summary>从小队攻略里选 · ${venues.length} 处</summary>
    ${venues.length > 5 ? field("filterSpot", "筛选地点", "", "search", 'placeholder="搜名称或关键词"') : ""}
    <p role="status" hidden>没有匹配的地点，试试其他关键词。</p>
    <div>${join(venues, (v) => `<button type="button" data-a="chooseVenue" data-id="${v.entries[0].i}-${v.entries[0].j}"><span><b>${esc(v.title)}</b><small>${esc([v.votes ? v.votes + " 人想去" : "", v.range, v.disagree ? "同名资料有差异" : ""].filter(Boolean).join(" · ") || v.entries[0].note || "仅有地点名称")}</small>${v.warning ? "<small class='warn'>" + esc(v.warning) + "</small>" : ""}</span>${icon("chevron-right")}</button>`)}</div>
    <small>不含当天已安排地点。选中后请核对日期、分店和路程。</small></details>`;
}
function setupSwapRoute(form, old) {
  const root = form.querySelector("#swapRoute"),
    out = root.querySelector("div"),
    fields = form.elements,
    submit = form.querySelector(".submit");
  let token = 0;
  form.addEventListener("input", (e) => {
    if (["title", "time", "stay", "date"].includes(e.target.name)) {
      token++;
      submit.disabled = false;
      out.replaceChildren();
    }
  });
  root.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    e.stopPropagation();
    const k = ++token,
      active = () => token === k && root.isConnected && dialog.open;
    const { a, id } = b.dataset;
    if (a === "forgetSwap") {
      out.replaceChildren();
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    const endpoint = a === "resolveSwap";
    const candidate = b.textContent.trim(),
      address = b.nextElementSibling?.textContent || "";
    out.textContent = endpoint ? "正在查找同名地点…" : "正在查前后路程…";
    submit.disabled = true;
    try {
      if (
        endpoint &&
        (!data.title.trim() ||
          data.date !== day(t, old.d) ||
          data.time !== old.time)
      )
        throw Error("填好替代地点，保留原日期和开始时间，再试算。");
      const r = await request(
        endpoint ? "resolveSwap" : "trySwap",
        endpoint
          ? {
              consent: true,
              id: old.id,
              title: data.title,
              date: data.date,
              time: data.time,
              stay: data.stay,
            }
          : { id: old.id, ref: id },
      );
      if (!active()) return;
      if (endpoint) {
        out.innerHTML =
          "<p>选择实际分店后，将用分店名和标点提交建议。</p>" +
          r.places
            .map(
              (v, i) =>
                `<section class="pulseRow">${btn("trialBranch", v.title, "", "link", v.ref)}<small>${esc(v.address || "地址待核对")}</small></section>`,
            )
            .join("");
      } else {
        fields.title.value = candidate;
        out.innerHTML =
          `<input type="hidden" name="ref" value="${esc(id)}"><p>已选 · ${esc(candidate)}<br><small>${esc(address)}</small></p>` +
          road.compare(t, r) +
          btn("forgetSwap", "不附带试算结果", "", "link");
      }
      out.scrollIntoView({ block: "nearest" });
    } catch (err) {
      if (active()) out.textContent = err.message;
    } finally {
      if (active()) submit.disabled = false;
    }
  };
}
function ideaRow(x) {
  const mine = x.votes.includes(t.me);
  return `<div class="entry swapRow"><small>${name(x.by)} · ${x.status || "待决定"} · ${x.votes.length} 人赞同</small>
 <h3>${esc(x.old.title)} → ${esc(x.alt.title)}</h3><p>第 ${x.alt.d + 1} 天 ${x.alt.time}　${esc(x.why)}　${esc(x.alt.note)}</p>
 ${join(x.warnings || [], (w) => '<p class="warn">' + esc(w) + "</p>")}
 ${join(x.sources || [], (s) => (sourceInfo(s.url) ? `<a target="_blank" rel="noreferrer" href="${esc(sourceInfo(s.url).url)}">同名线索 · ${esc(s.platform)} ${esc(s.times?.join("、") || "")}${s.ad ? " · 可能含推广" : ""}</a>` : ""))}
 ${x.around?.summary ? `<div class="swapNote"><b>${esc(x.around.summary.label)}</b><small>${esc(new Date(x.around.at).toLocaleString("zh-CN"))} · 高德相邻路段估算，未含餐费。${Date.now() - x.around.at > 3600000 ? "采纳后需重查路线。" : ""}</small>${join(x.around.summary.after.segments, (l) => `<p>${esc(l.from)} → ${esc(l.to)}　${l.mode ? esc(l.mode) + " " + l.minutes + " 分钟" : "待查"}</p>`)}${join(x.around.summary.warnings, (w) => `<p class="warn">${esc(w)}</p>`)}</div>` : !x.status ? "<small>换站后的交通和到达时间待核对。</small>" : ""}
 ${join(x.comments, (c) => `<p>${name(c.by)}　${esc(c.text)}</p>`)}
 ${offline ? "" : row((x.status ? "" : btn("vote", mine ? "撤回赞同" : "赞同", "thumbs-up", mine ? "soft" : "", x.id)) + btn("comment", "评论", "message-square", "", x.id)) + cap(x.status ? "" : row(btn("yes", "采纳", "", "primary", x.id) + btn("no", "保留原计划", "", "", x.id)))}</div>`;
}
const keepsakes = souvenirs({
  get: () => ({ t, trips, offline }),
  modal,
  btn,
  esc,
  area,
  field,
  select,
  grid,
  dialog,
  request,
  money,
  toast,
});
function cashInTransit() {
  const list = t.advances || [];
  const waiting = list.filter((x) => !x.closed);
  const open = list.filter((x) => x.closed);
  const line = (x) =>
    '<div class="entry"><b>' +
    esc(x.kind + " · " + x.title) +
    "</b><p>" +
    name(x.payer) +
    " · " +
    money(x.cents) +
    " · " +
    x.who.length +
    " 人</p>" +
    (x.closed
      ? "<small>结清时退回 " +
        money(x.refunded) +
        " · 计入消费 " +
        money(x.cents - x.refunded) +
        "</small>"
      : x.payer === t.me && !offline
        ? btn("advanceDone", "登记退回或转消费", "receipt", "soft", x.id)
        : "<small>等待付款人核实</small>") +
    "</div>";
  return (
    "<details><summary>押金与预付" +
    (waiting.length
      ? " · " + money(waiting.reduce((n, x) => n + x.cents, 0)) + " 待处理"
      : "") +
    "</summary><p>未结清时不计入消费与 AA。只登记已在别处完成的支付。</p>" +
    (!offline ? btn("advance", "登记我付的押金或预付款", "plus", "soft") : "") +
    join(waiting, line) +
    (open.length
      ? "<details><summary>已结清 · " +
        open.length +
        "</summary>" +
        join(open, line) +
        "</details>"
      : "") +
    "</details>"
  );
}
function refundLine(b) {
  const last = b.refunds?.at(-1);
  const ready = !offline && (b.paid ? b.paid[t.me] > 0 : b.payer === t.me);
  return (
    (last
      ? "<details><summary>已登记退款 " +
        money(b.refunds.reduce((n, x) => n + x.amount, 0)) +
        " · 显示净额</summary>" +
        join(
          b.refunds,
          (x) =>
            "<p>" +
            name(x.by) +
            " 退回 " +
            money(x.amount) +
            (x.parts
              ? "<br>减少分摊 · " +
                Object.entries(x.parts)
                  .map(([id, n]) => name(id) + " " + money(n))
                  .join("、")
              : " · 按净额均分") +
            "</p>",
        ) +
        "</details>"
      : "") +
    (ready && b.cents ? btn("refund", "退款", "undo-2", "link", b.id) : "") +
    (!offline && last && last.by === t.me
      ? btn("undoLastRefund", "撤回最近退款", "history", "link", b.id)
      : "")
  );
}
function ledger() {
  return `${join(t.drafts || [], (x) => `<div class="entry">${esc(x.kind)} · ${x.payer ? esc(t.members.find((m) => m.id === x.payer)?.name || "成员") + " 垫付 · " : ""}${esc(x.text)} · ${money(Math.round(x.amount * 100))} ${btn("draft", "核对入账", "", "soft", x.id)}${btn("rejectDraft", "忽略", "", "", x.id)}</div>`)}${btn("slipBook", "本机票夹", "scan-line", "soft")}<small>小队总开销</small><div class="line ledgerTitle"><h2>${money(total())}</h2>${btn("export", "导出 CSV", "download", "link")}</div><p>全队预算 ${money(t.budget * t.size * 100)} · 余额 ${money(t.budget * t.size * 100 - total())}</p>${btn("ledgerReview", "小队核账", "list-checks", "soft")}${btn("tripReview", "查看花费小结", "chart-pie", "link")}${cashInTransit()}${kit.account(t)}<h3>消费明细</h3>${join(t.bills, (b) => `<div class="entry"><div class="line"><b>${esc(b.title)}</b><b>${money(b.cents)}</b></div>${kit.line(b)}${refundLine(b)}${(!b.advance && (t.captain || b.by === t.me)) || (b.advance && b.payer === t.me) ? btn("removeBill", "删除", "trash-2", "link", b.id) : ""}</div>`)}`;
}
function tasks() {
  const groups = ["出发准备", "行李", "出门前"];
  return `<div class="line"><h2>出发检查</h2>${btn("task", "加待办", "plus", "soft")}</div>${kit.pack(t)}<h3>全队待办</h3><p>已核对 ${t.tasks.filter((x) => x.done).length} / ${t.tasks.length} 项</p>${join(
    groups,
    (g, i) => {
      const items = t.tasks.filter((x) =>
        i
          ? x.title.startsWith(g + " · ")
          : !/^行李 · |^出门前 · /.test(x.title),
      );
      return items.length
        ? `<h3>${g}</h3>${join(items, (x) => `<div class="checkrow">${btn("tick", x.title.replace(/^行李 · |^出门前 · /, ""), x.done ? "square-check" : "square", x.done ? "done" : "", x.id)}<small>${x.done ? name(x.by) + " 已核对" : ""}</small></div>`)}`
        : "";
    },
  )}`;
}
function album() {
  return `<div class="line"><h2>同行相册</h2>${btn("photo", "分享照片", "camera", "soft")}</div>${keepsakes.summary(t)}${kit.memory(t)}`;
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
    select(
      "category",
      "行程类型",
      ["游玩", "用餐", "交通", "集合", "住宿", "自由"],
      x.category || "游玩",
    ) +
    select("exposure", "天气对这站的影响", exposures, x.exposure || "未标注") +
    field(
      "stay",
      "预计停留（分钟）",
      x.stay ?? (x.title === "重庆北站北广场" ? 30 : 45),
      "number",
      'min="0" max="1440" required',
    ) +
    area("note", "行程简述", x.note) +
    area("guide", "到达后怎么做 · 入口、操作、费用、备选、来源", x.guide) +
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
  const now = new Date();
  let start = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  modal(
    "新建旅行",
    hostField() +
      grid(
        field("name", "队长昵称", "", "text", "required") +
          field("title", "旅行名称", "", "text", "required"),
      ) +
      field("city", "目的地 · 可填多个城市", "", "text", "required") +
      grid(
        field("origin", "出发城市或车站") +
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
      "<details><summary>每天想花多久在路上？</summary>" +
      rhythmFields({ grid, field, select, area, btn }) +
      "</details>" +
      area("rooms", "房间分组、最低评分、民宿与通勤要求") +
      kit.requirements({}, true) +
      "</details>",
    "create",
    "开始规划",
  );
}
// The editable sharing field is the sole source, so redacted stops stay redacted.
function dayImage(text) {
  if (!text.trim() || text.length > 3600)
    throw Error("请保留 1 到 3600 字的分享内容");
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d");
  canvas.width = 900;
  const lines = [];
  const font = (bold, size) =>
    (bold ? "700 " : "400 ") +
    size +
    'px "PingFang SC","Microsoft YaHei",sans-serif';
  for (const [i, raw] of text.trim().split("\n").entries()) {
    const value = raw.trim();
    if (!value) continue;
    const stop = /^\d{1,2}:\d\d\s/.test(raw);
    const size = !i ? 45 : stop ? 36 : 30;
    ctx.font = font(!i || stop, size);
    let row = "";
    let first = true;
    for (const char of value) {
      if (ctx.measureText(row + char).width > 752) {
        lines.push({ row, size, stop, first, i });
        first = false;
        row = "";
      }
      row += char;
    }
    lines.push({ row, size, stop, first, i });
  }
  const height = lines.reduce(
    (h, l) => h + l.size + 16 + (l.stop && l.first ? 21 : 0),
    212,
  );
  if (height > 7600) throw Error("行程图太长了，请精简文字再试");
  canvas.height = height;
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, 900, height);
  ctx.fillStyle = "#163f3b";
  ctx.fillRect(0, 0, 900, 88);
  ctx.fillStyle = "#fffaf0";
  ctx.font = font(true, 30);
  ctx.fillText("出逃计划", 52, 55);
  ctx.font = font(false, 24);
  ctx.fillText("同 行 手 记", 705, 54);
  let y = 112;
  for (const { row, size, stop, first, i } of lines) {
    if (stop && first) {
      y += 21;
      ctx.fillStyle = "#c04b27";
      ctx.beginPath();
      ctx.arc(44, y + size - 12, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = stop ? "#ad391c" : i === 0 ? "#143b37" : "#35544e";
    ctx.font = font(stop || !i, size);
    ctx.fillText(row, 72, y + size);
    y += size + 16;
  }
  ctx.fillStyle = "#55706a";
  ctx.font = font(false, 23);
  ctx.fillText(
    "生成于 " +
      new Date().toLocaleString("zh-CN") +
      "   ·   最新安排请以队内确认为准",
    52,
    height - 39,
  );
  return canvas.toDataURL("image/png");
}
const slips = slipBook({
  get: () => ({ t, offline }),
  btn,
  act,
  row,
  field,
  modal,
  dialog,
  esc,
  request,
  estimate: road.estimate,
  queue: kit.queue,
});
const notices = inboxUI({
  remember(tag) {
    if (!session || session.pushTag === tag) return;
    session.pushTag = tag;
    ls.trips = JSON.stringify(trips);
  },
  get: () => t,
  esc,
  btn,
  row,
  grid,
  field,
  choice,
  select,
  modal,
  mutate,
  request,
  act,
  dialog,
});
const shareControls = sharing({
  get: () => t,
  request,
  refresh,
  modal,
  field,
  btn,
  row,
  join,
  esc,
  dialog,
});
// Keep shared text in the open form only. Use the selected trip's identity
// without switching or copying an unrelated session into the active view.
const shareLinks = (s) =>
  [
    ...new Set(
      String(s).match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/gi) || [],
    ),
  ].join("\n");
function shareForm(links = "") {
  const list = trips.slice();
  if (!list.length) {
    modal(
      "还没有加入旅行",
      "<p>先加入小队，再从路线工坊的攻略页发送链接。</p>" +
        area("copy", "本次收到的链接", links, "readonly") +
        btn("join", "加入小队", "users", "primary"),
    );
    return;
  }
  modal(
    "送到攻略收件箱",
    `<label>选择旅行<select name="recipient">${join(list, (s, i) => `<option value="${i}">${esc(s.title || "未命名旅行")}${s.token === session?.token ? "（当前）" : ""}</option>`)}</select></label>
    ${area("links", "分享链接 · 一次最多 6 条", links, 'required maxlength=24576 placeholder="粘贴抖音、小红书、B 站或大众点评分享内容"')}
    <p>发送前请核对旅行和链接。只提交网址，队长确认后才会打开平台。队友可在队长整理后查看攻略。</p>
    ${choice("temporary", "临时保留小红书笔记的访问参数")}
    <small>默认移除分享参数。开启后，服务器在内存保留笔记访问参数最多 30 分钟，队长可选择用它读取。请勿粘贴账号、订单或付款链接。</small>
    `,
    "sendGuides",
    "送到收件箱",
  );
  const form = dialog.querySelector("form");
  form.recipients = list;
  form.elements.links.onpaste = (e) => {
    const urls = shareLinks(e.clipboardData?.getData("text/plain") || "");
    if (urls) {
      e.preventDefault();
      const input = e.target;
      input.setRangeText(
        (input.selectionStart &&
        !input.value.slice(0, input.selectionStart).endsWith("\n")
          ? "\n"
          : "") +
          urls +
          "\n",
        input.selectionStart,
        input.selectionEnd,
        "end",
      );
    }
  };
}
function incomingShare() {
  if (!location.hash.startsWith("#receive=")) return;
  const id = location.hash.slice(9);
  history.replaceState(null, "", "/");
  const sw = navigator.serviceWorker?.controller;
  return new Promise((resolve) => {
    if (!sw) return resolve("");
    const pipe = new MessageChannel();
    const finish = (s) => {
      clearTimeout(timer);
      pipe.port1.close();
      resolve(
        s instanceof Blob
          ? s
          : id === "fileError"
            ? "fileError"
            : shareLinks(s),
      );
    };
    const timer = setTimeout(() => finish(""), 3000);
    pipe.port1.onmessage = (e) => finish(e.data);
    sw.postMessage({ type: "receiveGuide", id }, [pipe.port2]);
  });
}
const handlePulse = pulseUI({
  get: () => ({ t, d, offline }),
  btn,
  modal,
  row,
  grid,
  field,
  esc,
  mutate,
  openDay,
  act,
  refresh,
});
async function act(a, id) {
  if (a.startsWith("pulse") && (await handlePulse(a, id))) return;
  if (a === "shareLinks") {
    shareForm();
    return;
  }
  if (await keepsakes.run(a, id)) return;
  if (await slips.run(a, id)) return;
  if (await shareControls(a, id)) return;
  if (await stays.run(a, id)) return;
  if (await bench.run(a, id)) return;
  if (await road.run(a, id)) return;
  if (await notices.run(a, id)) return;
  if (await kit.run(a, id)) return;
  if (await extra.run(a, id)) return;
  let x = t?.items.find((i) => i.id === id);
  switch (a) {
    case "shareUpdate":
      modal(
        "小队简报",
        area("share", "发送前可删改集合、预约和现场信息", dailyBrief(t, d)) +
          row(
            btn("copyDay", "复制简报", "copy", "primary") +
              btn("poster", "生成图片", "image", "soft") +
              (navigator.share
                ? btn("sendUpdate", "系统分享", "send", "soft")
                : ""),
          ) +
          "<small>请确认内容和接收人。文字和图片不会随行程自动更新。</small>",
      );
      dialog.querySelector("[name=share]").rows = 10;
      return;
    case "sendUpdate":
      await navigator
        .share({ text: dialog.querySelector("[name=share]").value })
        .catch((e) => {
          if (e.name !== "AbortError") throw e;
        });
      return;
    case "shareDay": {
      const text = [
        t.title + " · " + day(t, d),
        (meetFor(t, d).confirmed ? "集合地点　" : "首站参考　") +
          ([meetFor(t, d).time, meetFor(t, d).place]
            .filter(Boolean)
            .join(" ") || "待定"),
        ...listToday().map((x, i) => {
          const c = plan(t, d).legs[i]?.choice;
          return (
            x.time +
            "  " +
            x.title +
            (x.done ? "（已完成）" : "") +
            (bagResult(t, x) ? "\n  " + bagResult(t, x).title : "") +
            (c
              ? "\n  " +
                clock(c.latest) +
                " 前出发 · " +
                names[c.mode] +
                "约 " +
                c.minutes +
                " 分钟"
              : "")
          );
        }),
      ].join("\n");
      modal(
        "发给同行朋友",
        area("share", "当天行程与集合点", text) +
          row(
            btn("copyDay", "复制行程", "copy", "primary") +
              btn("poster", "生成行程图", "image", "soft"),
          ) +
          "<small>可先删去不方便分享的内容。行程图只包含上方文字和生成时间。</small>" +
          cap(
            (!offline
              ? '<p data-access role="status">正在核对当前链接…</p>'
              : "") +
              (t.chatBooks && t.links?.length
                ? `<details class="bookAccess"><summary>允许在指定聊天里索取路书</summary><small>会话中的人可用 /trip 路书 索取本次创建的链接。不会主动发送消息。可先在对应聊天里发 /trip 会话编号 核对。</small>${join(t.links, (v) => '<label class="choice"><input type="checkbox" name="bookChat" value="' + esc(v.id) + '">' + esc(v.label) + " · " + esc(v.kind) + " " + esc(v.id.slice(-8).toUpperCase()) + "</label>")}</details>`
                : "") +
              choice(
                "shareReports",
                "群分享页显示一小时内的现场状态和排队分钟，隐藏姓名与备注",
              ) +
              row(
                btn("makeBrief", "创建群分享链接", "link") +
                  btn("revokeBrief", "撤销本日链接", "unlink"),
              ),
          ),
      );
      const summary = dialog.querySelector("[data-access]");
      if (summary)
        void request("dayAccess", { d })
          .then((s) => {
            summary.textContent = s.active
              ? "当前链接有效至 " +
                new Date(s.expires).toLocaleString() +
                (s.reports ? "，含现场报告" : "，不含现场报告") +
                (s.rooms.length
                  ? "。可索取的会话有 " + s.rooms.join("、")
                  : "。未授权聊天索取。")
              : "当天暂无有效链接。";
          })
          .catch(() => {
            summary.textContent = "暂时无法核对当前链接。";
          });
      return;
    }
    case "poster": {
      const image = dayImage(dialog.querySelector("[name=share]").value);
      modal(
        "分享行程图",
        `<img alt="当天行程图预览" class="dayPoster" src="${image}"><p>长按图片可保存。图片不会随行程更新。</p><a download="出逃计划.png" href="${image}">下载行程图</a>` +
          (navigator.canShare
            ? btn("sharePoster", "系统分享", "share-2", "soft")
            : ""),
      );
      return;
    }
    case "sharePoster": {
      const data = dialog.querySelector(".dayPoster").src.split(",")[1];
      const file = new File(
        [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
        "出逃计划.png",
        { type: "image/png" },
      );
      if (!navigator.canShare({ files: [file] }))
        throw Error("系统不支持图片分享，请下载后发送");
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        if (e.name !== "AbortError") throw e;
      }
      return;
    }
    case "makeBrief": {
      const reports = !!dialog.querySelector("[name=shareReports]")?.checked;
      const chats = [...dialog.querySelectorAll("[name=bookChat]:checked")].map(
        (el) => el.value,
      );
      if (
        !confirm(
          "持链接者在 24 小时内可看所选日期的地点、时间、集合、交通、天气、行李建议与进度" +
            (reports ? "，包括现场状态和排队时间" : "") +
            (chats.length ? "，允许 " + chats.length + " 个会话索取路书" : "") +
            "。旧链接将失效。继续？",
        )
      )
        return;
      const r = await request("shareDay", { d, reports, chats });
      modal(
        "发到群里的只读行程",
        field(
          "link",
          "仅发给可信同行，24 小时有效",
          (r.origin || location.origin) + "/#day=" + r.token,
          "text",
          "readonly",
        ) +
          btn("copy", "复制链接", "copy", "primary") +
          (navigator.share
            ? btn("systemShare", "系统分享", "share-2", "soft")
            : "") +
          (chats.length
            ? "<p>已授权的会话可发 /trip 路书 " + (d + 1) + " 索取此链接。</p>"
            : "") +
          "<p>对方需要能访问你的服务器。不要把 localhost 地址发给异地朋友。重新创建或撤销后，旧链接无法继续更新。</p>",
      );
      return;
    }
    case "systemShare":
      try {
        await navigator.share({
          title: "出逃计划",
          text: "今天的集合点和下一站",
          url: $('input[name="link"]').value,
        });
      } catch (e) {
        if (e.name !== "AbortError") throw e;
      }
      return;
    case "revokeBrief":
      await request("unshare", { d });
      dialog.close();
      toast("本日分享已撤销");
      return;
    case "copyDay": {
      let field = $("textarea[name=share]");
      field.select();
      if (navigator.clipboard) await navigator.clipboard.writeText(field.value);
      $("form [role=alert]").textContent = navigator.clipboard
        ? "已复制，可以粘贴到群里。"
        : "请手动复制选中文字。";
      return;
    }
    case "settings":
      modal(
        "旅行设置",
        `<div class="travelSettings"><section>${btn("pocket", "随身夹与预约", "tickets", "wide") + btn("tab", "出门清单", "list-checks", "wide", 4) + btn("tab", "同行相册与回忆", "images", "wide", 5)}</section>
          <section><h3>我的旅行</h3>${btn("profile", "出行需求", "sliders-horizontal", "wide") + btn("notebookMenu", "我的旅行记忆", "notebook-pen", "wide") + btn("offlineSettings", "离线与本机偏好", "download", "wide") + btn("inbox", "旅行提醒与监控", "bell", "wide") + btn("pulse", "出行动态", "radio", "wide") + btn("trips", "切换旅行与设备", "folder", "wide") + btn("create", "新建旅行", "plus", "wide")}</section>
          ${cap(`<section><h3>小队设置</h3>${btn("inspectSetup", "部署与连接检查", "list-checks", "wide") + btn("traffic", "通勤与旅行节奏", "clock", "wide") + btn("watch", "天气提醒", "cloud-sun", "wide") + btn("accounts", "平台登录", "key-round", "wide") + btn("chat", "微信与 QQ", "messages-square", "wide")}
          <details><summary>模型与服务</summary>${btn("config", "聊天模型与搜索", "settings", "wide") + btn("services", "交通、报价与语音", "cable", "wide") + btn("pictures", "图片来源", "image", "wide")}</details></section>`)}</div>`,
      );
      return;
    case "stopThread":
      thread(id);
      return;
    case "replyPost":
    case "endReply": {
      const f = dialog.querySelector("form");
      thread(
        f.targetStop.id,
        a === "replyPost" ? id : "",
        f.elements.text.value,
      );
      dialog.querySelector("[name=text]").focus();
      return;
    }
    case "withdrawPost": {
      if (!confirm("撤回这条留言？")) return;
      const f = dialog.querySelector("form"),
        stop = f.targetStop;
      await mutate("stopMessage", { ...stop, remove: id });
      thread(stop.id, "", f.elements.text.value);
      return;
    }
    case "stop": {
      if (!x) return;
      const watched = t.tracks?.find(
        (w) => w.stop === id && w.title === x.title && w.date === day(t, x.d),
      );
      const blocked = lockedStop(t, x, true);
      const risks = venueWarnings(
        t,
        x,
        venueNotes(t).find((v) => v.title === x.title),
      );
      if (!matchMedia("(max-width:850px)").matches && coords(x, t))
        focusStop(x.id);
      modal(
        "第 " + (x.d + 1) + " 天 · " + x.time,
        `<div class="preview">${art(x)}<div><h2>${esc(x.title)}</h2><p>${esc(bagResult(t, x)?.title || x.note)}</p>${artLabel(x)}</div></div>` +
          row(
            btn("map", "导航", "navigation", "primary", x.id) +
              btn(
                "done",
                x.done ? "撤销打卡" : "完成打卡",
                "check",
                "soft",
                x.id,
              ) +
              (!x.done && !offline
                ? btn("condition", "现场情况", "bell", "", x.id) +
                  (x.category === "游玩" && (watched || (t.captain && t.search))
                    ? btn(
                        "pulseSpot",
                        watched ? "查看动态" : "关注公告",
                        "radio",
                        "link",
                        x.id,
                      )
                    : "") +
                  (blocked
                    ? ""
                    : btn("idea", "提替代方案", "git-branch", "", x.id)) +
                  (t.amap && !offline && x.d === d
                    ? btn("poiSearch", "找附近", "search", "link", x.id)
                    : "")
                : ""),
          ) +
          (!offline
            ? btn(
                "stopThread",
                "站点留言" + (posts(x).length ? " · " + posts(x).length : ""),
                "messages-square",
                "link",
                x.id,
              )
            : "") +
          (!x.done && blocked ? `<small>${esc(blocked)}</small>` : "") +
          join(risks, (w) => `<p class="warn">${esc(w)}</p>`) +
          extra.detail(t, x, d) +
          cap(
            row(
              btn("edit", "编辑", "pencil", "", x.id) +
                btn("chooseArt", "更换配图", "image", "", x.id) +
                btn("placing", "地图标点", "map-pin", "", x.id),
            ),
          ),
      );
      hydrate();
      return;
    }
    case "placing":
      placing = id;
      showMap = true;
      dialog.close();
      render();
      return;
    case "cancelPin":
      placing = "";
      render();
      return;
    case "layer":
      onlineMap = !onlineMap;
      render();
      return;
    case "fit":
      overview();
      return;
    case "toggleMap":
      if (!showMap) mapReturn = $("article")?.scrollTop || 0;
      showMap = !showMap;
      placing = "";
      render();
      if (!showMap && $("article")) $("article").scrollTop = mapReturn;
      return;
    case "unlinkChat":
      if (
        confirm(
          "解除后，该会话将停止查询和提醒。授权过该会话的路书链接也会对所有持有人失效。确认解除？",
        )
      ) {
        await mutate(a, { id });
        await act("chat");
      }
      return;
    case "draft": {
      const value = t.drafts.find((x) => x.id === id);
      await act("bill");
      $("input[name=title]").value = value.text;
      $("input[name=amount]").value = value.amount;
      if (value.payer && t.members.some((x) => x.id === value.payer))
        dialog.querySelector("[name=payer]").value = value.payer;
      if (value.spentOn)
        dialog.querySelector("[name=spentOn]").value = value.spentOn;
      if (value.who?.length) {
        const complete = value.who.every((id) =>
          t.members.some((x) => x.id === id),
        );
        for (const input of dialog.querySelectorAll("[name=who]"))
          input.checked = complete && value.who.includes(input.value);
        dialog
          .querySelector("[name=payer]")
          .parentElement.insertAdjacentHTML(
            "afterend",
            complete
              ? "<p>已按私聊建议勾选 " +
                  value.who.length +
                  " 人，请核对参与名单。</p>"
              : "<p class=warn>名单已变，请重新选择分摊人。</p>",
          );
      }
      $("form").insertAdjacentHTML(
        "beforeend",
        `<input type="hidden" name="draft" value="${id}">`,
      );
      road.estimate();
      $("form [role=alert]").textContent = "请核对实际付款人和参与人。";
      return;
    }
    case "pictures":
      modal(
        "图片来源",
        select(
          "mode",
          "更换地点配图时优先使用",
          ["本地插画", "上传照片", "联网找图", "模型生图"],
          t.mode || "本地插画",
        ) +
          "<p>默认不联网、不计费。点行程里的地点 → 更换配图，预览确认后全队可见。</p><details><summary>单独配置图片模型</summary><p>" +
          esc(t.imageBase) +
          " · 由服务器 IMAGE_BASE 指定。需要支持 /images/generations 的 b64_json 输出。不会复用聊天密钥。</p>" +
          field("imageModel", "图片模型名称", t.imageModel) +
          field(
            "imageKey",
            t.hasImage ? "图片密钥已配置，留空保留" : "图片密钥",
            "",
            "password",
          ) +
          choice("clear", "清除已保存的图片密钥") +
          "</details>",
        "pictures",
      );
      return;
    case "chooseArt":
      artTarget = id;
      await act(
        { 上传照片: "upload", 联网找图: "lookup", 模型生图: "generatePic" }[
          t.mode
        ] || "browsePic",
        id,
      );
      return;
    case "browsePic":
    case "upload":
    case "lookup":
    case "generatePic": {
      const current = t.items.find((x) => x.id === artTarget);
      const tabs = row(
        [
          ["browsePic", "本地插画"],
          ["upload", "上传照片"],
          ["lookup", "联网找图"],
          ["generatePic", "模型生图"],
        ]
          .map(([k, l]) => btn(k, l, "", a === k ? "soft" : ""))
          .join(""),
      );
      if (a === "browsePic")
        modal(
          "地点配图",
          tabs +
            "<p>使用随应用提供的插画，恢复后会取消该地点的自定义图片。</p>" +
            btn("resetPic", "使用默认插画", "image", "primary"),
        );
      if (a === "upload")
        modal(
          "上传照片",
          tabs +
            '<p>请选择有权分享的照片。</p><input name="file" type="file" accept="image/*" required>',
          "upload",
          "预览",
        );
      if (a === "lookup")
        modal(
          "联网找图",
          tabs +
            field(
              "q",
              "在 Wikimedia Commons 搜索",
              t.city + " " + current.title,
              "text",
              "required",
            ) +
            "<p>搜索会将关键词发给图库，采用前请打开原页核对授权。</p>",
          "commons",
          "搜索",
        );
      if (a === "generatePic")
        modal(
          "模型生图",
          tabs +
            (t.hasImage
              ? area(
                  "q",
                  "本次生图提示词",
                  "画一张方形旅行版画，主体是" +
                    t.city +
                    current.title +
                    "，朱红、藏青、暖白，套色印刷质感，不加文字。",
                  "required",
                ) + "<p>确认生成会调用独立图片模型，可能产生费用。</p>"
              : "<p>尚未配置独立图片模型。</p>" +
                btn("pictures", "图片设置", "settings")),
          t.hasImage ? "paint" : "",
          "确认生成一张",
        );
      return;
    }
    case "usePic": {
      const v = results[+id];
      const r = await fetch(v.url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!r.ok) throw Error("原图获取失败，请选择另一张");
      await previewPhoto(await r.blob(), v);
      return;
    }
    case "savePic":
      await mutate("saveArt", { id: artTarget, ...draftPhoto });
      draftPhoto = null;
      return;
    case "resetPic":
      await mutate("saveArt", { id: artTarget, reset: true });
      return;
    case "close":
      dialog.close();
      return;
    case "tab":
      dialog.close();
      placing = "";
      showMap = false;
      page = +id;
      render();
      window.scrollTo(0, 0);
      return;
    case "day":
      openDay(+id);
      return;
    case "demo":
      modal("打开重庆示例", hostField(), "demo", "体验示例");
      return;
    case "recoverIdentity":
      modal(
        "恢复旅行身份",
        field(
          "recovery",
          "一次性恢复码",
          "",
          "password",
          'required autocomplete="off" pattern="trip-[a-f0-9]{64}"',
        ) +
          "<p>恢复后旧设备会全部断开，已下载的离线副本和聊天连接仍然保留。重新连接后请保存新的恢复码。</p>",
        "recoverIdentity",
        "恢复并断开我的旧设备",
      );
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
        ) +
          btn(
            "recoverIdentity",
            "旧设备丢了，用恢复码找回",
            "key-round",
            "link",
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
          btn("devices", "我的设备", "monitor-smartphone", "wide") +
          btn("redeem", "连接已有身份", "key-round", "wide"),
      );
      return;
    case "switch":
      session = trips[+id];
      trips = [session, ...trips.filter((s) => s !== session)];
      page = d = 0;
      showMap = false;
      placing = "";
      dialog.close();
      await refresh(true);
      return;
    case "copy":
      $("input[name=link]").select();
      await navigator.clipboard.writeText($("input[name=link]").value);
      $("form [role=alert]").textContent = "已复制";
      return;
    case "join":
      modal(
        "加入旅行",
        field(
          "code",
          "邀请码或邀请链接",
          location.hash.slice(1).replace(/^join=/, ""),
          "text",
          "required",
        ) + field("name", "你的昵称", "", "text", "required"),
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
    case "skyDates": {
      const x = t.lodging?.find((x) => x.id === id)?.block;
      const bounds = `min="${t.start}" max="${t.end}" required`;
      const last = x
        ? new Date(Date.parse(x.until) - 86400000).toISOString().slice(0, 10)
        : day(t, d);
      modal(
        "按日期切换城市",
        field(
          "city",
          "预报城市 · 留空恢复默认",
          x?.city || forecastFor(t, day(t, d))?.city || "",
          "text",
          "maxlength=80",
        ) +
          grid(
            field("from", "从", x?.from || day(t, d), "date", bounds) +
              field("until", "至（含）", last, "date", bounds),
          ) +
          `<p>将城市名发给 Open-Meteo，覆盖所选日期的天气。跨城当天请选择主要游玩的城市，默认按住宿夜填入。跨时区请核对旅行时区。</p>`,
        "watchLeg",
        "保存并更新",
      );
      return;
    }
    case "watch":
      modal(
        "天气提醒",
        (t.weather
          ? `<h3>按日期看天气</h3>${join(t.skies || [], (x) => `<p>${esc(x.report.place)} · ${x.dates.map((s) => s.slice(5)).join("、")}${x.report.error ? " · 更新失败" + forecastRetry(x.report) : ""}</p>`)}
 ${row(
   btn("skyDates", "指定日期", "calendar-days", "soft") +
     join(
       (t.lodging || []).filter((x) => x.block),
       (x) =>
         btn(
           "skyDates",
           x.block.city + " " + x.block.from.slice(5) + " 入住",
           "bed-double",
           "link",
           x.id,
         ),
     ),
 )}
 <small>最多 8 个城市，每天只选一个。后台只更新未来 14 天内（含今天）用到的城市。修改默认城市会保留其他城市的指定日期。</small>`
          : "") +
          field(
            "city",
            "默认城市",
            t.weather?.city || t.city,
            "text",
            "required",
          ) +
          "<p>把城市名发送给 Open-Meteo。服务运行时每小时左右更新，按提醒设置中的降水阈值标记行程。主线需自行确认修改。</p>" +
          btn("remind", "设置提醒条件", "settings", "link"),
        "watch",
        "查询并持续更新",
      );
      return;
    case "linkLodging": {
      const w = t.watches.find((x) => x.id === id),
        q = w?.history?.[0];
      if (!q || quoteState(w)) throw Error("请重新核实报价");
      modal(
        "加入住宿比价",
        '<input type="hidden" name="watch" value="' +
          esc(id) +
          '"><input type="hidden" name="at" value="' +
          q.at +
          '"><input type="hidden" name="night" value="0">' +
          "<p>" +
          esc(q.name) +
          " · " +
          w.date +
          " 至 " +
          w.end +
          " · 每间合计 " +
          money(q.price * 100) +
          "</p><p>按同一单价估算多间，不保证库存。后续跟随同名监控报价，过期自动移出排名。</p>" +
          field("title", "住宿方案", q.name, "text", "required") +
          grid(
            field(
              "rooms",
              "房间数",
              Math.ceil(t.size / w.adults),
              "number",
              "required min=1 max=100",
            ),
          ) +
          stays.manual() +
          area("note", "房型、周边与通勤说明", w.match),
        "lodging",
        "加入比价",
      );
      return;
    }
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
            ) + field("rooms", "房间或套数", 1, "number", 'min="1" required'),
          ) +
          stays.manual() +
          area("note", "房型、分房、评分、周边与查询日期"),
        "lodging",
      );
      return;
    case "retrySync":
      await refresh(true);
      if (offline) throw Error("暂未连上服务器，请检查网络或部署机");
      return act("pending");
    case "recheckOffline": {
      const updated = await refresh(true);
      if (t) await act("offlineSettings");
      toast(updated ? "已核对最新行程" : "未能更新，请检查网络或部署机");
      return;
    }
    case "offlineSettings": {
      const copy = JSON.parse(ls["trip" + t.code] || "null");
      const current = copy?.me === t.me && copy.savedAt;
      const sw = navigator.serviceWorker?.controller;
      modal(
        "离线与本机偏好",
        '<div class="offlineStatus"><b>' +
          (current ? "已保存 " + days(copy) + " 天行程" : "暂未找到本机副本") +
          "</b><p>" +
          (current
            ? "保存于 " +
              new Date(copy.savedAt).toLocaleString() +
              (copy.rev !== t.rev ? " · 有新版本待保存" : "")
            : "请联网刷新后再查看。") +
          "</p><small>" +
          (sw
            ? "离线页面已接管当前标签。"
            : "离线页面尚未就绪，请用 HTTPS 打开并联网刷新。") +
          "</small></div>" +
          '<p id="offlineCheck" role="status">检查本机页面中…</p>' +
          (current ? offlineReport(copy, d) : "") +
          row(
            btn("recheckOffline", "联网核对副本", "refresh-cw", "soft") +
              btn("pocket", "看随身夹", "tickets", "link"),
          ) +
          (kit.queue(t).length ? kit.banner(t) : "") +
          "<p>行程、票务、账本和清单随刷新保存。断网时可暂存打卡、个人检查和账单，联网后逐条核对。外部地图、在线导航、照片和模型问答仍需联网。</p>" +
          choice(
            "guides",
            "额外保存本次旅行最近 60 条共享攻略",
            !!ls["saveGuides" + t.code + t.me],
          ) +
          "<p>本机副本未加密。清除浏览数据会丢失未同步内容和本机身份。</p>" +
          (ls.lastWish || ls.paceSaved
            ? btn("clearMemory", "清除此设备的跨旅行偏好", "trash-2", "link")
            : ""),
        "offlineSettings",
        "保存设置",
      );
      checkOffline(sw, dialog.querySelector("#offlineCheck"));
      return;
    }
    case "recallChoices": {
      const choices = recallChoices(t);
      modal(
        "下次还想去",
        "<p>从你自己的「想去」和手记里挑。只保存在这台设备，下次填写需求时可以再改。</p>" +
          join(
            choices,
            (x) =>
              `<label class="choice"><input type="checkbox" name="keepsake" value="${esc(x.title)}">${esc(x.title)} <small>${esc(x.reason)}</small></label>`,
          ) +
          area("wish", "已有偏好（可编辑）", ls.lastWish || ""),
        "saveChoices",
        "记在本机",
      );
      return;
    }
    case "clearMemory":
      ls.removeItem("lastWish");
      ls.removeItem("paceSaved");
      toast("已清除下次旅行使用的偏好");
      return act("offlineSettings");
    case "profile": {
      let p = t.profile || {};
      modal(
        "我的出行需求",
        select("scope", "谁可以使用这些需求", ["队长", "AI"], p.scope) +
          "<p>选择 AI 时仅用于模型处理，队长界面看不到原文。服务器管理员有数据库访问权。</p>" +
          (ls.lastWish || ls.paceSaved
            ? btn("recall", "套用本机保存的兴趣和通勤偏好", "history", "soft")
            : "") +
          btn("priorBooks", "从已连接的旅行选取偏好", "book-open", "link") +
          '<div class="priorBooks afterTrip"></div>' +
          field("from", "个人出发地、到达车站与出口", p.from) +
          grid(
            select(
              "method",
              "出行方式",
              ["自行安排", "飞机", "火车或高铁", "自驾", "市内交通"],
              p.method,
            ) +
              field(
                "zone",
                "出发地时区，如 Asia/Shanghai",
                p.zone || Intl.DateTimeFormat().resolvedOptions().timeZone,
              ),
          ) +
          field(
            "arrival",
            "预计抵达目的地（当地）",
            p.arrival,
            "datetime-local",
          ) +
          arrivalFields(t, p, { field, grid, choice, esc, btn }) +
          area("lastLeg", "从抵达点到集合处怎么走", p.lastLeg) +
          field(
            "meetTime",
            "集合或发车时间（当地）",
            t.meetChanged ? "" : p.meetTime,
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
          '<p id="departureHint" role="status"></p><p>乘飞机可预留 120–180 分钟，请按实际要求调整。出门提醒按出发地时间计算，跨时区请核对日历。可在「旅行提醒 → 手机通知」单独订阅本人出门前 30 分钟的提醒。</p>' +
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
          area("wish", "兴趣、预算、想去的地方与饮食需求", p.wish || "") +
          `<details ${describe(p.rhythm) ? "open" : ""}><summary>我的通勤与作息偏好</summary>${rhythmFields({ grid, field, select, area, btn }, p.rhythm)}<small>按上面选择的可见范围提交。小队路线计算使用队长设置的团队偏好。</small></details>` +
          choice(
            "remember",
            "在本设备记住兴趣、作息和通勤偏好，下次旅行可修改后使用",
            !!(p.wish && ls.lastWish === p.wish),
          ),
        "profile",
      );
      setupArrival(t, dialog.querySelector("form"), {
        request,
        esc,
        btn,
        grid,
      });
      kit.profilePreview();
      return;
    }
    case "recall": {
      const f = dialog.querySelector("form");
      const saved = JSON.parse(ls.paceSaved || "{}");
      if (ls.lastWish && !f.elements.wish.value.includes(ls.lastWish))
        f.elements.wish.value = [f.elements.wish.value, ls.lastWish]
          .filter(Boolean)
          .join("、");
      for (const key of [
        "rest",
        "daily",
        "roundTrip",
        "single",
        "beginAt",
        "finishAt",
        "priority",
        "changes",
        "paceNote",
      ]) {
        if (saved[key] != null && f.elements[key])
          f.elements[key].value = saved[key];
      }
      const block = f.elements.daily?.closest("details");
      if (block) block.open = true;
      f.querySelector("[role=alert]").textContent =
        "已填入上次的偏好，请核对使用范围后再保存。";
      return;
    }
    case "pace":
      for (const [k, v] of Object.entries(paceTemplates[+id].values))
        dialog.querySelector(`[name="${k}"]`).value = v;
      return;
    case "tag":
      {
        const wish = $('dialog textarea[name="wish"]');
        if (wish) wish.value += (wish.value ? "、" : "") + eventLabel;
      }
      return;
    case "ask": {
      const current = listToday().find((x) => !x.done);
      modal(
        "旅行助手",
        grid(
          `<label>参考地点<select name="stopID"><option value="">整趟旅行</option>${join(listToday(), (x) => `<option value="${esc(x.id)}" ${current === x ? "selected" : ""}>${esc(x.title)}</option>`)}</select></label>` +
            select("topic", "想了解", [
              "附近用餐",
              "避雨",
              "避开人群",
              "晚点出发",
            ]),
        ) +
          area(
            "q",
            "具体问题",
            "",
            'required placeholder="例如，顺路吃碗小面，怎么走才赶得上预约？"',
          ) +
          (t.search
            ? choice("research", "同时联网查资料，仅检索城市、参考地点和方向")
            : "") +
          "<small>将行程、集合与预约的时间和地点、个人需求及问题发给队伍配置的模型。不会自动改动行程。" +
          (t.ai ? "" : "请队长先配置模型。") +
          "</small>",
        "ask",
        "提问",
      );
      return;
    }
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
    case "roomBill": {
      const house = lodgingInputs(t).find((x) => x.id === id);
      if (!house?.block) throw Error("入住安排有变，请重新打开");
      const b = house.block,
        report = priceStay(t, house);
      if (
        period(t, house).size !==
        t.members.filter((u) => mine(house, u.id)).length
      )
        throw Error("还有床位没指名，请先补全入住名单，或从账本手动记账");
      if (t.bills.some((x) => x.stayBill === id)) throw Error("这段住宿已入账");
      await act("bill", "");
      const form = dialog.querySelector("form");
      if (!form?.elements.amount) return;
      form.insertAdjacentHTML(
        "afterbegin",
        `<input type="hidden" name="stayBill" value="${id}"><input type="hidden" name="stayKey" value="${esc(billKey(house))}"><p class="stayHint">${b.from} 至 ${b.until} · ${esc(house.title)}</p><small>${house.stale ? "报价需更新，请填写实际付款金额。" : "按估算房费预填，请改为实际付款额。"}核对付款人和分摊人，已入账的金额不会随报价变化。</small>`,
      );
      form.elements.amount.value = house.stale
        ? ""
        : (report.roomCents / 100).toFixed(2);
      form.elements.title.value = (
        "住宿 · " +
        b.from.slice(5) +
        " " +
        house.title
      ).slice(0, 120);
      form.elements.spentOn.value = b.from;
      form.elements.category.value = "住宿";
      for (const c of form.querySelectorAll("[name=who]"))
        c.checked = mine(house, c.value);
      road.estimate();
      return;
    }
    case "advance":
      modal(
        "登记我的预付款",
        `<input type="hidden" name="entry" value="${kit.uid()}">` +
          select("kind", "用途", ["押金", "预付"]) +
          field("title", "项目", "", "text", "maxlength=120 required") +
          field(
            "amount",
            "已支付 · " + esc(t.currency),
            "",
            "number",
            'min=".01" step=".01" required',
          ) +
          field("spentOn", "支付日期", tripClock(t).date, "date", "required") +
          "<p>若有实际消费，以下成员均分</p>" +
          join(
            t.members,
            (m) =>
              '<label class="choice"><input name="who" type="checkbox" checked value="' +
              m.id +
              '">' +
              esc(m.name) +
              "</label>",
          ),
        "addAdvance",
        "登记为待处理",
      );
      return;
    case "advanceDone":
    case "refund": {
      const held = a === "advanceDone";
      const row = (held ? t.advances : t.bills).find((x) => x.id === id);
      if (!row) throw Error("记录已变动");
      const limit = row.paid ? row.paid[t.me] : row.cents;
      modal(
        held ? "结清预付款" : "登记实际退款",
        "<p>" +
          esc(row.title) +
          " · " +
          money(row.cents) +
          "</p>" +
          '<input type="hidden" name="id" value="' +
          esc(id) +
          '">' +
          field(
            "refunded",
            "这次实际退回 · " + esc(t.currency),
            "",
            "number",
            'min="' +
              (held ? "0" : "0.01") +
              '" step="0.01" required max="' +
              (limit / 100).toFixed(2) +
              '"',
          ) +
          (held
            ? "<small>全退填原额，没有退款填 0。剩余金额记到原付款日，避免重复入账。</small>"
            : "<small>只记录退给你的款项，最多 " +
              money(limit) +
              "。不会在支付平台发起退款。</small>") +
          (row.owed
            ? "<p>这笔退款抵扣谁的分摊？</p><small>填减少的金额。未受影响的成员留空，合计应与退款相同。</small>" +
              Object.entries(row.owed)
                .filter(([, n]) => n > 0)
                .map(([id, n]) =>
                  field(
                    "reduce_" + esc(id),
                    name(id) + " · 当前 " + money(n),
                    "",
                    "number",
                    'min="0" step=".01" max="' + (n / 100).toFixed(2) + '"',
                  ),
                )
                .join("")
            : "<p>剩余金额均分给 " + row.who.map(name).join("、") + "</p>"),
        held ? "closeAdvance" : "refundBill",
        held ? "核对并结清" : "登记退款",
      );
      return;
    }
    case "undoLastRefund": {
      const last = t.bills.find((b) => b.id === id)?.refunds?.at(-1);
      if (last && confirm("撤销最近一次 " + money(last.amount) + " 退款记录？"))
        await mutate("undoRefund", { id, at: last.at });
      return;
    }
    case "bill":
      modal(
        "记一笔",
        road.billBar(t, d) +
          field(
            "amount",
            "金额 · " + esc(t.currency),
            "",
            "number",
            'min=".01" step=".01" required inputmode="decimal" placeholder="0.00"',
          ) +
          field(
            "title",
            "消费项目",
            "",
            "text",
            'required maxlength="120" placeholder="例如，今天的午餐"',
          ) +
          row(
            (!offline && t.ai
              ? btn("receipt", "识别付款截图", "scan-line", "link")
              : "") +
              btn("keepSlip", "暂存截图", "camera", "link") +
              btn("slipBook", "本机票夹", "", "link"),
          ) +
          '<label>付款人<select name="payer">' +
          join(
            t.members,
            (m) =>
              `<option value="${m.id}" ${m.id === t.me ? "selected" : ""}>${esc(m.name)}</option>`,
          ) +
          "</select></label>" +
          road.splitButtons(t, d) +
          row(
            join(
              t.members,
              (m) =>
                `<label class="choice"><input name="who" type="checkbox" checked value="${m.id}">${esc(m.name)}</label>`,
            ),
          ) +
          kit.billFields(t),
        "bill",
        offline ? "暂存在本机" : "确认记账",
      );
      road.estimate();
      return;
    case "roadIdeas": {
      const current = pendingIdeas(t).filter((v) => v.old.d === d);
      modal(
        "第 " + (d + 1) + " 天 · 换站建议",
        current.length ? join(current, ideaRow) : "这天没有待决定的建议。",
      );
      return;
    }
    case "chooseVenue": {
      const [i, j] = id.split("-").map(Number);
      const v = t.notes[i]?.spots[j],
        form = dialog.querySelector("form");
      if (!v || !form?.elements.why) throw Error("攻略有更新，请重开建议。");
      const fields = form.elements;
      if (
        (fields.title.value ||
          fields.note.value ||
          fields.guide.value ||
          +fields.cost.value) &&
        !confirm("用攻略替换已填的地点、说明和估价？")
      )
        return;
      fields.title.value = v.title;
      fields.title.dispatchEvent(new Event("input", { bubbles: true }));
      fields.note.value = v.note || "";
      fields.guide.value = "";
      fields.cost.value = 0;
      fields.exposure.value = "未标注";
      dialog.querySelector(".guideSwap").open = false;
      fields.title.focus();
      return;
    }
    case "idea":
      if (offline) throw Error("请联网后提交换站建议");
      if (lockedStop(t, x, true)) throw Error(lockedStop(t, x, true));
      modal(
        "提出替代方案",
        hidden(id) +
          field(
            "why",
            "为什么想换？",
            t.conditions?.find((c) => c.id === id && c.until > Date.now())
              ?.state ||
              liveTracks(t).find((w) => w.stop === id && w.result.alert)?.result
                .detail ||
              "",
            "text",
            "required",
          ) +
          savedOptions(x) +
          (t.ai && !x.done
            ? select("topic", "想找什么", [
                "附近同类",
                "室内避雨",
                "人少的小众地点",
                "就近吃饭",
                "压缩通勤",
                "无障碍路线",
              ]) +
              (t.search
                ? choice(
                    "research",
                    "同时检索附近公开资料，仅发送城市、地点与类型",
                    false,
                  )
                : "") +
              btn("alternatives", "请助手给出替代地点", "search", "soft", id)
            : "") +
          stopForm({
            ...x,
            title: "",
            note: "",
            guide: "",
            cost: 0,
            exposure: "未标注",
          }) +
          (t.amap && !lockedStop(t, x)
            ? `<section id="swapRoute"><small>保留原日期和开始时间，可先核对分店、前后两段路程和车费。会向高德发送城市、所填地名和相邻站点坐标。</small>${btn("resolveSwap", "选择分店，试算路程", "route", "soft")}<div aria-live="polite"></div></section>`
            : "") +
          choice("anon", "匿名展示"),
        "idea",
        "提交队长审核",
      );
      {
        if (dialog.querySelector("#swapRoute"))
          setupSwapRoute(dialog.querySelector("form"), x);
        const input = dialog.querySelector("[name=filterSpot]");
        if (input)
          input.oninput = () => {
            const query = input.value.trim().toLowerCase();
            let count = 0;
            for (const b of dialog.querySelectorAll("[data-a=chooseVenue]")) {
              const [i, j] = b.dataset.id.split("-").map(Number);
              const v = t.notes[i]?.spots[j];
              b.hidden = !(
                v && (v.title + " " + v.note).toLowerCase().includes(query)
              );
              if (!b.hidden) count++;
            }
            dialog.querySelector(".guideSwap [role=status]").hidden = !!count;
          };
      }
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
    case "pickSpot": {
      const [i, j] = id.split("-");
      const note = t.notes[i],
        spot = note.spots[j];
      modal(
        "从攻略加入行程",
        stopForm({
          ...spot,
          d,
          guide:
            "攻略来源 · " +
            (note.text.startsWith("大众点评")
              ? note.text.split("\n").slice(0, 2).join("\n")
              : note.text.split("\n")[0]),
          cost:
            t.currency === "CNY" && note.text.startsWith("大众点评")
              ? Number(spot.note.match(/人均\s*[¥￥](\d{1,5})/)?.[1] || 0)
              : 0,
        }),
        "edit",
      );
      return;
    }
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
    case "export": {
      const lines = [
        [
          "消费项目",
          "币种",
          "金额",
          "付款明细",
          "分摊明细",
          "日期",
          "分类",
          "原币种",
          "原金额",
        ],
        ...t.bills.map((b) => kit.csv(t, b)),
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
        select("group", "清单分类", ["出发准备", "行李", "出门前"]) +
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
          select(
            "date",
            "哪一天",
            Array.from({ length: days(t) }, (_, i) => day(t, i)),
            day(t, d),
          ) +
          '<label>关联站点（可选）<select name="photoStop"></select></label>' +
          field("title", "这一刻的故事") +
          "<p>分享压缩副本给全队，最长边 1800 像素。</p>",
        "photo",
      );
      {
        const f = dialog.querySelector("form");
        const loadStops = () => {
          f.elements.photoStop.innerHTML =
            '<option value="">只按日期整理</option>' +
            join(
              t.items
                .filter((x) => day(t, x.d) === f.elements.date.value)
                .sort((a, b) => a.time.localeCompare(b.time)),
              (x) =>
                '<option value="' +
                esc(x.id) +
                '">' +
                esc(x.time + " " + x.title) +
                "</option>",
            );
        };
        loadStops();
        f.elements.date.addEventListener("change", loadStops);
      }
      return;
    case "yes":
    case "no":
      if (
        a === "yes" &&
        !confirm(
          t.ideas.find((x) => x.id === id)?.around
            ? "确认替换这站？将保留原版，超过一小时的路程估算需重查。"
            : "确认替换这站？原版会保留，请重新核对前后交通和预约。",
        )
      )
        return;
      await mutate("decide", { id, accept: a === "yes" });
      return;
    case "adopt":
    case "restore":
      if (
        confirm(
          a === "adopt" && t.items.some((x) => x.done)
            ? "保留所有打卡点，只采用最后打卡时刻之后的候选安排？此前未打卡项将移至历史。"
            : "确认替换主线？当前版本会保存在历史中。",
        )
      )
        await mutate(a, { index: id });
      return;
    case "removeBill":
    case "delete":
      if (
        !confirm(
          a === "removeBill" && t.bills.find((b) => b.id === id)?.advance
            ? "删除后原预付款恢复为待处理。确定吗？"
            : "确认删除？",
        )
      )
        return;
      break;
  }
  await mutate(a, { id });
}
async function mutate(a, p) {
  if (busy) return;
  busy = true;
  try {
    if (a === "done") {
      const stop = t.items.find((x) => x.id === p.id);
      if (!stop) throw Error("地点已更改，请刷新");
      p.value ??= !stop.done;
      const party = t.rendezvous && stopParty(t);
      delete p.waitAck;
      if (p.value && party?.stop.id === stop.id && party.waiting) {
        if (
          !confirm(
            party.waiting +
              " 位队友请大家等一等。已经和他们确认，可以为全队打卡并前往下一站了吗？",
          )
        )
          return false;
        p.waitAck = party.ack;
      }
      if (p.wasTitle == null)
        Object.assign(p, {
          wasTitle: stop.title,
          wasTime: stop.time,
          wasDay: stop.d,
          wasDoneAt: stop.doneAt || null,
        });
    }
    const canHold = ["done", "pack", "bill"].includes(a);
    let x;
    try {
      if (offline && canHold) throw new TypeError("离线");
      x = await request(a, p);
    } catch (e) {
      if (!(e instanceof TypeError || e.name === "TimeoutError") || !canHold)
        throw e;
      kit.hold(t, a, p);
      kit.offlineView(t);
      offline = true;
      dialog.close();
      render();
      if (a === "done" && p.value) doneToast(p.id, true);
      else toast("已暂存在本机，联网后请核对同步");
      return false;
    }
    if (a === "ask") {
      modal(
        "助手回复",
        `<p class="localMemo">${esc(x.reply)}</p>` +
          (x.sources?.length
            ? "<h3>本次搜索资料</h3>" +
              join(
                x.sources,
                (s) =>
                  `<a href="${esc(s.url)}" target="_blank" rel="noreferrer">${esc(s.title || s.url)}</a>`,
              )
            : "") +
          row(
            btn("ask", "重新提问", "message-circle", "link") +
              (t.items.some((v) => v.id === p.stopID && !v.done)
                ? btn("idea", "提出替代方案", "git-branch", "soft", p.stopID)
                : ""),
          ),
      );
      return;
    }
    cache(x);
    if (a === "bill" && p.localSlip)
      await slips
        .remove(t, p.entry)
        .catch(() => toast("账单已同步，截图需在票夹中手动删除"));
    dialog.close();
    if (
      ["startPlan", "resumePlan", "sharePlan", "generate", "ballot"].includes(
        a,
      ) ||
      (a === "confirmPrice" &&
        t.planning?.waitingPrices &&
        t.planning.priceChecks?.some((x) => x.id === p.id))
    ) {
      bench.select(0);
      page = 1;
    }
    if (["batchRead", "shareGuide"].includes(a)) {
      bench.select(1);
      page = 1;
    }
    if (
      a === "lodging" ||
      a === "roomQuote" ||
      a === "stayBlock" ||
      a === "stayUnplan"
    ) {
      page = 1;
      bench.select(2);
    }
    if (a === "idea") {
      page = roadMode && page === 0 ? 0 : 2;
      showMap = false;
    }
    if (a === "adopt" || a === "restore" || a === "publishPlan") {
      page = 0;
      const local = tripClock(t);
      d = a === "publishPlan" && local.active ? local.index : 0;
      showMap = false;
    }
    if (
      a === "variant" ||
      a === "activity" ||
      a === "roll" ||
      a === "condition" ||
      a === "multiPin"
    ) {
      page = 0;
      showMap = false;
    }
    if (a === "edit") {
      d = p.d;
      page = 0;
      showMap = false;
    }
    render();
    if (a === "editTrack") {
      await act("pulse", p.id);
      return true;
    }
    if (a === "pickGroup" || a === "support") {
      if (roadMode) await act("roadPlans");
      return true;
    }
    const messages = {
      idea: "已提交建议，队长确认前保留原安排",
      condition: "已告知小队，现场报告保留 1 小时",
      decide: p.accept ? "已换站，请核对新路程" : "已保留原安排",
      sendListings: "链接已送交队长，尚未开启监控",
      startPlan: "已在后台规划，完成后会提醒你",
      stopStatus:
        p.state === "撤回" ? "已撤回个人状态" : "已告诉小队，行程进度不变",
      syncProgress: "进度已同步",
      sharePlan: "小队现在可以投票了",
      batchRead: "已开始读取，完成后会提醒你",
      publishPlan: "主线已更新，原版保存在历史中",
      ballot: p.remove ? "已撤回选择" : "已提交选择",
    };
    if (Object.hasOwn(messages, a)) {
      toast(messages[a]);
      return true;
    }
    if (a === "seen") return true;
    if (a === "done" && p.value) {
      doneToast(p.id, false);
      return true;
    }
    toast(
      a === "profile" && !t.profile?.zone && !t.meetChanged && leave(t.profile)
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
async function previewPhoto(file, { source = "", credit = "本人上传" } = {}) {
  const img = await createImageBitmap(file),
    c = document.createElement("canvas"),
    r = Math.min(1, 1200 / Math.max(img.width, img.height));
  c.width = img.width * r;
  c.height = img.height * r;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  draftPhoto = { source, credit, img: c.toDataURL("image/jpeg", 0.88) };
  modal(
    "确认地点配图",
    `<img src="${draftPhoto.img}" alt="配图预览"><p>${esc(credit)}</p>${source ? `<a href="${esc(source)}" target="_blank" rel="noreferrer">核对原始授权</a>` : ""}${btn("savePic", "分享给小队", "check", "primary")}`,
  );
}
document.onsubmit = async (e) => {
  e.preventDefault();
  if (!e.submitter) {
    e.target.querySelector('[data-a="connectDesktop"]')?.click();
    return;
  }
  const form = e.target,
    fd = new FormData(form),
    a = e.submitter.value,
    p = Object.fromEntries(fd);
  if (p.date) p.d = (Date.parse(p.date) - Date.parse(t.start)) / 86400000;
  if (a === "draftRecap") p.moments = fd.getAll("moment");
  if (a === "stayBlock") p.people = fd.getAll("people");
  if (a === "bill" || a === "addAdvance") p.who = fd.getAll("who");
  if (a === "create")
    p.style = [
      p.style,
      p.group,
      p.rooms,
      p.mealNotes,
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
    if (a === "stopMessage") {
      const stop = form.targetStop;
      await mutate(a, { ...stop, text: p.text });
      thread(stop.id);
      return;
    }
    if (a === "refundBill") {
      const bill = t.bills.find((x) => x.id === p.id);
      p.expectedCents = bill?.cents;
      if (bill?.owed)
        p.reductions = Object.fromEntries(
          Object.keys(bill.owed).map((id) => [
            id,
            fd.get("reduce_" + id) || "0",
          ]),
        );
    }
    if (a === "closeAdvance") {
      const x = t.advances.find((x) => x.id === p.id);
      const cost = x.cents - Math.round(Number(p.refunded) * 100);
      if (
        cost > 0 &&
        !confirm(
          "确认剩余 " +
            money(cost) +
            " 为实际消费，按所选 " +
            x.who.length +
            " 人均分？",
        )
      ) {
        form.querySelector("[role=alert]").textContent =
          "已取消，请核对退款金额";
        return;
      }
      p.convert = true;
    }
    if (await keepsakes.submit(a, p, fd)) return;
    if (a === "keepSlip") {
      await slips.save({ ...p, file: form.sharedReceipt || p.file });
      return;
    }
    if (a === "bill" && form.dataset.slip) p.localSlip = true;
    if (a === "sendGuides") {
      const owner = form.recipients[+p.recipient],
        links = shareLinks(p.links);
      if (!owner || !links) throw Error("请选择旅行，并粘贴可读的分享链接");
      const x = await request(a, {
        code: owner.code,
        token: owner.token,
        links,
        temporary: !!p.temporary,
      });
      if (!form.isConnected) return;
      dialog.close();
      if (session?.token === owner.token) {
        cache(x);
        page = 1;
        bench.select(1);
        showMap = false;
        render();
      }
      toast("已送到「" + x.title + "」的队长收件箱");
      return;
    }
    if (a === "saveChoices") {
      const next = [
        ...new Set(
          [...String(p.wish || "").split("、"), ...fd.getAll("keepsake")]
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ].join("、");
      if (next.length > 2500) throw Error("偏好最多 2500 字，请精简后再保存");
      if (next) ls.lastWish = next;
      else ls.removeItem("lastWish");
      dialog.close();
      toast(next ? "已记在本机，下次可在个人需求中套用" : "已清空本机兴趣记录");
      return;
    }
    if (a === "offlineSettings") {
      const k = "saveGuides" + t.code + t.me;
      if (offline && p.guides) throw Error("请联网后再下载共享攻略");
      if (p.guides) ls[k] = "yes";
      else ls.removeItem(k);
      if (!offline) cache(t);
      else {
        const k2 = "trip" + t.code;
        const saved = JSON.parse(ls[k2] || "null");
        if (saved?.me === t.me)
          ls[k2] = JSON.stringify({ ...saved, notes: [] });
        t.notes = [];
      }
      dialog.close();
      render();
      toast("已更新本机设置");
      return;
    }
    if (a === "bill") {
      kit.collectBill(t, p);
      const repeat = possibleRepeat(t, p);
      if (
        repeat &&
        !confirm(
          "账本已有相同名称、付款人和金额的记录：" +
            repeat.title +
            " " +
            money(repeat.cents) +
            "。确定还要记一笔吗？",
        )
      ) {
        form.querySelector("[role=alert]").textContent =
          "已暂停，请核对是否重复消费";
        return;
      }
    }
    if (a === "task" && ["行李", "出门前"].includes(p.group))
      p.title = p.group + " · " + p.title;
    if (a === "chatConnect") {
      await request(a, p);
      await act("personalChat", "");
      return;
    }
    if (await bench.submit(a, p)) return;
    if (await road.submit(a, p)) return;
    if (await notices.submit(a, p)) return;
    if (await kit.submit(a, p)) return;
    if (await extra.submit(a, p, form)) return;
    if (a === "upload") {
      await previewPhoto(p.file);
      return;
    }
    if (a === "paint") {
      const r = await request(a, p);
      const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
      await previewPhoto(new Blob([bytes]), {
        credit: "模型生成 · " + t.imageModel,
      });
      return;
    }
    if (a === "commons") {
      results = (await request(a, p)).results;
      modal(
        "图片搜索结果",
        `<div class="grid">${join(results, (v, i) => `<div><img src="${esc(v.url)}" alt="图库预览" referrerpolicy="no-referrer"><a href="${esc(v.source)}" target="_blank" rel="noreferrer">${esc(v.credit)}</a>${btn("usePic", "预览", "", "soft", i)}</div>`) || "<p>没有结果，试试英文地名。</p>"}</div>${btn("lookup", "重新搜索")}`,
      );
      return;
    }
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
      road.estimate();
      $("form [role=alert]").textContent =
        "请核对付款人（识别结果：" +
        (draft.payer || "未知") +
        "）、金额及参与人。";
      return;
    }
    if (["create", "join", "redeem", "recoverIdentity", "demo"].includes(a)) {
      await enter(
        a === "demo" ? "create" : a,
        a === "demo" ? { ...p, demo: true } : p,
      );
      history.replaceState(null, "", "/");
    } else {
      await mutate(a, p);
      if (a === "memory" && p.keepFavorite && p.favorite?.trim()) {
        ls.lastWish = [
          ...new Set(
            [...(ls.lastWish || "").split("、"), p.favorite.trim()].filter(
              Boolean,
            ),
          ),
        ]
          .join("、")
          .slice(-2500);
      }
      if (a === "profile") {
        if (p.remember) {
          ls.lastWish = p.wish;
          ls.paceSaved = JSON.stringify(t.profile.rhythm || {});
        } else {
          ls.removeItem("lastWish");
          ls.removeItem("paceSaved");
        }
      }
    }
  } catch (err) {
    error(err);
  } finally {
    e.submitter.disabled = false;
  }
};
function offlineReport(copy, d) {
  const index = Math.min(d, days(copy) - 1);
  const v = plan(copy, index);
  const missing = v.legs.filter((x) => !x.choice).length;
  const noSteps = v.legs.filter(
    (x) => x.choice && !x.choice.steps?.length,
  ).length;
  const tickets = (copy.reservations || []).filter(
    (r) => r.date === day(copy, index) && !r.done,
  ).length;
  const count = copy.notes?.length || 0;
  return `<div class="localCheck"><b>${day(copy, index)} · 本机行程</b>
    <p>${v.items.length} 站　${tickets} 项待办预约　${v.legs.length - missing} / ${v.legs.length} 段有路程</p>
    ${missing || noSteps ? `<p class="warn">${[missing ? missing + " 段缺少路程" : "", noSteps ? noSteps + " 段只有耗时，没有步骤" : ""].filter(Boolean).join("，")}。出发前保存好换乘或导航截图。</p>` : ""}
    <small>整趟旅行已保存 ${count} 条攻略。预约只含录入的文字，请另备乘车码和票据。</small>
  </div>`;
}
function checkOffline(sw, target) {
  if (!sw) {
    target.textContent = "暂不能确认断网后可重开网页。";
    return;
  }
  const channel = new MessageChannel();
  const finish = (n) => {
    clearTimeout(timer);
    channel.port1.close();
    target.textContent =
      n === 0
        ? "离线页面文件齐全"
        : n > 0
          ? "还缺 " + n + " 个页面文件，请联网刷新。"
          : "未能检查离线页面，请联网后重试。";
    if (n !== 0) target.className = "warn";
  };
  const timer = setTimeout(() => finish(-1), 2500);
  channel.port1.onmessage = (e) => finish(e.data?.missing ?? -1);
  try {
    sw.postMessage({ type: "checkOffline" }, [channel.port2]);
  } catch {
    finish(-1);
  }
}
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
async function init() {
  const incoming = incomingShare();
  if (location.hash.startsWith("#slip=")) return slip(location.hash.slice(6));
  if (location.hash.startsWith("#day=")) {
    const share = location.hash.slice(5);
    sharedDay($("main"), share, request, esc);
    return;
  }
  const alertTag = location.hash.match(/^#alert=([a-f0-9]{32})$/)?.[1];
  const alerted = alertTag && trips.find((s) => s.pushTag === alertTag);
  if (alertTag) history.replaceState(null, "", "/");
  if (alerted) session = alerted;
  if (session) await refresh(true);
  if (alertTag) {
    if (alerted && session === alerted && t && !offline)
      await act("inbox").catch(error);
    else
      toast(
        offline
          ? "网络恢复后，可点铃铛查看提醒。"
          : "这台设备已断开该提醒，请重新连接旅行。",
      );
  }
  try {
    locked = (
      await (
        await fetch(
          "/setup",
          typeof AbortSignal.timeout === "function"
            ? { signal: AbortSignal.timeout(4000) }
            : {},
        )
      ).json()
    ).locked;
  } catch {}
  if (!t && !$("main").classList.contains("welcome")) {
    $("main").className = "welcome";
    $("main").innerHTML =
      '<section class="cover"><div><h1>出逃计划</h1><p>把朋友和想去的地方放进同一趟旅行。</p></div></section>' +
      row(
        btn("create", "新建旅行", "plus", "primary") +
          btn("join", "加入小队", "users", "soft") +
          btn("redeem", "连接已有身份", "key-round") +
          btn("demo", "体验重庆示例", "map"),
      );
    lucide.createIcons();
    if (
      !alertTag &&
      !incoming &&
      !locked &&
      (!location.hash || location.hash === "#platforms")
    )
      await enter("create", { demo: true });
  }
  if (incoming) {
    const links = await incoming;
    if (links === "fileError")
      modal(
        "没收到图片",
        "<p>请只分享一张 24 MB 以内的 JPG、PNG 或 WebP 图片。</p>",
      );
    else if (links instanceof Blob) {
      if (t) await slips.incoming(links);
      else
        modal(
          "还未连接旅行",
          "<p>请先加入旅行，再从本机票夹选择这张图片。</p>",
        );
    } else shareForm(links);
    if (!links)
      dialog.querySelector("[role=alert]").textContent =
        "没有收到可读链接。请在原平台复制链接后粘贴。";
  }
  const platformsShortcut = () => {
    if (location.hash !== "#platforms" || !t) return;
    history.replaceState(null, "", "/");
    if (t.captain) act("accounts").catch(error);
    else toast("请先切换到队长身份");
  };
  window.addEventListener("hashchange", platformsShortcut);
  platformsShortcut();
  const joinShortcut = () => {
    if (/^#(?:join=)?[a-f0-9]{32}$/.test(location.hash))
      act("join").catch(error);
  };
  window.addEventListener("hashchange", joinShortcut);
  joinShortcut();
  matchMedia("(max-width:850px)").addEventListener("change", () => {
    if (t && !dialog.open) render();
  });
  window.addEventListener("offline", () => {
    if (t && !dialog.open && !busy) refresh();
  });
  window.addEventListener("online", () => {
    if (!dialog.open && !busy) refresh();
  });
  function updateTime() {
    if (!t || document.hidden || dialog.open || busy) return;
    const now = tripClock(t);
    if (now.date !== shownDate) {
      const old = shownDate;
      shownDate = now.date;
      if (
        page === 0 &&
        roadMode &&
        day(t, d) === old &&
        now.active &&
        !showMap
      ) {
        openDay(now.index);
        return;
      }
    }
    const target = $("#roadPanel");
    if (target && !showMap && !target.contains(document.activeElement)) {
      const opened = target.querySelector(".visitedStops")?.open;
      target.innerHTML = road.panel(t, d);
      if (opened && target.querySelector(".visitedStops"))
        target.querySelector(".visitedStops").open = true;
      hydrate();
    }
    const alert = $("#departNotice"),
      local = $("#fieldReports");
    if (alert) alert.innerHTML = kit.nextAlert(t);
    if (local) local.innerHTML = kit.reports(t, d);
    if (alert || local) lucide.createIcons();
  }
  setInterval(updateTime, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !busy && !dialog.open) {
      updateTime();
      refresh();
    }
  });
  setInterval(() => {
    if (!dialog.open && !document.hidden) refresh();
  }, 5000);
}
init().catch(error);
