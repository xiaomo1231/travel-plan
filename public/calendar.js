import { day, days } from "./core.js";
import { meetFor, accessTime, dueList, tripClock } from "./field.js";
import { instant } from "./companion.js";
import { activeStay } from "./stay.js";
import { mine, scheduled, period } from "./nights.js";
import { mins, plan } from "./legs.js";

// Use destination wall time, including yesterday's departures for early tickets.
// Omit events where conversion encounters a repeated or missing hour.
export function calendarRows(
  t,
  { d, zone, legs = false, locations = false, now = Date.now() },
) {
  try {
    new Intl.DateTimeFormat("zh-CN", { timeZone: zone }).format(now);
  } catch {
    throw Error("请填写有效时区，例如 Asia/Shanghai");
  }
  const events = [],
    skipped = [];
  const seen = new Set();
  const add = (date, n, title, location = "", base = n) => {
    if (!Number.isFinite(n)) return;
    const local = (minutes) =>
      new Date(Date.parse(date) + minutes * 60000).toISOString().slice(0, 16);
    const wall = local(n),
      at = instant(wall, zone);
    const anchor = n === base ? at : instant(local(base), zone);
    if (
      at == null ||
      anchor == null ||
      Math.abs(anchor - at - (base - n) * 60000) > 30000
    ) {
      skipped.push(date + " " + title + " · 时区切换，请手动核对");
      return;
    }
    if (at <= now) return;
    const key = JSON.stringify([wall, title, location]);
    if (seen.has(key)) return;
    seen.add(key);
    events.push({
      wall: wall.replace("T", " "),
      at,
      title: locations && location ? title + " · " + location : title,
    });
  };
  for (let i = 0; i < days(t); i++) {
    if (d != null && i !== d) continue;
    const date = day(t, i),
      meet = meetFor(t, i);
    if (meet.confirmed && meet.time)
      add(date, mins(meet.time), "小队集合", meet.place);
    for (const r of dueList(t, i)) {
      if (r.done) continue;
      const x = accessTime(t, r, t.me);
      if (!x.arrived && x.leave != null)
        add(date, x.leave, "出发去" + r.kind, r.place, mins(r.time));
      if (!x.arrived)
        add(date, x.due, r.kind + " · 提前到场", r.place, mins(r.time));
      add(date, mins(r.time), r.kind + " · 预约时间", r.place);
      if (x.risk) skipped.push(date + " " + r.kind + " · " + x.risk);
    }
    for (const s of scheduled(t, i).filter((x) => mine(x, t.me) && x.block)) {
      const b = period(t, s);
      if (i === b.end && s.block.outAt)
        add(date, mins(s.block.outAt), "退房前核对行李", s.title);
      if (i === b.start && s.block.inAt)
        add(date, mins(s.block.inAt), "可办理入住，先确认房态", s.title);
    }
    if (legs) {
      const route = plan(t, i),
        hotel = activeStay(t, i, t.me)?.out;
      const first = route.items[0];
      if (first && !first.done && hotel?.leave != null)
        add(date, hotel.leave, "从住处出发", first.title, mins(first.time));
      for (const l of route.legs)
        if (!l.b.done && l.choice)
          add(date, l.choice.latest, "去下一站", l.b.title, mins(l.b.time));
    }
  }
  return { events: events.sort((a, b) => a.at - b.at), skipped };
}
const utc = (n) =>
  new Date(n).toISOString().slice(0, 19).replace(/[:-]/g, "") + "Z";
const clean = (s) =>
  String(s)
    .replace(/[\r\n\x00-\x1f]+/g, " ")
    .replace(/[\\;,]/g, (c) => "\\" + c);
const encoder = new TextEncoder();
function fold(line) {
  let text = "",
    n = 0;
  for (const c of line) {
    const size = encoder.encode(c).length;
    if (n + size > 75) {
      text += "\r\n ";
      n = 1;
    }
    text += c;
    n += size;
  }
  return text;
}
export function buildCalendar(events, lead, now = Date.now()) {
  if (!Number.isInteger(lead) || lead < 1 || lead > 180)
    throw Error("请核对提醒提前量");
  const rows = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Escape Plan//Trip//ZH",
    "CALSCALE:GREGORIAN",
  ];
  for (const e of events) {
    const uid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    rows.push(
      "BEGIN:VEVENT",
      "UID:" + uid + "-escape",
      "DTSTAMP:" + utc(now),
      "DTSTART:" + utc(e.at),
      "DURATION:PT5M",
      "TRANSP:TRANSPARENT",
      "SUMMARY:" + clean(e.title),
      "BEGIN:VALARM",
      "TRIGGER:-PT" + lead + "M",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + clean(e.title),
      "END:VALARM",
      "END:VEVENT",
    );
  }
  return [...rows, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

export function tripCalendar({
  get,
  modal,
  field,
  select,
  esc,
  btn,
  row,
  dialog,
}) {
  let ready;
  return {
    run(a, id) {
      if (a !== "tripCalendar" && a !== "saveCalendar") return false;
      const { t, d } = get();
      if (a === "tripCalendar") {
        const n = id ? +id : d;
        modal(
          "加入系统日历",
          `<p>导出未过时的集合、票务和本人入住退房提醒。日历导入后可离线提醒。先在下一步核对每个时间。</p>
        <input type="hidden" name="index" value="${n}">${select("scope", "导出范围", ["仅 " + day(t, n), "整趟旅行"])}
        ${field("zone", "以上安排使用的当地时区", tripClock(t).zone, "text", "required maxlength=80")}
        <small>跨时区旅行请逐天导出，每次选择对应时区。多地出发请在个人出行需求里单独导出出门提醒。</small>
        ${select("lead", "提前多少分钟提醒", ["5", "10", "15", "30", "60", "120"], "15")}
        <label class="choice"><input type="checkbox" name="legs">带上已算出路程的站间出发时间</label>
        <label class="choice"><input type="checkbox" name="places">在日历和锁屏上显示地点名称</label>
        <small>仅导出勾选的提醒，不含私人便签或凭证。行程变更后请清理旧事件再导入，避免重复。</small>`,
          "previewCalendar",
          "预览提醒",
        );
      } else {
        if (!ready || ready.me !== t.me || ready.rev !== t.rev)
          throw Error("请重新预览最新行程");
        const form = dialog.querySelector("form");
        const rows = ready.events.filter(
          (x, i) => form.elements.namedItem("event" + i)?.checked,
        );
        if (!rows.length) throw Error("请至少选择一条提醒");
        if (rows.some((x) => x.at <= Date.now()))
          throw Error("有提醒时间已过，请重新预览");
        const file = new Blob([buildCalendar(rows, ready.lead)], {
          type: "text/calendar;charset=utf-8",
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = "出逃计划-旅行提醒.ics";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        form.querySelector("[role=alert]").textContent =
          "请在系统日历中导入文件并确认通知已开启。";
      }
      return true;
    },
    preview(p) {
      const { t } = get(),
        zone = p.zone.trim(),
        n = +p.index;
      const { events, skipped } = calendarRows(t, {
        d: p.scope === "整趟旅行" ? null : n,
        zone,
        legs: !!p.legs,
        locations: !!p.places,
      });
      ready = { events, lead: +p.lead, me: t.me, rev: t.rev };
      modal(
        "核对日历提醒",
        `<p>${esc(zone)} 当地时间 · 提前 ${esc(p.lead)} 分钟</p>
        ${skipped.length ? `<details class="dispatchHelp" open><summary>以下时间需要手动核对</summary>${skipped.map((x) => "<p>" + esc(x) + "</p>").join("")}</details>` : ""}
        ${events.map((e, i) => `<label class="choice calendarEntry"><input type="checkbox" name="event${i}" checked><span><small>${esc(e.wall)}</small>${esc(e.title)}</span></label>`).join("") || "<p>这段时间还没有可导出的未来安排。</p>"}
        <small>日历文件不会跟随改期自动更新。若提前提醒时刻已过，系统可能无法补发。</small>
        ${row((events.length ? btn("saveCalendar", "下载日历", "download", "primary") : "") + btn("tripCalendar", "重新选择", "", "link", n))}`,
      );
    },
  };
}
