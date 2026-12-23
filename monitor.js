import { rainTrial, rainText } from "./public/review.js";
import {
  arrivalPlan,
  personalDeparture,
  personalConnection,
} from "./public/arrival.js";
import { liveTracks, trackWindow } from "./public/pulse.js";
import { statusText, gate, challenged, source } from "./availability.js";
import { scheduled, period, nightSheet, changeover } from "./public/nights.js";
import {
  forecastFor,
  timely,
  weatherSummary,
  weatherWindows,
} from "./public/weather.js";
import { activeStay } from "./public/stay.js";
import { quoteState, movement, lodgingInputs } from "./public/quotes.js";
import {
  stopParty,
  meetFor,
  rolls,
  dueList,
  accessTime,
  delaySummary,
} from "./public/field.js";
import { randomUUID } from "node:crypto";
import { day, days } from "./public/core.js";
import { plan, clock, leaveBy } from "./public/legs.js";

const hour = 3600000;
const topicNames = {
  weather: "天气",
  journey: "出发与汇合",
  price: "价格",
  team: "投票与主线",
  brief: "每日简报",
  private: "队长待办",
  depart: "本人出门",
  arrival: "本人接驳",
};
const types = Object.keys(topicNames);
// Allowlist only fixed, non-identifying messages. Private notice titles and
// details can contain pasted material, prices, names or account diagnostics.
const privateHints = {
  auth: "平台需要本人验证，登录后再恢复查价。",
  delay: "查价服务暂时受限，已延后复查。",
  overdue: "后台查价未按时完成，请检查部署机和浏览窗口。",
  error: "价格复查遇到问题，请核对查询条件。",
  lead: "网页金额可能达到目标，请核实税费、适用日期和优惠条件。",
  review: "有目标价候选待核实，请确认库存和全程总价。",
  change: "同条件页面金额下降，请复查。",
  guideVerify: "有攻略需要本人验证。",
  guideBatch: "有攻略读取结果待检查。",
  planning: "路线规划有更新，请检查草稿。",
  priceCheck: "深度规划正在等你核对报价，请打开路线工坊。",
  pricesReady: "重点报价已齐，可在路线工坊继续深度规划。",
  "forecast-error": "天气更新中断，请核对预报时间。",
  "pulse-error": "出行动态需要核对。",
  draft: "有消费草稿待核对。",
  listingInbox: "收到待确认的查价链接。",
  inbox: "收到待整理的攻略链接。",
};
const captainText = (key) => {
  const k = key.split(":")[0];
  return Object.hasOwn(privateHints, k) ? "队长待办 · " + privateHints[k] : "";
};
export function settings(p) {
  const zone = String(p.zone || "")
    .trim()
    .slice(0, 64);
  try {
    new Intl.DateTimeFormat("zh-CN", { timeZone: zone }).format();
  } catch {
    throw Error("请填写有效时区，例如 Asia/Shanghai");
  }
  const rain = +p.rain,
    lead = +p.lead;
  if (
    !Number.isInteger(rain) ||
    rain < 10 ||
    rain > 100 ||
    ![0, 10, 20, 30, 60].includes(lead)
  )
    throw Error("请核对降水阈值和提前时间");
  for (const v of [p.quietStart, p.quietEnd])
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw Error("请核对免打扰时间");
  const morning = String(p.morning || ""),
    evening = String(p.evening || "");
  for (const v of [morning, evening])
    if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v))
      throw Error("请核对简报时间");
  return {
    morning,
    evening,
    zone,
    rain,
    lead,
    quietStart: p.quietStart,
    quietEnd: p.quietEnd,
    heat: !!p.heat,
  };
}
function local(zone, now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: parts.year + "-" + parts.month + "-" + parts.day,
    hm: parts.hour + ":" + parts.minute,
    min: +parts.hour * 60 + Number(parts.minute),
  };
}
export function muted(cfg, now) {
  if (!cfg) return false;
  const { quietStart: a, quietEnd: b } = cfg,
    { hm } = local(cfg.zone, now);
  return a < b ? hm >= a && hm < b : a !== b && (hm >= a || hm < b);
}
function collect(t, now, job, batch) {
  const cfg = t.monitor;
  const here = local(cfg?.zone || t.weather?.zone || "Asia/Shanghai", now);
  const entries = [];
  const put = (
    key,
    topic,
    title,
    detail,
    action,
    ref = "",
    duration = 24 * hour,
    stamp = title,
    send = "",
  ) =>
    entries.push({
      key,
      topic,
      title,
      detail,
      action,
      ref,
      stamp,
      send,
      expires: now + duration,
    });
  if (t.lodging?.some((x) => x.block)) {
    const gaps = nightSheet(t).filter(
      (x) => x.date >= here.date && x.covered < t.size,
    );
    if (gaps.length)
      put(
        "rooms",
        "private",
        gaps.length + " 晚住宿还没排满",
        gaps[0].date +
          " 还差 " +
          (t.size - gaps[0].covered) +
          " 人，请核对分组。",
        "showHousing",
        "",
        24 * hour,
        JSON.stringify(gaps.map((x) => [x.date, x.covered])),
      );
  }
  const group = t.rendezvous && stopParty(t, now);
  if (group?.waiting) {
    const note =
      group.waiting +
      " 位队友请大家等一等，已有 " +
      group.arrived +
      " 人到站。";
    put(
      "wait:" + group.stop.id,
      "journey",
      "下一站 · " + group.stop.title,
      note,
      "stopParty",
      group.stop.id,
      2 * hour,
      group.ack,
      "下一站 · " + group.stop.title + "。" + note,
    );
  }
  const arrivals = t.start && t.members && t.items ? arrivalPlan(t, now) : null;
  if ((arrivals?.late || arrivals?.blocked) && here.date <= t.start)
    put(
      "meet:late",
      "journey",
      "首日可能无法按时到齐",
      arrivals.summary,
      "gather",
      "0",
      Math.min(24 * hour, (arrivals.until || Infinity) - now),
      arrivals.summary,
      "首日可能无法按时到齐。" +
        arrivals.summary +
        "。请在旅行页核对集合安排。",
    );
  for (const w of liveTracks(t, now)) {
    if (!w.result.alert && !w.changed) continue;
    const title =
      w.title +
      " · " +
      (w.result.alert
        ? w.kind === "rail"
          ? "有余票线索"
          : "请核对最新情况"
        : "动态有变化");
    put(
      "pulse:" + w.id,
      "journey",
      title,
      w.date + " · " + w.result.detail,
      "pulse",
      w.id,
      w.validUntil - now,
      String(w.changeAt),
      title + "。" + w.result.detail + "，以官方信息为准。",
    );
  }
  for (const w of t.tracks || [])
    if (w.error && (w.active || w.blocked) && !trackWindow(t, w, now)) {
      put(
        "pulse-error:" + w.id,
        "private",
        w.title + (w.blocked ? " · 已暂停" : " · 未更新"),
        w.error,
        "pulse",
        w.id,
        12 * hour,
        w.error + Boolean(w.blocked),
      );
    }
  const blockedGuides = batch.filter((x) => x.state === "verification");
  if (blockedGuides.length)
    put(
      "guideVerify",
      "private",
      "攻略等待登录或验证",
      [...new Set(blockedGuides.map((x) => x.source))].join("、") +
        " · 完成本人验证并授权后台后继续",
      "accounts",
      "",
      24 * hour,
      blockedGuides.map((x) => x.id).join(),
    );
  const completed = batch.filter((x) => ["ready", "failed"].includes(x.state));
  if (completed.length)
    put(
      "guideBatch",
      "private",
      "批量攻略等你核对",
      completed.filter((x) => x.state === "ready").length +
        " 条已提取 · " +
        completed.filter((x) => x.state === "failed").length +
        " 条需要处理",
      "openLibrary",
      "",
      72 * hour,
      completed[0].id,
    );
  if (job && job.state !== "running")
    put(
      job.pricesReady
        ? "pricesReady"
        : job.waitingPrices && !job.changed
          ? "priceCheck"
          : "planning",
      "private",
      job.changed
        ? "原规划依据已变，请重新核对"
        : job.pricesReady
          ? "重点报价已齐"
          : job.waitingPrices
            ? "深度规划等待核价"
            : job.state === "ready"
              ? "路线草稿可以审阅了"
              : "规划已暂停",
      job.changed
        ? "小队要求或行程已经改动，旧稿仅供参考。"
        : job.message || "队员暂时看不到草稿，请先核对再发起讨论。",
      "goPlans",
      "",
      job.pricesReady
        ? Math.min(...job.priceChecks.map((x) => x.expires)) - now
        : 48 * hour,
      job.id + job.state + Boolean(job.changed),
    );
  const round = t.round;
  if (round && now - (round.closed || round.at) < 7 * 24 * hour) {
    const total = Object.keys(t.ballots || {}).length;
    const msg = round.closed ? "主线已更新" : "有新路线可以投票";
    put(
      "round",
      "team",
      msg,
      round.closed
        ? "出发前再核对集合和交通。"
        : total + " 人已选 · 可按天表达偏好",
      round.closed ? "tab" : "goPlans",
      round.closed ? "0" : "1",
      24 * hour,
      round.id + !!round.closed,
      msg + "，请打开旅行页查看。",
    );
    if (!round.closed && total >= t.size)
      put(
        "voted",
        "private",
        "全队都选好了",
        "可按天拼接并发布主线。",
        "goPlans",
        "",
        24 * hour,
        round.id,
      );
  }
  const ideas = t.ideas?.filter((x) => !x.status) || [];
  if (ideas.length)
    put(
      "ideas",
      "private",
      "有行程建议待决定",
      ideas.length + " 项 · 采纳前请核对交通",
      "tab",
      "2",
      48 * hour,
      ideas[0].id,
    );
  if (t.size > 1 && !round && Object.keys(t.profiles || {}).length === t.size)
    put(
      "allReady",
      "private",
      "小队需求已收齐",
      "可以开始规划候选路线。",
      "goPlans",
      "",
    );
  if (here.date <= t.end)
    for (const x of lodgingInputs(t).filter((y) => y.stale))
      put(
        "lodging:" + x.id,
        "private",
        x.title + " 暂停比价",
        x.stale + "，已从住宿排名和规划参考中移出。",
        "showHousing",
      );
  const stopped = new Set();
  for (const w of t.watches || []) {
    const label =
      w.hotel || w.coupon || w.reference ? w.query : w.from + " → " + w.to;
    if (!w.active || w.date < here.date) continue;
    const name = source(w),
      hold = gate(t, w, now);
    if (challenged(t, w, here.date)) {
      if (stopped.has(name)) continue;
      stopped.add(name);
      const rows = t.watches.filter(
        (v) => v.active && source(v) === name && v.date >= here.date,
      );
      put(
        "auth:" + name,
        "private",
        w.platform + " 需重新验证",
        "同平台 " + rows.length + " 项已暂停后台访问，完成验证后恢复。",
        "accounts",
        rows.find((v) => v.loginRequired).id,
        7 * 24 * hour,
      );
      continue;
    }
    if (hold && !stopped.has(name)) {
      stopped.add(name);
      put(
        "delay:" + name,
        "private",
        name + " · " + statusText(hold),
        "已延后同平台后台复查，其他平台照常运行。请在提醒页查看恢复时间。",
        "watches",
        w.id,
        hold.until - now,
        String(hold.at),
      );
    }
    if (!hold && !w.error && w.next && now - w.next > 20 * 60000)
      put(
        "overdue:" + w.id,
        "private",
        label + " · 后台复查延迟",
        "已超过计划时间 20 分钟，请检查部署机或关闭正在占用的浏览窗口。",
        "watches",
        w.id,
        6 * hour,
        String(w.next),
      );
    if (
      !w.error &&
      quoteState(w, now) === "报价已过期" &&
      now - w.history[0].at > w.hours * hour + 30 * 60000
    )
      put(
        "stale:" + w.id,
        "private",
        label + " · 报价已过期",
        "上次总价不再用于规划，请核实当前价格。",
        "watches",
        w.id,
        12 * hour,
        String(w.history[0].at),
      );
    if (w.error) {
      if (!hold && w.failures >= 2)
        put(
          "error:" + w.id,
          "private",
          label + " 连续复查失败",
          w.error,
          "watches",
          w.id,
        );
      continue;
    }
    const diff = movement(w);
    if (
      w.drop &&
      diff &&
      diff.percent <= -w.drop &&
      !quoteState(w, now) &&
      !w.alert &&
      w.dismissedDrop !== diff.at
    ) {
      const title =
        (w.hotel ? "酒店" : "机票") + "报价下降 " + -diff.percent + "%";
      put(
        "drop:" + w.id,
        "price",
        title,
        label +
          " · " +
          diff.previous +
          " → " +
          w.history[0].price +
          " " +
          (w.currency || t.currency) +
          "，请核对条件",
        "watches",
        w.id,
        diff.at + w.hours * hour - now,
        String(diff.at),
        title + "，请打开旅行页核实条件。",
      );
    }
    if (w.change && now - w.change.at < 24 * hour) {
      put(
        "change:" + w.id,
        "private",
        label + " · 页面金额下降",
        w.change.note,
        "watches",
        w.id,
        24 * hour,
        String(w.change.at),
      );
    }
    if (
      w.lead &&
      !w.lead.seen &&
      !w.notice &&
      (w.lead.expires ?? w.checked + w.hours * hour) > now
    ) {
      put(
        "lead:" + w.id,
        "private",
        label + " · 页面金额在目标以内",
        w.lead.label +
          " · " +
          w.currency +
          " " +
          w.lead.price +
          "，请复核适用日期、规格与限制。暂不计入实价。",
        "watches",
        w.id,
        (w.lead.expires ?? w.checked + w.hours * hour) - now,
        String(w.lead.at),
      );
    }
    if (w.notice && w.checked + w.hours * hour > now) {
      put(
        "review:" + w.id,
        "private",
        label + " · 有报价待核实",
        "网页出现目标金额，请先核对人数、日期和税费。",
        "watches",
        w.id,
        w.checked + w.hours * hour - now,
      );
    }
    if (w.alert && !quoteState(w, now) && now - w.alert.at < w.hours * hour) {
      const value = w.alert.price + " " + (w.currency || t.currency);
      const text = (w.hotel ? "住宿" : "机票") + "达到目标价 · " + value;
      put(
        "price:" + w.id,
        "price",
        text,
        label + " · " + w.date + " · 下单前请核对实时库存",
        "watches",
        w.id,
        w.alert.at + w.hours * hour - now,
        String(w.alert.at),
        text + "，请打开旅行页复核。",
      );
    }
  }
  if (
    (t.weather?.error ||
      t.skies?.some(
        (x) => x.report.error && x.dates.some((s) => s >= here.date),
      )) &&
    here.date <= t.end
  )
    put(
      "forecast-error",
      "private",
      "天气更新失败",
      "正在保留上一次预报，稍后自动重试。",
      "watch",
    );
  for (const sky of [t.weather, ...(t.skies || []).map((x) => x.report)].filter(
    Boolean,
  )) {
    for (const f of sky.forecast || []) {
      if (forecastFor(t, f.date) !== sky || !timely(t, now, f.date)) continue;
      if (
        f.date < here.date ||
        f.date < t.start ||
        f.date > t.end ||
        Date.parse(f.date) - Date.parse(here.date) > 2 * 86400000
      )
        continue;
      const d = (Date.parse(f.date) - Date.parse(t.start)) / 86400000;
      const wet = weatherWindows(t, d, now).affected.filter(
        (x) => x.exposure !== "小雨照常",
      );
      const peak = Math.max(...wet.map((x) => x.peak));
      const rain = wet.length > 0 || f.rain >= (cfg?.rain ?? 50),
        hot = cfg?.heat && f.high >= 35;
      if (!rain && !hot) continue;
      const text =
        f.date +
        " · " +
        [
          rain
            ? (peak > (f.rain ?? -1)
                ? "停留时段降水概率最高 " + peak
                : "降水概率 " + f.rain) + "%"
            : "",
          hot ? "最高 " + f.high + "°C" : "",
        ]
          .filter(Boolean)
          .join("，");
      const options = (t.variants || []).filter((x) => x.d === d).length;
      const byTime = rain ? weatherSummary(t, d, now) : "";
      const trial = wet.length ? rainTrial(t, t.items, d, now) : null;
      put(
        "weather:" + f.date,
        "weather",
        text,
        sky.place +
          " · " +
          (byTime ||
            (options
              ? "当天已有 " + options + " 条备选"
              : "可提前准备室内备选")) +
          (trial ? " · " + rainText(trial) : ""),
        "forecastDay",
        String(d),
        sky.date + 3 * hour - now,
        [rain, hot, sky.city, wet.map((x) => x.id).join(","), !!trial].join(
          "-",
        ),
        sky.place +
          " · " +
          text +
          (wet.length
            ? "，有 " + wet.length + " 站可能受影响。"
            : "，请留意当天安排。") +
          (trial ? "有整天避雨试排，可查看雨天方案。" : ""),
      );
    }
  }
  for (const x of t.conditions || []) {
    if (
      x.until <= now ||
      !t.items.some(
        (s) => s.id === x.id && s.d === x.d && s.title === x.title && !s.done,
      )
    )
      continue;
    const title =
      "第 " +
      (x.d + 1) +
      " 天 · " +
      x.state +
      (x.wait ? "约 " + x.wait + " 分钟" : "");
    put(
      "spot:" + x.id,
      "journey",
      title,
      x.title + " · 队友现场报告",
      "day",
      String(x.d),
      x.until - now,
      x.state + (x.wait || ""),
      title + "，队友刚更新了现场情况。",
    );
  }
  if (t.drafts?.length)
    put(
      "draft",
      "private",
      "有消费草稿待核对",
      t.drafts.length + " 笔 · 尚未计入账本",
      "tab",
      "3",
      7 * 24 * hour,
      t.drafts.at(-1).id,
    );
  if (t.priceInbox?.length)
    put(
      "listingInbox",
      "private",
      "有新的查价链接",
      t.priceInbox.length + " 条 · 请核对商品、日期和人数",
      "listingInbox",
      "",
      7 * 24 * hour,
      t.priceInbox[0].id,
    );
  if (t.guideInbox?.length)
    put(
      "inbox",
      "private",
      "攻略收件箱有新链接",
      t.guideInbox.length + " 条 · 选择链接后才会打开平台",
      "video",
      "",
      7 * 24 * hour,
      t.guideInbox[0].id,
    );
  const d = (Date.parse(here.date) - Date.parse(t.start)) / 86400000;
  // One short-lived issue per trip day and slot. Keep the same stamp when
  // plans change so an unread digest updates in place instead of re-sending.
  for (const slot of ["morning", "evening"]) {
    const hm = cfg?.[slot];
    if (!hm) continue;
    const [h, m] = hm.split(":").map(Number),
      start = h * 60 + m;
    const until = Math.min(start + 180, 1440);
    if (here.min < start || here.min >= until) continue;
    const tomorrow = slot === "evening",
      idx = d + Number(tomorrow);
    if (idx < 0 || idx >= days(t)) continue;
    const date = day(t, idx),
      meet = meetFor(t, idx),
      stops = plan(t, idx).items.filter((x) => !x.done);
    const tickets = dueList(t, idx).filter((x) => !x.done);
    const rooms = scheduled(t, idx).filter(
      (x) => x.block && period(t, x).end === idx,
    );
    if (!stops.length && !tickets.length && !rooms.length && !meet.confirmed)
      continue;
    const first = stops[0],
      time = rooms
        .map((x) => x.block.outAt)
        .filter(Boolean)
        .sort()[0];
    const clean = (x) =>
      String(x || "")
        .replace(/https?:\/\/\S+|[\r\n@<>]/gi, " ")
        .slice(0, 45);
    const parts = [
      meet.confirmed && meet.place
        ? ["集合", meet.time, clean(meet.place)].filter(Boolean).join(" ")
        : "",
      first
        ? "还剩 " +
          stops.length +
          " 站" +
          (meet.confirmed && meet.place === first.title
            ? ""
            : "，先到 " + first.time + " " + clean(first.title))
        : "",
      time ? "最早 " + time + " 退房，请核对行李" : "",
      tickets.length ? tickets.length + " 项预约，请查看随身夹" : "",
    ];
    const access = tickets
      .map((r) => accessTime(t, r))
      .map((x) => ({ n: x.leave ?? x.due, leave: x.leave != null }))
      .sort((a, b) => a.n - b.n)[0];
    if (access) {
      const ahead = access.n + (tomorrow ? 1440 : 0) - here.min;
      parts.push(
        ahead < 0
          ? "最早准备时间已过，请先核对进度"
          : "最早 " +
              (tomorrow && access.n < 0
                ? "今晚 " + clock(access.n).slice(-5)
                : clock(access.n)) +
              (access.leave ? " 前出发" : " 前到场"),
      );
    }
    const sky = forecastFor(t, date);
    const rain =
      timely(t, now, date) && sky?.forecast?.find((x) => x.date === date);
    if (rain && rain.rain != null) parts.push("降水概率 " + rain.rain + "%");
    const text = parts.filter(Boolean).join("。");
    const key = "brief:" + slot + ":" + date,
      title = (tomorrow ? "明日准备" : "今日行程") + " · " + date;
    put(
      key,
      "brief",
      title,
      text,
      "day",
      String(idx),
      (until - here.min) * 60000,
      key,
      title + "\n" + text,
    );
  }
  for (const index of [d, d + 1]) {
    if (index < 0 || index >= days(t)) continue;
    const localMinute = here.min - 1440 * (index - d);
    for (const r of dueList(t, index)) {
      if (r.done) continue;
      const remaining =
        +r.time.slice(0, 2) * 60 + Number(r.time.slice(-2)) - localMinute;
      if (remaining < -30 || remaining > r.buffer + 1440) continue;
      const v = accessTime(t, r);
      const suffix = [r.title, r.place, v.risk].filter(Boolean).join(" · ");
      const stamp = [r.updated, v.leave, v.due].join("/");
      const leaveIn = v.leave == null ? Infinity : v.leave - localMinute;
      if (!v.arrived && leaveIn <= 30 && localMinute < v.due) {
        const crossed = v.leave < 0;
        const when = clock(v.leave).slice(-5);
        const title =
          r.kind +
          " · " +
          (leaveIn < 0 ? "已过建议出发时间" : when + " 前出发");
        put(
          "toBooking:" + r.id,
          "journey",
          title,
          [r.date, v.hint, v.by + " 前到场", suffix].join(" · "),
          "booking",
          r.id,
          (v.due - localMinute) * 60000,
          stamp,
          r.date +
            " " +
            r.kind +
            " · " +
            (crossed ? "前一天 " : "") +
            when +
            " 前出发，" +
            v.by +
            " 前到场，请复核路程。",
        );
        continue;
      }
      if (v.due - localMinute > 30) continue;
      const title =
        r.kind + " · " + (remaining < 0 ? "请确认是否完成" : v.by + " 前到场");
      put(
        "reserve:" + r.id,
        "journey",
        title,
        r.date + " · " + suffix,
        "booking",
        r.id,
        (remaining + 31) * 60000,
        stamp,
        r.date +
          " " +
          r.kind +
          (remaining < 0
            ? "，请确认是否完成。"
            : "，请在 " + v.by + " 前到场。请查看随身夹。"),
      );
    }
  }
  if (d >= 0 && d < days(t)) {
    const homes = scheduled(t, d).filter((x) => x.block);
    const leave = homes.filter((x) => period(t, x).end === d);
    const checkin = homes.filter((x) => period(t, x).start === d);
    if (leave.length && here.min < 14 * 60) {
      const times = leave
        .map((x) => x.block.outAt)
        .filter(Boolean)
        .sort();
      put(
        "checkout:" + d,
        "journey",
        "今天退房" + (times.length ? " · 最早截止 " + times[0] : ""),
        changeover(t, d) || "取齐证件、充电器和寄存的行李。",
        "showHousing",
        "",
        14 * hour,
        JSON.stringify(times),
        "今天有退房安排" +
          (times.length ? "，最早需在 " + times[0] + " 前退房" : "") +
          "。请检查行李和证件。",
      );
    }
    if (checkin.length && here.min >= 11 * 60)
      put(
        "checkin:" + d,
        "journey",
        "今天有 " + checkin.length + " 处入住安排",
        "请核对分组、办理时间和寄存条件。",
        "showHousing",
        "",
        12 * hour,
        String(checkin.length),
        "今天有入住安排，请在旅行页确认分组和导航。",
      );
    const delay = delaySummary(t, d);
    if (
      delay.count &&
      now -
        Math.max(
          ...Object.values(rolls(t, d))
            .filter((x) => x.state === "可能迟到" || x.state === "已出发")
            .map((x) => x.at),
        ) <
        3 * hour
    )
      put(
        "delay:" + d,
        "journey",
        delay.count + " 人可能迟到",
        delay.latest
          ? "预计最晚 " + delay.latest + " 到，核对集合和预约。"
          : "请确认集合时间与后续安排。",
        "gather",
        String(d),
        3 * hour,
        meetFor(t, d).key + "-" + delay.count,
        "集合进度有变化，请查看小队报到。",
      );
  }
  if (cfg?.lead && d >= 0 && d < days(t)) {
    const meeting = meetFor(t, d);
    if (meeting.confirmed && meeting.time) {
      const diff =
        +meeting.time.slice(0, 2) * 60 +
        Number(meeting.time.slice(3)) -
        here.min;
      const statuses = rolls(t, d);
      if (
        diff >= 0 &&
        diff <= cfg.lead &&
        !t.members.every((m) => statuses[m.id]?.state === "已到达")
      ) {
        put(
          "meet:" + d,
          "journey",
          meeting.time + " 集合",
          meeting.place,
          "gather",
          String(d),
          (diff + 1) * 60000,
          meeting.key,
          "请在 " + meeting.time + " 按计划集合，到了记得报到。",
        );
      }
    }
    const route = plan(t, d),
      next = route.items.find((x) => !x.done);
    if (next) {
      const inbound = route.legs.find((l) => l.b.id === next.id)?.choice;
      const stay = route.items[0] === next ? activeStay(t, d)?.out : null;
      const target = inbound?.latest ?? stay?.leave ?? leaveBy(t, next);
      const diff = target - here.min;
      if (
        diff >= 0 &&
        diff <= cfg.lead &&
        !entries.some(
          (x) =>
            x.action === "booking" &&
            t.reservations?.find((r) => r.id === x.ref)?.stop === next.id,
        )
      ) {
        const title =
          (stay?.leave != null
            ? "从住处出发 "
            : inbound
              ? "建议出发 "
              : "下一站 ") + clock(target);
        put(
          "next:" + next.id,
          "journey",
          title,
          next.title +
            " · " +
            (stay?.leave != null
              ? "按计划住处估算，请复核交通"
              : inbound
                ? "按已有路线估算"
                : "按计划开始时间提醒"),
          "day",
          String(d),
          (diff + 1) * 60000,
          title,
          title + "，请核对下一站与交通。",
        );
      }
    }
    for (const g of t.groups || []) {
      if (g.d !== d) continue;
      const diff =
        +g.until.slice(0, 2) * 60 + Number(g.until.slice(3)) - here.min;
      if (diff >= 0 && diff <= cfg.lead)
        put(
          "group:" + g.id,
          "journey",
          "分组即将汇合",
          g.until + " · " + g.meet,
          "day",
          String(d),
          (diff + 1) * 60000,
          g.until,
          "请在 " + g.until + " 按计划汇合。",
        );
    }
  }
  for (const person of t.members || []) {
    const alert = personalConnection(t, person.id, now);
    if (alert)
      put(
        "arrival:" + person.id,
        "arrival",
        alert.title,
        alert.detail,
        "profile",
        "",
        alert.until - now,
        alert.stamp,
        "个人提醒 · " + alert.title + "。" + alert.detail,
      );
    const trip = personalDeparture(t, person.id, now);
    if (
      !trip ||
      trip.issue ||
      trip.sent ||
      now < trip.at - 30 * 60000 ||
      now >= trip.until
    )
      continue;
    put(
      "depart:" + person.id,
      "depart",
      "我的出门提醒",
      trip.detail,
      "profile",
      "",
      trip.until - now,
      String(trip.at),
      "个人提醒 · " + trip.label + "。请核对实时交通，出发后记得报到。",
    );
  }
  return entries;
}
export function createMonitor(db, read, job = () => null, batches = () => []) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS notices(seq INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL,tag TEXT NOT NULL,stamp TEXT NOT NULL,topic TEXT NOT NULL,title TEXT NOT NULL,detail TEXT NOT NULL,action TEXT NOT NULL,ref TEXT NOT NULL,send TEXT NOT NULL,at INTEGER NOT NULL,expires INTEGER NOT NULL,live INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS notices_trip ON notices(code,live,seq);
 CREATE TABLE IF NOT EXISTS seen(code TEXT,person TEXT,seq INTEGER,PRIMARY KEY(code,person));
 CREATE TABLE IF NOT EXISTS notice_reads(person TEXT,seq INTEGER,PRIMARY KEY(person,seq));
 CREATE TABLE IF NOT EXISTS prefs(link TEXT PRIMARY KEY,topics TEXT NOT NULL DEFAULT '',subscribed INTEGER DEFAULT 0,slips INTEGER DEFAULT 0,lastIn INTEGER,lastOut INTEGER,lastFail INTEGER);
 CREATE TABLE IF NOT EXISTS pushq(link TEXT,seq INTEGER,status TEXT,claim TEXT,claimed INTEGER,PRIMARY KEY(link,seq));
 `);
  const pulses = new Map();
  // A healthy gateway can still lose the destination file for one room.
  // Never use incoming commands as proof that reminder delivery is polling.
  const lastPoll = new Map(),
    subscribedAt = new Map(),
    boot = Date.now();
  const grace = 5 * 60000;
  function channelState(link, now) {
    if (!link.subscribed) return;
    const channel = link.kind === "微信私聊" ? "openclaw-weixin" : "qqbot";
    const pulse = pulses.get(channel),
      polled = lastPoll.get(link.id);
    if (now - (polled ?? subscribedAt.get(link.id) ?? boot) < grace) return;
    if (!pulse || now - pulse.at >= grace)
      return "网关失联，请检查部署机与聊天网关进程。";
    if (!pulse.push) return "网关只允许回复，请检查主动提醒设置并重启网关。";
    return "网关在线，此会话未取提醒。请核对授权，在原会话重新发 /trip 订阅。";
  }
  function clearPoll(id) {
    lastPoll.delete(id);
    subscribedAt.delete(id);
  }
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  function recipient(t, id) {
    if (
      !t ||
      !get(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='member_chats'",
      )
    )
      return;
    const person = get(
      "SELECT m.person FROM member_chats m JOIN links l ON m.link=l.id AND m.code=l.code AND m.kind=l.kind WHERE m.link=? AND m.code=? AND l.kind IN ('微信私聊','QQ私聊')",
      id,
      t.code,
    )?.person;
    return person && t.members.some((m) => m.id === person)
      ? person
      : undefined;
  }
  const claimed = (t, id) => !!t && recipient(t, id) === t.members[0].id;
  function revoked(t, id, topics) {
    return (
      (topics.includes("private") && !claimed(t, id)) ||
      ((topics.includes("depart") || topics.includes("arrival")) &&
        !recipient(t, id))
    );
  }
  function dropCaptain(id) {
    const prior =
      get("SELECT topics FROM prefs WHERE link=?", id)?.topics?.split(",") ||
      [];
    if (!prior.some((x) => ["private", "depart", "arrival"].includes(x)))
      return;
    clearPoll(id);
    run(
      "UPDATE prefs SET topics=?,subscribed=0 WHERE link=?",
      prior
        .filter((x) => !["private", "depart", "arrival"].includes(x))
        .join(","),
      id,
    );
    run("DELETE FROM pushq WHERE link=?", id);
  }
  function sync(t, now = Date.now()) {
    const latest = collect(t, now, job(t), batches(t));
    if (get("SELECT 1 FROM pragma_table_info('links') WHERE name='kind'")) {
      const lost = new Map();
      for (const link of all(
        "SELECT id,kind,subscribed FROM links JOIN prefs ON links.id=prefs.link WHERE code=? AND subscribed=1",
        t.code,
      )) {
        const detail = channelState(link, now);
        if (!detail) continue;
        const channel = link.kind === "微信私聊" ? "微信" : "QQ";
        lost.set(channel, (lost.get(channel) || 0) + 1);
      }
      for (const [channel, count] of lost)
        latest.push({
          key: "relay:" + channel,
          topic: "private",
          title: channel + " 提醒可能中断",
          detail:
            count +
            " 个订阅会话超过 5 分钟未取提醒。打开聊天连接检查，紧急安排请直接联系同行。",
          action: "chat",
          ref: "",
          stamp: channel,
          expires: now + hour,
        });
    }
    for (const x of latest)
      if (x.topic === "private") x.send = captainText(x.key);
    const map = new Map(latest.map((x) => [x.key, x]));
    for (const row of all(
      "SELECT seq,tag,stamp,expires,detail,title,ref,send,action FROM notices WHERE code=? AND live=1",
      t.code,
    )) {
      const x = map.get(row.tag);
      if (!x || x.stamp !== row.stamp)
        run("UPDATE notices SET live=0 WHERE seq=?", row.seq);
      else {
        if (
          x.title !== row.title ||
          x.detail !== row.detail ||
          x.action !== row.action ||
          x.ref !== row.ref ||
          x.send !== row.send ||
          row.expires < now ||
          (["meet:late", "pricesReady"].includes(row.tag) &&
            row.expires > x.expires) ||
          ((row.tag.startsWith("weather:") || row.tag.startsWith("arrival:")) &&
            row.expires !== x.expires) ||
          Math.abs(row.expires - x.expires) > 1800000
        )
          run(
            "UPDATE notices SET title=?,detail=?,send=?,expires=?,ref=?,action=? WHERE seq=?",
            x.title,
            x.detail,
            x.send,
            x.expires,
            x.ref,
            x.action,
            row.seq,
          );
        map.delete(row.tag);
      }
    }
    for (const x of map.values()) {
      const seq = run(
        "INSERT INTO notices(code,tag,stamp,topic,title,detail,action,ref,send,at,expires,live) VALUES(?,?,?,?,?,?,?,?,?,?,?,1)",
        t.code,
        x.key,
        x.stamp,
        x.topic,
        x.title,
        x.detail,
        x.action,
        x.ref,
        x.send,
        now,
        x.expires,
      ).lastInsertRowid;
      if (x.send)
        for (const row of all(
          "SELECT id,topics FROM links JOIN prefs ON links.id=prefs.link WHERE code=? AND subscribed=1",
          t.code,
        )) {
          if (
            row.topics.split(",").includes(x.topic) &&
            (x.topic !== "private" || claimed(t, row.id)) &&
            (!["depart", "arrival"].includes(x.topic) ||
              x.key === x.topic + ":" + recipient(t, row.id))
          )
            run(
              "INSERT OR IGNORE INTO pushq(link,seq,status) VALUES(?,?,'ready')",
              row.id,
              seq,
            );
        }
    }
    run(
      "DELETE FROM notices WHERE code=? AND live=0 AND seq NOT IN(SELECT seq FROM notices WHERE code=? ORDER BY seq DESC LIMIT 100)",
      t.code,
      t.code,
    );
  }
  function inbox(t, person, full = false) {
    const captain = t.members[0].id === person;
    const last =
      get("SELECT seq FROM seen WHERE code=? AND person=?", t.code, person)
        ?.seq || 0;
    const rows = all(
      "SELECT seq,topic,title,detail,action,ref,at,expires,live,send,(seq>? AND NOT EXISTS(SELECT 1 FROM notice_reads r WHERE r.seq=notices.seq AND r.person=?)) AS unread FROM notices WHERE code=? AND (topic!='private' OR ?=1) AND (topic NOT IN ('depart','arrival') OR tag=topic||':'||?) AND live=1 AND expires>? ORDER BY seq DESC",
      last,
      person,
      t.code,
      +captain,
      person,
      Date.now(),
    );
    const result = {
      count: rows.filter((x) => x.unread).length,
      last,
      top: rows[0]?.seq || 0,
    };
    if (full) {
      // The web "整理群提醒" action may only pick public text.
      result.rows = rows.map((x) =>
        ["private", "depart", "arrival"].includes(x.topic)
          ? { ...x, send: "" }
          : x,
      );
      result.past = all(
        "SELECT seq,title,detail,at FROM notices WHERE code=? AND (topic!='private' OR ?=1) AND (topic NOT IN ('depart','arrival') OR tag=topic||':'||?) AND live=0 ORDER BY seq DESC LIMIT 20",
        t.code,
        +captain,
        person,
      );
      if (captain) {
        result.links = all(
          "SELECT l.id,l.kind,l.label,topics,subscribed,slips,lastIn,lastOut,lastFail FROM links l LEFT JOIN prefs p ON p.link=l.id WHERE l.code=?",
          t.code,
        );
        for (const link of result.links) {
          link.captainChat = claimed(t, link.id);
          link.personalChat = !!recipient(t, link.id);
          if (link.subscribed) {
            link.lastPoll = lastPoll.get(link.id);
            link.relayIssue = channelState(link, Date.now());
          }
        }
        for (const link of result.links)
          link.queue = all(
            "SELECT q.seq,q.status,n.send FROM pushq q JOIN notices n ON n.seq=q.seq WHERE q.link=? AND n.code=? AND n.live=1 AND n.expires>? AND n.topic NOT IN ('depart','arrival') AND q.status!='sent' ORDER BY q.seq DESC LIMIT 30",
            link.id,
            t.code,
            Date.now(),
          );
        result.pulses = Object.fromEntries(pulses);
      }
    }
    return result;
  }
  function mark(t, person, seq, one = false) {
    if (one) {
      if (inbox(t, person, true).rows.some((x) => x.seq === seq && x.unread))
        run("INSERT OR IGNORE INTO notice_reads VALUES(?,?)", person, seq);
      return;
    }
    const max = inbox(t, person).top;
    if (Number.isSafeInteger(seq) && seq > 0 && seq <= max)
      run(
        "INSERT INTO seen VALUES(?,?,?) ON CONFLICT(code,person) DO UPDATE SET seq=max(excluded.seq,seen.seq)",
        t.code,
        person,
        seq,
      );
  }
  function update(t, p) {
    const link = get(
      "SELECT id FROM links WHERE id=? AND code=?",
      p.id,
      t.code,
    );
    if (!link) throw Error("会话已解除");
    const prior = get("SELECT topics FROM prefs WHERE link=?", link.id)?.topics;
    if (p.arrival && !recipient(t, link.id))
      throw Error("个人接驳提醒只支持已认领的私聊");
    if (p.depart && !recipient(t, link.id))
      throw Error("个人出门提醒只支持已认领的私聊");
    if (p.private && !claimed(t, link.id))
      throw Error("队长待办仅可发到队长本人已认领的私聊");
    const topics = types.filter((x) => p[x]).join(",");
    run(
      "INSERT INTO prefs(link,topics,slips) VALUES(?,?,?) ON CONFLICT(link) DO UPDATE SET topics=excluded.topics,slips=excluded.slips",
      link.id,
      topics,
      +!!p.slips,
    );
    if (prior !== topics) run("DELETE FROM pushq WHERE link=?", link.id);
    if (!topics || prior !== topics) {
      clearPoll(link.id);
      run("UPDATE prefs SET subscribed=0 WHERE link=?", link.id);
    }
  }
  function unlink(id) {
    clearPoll(id);
    run("DELETE FROM pushq WHERE link=?", id);
    run("DELETE FROM prefs WHERE link=?", id);
  }
  function incoming(link, q, canSubscribe) {
    run(
      "INSERT INTO prefs(link,lastIn) VALUES(?,?) ON CONFLICT(link) DO UPDATE SET lastIn=excluded.lastIn",
      link.id,
      Date.now(),
    );
    const p = get("SELECT * FROM prefs WHERE link=?", link.id);
    if (revoked(read(link.code), link.id, p.topics.split(","))) {
      dropCaptain(link.id);
      p.topics = p.topics
        .split(",")
        .filter((k) => !["private", "depart", "arrival"].includes(k))
        .join(",");
      p.subscribed = 0;
    }
    if (q === "订阅状态") {
      const cfg = read(link.code)?.monitor;
      const topics = p.topics.split(",").filter((x) => types.includes(x));
      return [
        p.subscribed ? "此会话已订阅" : "此会话未订阅",
        topics.length
          ? "允许内容 · " + topics.map((x) => topicNames[x]).join("、")
          : "请队长先在「聊天连接」选择权限。",
        topics.includes("brief") && cfg?.morning
          ? "当天简报 " + cfg.morning
          : "",
        topics.includes("brief") && cfg?.evening
          ? "次日准备 " + cfg.evening
          : "",
        topics.includes("brief") && !cfg?.morning && !cfg?.evening
          ? "队长尚未设置每日简报时间。"
          : "",
        cfg
          ? cfg.zone +
            (cfg.quietStart !== cfg.quietEnd
              ? " · 免打扰 " + cfg.quietStart + " 至 " + cfg.quietEnd
              : "")
          : "",
        p.lastFail > (p.lastOut || 0)
          ? "有提醒投递未确认，可发 /trip 提醒 查询。"
          : "",
        p.subscribed
          ? "发 /trip 退订 停止推送。"
          : topics.length
            ? "发 /trip 订阅 开启。"
            : "",
      ]
        .filter(Boolean)
        .join("\n");
    }
    if (q === "订阅") {
      if (!canSubscribe)
        return "此网关未打开主动提醒。可发送 /trip 提醒 查询。";
      if (!p.topics) return "请队长先在聊天连接里选择允许推送的内容。";
      if (!p.subscribed) {
        clearPoll(link.id);
        subscribedAt.set(link.id, Date.now());
      }
      run("UPDATE prefs SET subscribed=1 WHERE link=?", link.id);
      return "已订阅本会话后续提醒，发送 /trip 退订 可关闭。";
    }
    if (q === "退订") {
      clearPoll(link.id);
      run("UPDATE prefs SET subscribed=0 WHERE link=?", link.id);
      run("DELETE FROM pushq WHERE link=?", link.id);
      return "已关闭本会话的主动提醒。";
    }
    if (/^(?:规划进度|规划好了吗|核价进度)[?？]?$/.test(q)) {
      const team = read(link.code);
      if (!claimed(team, link.id) || !p.topics.split(",").includes("private"))
        return "请在队长本人认领的私聊开启队长待办。";
      const current = job(team);
      if (!current) return "目前没有待处理的后台规划。";
      if (current.changed) return "小队要求或行程有变动，请在网页重新规划。";
      const ready = current.priceChecks?.filter((x) => !x.reason).length || 0;
      const counts = current.priceChecks?.length;
      return [
        current.state === "ready"
          ? "路线草稿可以审阅了"
          : current.pricesReady
            ? "重点报价已齐，请回到网页继续规划"
            : current.waitingPrices
              ? "深度规划等待核价"
              : current.state === "running"
                ? "正在规划"
                : "规划已暂停，请回到网页核对",
        counts
          ? "重点报价 " +
            ready +
            "/" +
            counts +
            " 项可用，" +
            current.priceChecks.filter((x) => x.review).length +
            " 项待核实，" +
            current.priceChecks.filter((x) => x.login).length +
            " 项待验证"
          : "",
        "已请求模型 " +
          (current.calls || 0) +
          " 次，检索 " +
          (current.lookups || 0) +
          " 次，查路 " +
          (current.checks || 0) +
          " 段。",
        current.priceWarning ? "此前采用的报价已有变化，请重新核实。" : "",
      ]
        .filter(Boolean)
        .join("\n");
    }
    if (q === "队长待办" && !p.topics.split(",").includes("private"))
      return "请在队长本人认领的私聊开启队长待办。";
    if (q === "提醒" || q === "队长待办") {
      const notes = all(
        "SELECT topic,send FROM notices WHERE code=? AND live=1 AND expires>? AND send<>'' AND (?=0 OR topic='private') AND (topic NOT IN ('depart','arrival') OR tag=topic||':'||?) ORDER BY seq DESC LIMIT 50",
        link.code,
        Date.now(),
        +(q === "队长待办"),
        recipient(read(link.code), link.id) || "",
      );
      return (
        notes
          .filter(
            (x) =>
              (q !== "队长待办" || x.topic === "private") &&
              p.topics.split(",").includes(x.topic),
          )
          .filter((x, i, all) => all.findIndex((y) => x.send === y.send) === i)
          .slice(0, 8)
          .map((x) => x.send)
          .join("\n") || "暂无可分享的提醒。"
      );
    }
  }
  function retry(t, p) {
    const item = get(
      "SELECT n.topic,n.send,l.kind,p.topics,p.subscribed FROM notices n JOIN pushq q ON n.seq=q.seq JOIN links l ON l.id=q.link JOIN prefs p ON p.link=l.id WHERE l.code=? AND n.code=? AND l.id=? AND q.seq=? AND q.status IN ('failed','unknown') AND n.live=1 AND n.expires>?",
      t.code,
      t.code,
      p.id,
      +p.seq,
      Date.now(),
    );
    if (
      !item?.subscribed ||
      ["depart", "arrival"].includes(item.topic) ||
      (item.topic === "private" && !claimed(t, p.id)) ||
      !item.topics.split(",").includes(item.topic) ||
      !item.send ||
      p.content !== item.send
    )
      throw Error("提醒已变更或失效，请刷新后再试");
    run(
      "UPDATE pushq SET status='ready',claim=NULL,claimed=NULL WHERE link=? AND seq=?",
      p.id,
      +p.seq,
    );
  }
  function relay(p) {
    if (!["qqbot", "openclaw-weixin"].includes(p.channel))
      throw Error("未知网关");
    const now = Date.now();
    pulses.set(p.channel, { at: now, push: p.push === true });
    if (p.op === "pulse") return { ok: true };
    if (!/^[a-f0-9]{64}$/.test(p.room)) throw Error("会话格式不正确");
    const link = get(
      "SELECT l.id,l.kind,l.code,subscribed,topics FROM links l LEFT JOIN prefs p ON p.link=l.id WHERE room=?",
      p.room,
    );
    if (
      !link ||
      !link.subscribed ||
      link.kind !== p.kind ||
      (link.kind === "微信私聊") !== (p.channel === "openclaw-weixin")
    )
      return { forget: true };
    if (revoked(read(link.code), link.id, link.topics.split(","))) {
      dropCaptain(link.id);
      return { forget: true };
    }
    if (p.op === "ack") {
      const accepted = run(
        "UPDATE pushq SET status=? WHERE link=? AND claim=? AND (status='claimed' OR (status='unknown' AND ?=1))",
        p.ok === true ? "sent" : p.ok === null ? "unknown" : "failed",
        link.id,
        String(p.claim || ""),
        Number(typeof p.ok === "boolean"),
      ).changes;
      if (accepted)
        run(
          p.ok === true
            ? "UPDATE prefs SET lastOut=? WHERE link=?"
            : "UPDATE prefs SET lastFail=? WHERE link=?",
          now,
          link.id,
        );
      return { ok: !!accepted };
    }
    if (p.op !== "claim" || p.push !== true) return {};
    lastPoll.set(link.id, now);
    if (muted(read(link.code).monitor, now)) return {};
    sync(read(link.code), now);
    const rows = all(
      "SELECT q.seq,n.send,n.topic FROM pushq q JOIN notices n ON n.seq=q.seq WHERE q.link=? AND n.code=? AND q.status='ready' AND n.live=1 AND n.expires>? AND (n.topic NOT IN ('depart','arrival') OR n.tag=n.topic||':'||?) ORDER BY q.seq LIMIT 5",
      link.id,
      link.code,
      now,
      recipient(read(link.code), link.id) || "",
    ).filter((x) => link.topics.split(",").includes(x.topic));
    if (!rows.length) return {};
    const claim = randomUUID();
    for (const r of rows)
      run(
        "UPDATE pushq SET status='claimed',claim=?,claimed=? WHERE link=? AND seq=?",
        claim,
        now,
        link.id,
        r.seq,
      );
    return {
      claim,
      text: "出逃计划\n" + [...new Set(rows.map((x) => x.send))].join("\n"),
    };
  }
  function tick() {
    const subscribed = get(
      "SELECT 1 FROM pragma_table_info('links') WHERE name='kind'",
    )
      ? "code IN (SELECT code FROM links JOIN prefs ON links.id=prefs.link WHERE subscribed=1) OR code IN (SELECT code FROM notices WHERE live=1 AND tag LIKE 'relay:%') OR "
      : "";
    for (const { code } of all(
      "SELECT code FROM trips WHERE " +
        subscribed +
        "json_extract(json,'$.profiles') IS NOT NULL AND json_extract(json,'$.profiles')!='{}' OR json_array_length(json,'$.tracks')>0 OR json_extract(json,'$.round') IS NOT NULL OR json_extract(json,'$.monitor') IS NOT NULL OR json_extract(json,'$.weather') IS NOT NULL OR json_array_length(json,'$.reservations')>0 OR json_extract(json,'$.rollDays') IS NOT NULL OR json_array_length(json,'$.conditions')>0 OR json_array_length(json,'$.watches')>0 OR json_array_length(json,'$.drafts')>0 OR json_array_length(json,'$.priceInbox')>0 OR json_array_length(json,'$.guideInbox')>0 OR json_array_length(json,'$.lodging')>0",
    )) {
      try {
        sync(read(code));
      } catch {
        console.warn("一趟旅行的提醒暂时无法更新");
      }
    }
    run(
      "DELETE FROM notice_reads WHERE NOT EXISTS(SELECT 1 FROM notices n WHERE n.seq=notice_reads.seq AND n.live=1)",
    );
    run(
      "DELETE FROM pushq WHERE NOT EXISTS(SELECT 1 FROM notices n WHERE n.seq=pushq.seq AND n.live=1)",
    );
    run(
      "UPDATE prefs SET lastFail=? WHERE link IN(SELECT link FROM pushq WHERE status='claimed' AND claimed<?)",
      Date.now(),
      Date.now() - 120000,
    );
    run(
      "UPDATE pushq SET status='unknown' WHERE status='claimed' AND claimed<?",
      Date.now() - 120000,
    );
  }
  return {
    sync,
    inbox,
    mark,
    update,
    unlink,
    incoming,
    relay,
    tick,
    retry,
    dropCaptain,
  };
}
