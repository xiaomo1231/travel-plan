import { day } from "./core.js";
import { mins, clock, dayList } from "./legs.js";

export const exposures = ["未标注", "户外", "室内", "室内外都有", "小雨照常"];
// Open-Meteo stamps are the END of each probability interval in local time.
// Ambiguous wall-clock hours (DST) and unavailable hours must remain unknown.
export function hourlyGrid(hourly) {
  const grid = {};
  for (const [i, key] of (hourly?.time || []).entries()) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:00$/.test(key)) continue;
    const at = Date.parse(key + "Z");
    if (!Number.isFinite(at)) continue;
    const date = new Date(at - 3600000).toISOString();
    const row = (grid[date.slice(0, 10)] ??= Array(24).fill(null)),
      h = +date.slice(11, 13);
    const rain = hourly.precipitation_probability?.[i];
    if (row[h] != null) row[h] = -1;
    else row[h] = Number.isFinite(rain) && rain >= 0 && rain <= 100 ? rain : -1;
  }
  return grid;
}
// A travel date has one explicit forecast city. Do not fall back to a
// different city if that report is stale, missing or unavailable.
export function forecastFor(t, date) {
  return t.skies?.find((x) => x.dates.includes(date))?.report || t.weather;
}
export function assignSky(t, dates, report) {
  const replace = new Set(dates);
  const keep = (t.skies || [])
    .filter((x) => !report || x.report.city !== report.city)
    .map((x) => ({ ...x, dates: x.dates.filter((d) => !replace.has(d)) }))
    .filter((x) => x.dates.length);
  if (report && report.city !== t.weather.city) {
    const old = t.skies?.find((x) => x.report.city === report.city);
    keep.push({
      dates: [...new Set([...(old?.dates || []), ...dates])].sort(),
      report,
    });
  }
  if (keep.length > 7) throw Error("最多同时跟踪 8 个城市");
  t.skies = keep;
}
export function timely(t, now = Date.now(), date) {
  const w = forecastFor(t, date);
  return !!(w && !w.error && w.date <= now && now - w.date < 3 * 3600000);
}
export function rainDuring(t, d, w, time, duration) {
  let peak = null,
    gap = false;
  for (
    let i = Math.floor(time / 60);
    i < Math.ceil((time + Math.max(1, duration)) / 60);
    i++
  ) {
    const p = w?.hourly?.[day(t, d + Math.floor(i / 24))]?.[i % 24];
    if (!Number.isFinite(p) || p < 0 || p > 100) gap = true;
    else peak = Math.max(peak ?? 0, p);
  }
  return { peak, gap };
}
export function weatherWindows(t, d, now = Date.now()) {
  const date = day(t, d),
    w = forecastFor(t, date);
  const valid = timely(t, now, date);
  const clockZone = t.monitor?.zone || t.weather?.zone;
  const zone = !!(w?.zone && clockZone && w.zone !== clockZone);
  const cutoff = t.monitor?.rain ?? 50;
  const hourly = valid && !zone && w.hourly?.[date];
  const rows = [];
  const sample = (time, duration) => rainDuring(t, d, w, time, duration);
  if (hourly)
    for (const s of dayList(t, d)) {
      if (s.done) continue;
      const start = mins(s.time),
        duration = Math.max(
          1,
          s.stay ?? (s.title === "重庆北站北广场" ? 30 : 45),
        );
      const { peak, gap } = sample(start, duration);
      const risk = peak != null && peak >= cutoff && s.exposure !== "室内";
      let later = "";
      if (risk && duration <= 360 && s.exposure !== "小雨照常") {
        const end = Math.min(
          1440,
          t.rhythm?.finishAt ? mins(t.rhythm.finishAt) : 1320,
        );
        for (
          let i = (Math.floor(start / 60) + 1) * 60;
          i <= start + 240 && i + duration <= end;
          i += 60
        ) {
          const v = sample(i, duration);
          if (!v.gap && v.peak < cutoff) {
            later = clock(i);
            break;
          }
        }
      }
      rows.push({
        id: s.id,
        title: s.title,
        time: s.time,
        exposure: s.exposure || "未标注",
        peak,
        gap,
        risk,
        later,
      });
    }
  const affected = rows.filter((x) => x.risk);
  return { valid, zone, cutoff, rows, affected };
}
export function weatherSummary(t, d, now = Date.now()) {
  const x = weatherWindows(t, d, now);
  if (!x.valid || !x.rows.length) return "";
  if (!x.affected.length)
    return x.rows.some((v) => v.gap)
      ? "部分时段预报待补"
      : "计划时段暂未见需调整的降水信号";
  return (
    x.affected
      .slice(0, 3)
      .map(
        (v) =>
          v.time +
          " " +
          v.title +
          " " +
          v.peak +
          "%" +
          (v.later ? "，" + v.later + " 起概率较低" : ""),
      )
      .join(" · ") +
    (x.affected.length > 3 ? " 等 " + x.affected.length + " 站" : "")
  );
}
export function weatherPanel(t, d, esc, btn) {
  const z = weatherWindows(t, d);
  if (!z.valid) return "<p>天气已过期或更新中断，暂不沿用逐时建议。</p>";
  if (z.zone) return "<p>预报城市与行程时区不同，请核对城市和提醒设置。</p>";
  if (!z.rows.length) return "";
  return (
    '<details class="hourlyStops" ' +
    (z.affected.length ? "open" : "") +
    "><summary>按停留时段看降水 · " +
    (z.affected.length ? z.affected.length + " 站需留意" : "查看各站") +
    "</summary>" +
    z.rows
      .map(
        (x) =>
          "<div><time>" +
          x.time +
          "</time><span>" +
          esc(x.title) +
          "<small>" +
          esc(x.exposure) +
          (x.gap ? " · 时段不完整" : "") +
          (x.later ? " · " + x.later + " 起概率较低" : "") +
          '</small></span><b class="' +
          (x.risk ? "warn" : "") +
          '">' +
          (x.peak == null ? "待查" : x.peak + "%") +
          "</b></div>",
      )
      .join("") +
    "<small>取停留期间各小时降水概率的最高值，按预报城市估算。室内不计入提醒。建议时段只看天气，开放、预约和交通仍须核对。</small>" +
    (z.affected.some((v) => v.exposure !== "小雨照常")
      ? btn(
          "weatherPlan",
          t.ai ? "只重排受影响的地点" : "查看当天备选",
          "umbrella",
          "soft",
          d,
        )
      : "") +
    "</details>"
  );
}
