import { connectionText } from "./arrival.js";
import { liveTracks } from "./pulse.js";
import { tripCalendar } from "./calendar.js";
import { pendingIdeas, lockedStop } from "./outing.js";
import {
  rainKey,
  rainTrial,
  rainText,
  venueNotes,
  venueWarnings,
} from "./review.js";
import { wander } from "./wander.js";
import { forecastFor, timely, weatherWindows } from "./weather.js";
import { stayStrip } from "./stay-ui.js";
import { activeStay } from "./stay.js";
import { day, days } from "./core.js";
import { clock, dist, names, mins, plan } from "./legs.js";
import { routeCity } from "./nights.js";
import { coords } from "./map.js";
import { bagResult } from "./bags.js";
import {
  stopParty,
  onDay,
  reportText,
  tripClock,
  dueList,
  meetFor,
  rolls,
  accessTime,
  preparation,
  delaySummary,
  commitment,
  types,
  nearby,
} from "./field.js";

const dateLabel = (date) =>
  date.slice(5).replace("-", "/") +
  " 周" +
  "日一二三四五六"[new Date(date).getUTCDay()];
const noteKey = (t, d) => "pocket-" + t.code + "-" + t.me + "-" + day(t, d);
const modeKey = (t) => "trip-mode-" + t.code + "-" + t.me;
const phone = () => matchMedia("(max-width:850px)").matches;

export function onRoad({
  get,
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
}) {
  const calendars = tripCalendar({
    get,
    modal,
    field,
    select,
    esc,
    btn,
    row,
    dialog,
  });
  const explore = wander({
    get,
    request,
    btn,
    esc,
    modal,
    row,
    field,
    area,
    join,
    dialog,
    mutate,
  });
  let geo, alternate, rainPreview;
  function prefer(t) {
    const choice = localStorage[modeKey(t)];
    return choice ? choice === "road" : phone() && tripClock(t).active;
  }
  function initialDay(t) {
    const l = tripClock(t);
    return l.active ? l.index : 0;
  }
  function heading(t, d, road) {
    const local = tripClock(t);
    return `<div class="roadModes">
     <button data-a="viewMode" data-id="road" aria-pressed="${road}">在路上</button>
     <button data-a="viewMode" data-id="plan" aria-pressed="${!road}">完整日程</button>
     <span class="fill"></span>${local.active && local.index !== d ? btn("day", "回今天", "", "link", local.index) : ""}
     ${btn("toggleMap", "地图", "map", "simple mobileMap")}${btn("pocket", "随身夹", "tickets", "simple")}
   </div>`;
  }
  const timeLine = (x) => {
    if (!x.next) return "";
    const timed = x.ride || x.fromHotel?.leave != null;
    const action = timed ? "出发" : "开始";
    if (!timed && x.leave < mins(x.next.time))
      return clock(x.leave) + " 前核对预约与集合";
    const gap = x.gap;
    if (gap == null)
      return timed ? clock(x.leave) + " 前出发" : x.next.time + " 计划开始";
    if (gap < -60) return "原定 " + x.next.time + " · 待核对进度";
    if (gap > 60) return clock(x.leave) + (timed ? " 前出发" : " 开始");
    if (gap > 0) return gap + " 分钟后" + action;
    if (gap === 0) return timed ? "现在出发" : "到计划时间了";
    return "比" + (timed ? "建议出发" : "计划") + "时间晚 " + -gap + " 分钟";
  };
  function panel(t, d) {
    const x = onDay(t, d),
      { next, route, inbound, ride, status, meet, local, today, group } = x;
    const proposals = pendingIdeas(t).filter((v) => v.old.d === d);
    const report =
      x.queueReport || x.reports.find((r) => r.id === next?.id) || x.reports[0];
    const venue = next && venueNotes(t).find((v) => v.title === next.title);
    const caution = next && venueWarnings(t, next, venue)[0];
    const date = day(t, d),
      total = route.items.length,
      done = route.items.filter((s) => s.done).length;
    const watched = (t.tracks || []).filter((w) => w.date === date);
    const signals = liveTracks(t).filter((w) => w.date === date);
    const alert =
      signals.find((x) => x.result.alert && x.stop === next?.id) ||
      signals.find((x) => x.result.alert);
    const bag = next && bagResult(t, next);
    const arrived = Object.values(status).filter(
      (v) => v.state === "已到达",
    ).length;
    const closed = !!total && !next;
    const booking =
      (today && x.open.find((r) => mins(r.time) >= local.min)) || x.open[0];
    const sky = forecastFor(t, date),
      f = sky?.forecast.find((w) => w.date === date);
    const stale = f && !timely(t, Date.now(), date);
    const wet = weatherWindows(t, d).affected.filter(
      (x) => x.exposure !== "小雨照常",
    );
    const rain =
      wet.length || (f && !stale && f.rain >= (t.monitor?.rain ?? 50));
    const soon = booking && accessTime(t, booking, t.me);
    const delay = delaySummary(t, d);
    const prep = preparation(t, d, t.me);
    const remaining = route.items.filter((o) => !o.done && o !== next);
    const shift = x.gap != null && x.gap < -5;
    const variants = (t.variants || []).filter((v) => v.d === d);
    const unchecked = t.tasks.filter(
      (o) => /^(行李|出门前) · /.test(o.title) && !o.checked?.includes(t.me),
    );
    const facts = route.items
      .map(
        (s) => `<i class="${s.done ? "gone" : s === next ? "now" : ""}"></i>`,
      )
      .join("");
    const unsent = kit
      .queue(t)
      .filter((item) => item.action === "bill" && item.p.spentOn === date);
    const party = today && next && t.members.length > 1 ? stopParty(t) : null;
    const bill = unsent.length ? unsent.length + " 笔待同步 · 已入账" : "全队";

    return `<div class="roadDate">
    ${d > 0 ? btn("day", "前一天", "chevron-left", "iconOnly", d - 1) : "<span></span>"}
    <button data-a="roadDates">${today ? "今天 · " : ""}第 ${d + 1} 天 <span>${dateLabel(date)}</span>${icon("chevron-down")}</button>
    ${d + 1 < days(t) ? btn("day", "后一天", "chevron-right", "iconOnly", d + 1) : "<span></span>"}
   </div>
   <div class="roadBody">
    <div class="roadMeta"><span>${done} / ${total} 站</span><span class="routeMarks" aria-hidden="true">${facts}</span>${today ? `<time>当地 ${local.time}</time>` : ""}</div>
    ${group ? `<button class="fieldAlert" data-a="gather">${icon("users")}${esc(group.choices[group.picks[t.me]] || "分组活动")} · ${group.until} 在${esc(group.meet)}汇合</button>` : ""}
    ${
      next
        ? `<div class="roadFocus">
      <button data-a="stop" data-id="${next.id}" class="roadStop">
       ${art(next)}
       <span><small class="${shift ? "warn" : ""}">${esc(timeLine(x))}</small><strong>${esc(next.title)}</strong><span>${ride ? "计划 " + next.time + " 到达 · " : ""}${esc(bag?.title || next.note || "查看地点详情")}</span></span>
      </button>
      ${inbound ? `<button class="roadLeg" data-a="${ride?.steps?.length ? "followSteps" : "leg"}" data-id="${inbound.a.id}">${icon(ride?.mode === "walk" ? "footprints" : ride?.mode === "taxi" ? "car" : "tram-front")}<span>${ride ? `${names[ride.mode]} ${ride.minutes} 分钟${ride.total == null ? "" : ride.total ? " · 全队约 " + esc(ride.currency) + " " + ride.total : " · 免费"}` : "路程待查"}<small>从${esc(inbound.a.title)}出发${ride?.steps?.[0] ? " · " + esc(ride.steps[0]) : ""}</small></span>${icon("chevron-right")}</button>` : ""}
      <div class="fieldActions">${btn("map", "去这里", "navigation", "primary", next.id)}${btn("teamDone", get().offline ? "暂存打卡" : "全队打卡", "check", "soft", next.id)}${btn("changePlan", "改安排", "", "simple", next.id)}</div>
    </div>`
        : `<div class="roadFinish"><strong>${closed ? "今天走完了" : "今天还没排地点"}</strong>${closed ? row(btn("photo", "留张照片", "camera", "soft") + btn("tab", "核对账本", "wallet", "link", 3)) : row(btn("tab", "去路线工坊", "layers", "soft", 1) + cap(btn("edit", "添加安排", "plus", "link")))}</div>`
    }
    ${party ? `<button class="partyStrip ${party.waiting ? "waiting" : ""}" data-a="stopParty" data-id="${next.id}">${icon("users")}<span>${party.meeting ? "首站集合 · " : ""}${party.arrived} / ${t.members.length} 到站${party.waiting ? " · " + party.waiting + " 人要等" : ""}</span><strong>${get().offline ? "上次状态" : party.people[t.me]?.state || "报个到"}</strong>${icon("chevron-right")}</button>` : ""}
    ${stayStrip(t, d, btn)}
    ${next ? `<div class="roadTools">${btn("scheduleTry", shift ? "晚出发会影响哪几站" : "现在出发，来得及吗", "clock", "link")}${x.fromHotel?.steps?.length ? btn("followSteps", "从住处出发", "route", "link") : ""}${shift && !get().offline ? btn("catchUp", "补登进度", "list-checks", "link") : ""}</div>` : ""}
    ${alert ? btn("pulse", alert.title + " · " + alert.result.detail, "radio", "fieldAlert", alert.id) : ""}
    ${wet?.length ? btn("roadWeather", wet[0].time + " " + wet[0].title + " · 时段降水概率最高 " + wet[0].peak + "%", "cloud-rain", "fieldAlert") : ""}
    ${report ? btn(report.wait && report.id === next?.id ? "scheduleTry" : "changePlan", report.title + " · " + reportText(report) + (report.wait && report.id === next?.id ? "，试算延误" : ""), "bell", "fieldAlert", report.id) : ""}
    ${caution ? btn("stop", caution, "clock", "fieldAlert", next.id) : ""}
    ${proposals.length ? line("roadIdeas", "git-branch", "换站建议 · " + proposals.length, proposals[0].old.title + " → " + proposals[0].alt.title, t.captain ? "待决定" : "查看") : ""}
    ${delay.count ? btn("gather", delay.summary, "users", "fieldAlert", d) : ""}
    ${join(prep, ({ r, v }) => btn("booking", "明天的" + r.kind + " · 今晚 " + clock(v.leave ?? v.due).slice(-5) + (v.leave != null ? " 前出发" : " 前到场"), "moon", "fieldAlert", r.id))}
    ${booking ? `<button class="fieldAlert ${soon.risk || (today && local.min >= (soon.leave ?? soon.due)) ? "urgent" : ""}" data-a="booking" data-id="${booking.id}">${icon("clock")}<span>${esc(booking.title)} · ${today && local.min > mins(booking.time) ? "已过预约时间" : (soon.hint && !soon.arrived ? soon.hint + "，" : "") + soon.by + " 前到场"}${soon.risk ? "，" + esc(soon.risk) : ""}</span>${icon("chevron-right")}</button>` : ""}
    <div class="roadList">${party?.meeting ? "" : line("gather", "users", meet.confirmed ? "小队集合" : "集合与报到", meet.place ? meet.time + " " + meet.place : "还未设置", arrived + "/" + t.members.length + " 到达")}
    ${t.amap && !get().offline ? line("poiSearch", "search", "查找附近", "餐厅、咖啡、行李寄存", "高德", next?.id || "") : ""}
    ${!d && t.profile?.arrivalTrack ? btn("profile", connectionText(t, t.profile), "plane", "fieldAlert") : ""}
    ${watched.length ? line("pulse", "radio", "出行动态", signals.length + " 项有效 · " + watched.length + " 项关注", "查看") : ""}
    ${line("near", "locate-fixed", "我离哪站最近", "只在手机上按直线距离排序", "定位一次")}
    ${line("fieldCost", "wallet", "当天开销", bill + " · " + money(x.spent), "记一笔")}
    ${unchecked.length && !done ? line("tab", "list-checks", "出门检查", unchecked[0].title.split(" · ").pop(), unchecked.length + " 项待核对", "4") : ""}
    ${f ? line("roadWeather", "cloud-sun", sky.city, (stale ? "旧预报 · " : "") + "降水 " + (f.rain ?? "—") + "% · 最高 " + (f.high ?? "—") + "°C", rain ? "看备选" : "天气") : ""}</div>
    ${remaining.length ? `<div class="line"><h3>接下来</h3>${btn("journey", "当天交通", "route", "link")}</div>${join(remaining, (s) => `<button class="upcoming" data-a="stop" data-id="${s.id}"><time>${s.time}</time>${art(s)}<b>${esc(s.title)}</b>${icon("chevron-right")}</button>`)}` : ""}
    ${
      done
        ? `<details class="visitedStops"><summary>已打卡 · ${done} 站</summary>${join(
            route.items.filter((s) => s.done),
            (s) => btn("stop", s.time + "　" + s.title, "check", "wide", s.id),
          )}</details>`
        : ""
    }
    ${row(btn("roadPlans", "备选 " + variants.length + " · 分组", "git-branch", "link") + btn("shareUpdate", "小队简报", "messages-square", "link") + btn("shareDay", "分享当天", "send", "link") + btn("refreshTrip", "刷新", "refresh-cw", "link"))}
    <small>按 ${esc(local.zone)} 显示目的地时间${t.captain ? "，可在提醒设置中修改" : ""}。路线时间为估算。${get().offline ? "正使用离线副本。" : ""}</small>
   </div>`;
  }
  function line(action, n, title, detail, extra, id = "") {
    return `<button class="roadLine" data-a="${action}" data-id="${esc(id)}">${icon(n)}<span><b>${esc(title)}</b><small>${esc(detail)}</small></span><span>${esc(extra)}</span>${icon("chevron-right")}</button>`;
  }
  function gather(t, d) {
    const m = meetFor(t, d),
      status = rolls(t, d);
    const active = onDay(t, d).group;
    const delay = delaySummary(t, d);
    const clash =
      delay.latest &&
      dueList(t, d)
        .filter((r) => !r.done)
        .find((r) => {
          const v = accessTime(t, r, t.me);
          return !v.arrived && (v.leave ?? v.due) < mins(delay.latest);
        });
    const head = active
      ? `<div class="fieldAlert">分组将在 ${active.until} 回到${esc(active.meet)}。${btn("roadPlans", "查看分组", "", "link")}</div>`
      : "";
    modal(
      "第 " + (d + 1) + " 天集合",
      head +
        `<h3>${esc([m.time, m.place || "地点待定"].filter(Boolean).join(" "))}</h3>
     <p>${m.confirmed ? esc(m.detail) : "暂按当天首站显示，等队长确认。"}</p>` +
        row(
          (m.place ? btn("meetMap", "导航", "navigation", "soft") : "") +
            cap(btn("setMeet", "设置集合", "pencil", "link")) +
            btn("shareDay", "分享当天", "send", "link"),
        ) +
        (!d && t.arrivalPlan
          ? `<div class="fieldAlert">${esc(t.arrivalPlan.until <= Date.now() ? "航班动态已过期，请联网核对到场时间。" : t.arrivalPlan.summary)}</div>`
          : "") +
        `<h3>我的进度</h3><small>报到后全队可见，手机位置不会随报到共享。</small>` +
        row(
          ["已出发", "已到达", "可能迟到"]
            .map((v, i) =>
              btn(
                "quickRoll",
                v,
                "",
                status[t.me]?.state === v ? "primary" : "soft",
                i,
              ),
            )
            .join("") +
            btn("rollForm", "补充备注", "", "link") +
            btn("personalChat", "关联私聊", "messages-square", "link"),
        ) +
        (delay.count
          ? `<div class="delayNotice"><b>${esc(delay.summary)}</b>
           <p>${clash ? "等齐再走可能赶不上" + esc(clash.title) + "，请核对。" : delay.extra ? "比集合时间晚 " + delay.extra + " 分钟。可以先看后续时间怎么排。" : "请先和队友确认是否要等齐。"}</p>
           ${row((clash ? btn("booking", "核对预约", "ticket", "link", clash.id) : "") + (delay.extra ? btn("waitTeam", "按到齐时间试排", "clock", "soft") : "") + btn("shareUpdate", "分享简报", "send", "link"))}</div>`
          : "") +
        `<h3>小队报到</h3>${join(t.members, (v) => `<div class="rollEntry"><span>${esc(v.name)}${v.id === t.me ? "（我）" : ""}</span><b>${status[v.id]?.state || "未报到"}</b>${status[v.id] ? `<small>${tripClock(t, status[v.id].at).time}　${status[v.id].eta ? "预计 " + status[v.id].eta + " 到　" : ""}${esc(status[v.id].detail)}</small>` : ""}</div>`)}` +
        (d === 0 ? kit.departure(t) : "") +
        btn("roadPlans", "分组与汇合", "users", "link"),
    );
  }
  function pocket(t, d) {
    const list = dueList(t, d);
    const note = localStorage[noteKey(t, d)] || "";
    modal(
      "随身夹",
      `<div class="line">${d ? btn("pocketDay", "前一天", "chevron-left", "iconOnly", d - 1) : "<span></span>"}<b>第 ${d + 1} 天 · ${dateLabel(day(t, d))}</b>${d + 1 < days(t) ? btn("pocketDay", "后一天", "chevron-right", "iconOnly", d + 1) : "<span></span>"}</div>
     <h3>全队的票务和预约</h3>` +
        (join(list, (r) =>
          line(
            "booking",
            "ticket",
            r.time + "　" + r.title,
            r.place,
            r.done
              ? "已办"
              : accessTime(t, r, t.me).hint || commitment(t, r).by + " 前到",
            r.id,
          ),
        ) || "<p>当天还没有车票、住宿或其他预约。</p>") +
        join(preparation(t, d, t.me), ({ r, v }) =>
          line(
            "booking",
            "moon",
            "明日" + r.kind,
            "今晚需要提前准备",
            v.hint || v.by + " 前到",
            r.id,
          ),
        ) +
        row(
          cap(btn("addBooking", "添加预约", "plus", "soft")) +
            btn("tripCalendar", "日历提醒", "calendar-days", "link", d) +
            btn("slipBook", "本机票夹", "scan-line", "link"),
        ) +
        `<h3>本机便签</h3><p class="localMemo">${esc(note || "可以记下寄存柜位置、楼层或酒店入口。")}</p>` +
        row(
          btn("memo", "编辑便签", "pencil", "link") +
            (note ? btn("clearMemo", "清除", "", "link") : ""),
        ) +
        "<small>仅保存在当前浏览器，离线可看。未加密，请勿填写取件码、证件号或支付信息。</small>" +
        row(
          btn("tab", "出门清单", "list-checks", "link", 4) +
            btn("offlineSettings", "离线设置", "download", "link"),
        ),
    );
  }
  function editBooking(t, d, r = {}) {
    const items = t.items.filter((s) => s.d === d);
    modal(
      r.id ? "修改预约" : "添加预约",
      `<input type="hidden" name="id" value="${esc(r.id)}"><p>第 ${d + 1} 天 · ${day(t, d)} · 全队可见</p>` +
        grid(
          select("kind", "类型", types, r.kind || "门票") +
            field("time", "当地时间", r.time || "", "time", "required"),
        ) +
        field(
          "title",
          "名称",
          r.title,
          "text",
          'required maxlength="90" placeholder="例如，参观预约"',
        ) +
        field(
          "place",
          "集合处或入口",
          r.place,
          "text",
          'required maxlength="120"',
        ) +
        `<label>关联当天地点<select name="stop"><option value="">不关联</option>${join(items, (x) => `<option value="${esc(x.id)}" ${x.id === r.stop ? "selected" : ""}>${x.time}　${esc(x.title)}</option>`)}</select></label>` +
        field(
          "buffer",
          "需要提前几分钟到场",
          r.buffer ?? 20,
          "number",
          'required min="0" max="360"',
        ) +
        row(
          btn("setLead", "提前 2 小时", "", "soft", 120) +
            btn("setLead", "提前 3 小时", "", "soft", 180),
        ) +
        field(
          "approach",
          "前往路程与机动时间（分钟，可选）",
          r.approach || "",
          "number",
          "min=0 max=720",
        ) +
        `<small>留空则按关联地点的上一段交通或从住处出发估算。填入后优先用手填时长。</small>
        <label class="choice"><input type="checkbox" name="previousDay" ${r.time && mins(r.time) < r.buffer + (r.approach || 0) ? "checked" : ""}>允许出发或到场提醒提前到前一天</label>` +
        area(
          "detail",
          "注意事项",
          r.detail,
          'maxlength="300" placeholder="检票口、换票要求等，请勿填写证件号或订单密码"',
        ) +
        "<small>提前量按实际车票和预约要求填写。算得出路程时从建议出发前半小时提醒，否则从到场前半小时提醒。修改后需重新确认完成状态。</small>",
      "reservation",
      "保存到随身夹",
    );
  }
  function mapLinks(t, title, loc, mode, stopId) {
    const city = routeCity(t, t.items.find((x) => x.id === stopId)?.d);
    const label = [city, title].filter(Boolean).join(" ");
    const google = new URLSearchParams({
      api: "1",
      destination: loc ? loc.join(",") : label,
    });
    if (mode)
      google.set(
        "travelmode",
        { walk: "walking", transit: "transit", taxi: "driving" }[mode],
      );
    const amap = loc
      ? "https://uri.amap.com/marker?" +
        new URLSearchParams({
          position: [...loc].reverse().join(",") + "," + title,
          coordinate: "wgs84",
        })
      : "https://uri.amap.com/search?keyword=" + encodeURIComponent(label);
    modal(
      "去这里",
      `<h3>${esc(title)}</h3><p>${loc ? "目的地取自行程标点，请核对入口和分店。" : "还没有精确标点。请核对搜索结果中的城市、分店和入口。"}</p>
    <div class="row"><a class="primary" href="${esc(amap)}" target="_blank" rel="noreferrer">高德地图</a><a class="soft" href="https://www.google.com/maps/dir/?${esc(google)}" target="_blank" rel="noreferrer">Google 路线</a></div>
    ${
      loc &&
      stopId &&
      !get().offline &&
      (t.amap || t.osrm || t.googleRoutes) &&
      isSecureContext &&
      navigator.geolocation
        ? `<div class="hereSearch"><h3>从我的位置出发</h3>
      ${grid(field("city", "当前城市", city, "text", "maxlength=80") + field("people", "同行人数", t.size, "number", "required min=1 max=" + t.size))}
      <small>查询时会把一次定位和目的地交给旅行服务器及所选路线服务，可能消耗配额。旅行服务不保存本次定位，不通知队友。</small>
      ${t.amap || t.osrm ? btn("fromHere", (t.amap ? "高德" : "OSRM") + " · 定位算路", "locate-fixed", "soft", stopId) : ""}
      ${t.googleRoutes ? btn("googleHere", "Google Maps · 定位查公交", "tram-front", "link", stopId) : ""}
      <div id="hereResult" aria-live="polite"></div></div>`
        : ""
    }
    <label>地点<input id="destination" readonly value="${esc(label)}"></label>` +
        row(
          btn("copyPlace", "复制地点", "copy", "link") +
            (stopId
              ? btn("driverCard", "给司机看", "car", "link", stopId)
              : ""),
        ) +
        `<small>打开后在地图应用里选择出发点。地图应用会收到目标地点，可能需要联网。</small>`,
    );
  }

  function proposeDay(t, d, wet = false) {
    const { route, open, meet, reports, local, today } = onDay(t, d);
    const rain = forecastFor(t, day(t, d))?.forecast?.find(
      (f) => f.date === day(t, d),
    )?.rain;
    const active = reports.map((x) => x.title + " · " + reportText(x));
    const rainPlan = weatherWindows(t, d);
    const change = new Set(
      rainPlan.affected
        .filter((x) => x.exposure !== "小雨照常")
        .map((x) => x.id),
    );
    if (wet && !change.size)
      throw Error("没有需要换的时段，或预报已失效，请手动选择");
    const forecast =
      rain != null && timely(t, Date.now(), day(t, d))
        ? "当天降水概率 " + rain + "%"
        : "";
    const suggestion = wet
      ? "下雨"
      : active.some((x) => /排队|拥挤|人多/.test(x))
        ? "人多"
        : forecast && rain >= (t.monitor?.rain ?? 50)
          ? "下雨"
          : "少走路";
    modal(
      "重排剩下的行程",
      `<p>${day(t, d)}${today ? " · 当地 " + local.time : ""}　${forecast}</p>
    ${join(active, (x) => `<p>${esc(x)}</p>`)}` +
        select(
          "topic",
          "怎么调整",
          ["下雨", "人多", "晚出发", "少走路", "就近吃饭", "其他"],
          suggestion,
        ) +
        area(
          "q",
          "其他想法",
          wet
            ? "优先保留原地，尝试换到降水概率较低的时段。无法错开时给出就近室内备选，避开预约冲突。"
            : "",
          "maxlength=600",
        ) +
        `<h3>保留哪些安排</h3><small>已打卡的地点、已确认的集合首站和已关联预约的地点会保留。</small>${join(
          route.items.filter((x) => !x.done),
          (x) => {
            const fixed =
              open.some((r) => r.stop === x.id) ||
              (meet.confirmed && meet.stop === x);
            return `<label class="choice"><input type="checkbox" name="keep" value="${esc(x.id)}" ${fixed ? "checked disabled" : wet && !change.has(x.id) ? "checked" : ""}>${x.time}　${esc(x.title)}${fixed ? " · 固定" : ""}</label>`;
          },
        )}${t.search ? '<label class="choice"><input name="research" type="checkbox">按城市、日期和调整方向联网检索一次</label>' : ""}
    <p>将团队行程与补充说明交给模型，生成后由你挑选，再交小队讨论。</p>`,
      "requestReroute",
      "看看备选",
    );
  }
  async function suggestDay(t, d, p) {
    const form = dialog.querySelector("form");
    const keep = new FormData(form).getAll("keep");
    const r = await request("reroute", { ...p, d, keep });
    if (!form.isConnected || !dialog.open || get().t !== t) return;
    alternate = { code: t.code, d, options: r.options };
    modal(
      "临时路线对照",
      `<p>主线没有改动。请先确认哪些地点被替换，尤其留意交通和预约。</p>${join(
        r.options,
        (
          x,
          i,
        ) => `<section class="entry"><h3>${esc(x.title)}</h3><p>${esc(x.reason)}</p>
    ${x.removed.length ? `<p>不再安排 · ${esc(x.removed.join("、"))}</p>` : ""}
    ${join(x.stops, (s) => `<p><b>${s.time}　${esc(s.title)}</b><br>${esc(s.note)}</p>`)}
    <small>已知路程 ${x.minutes} 分钟 · ${x.missing} 段待查</small>
    ${join(x.warnings, (w) => `<p class="warn">${esc(w)}</p>`)}
    ${btn("saveDayOption", "提交为当天备选", "git-branch", "soft", i)}</section>`,
      )}
    ${join(r.sources, (s) => `<a href="${esc(s.url)}" target="_blank" rel="noreferrer">${esc(s.title || "查看资料")}</a>`)}
    ${btn("aiDay", "调整要求", "edit", "link")}`,
    );
  }
  function options(t, d, id) {
    const { next, route } = onDay(t, d);
    const current = route.items.find((x) => x.id === id) || next;
    const restriction = current && lockedStop(t, current, true);
    modal(
      "临时改安排",
      (current
        ? `<h3>${esc(current.title)}</h3>` +
          (t.amap && !get().offline && !current.done
            ? btn(
                "poiSearch",
                "找附近替代，比较前后路程",
                "search",
                "wide",
                current.id,
              )
            : "") +
          (get().offline
            ? "<small>联网后可报告现场或提议换站。</small>"
            : row(
                btn("condition", "报告现场", "bell", "soft", current.id) +
                  (restriction
                    ? ""
                    : btn(
                        "idea",
                        "建议换一站",
                        "git-branch",
                        "soft",
                        current.id,
                      )),
              ) +
              (restriction ? "<small>" + esc(restriction) + "</small>" : ""))
        : "") +
        kit.reports(t, d) +
        (next && t.ai
          ? btn("aiDay", "让 AI 重排剩下的行程", "route", "wide")
          : "") +
        (next ? btn("shift", "晚点出发，重排剩余时间", "clock", "wide") : "") +
        btn("roadPlans", "看当天备选和分组", "layers", "wide") +
        btn("mix", "自己拼一条路线", "plus", "wide") +
        btn("journey", "检查交通和绕路", "route", "wide") +
        "<small>主线保留到队长确认。已打卡的地点会保留，票务和预约仍需单独核对。</small>",
    );
  }
  function nearbyModal(t, d) {
    const pinned = t.items.filter((x) => x.d === d && coords(x, t));
    modal(
      "我附近的行程",
      `<p>只在这台设备上计算直线距离。定位一次后不会持续跟踪，也不会把坐标交给队友或旅行服务器。</p>` +
        (!pinned.length
          ? "<p>当天还没有已标点的地点。</p>" +
            cap(btn("pinpoint", "批量定位", "map-pin", "soft"))
          : !isSecureContext || !navigator.geolocation
            ? "<p>当前浏览器无法定位，请通过 HTTPS 打开，或直接从当天行程选地点。</p>"
            : btn("locateOnce", "允许定位一次", "locate-fixed", "primary")) +
        `<div id="nearResult"></div>` +
        "<small>直线距离不反映山路、过江或商场出入口。出发前请核对实际路线。</small>",
    );
  }
  async function locate(t, d) {
    const root = dialog.querySelector("#nearResult");
    if (!root || geo === root) return;
    geo = root;
    root.textContent = "正在定位…";
    try {
      const { coords: p } = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          maximumAge: 0,
          timeout: 12000,
          enableHighAccuracy: true,
        }),
      );
      if (
        !root.isConnected ||
        !dialog.open ||
        get().t.code !== t.code ||
        get().d !== d
      )
        return;
      const list = nearby(t, d, [p.latitude, p.longitude]);
      root.innerHTML =
        `<p>定位精度约 ${dist(p.accuracy)}，按直线距离排列。</p>` +
        join(list, ({ x, meters }) =>
          line(
            "map",
            "map-pin",
            x.title,
            x.time + (x.done ? " · 已打卡" : ""),
            dist(meters),
            x.id,
          ),
        );
      lucide.createIcons();
    } catch (e) {
      root.textContent =
        e.code === 1
          ? "定位未获授权。可在浏览器里修改权限，或直接查看日程。"
          : "暂时无法确定位置，请移到开阔处再试。";
    } finally {
      if (geo === root) geo = null;
    }
  }
  function booking(t, id) {
    const r = t.reservations?.find((x) => x.id === id);
    if (!r) throw Error("预约有变化，请刷新后查看");
    const v = accessTime(t, r, t.me);
    modal(
      r.kind + " · " + r.date,
      `<h3>${r.time}　${esc(r.title)}</h3><p>${esc(r.place)} · ${r.done ? "已完成" : v.by + " 前到场"}</p>${v.risk ? `<p class="warn">${esc(v.risk)}</p>` : ""}${!r.done && !v.arrived ? (v.hint ? `<div class="delayNotice"><b>${v.hint}</b><p>${esc(v.from)} · 路程 ${v.travel} 分钟${v.extra ? "，另留 " + v.extra + " 分钟" : ""} · 提前 ${r.buffer} 分钟到场</p></div>` : "<p>还没有抵达路程，请另留出门时间。</p>") : ""}<p class="localMemo">${esc(r.detail)}</p>` +
        row(
          btn("bookingMap", "查地点", "navigation", "soft", id) +
            btn("pocketDay", "查看当天随身夹", "", "link", r.d),
        ) +
        cap(
          row(
            btn(
              "finishBooking",
              r.done ? "撤销完成" : "确认完成",
              "check",
              "primary",
              id,
            ) +
              btn("addBooking", "修改", "pencil", "link", id) +
              btn("deleteBooking", "移除", "", "link", id),
          ),
        ),
    );
  }
  let partyView;
  function showParty(t, id) {
    const current = stopParty(t);
    if (!current || (id && current.stop.id !== id))
      throw Error("下一站已更新，请刷新后重新打开");
    const { stop, people, number } = current;
    const mine = people[t.me];
    partyView = {
      code: t.code,
      me: t.me,
      stopKey: current.key,
      previous: mine?.at || 0,
    };
    modal(
      "第 " + number + " 站 · " + esc(stop.title),
      `<p>报到只更新自己。全队准备离开时，再点「全队打卡」。</p>
${current.meeting ? row(btn("gather", "集合详情与预计到达时间", "users", "link", stop.d)) : ""}
    ${get().offline ? '<p class="warn">离线副本，暂时无法通知队友。</p>' : '<div class="partyChoices">' + ["在路上", "已到站", "等我"].map((state, i) => btn("tellParty", ["我在路上", "我到了", "等等我"][i], "", mine?.state === state ? "primary" : "simple", i)).join("") + "</div>"}
    ${join(
      [...t.members].sort(
        (a, b) =>
          Number(people[b.id]?.state === "等我") -
          Number(people[a.id]?.state === "等我"),
      ),
      (m) => {
        const s = people[m.id];
        const ago = s && Math.max(0, Math.floor((Date.now() - s.at) / 60000));
        return (
          '<div class="partyPerson"><b>' +
          esc(m.name) +
          (m.id === t.me ? "（我）" : "") +
          "</b><small>" +
          (s ? (ago ? ago + " 分钟前" : "刚刚") : "") +
          '</small><span class="' +
          (s?.state === "等我" ? "warn" : "") +
          '">' +
          (s?.state || "未报到") +
          "</span></div>"
        );
      },
    )}
    <small>全队可见，不共享定位。到站状态保留至下一站，最长两小时。${current.meeting ? "此处也会更新集合报到，撤回时一并清除当日集合记录。" : ""}</small>
    ${row(btn("refreshParty", "刷新状态", "refresh-cw", "link", stop.id) + (mine && !get().offline ? btn("tellParty", "撤回我的状态", "", "link", 3) : ""))}`,
    );
  }
  async function run(a, id) {
    const { t, d, offline } = get();
    if (!t) return false;
    if (calendars.run(a, id)) return true;
    if (await explore.run(a, id)) return true;
    switch (a) {
      case "aiDay":
        proposeDay(t, d);
        break;
      case "saveDayOption": {
        if (alternate?.code !== t.code || alternate.d !== d)
          throw Error("行程已变，请重新选择");
        const { stops, title } = alternate.options[+id];
        await mutate("variant", { d, stops, title });
        break;
      }
      case "roadDates":
        modal(
          "选择日期",
          join(Array.from({ length: days(t) }), (_, i) => {
            const stops = t.items.filter((x) => x.d === i);
            return btn(
              "day",
              dateLabel(day(t, i)) +
                "　 第 " +
                (i + 1) +
                " 天 · " +
                stops.filter((s) => s.done).length +
                "/" +
                stops.length +
                " 站",
              d === i ? "check" : "",
              "wide",
              i,
            );
          }),
        );
        break;
      case "viewMode":
        localStorage[modeKey(t)] = id;
        openDay(d, id === "road");
        break;
      case "catchUp": {
        const list = plan(t, d).items.filter((x) => !x.done);
        modal(
          "补登进度",
          "<p>只勾选全队已经走完的地点。未勾选的地点继续保留。</p>" +
            join(
              list,
              (x) =>
                '<label class="choice"><input type="checkbox" name="passed" value="' +
                esc(x.id) +
                '">' +
                esc(x.time + "　" + x.title) +
                "</label>",
            ),
          "catchUp",
          "更新全队打卡",
        );
        break;
      }
      case "stopParty":
        showParty(t, id);
        break;
      case "refreshParty": {
        if (!(await refresh(true))) throw Error("刷新失败，请检查网络");
        showParty(get().t, id);
        break;
      }
      case "tellParty": {
        if (offline || partyView?.code !== t.code || partyView.me !== t.me)
          throw Error("请联网后重新打开到站状态");
        const state = ["在路上", "已到站", "等我", "撤回"][+id];
        await mutate("stopStatus", {
          state,
          stopKey: partyView.stopKey,
          previous: partyView.previous,
        });
        break;
      }
      case "teamDone": {
        const x = t.items.find((x) => x.id === id);
        if (!x || x.done) return true;
        await mutate("done", { id, value: true });
        break;
      }
      case "undoStop": {
        const x = t.items.find((x) => x.id === id);
        if (x?.done) await mutate("done", { id, value: false });
        break;
      }
      case "refreshTrip":
        if (await refresh(true)) toast("已更新行程");
        else if (get().offline) toast("网络不可用，正在查看离线副本");
        break;
      case "changePlan":
        options(t, d, id);
        break;
      case "roadPlans":
        modal(
          "第 " + (d + 1) + " 天 · 备选与分组",
          kit
            .schedule(t, d)
            .replace(
              '<details class="tripDrawer"',
              '<details open class="tripDrawer"',
            ),
        );
        break;
      case "forecastDay":
        if (+id !== d || get().page !== 0) openDay(+id, true);
        await act("roadWeather");
        break;
      case "weatherPlan":
        if (t.ai) proposeDay(t, d, true);
        else await act("roadPlans");
        break;
      case "saveRainTrial": {
        if (
          offline ||
          !rainPreview ||
          rainPreview.code !== t.code ||
          rainPreview.d !== d ||
          rainPreview.rev !== t.rev
        )
          throw Error("请联网重新查看天气和备选。");
        await mutate("variant", { d, rainCheck: rainPreview.check });
        rainPreview = null;
        break;
      }
      case "roadWeather": {
        const trial = rainTrial(t, t.items, d);
        rainPreview = trial
          ? { code: t.code, rev: t.rev, d, check: rainKey(trial) }
          : null;
        modal(
          "天气与备选",
          get().forecast(day(t, d)) +
            (trial
              ? '<div class="delayNotice"><b>保留原地点，换个时段</b><p>' +
                esc(rainText(trial)) +
                "</p><small>按已保存的交通时间试排。提交后由队长决定，预报或路线变化后需重新试排。</small>" +
                (offline
                  ? ""
                  : btn(
                      "saveRainTrial",
                      "提交为当天备选",
                      "git-branch",
                      "soft",
                    )) +
                "</div>"
              : "") +
            (t.ai && onDay(t, d).next
              ? btn("aiDay", "准备一条备选", "route", "primary")
              : "") +
            btn("changePlan", "看看其他安排", "git-branch", "soft"),
        );
        break;
      }
      case "personalChat":
      case "chatDisconnect": {
        if (offline) throw Error("请联网后再管理私聊");
        const box = await request(a === "personalChat" ? "myChats" : a, { id });
        if (get().t?.me !== t.me) return true;
        modal(
          "关联私聊",
          `<p>只有你能通过已关联的 QQ 或微信私聊为自己报到、查分组住宿和行李。报到状态对小队可见。</p>
        ${join(box.links, (x) => `<div class="line"><b>${esc(x.kind)}</b>${btn("chatDisconnect", "断开关联", "", "link", x.id)}</div>`)}
        ${box.links.length ? "<p>/trip 出发　 /trip 迟到 11:40　 /trip 到了<br>/trip 我的报到　 /trip 我的行李　 /trip 我的住宿 2<br>/trip 今日站点　 /trip 换站<br>/trip 报告现场 2 排队 35<br>/trip 匿名换站 2 交通茶馆 避雨<br>请核对机器人回复的站名再确认。</p>" : ""}
        ${box.enabled ? "<p>先请队长在「聊天连接」绑定你的私聊。再向机器人发 /trip 认领，将回复中的私聊码填在这里。只输入自己收到的码。</p>" + field("pin", "私聊码 · 5 分钟有效", "", "text", "required maxlength=12 autocomplete=off") : "请部署者先启用聊天网关。"}`,
          box.enabled ? "chatConnect" : "",
          "确认关联",
        );
        break;
      }
      case "gather": {
        const i = id !== "" && id != null ? Number(id) : d;
        if (d !== i) openDay(i, true);
        gather(t, i);
        break;
      }
      case "setMeet": {
        const m = meetFor(t, d);
        modal(
          "设置集合点",
          "<p>" +
            day(t, d) +
            " · 变更后本日需要重新报到。" +
            (!d ? "也会更新全队出发集合点。" : "") +
            "</p>" +
            field(
              "place",
              "具体位置",
              m.place,
              "text",
              'required maxlength="120"',
            ) +
            field("time", "当地集合时间", m.time, "time", "required") +
            area(
              "detail",
              "怎么找到这里",
              m.detail,
              'maxlength="160" placeholder="几号出口、附近标志、找谁"',
            ) +
            "<small>地点和时间会随当天行程分享，备注仅在队内展示。</small>",
          "meeting",
          "发布集合安排",
        );
        break;
      }
      case "setLead":
        dialog.querySelector("[name=buffer]").value = id;
        break;
      case "waitTeam":
        await act("shift", delaySummary(t, d).latest);
        break;
      case "quickRoll": {
        if (offline) throw Error("报到需要联网，暂时无法通知队友");
        const m = meetFor(t, d);
        if (!m.place) throw Error("请队长先设置集合点");
        await mutate("roll", {
          d,
          state: ["已出发", "已到达", "可能迟到"][+id],
          detail: "",
          meetKey: m.key,
        });
        gather(get().t, d);
        break;
      }
      case "pocketDay":
        openDay(+id, true);
        pocket(t, +id);
        break;
      case "pocket":
        pocket(t, d);
        break;
      case "memo":
        modal(
          "第 " + (d + 1) + " 天 · 本机便签",
          area(
            "memo",
            "仅此设备可见",
            localStorage[noteKey(t, d)] || "",
            'rows="6" maxlength="1800"',
          ) + "<small>清除浏览器数据后便签会丢失。请勿填写敏感信息。</small>",
          "memo",
          "保存在本机",
        );
        break;
      case "clearMemo":
        if (confirm("清除本机当天便签？")) {
          localStorage.removeItem(noteKey(t, d));
          pocket(t, d);
        }
        break;
      case "addBooking":
        editBooking(
          t,
          d,
          t.reservations?.find((x) => x.id === id),
        );
        break;
      case "booking": {
        const r = t.reservations?.find((x) => x.id === id);
        if (r && (d !== r.d || get().page !== 0)) openDay(r.d, true);
        booking(t, id);
        break;
      }
      case "finishBooking":
      case "deleteBooking":
        if (
          a === "deleteBooking" &&
          !confirm("从全队随身夹移除这条记录？不会取消实际预订。")
        )
          break;
        await mutate(a, { id });
        pocket(get().t, d);
        break;
      case "driverCard": {
        const stop = t.items.find((x) => x.id === id);
        if (!stop) throw Error("地点有更新，请重新打开");
        const loc = coords(stop, t),
          city = routeCity(t, stop.d);
        modal(
          "目的地",
          `<article class="driverCard"><p>请送我到这里</p><small lang="en">Please take me to</small><h3>${esc(stop.title)}</h3><p>${esc(city || "")}</p>
        ${loc ? '<div dir="ltr">WGS84 · ' + loc.map((n) => Number(n).toFixed(5)).join(", ") + "</div>" : ""}</article><small>请和司机确认分店及入口。此卡只显示目的地。</small>` +
            btn("map", "返回导航", "navigation", "soft", stop.id),
        );
        break;
      }
      case "googleHere":
      case "fromHere": {
        const output = dialog.querySelector("#hereResult");
        const google = a === "googleHere";
        const button = dialog.querySelector("[data-a=" + a + "]");
        if (button.disabled) break;
        const form = button.form;
        if (!form.reportValidity()) break;
        const city = form.elements.city.value,
          people = +form.elements.people.value;
        output.textContent = "正在定位…";
        const choices = dialog.querySelectorAll(
          "[data-a=fromHere],[data-a=googleHere]",
        );
        choices.forEach((b) => (b.disabled = true));
        try {
          let point;
          try {
            point = (
              await new Promise((ok, no) =>
                navigator.geolocation.getCurrentPosition(ok, no, {
                  maximumAge: 0,
                  timeout: 12000,
                  enableHighAccuracy: true,
                }),
              )
            ).coords;
          } catch {
            throw Error(
              "定位失败，请检查浏览器定位权限，或在地图应用中选择起点。",
            );
          }
          if (
            !output.isConnected ||
            !dialog.open ||
            get().t.code !== t.code ||
            document.hidden
          )
            break;
          if (point.accuracy > 500)
            throw Error("定位误差超过 500 米，请到开阔处重试或手选起点。");
          output.textContent = google
            ? "正在查询公交班次…"
            : "正在查询步行、驾车和可用公交…";
          const stop = t.items.find((x) => x.id === id);
          const r = await request("fromHere", {
            id,
            consent: true,
            ...(google
              ? {
                  provider: "google",
                  destinationKey: JSON.stringify(coords(stop, t)),
                  title: stop.title,
                }
              : {}),
            city,
            people,
            start: [point.latitude, point.longitude].map((x) => +x.toFixed(5)),
          });
          if (!output.isConnected || !dialog.open || get().t.code !== t.code)
            break;
          output.innerHTML =
            `<small>${r.local} 出发 · ${esc(r.zone)} · ${people} 人 · 定位精度约 ${dist(point.accuracy)}</small>` +
            join(
              r.options,
              (
                c,
              ) => `<details class="routeResult"><summary>${names[c.mode]} ${c.minutes} 分钟 · 约 ${esc(c.arrival)} 到</summary>
          <p>${c.mode === "taxi" ? c.count + " 辆车，含候车预留 · " : ""}${c.total == null ? "价格待查" : c.total ? "合计约 " + esc(c.currency) + " " + c.total : "免费"}${c.meters ? " · " + dist(c.meters) : ""}</p>
          <ol>${join(c.steps || [], (s) => `<li>${esc(s)}</li>`)}</ol><small>${esc(c.source)}</small> ${(c.agencies || []).map((x) => (x.uri ? `<a href="${esc(x.uri)}" target="_blank" rel="noreferrer">${esc(x.name)}</a>` : esc(x.name))).join(" · ")}</details>`,
            ) +
            `<small>${esc(r.errors.join(" · "))} 预计时间请结合现场交通复核。</small>`;
        } catch (e) {
          output.textContent = e.message;
        } finally {
          choices.forEach((b) => (b.disabled = false));
        }
        break;
      }
      case "stayHome": {
        const stay = activeStay(t, d);
        const row =
          t.lodging?.find((x) => x.id === id) ||
          (!id && stay?.rows.length === 1 && stay.row);
        if (!row?.base) throw Error("请选择已标点的住处");
        const b = row.base;
        mapLinks(
          t,
          b.name + (b.nearby ? "附近" : ""),
          b.loc,
          stay?.backs.find((e) => e.owner === row.id)?.mode,
        );
        break;
      }
      case "map": {
        const x = t.items.find((x) => x.id === id);
        if (!x) throw Error("行程已变化，请重新选择地点");
        mapLinks(
          t,
          x.title,
          coords(x, t),
          plan(t, x.d).legs.find((l) => l.b.id === id)?.choice?.mode,
          x.id,
        );
        break;
      }
      case "meetMap": {
        const m = meetFor(t, d);
        mapLinks(
          t,
          m.place,
          m.stop && coords(m.stop, t),
          undefined,
          m.stop?.id,
        );
        break;
      }
      case "bookingMap": {
        const r = t.reservations.find((x) => x.id === id);
        mapLinks(t, r.place);
        break;
      }
      case "copyPlace": {
        const target = dialog.querySelector("#destination");
        target.select();
        const ok = await navigator.clipboard?.writeText(target.value).then(
          () => true,
          () => false,
        );
        dialog.querySelector("[role=alert]").textContent = ok
          ? "已复制地点"
          : "请手动复制选中的地点";
        break;
      }
      case "near":
        nearbyModal(t, d);
        break;
      case "locateOnce":
        await locate(t, d);
        break;
      case "fieldCost":
        await act("bill");
        dialog.querySelector("[name=spentOn]").value = day(t, d);
        break;
      default:
        return false;
    }
    return true;
  }
  async function submit(a, p) {
    const { t, d } = get();
    if (a === "previewCalendar") {
      calendars.preview(p);
      return true;
    }
    if (await explore.submit(a, p)) return true;
    if (a === "requestReroute") {
      await suggestDay(t, d, p);
      return true;
    }
    if (a === "catchUp") {
      const ids = new FormData(dialog.querySelector("form")).getAll("passed");
      if (!ids.length) throw Error("请选择已经走完的地点");
      if (!confirm("把选中的 " + ids.length + " 站记为全队已完成？")) {
        dialog.querySelector("[role=alert]").textContent = "";
        return true;
      }
      await mutate(a, { ids, d });
      return true;
    }
    if (a === "memo") {
      localStorage[noteKey(t, d)] = p.memo.trim();
      pocket(t, d);
      return true;
    }
    if (a === "reservation" || a === "meeting") {
      await mutate(a, { ...p, d });
      if (a === "meeting") gather(get().t, d);
      else pocket(get().t, d);
      return true;
    }
    return false;
  }
  function billBar() {
    return `<div class="billChips">${["餐饮", "交通", "门票", "住宿", "购物", "其他"].map((v, i) => btn("billType", v, "", "", i)).join("")}</div><div id="billEstimate" aria-live="polite"></div>`;
  }
  function splitButtons(t, d) {
    const g = onDay(t, d).group;
    return `<div class="line splitHeading"><h3>参与分摊</h3>${btn("splitAll", "全选", "", "link")}${btn("splitNone", "清空", "", "link")}${g && g.picks[t.me] != null ? btn("splitGroup", "同组", "", "link", g.id) : ""}</div>`;
  }
  function estimate() {
    const form = dialog.querySelector("form"),
      out = form?.querySelector("#billEstimate");
    if (!out) return;
    const n = form.querySelectorAll("[name=who]:checked").length;
    const cents = Math.round(Number(form.elements.amount.value) * 100);
    const custom = [...form.querySelectorAll('[name^="owed_"]')].some(
      (x) => +x.value > 0,
    );
    out.textContent = custom
      ? "按指定金额分摊"
      : !n
        ? "请选择参与人"
        : !cents
          ? "已选 " + n + " 人均摊"
          : n + " 人均摊 · 每人约 " + money(Math.round(cents / n));
  }
  document.addEventListener("input", estimate);
  dialog.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (!b || !dialog.querySelector("#billEstimate")) return;
    const a = b.dataset.a,
      form = b.form;
    if (a === "billType") {
      e.stopPropagation();
      const input = form.elements.title;
      if (!input.value || input.value === input.dataset.auto)
        input.value = input.dataset.auto = b.textContent;
      form.elements.category.value = b.textContent;
      for (const el of dialog.querySelectorAll(".billChips button"))
        el.setAttribute("aria-pressed", String(el === b));
      form.elements.amount.focus();
      return;
    }
    if (!["splitAll", "splitGroup", "splitNone"].includes(a)) return;
    e.stopPropagation();
    const g = get().t.groups?.find((g) => g.id === b.dataset.id);
    for (const x of form.querySelectorAll("[name=who]"))
      x.checked =
        a === "splitAll" || (!!g && g.picks[x.value] === g.picks[get().t.me]);
    estimate();
  });
  return {
    prefer,
    initialDay,
    heading,
    compare: explore.compare,
    panel,
    run,
    submit,
    billBar,
    splitButtons,
    estimate,
  };
}
