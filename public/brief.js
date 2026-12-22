import { liveTracks } from "./pulse.js";
import { forecastFor, timely, weatherSummary } from "./weather.js";
import { activeStay, stayLine } from "./stay.js";
import { day, days } from "./core.js";
import { plan, names, clock, mins } from "./legs.js";
import {
  reportText,
  meetFor,
  rolls,
  tripClock,
  dueList,
  accessTime,
  delaySummary,
} from "./field.js";

// Only shared, structured fields. Free-form reservation, member and expense notes stay out.
export function dailyBrief(t, d, now = Date.now()) {
  if (!Number.isInteger(d) || d < 0 || d >= days(t)) return "请核对行程天数";
  const date = day(t, d);
  const local = tripClock(t, now),
    m = meetFor(t, d);
  const v = plan(t, d),
    open = v.items.filter((x) => !x.done),
    next = open[0];
  const count = Object.values(rolls(t, d)).filter(
    (x) => x.state === "已到达",
  ).length;
  const lines = [
    date +
      " · 第 " +
      (d + 1) +
      " 天 · " +
      (v.items.length - open.length) +
      "/" +
      v.items.length +
      " 站已完成",
  ];
  if (m.place)
    lines.push(
      (m.confirmed ? "集合" : "首站参考") +
        "　" +
        [m.time, m.place].filter(Boolean).join(" ") +
        (count ? " · 已到 " + count + " 人" : ""),
    );
  for (const w of liveTracks(t, now)
    .filter((x) => x.date === date && x.result.alert)
    .slice(0, 3))
    lines.push("待核对　" + w.title + " · " + w.result.detail);
  const stay = activeStay(t, d);
  if (stay?.change) lines.push("换住处，退房前核对寄存和交通。");
  if (stay?.out && next === v.items[0])
    lines.push(
      (stay.outs.length > 1 ? "各组最早 · " : "") + stayLine(stay.out),
    );
  if (next) {
    lines.push("下一站　" + next.time + " " + next.title);
    const inbound = v.legs.find((x) => x.b === next);
    if (inbound) {
      const c = inbound.choice;
      if (c)
        lines.push(
          "从" +
            inbound.a.title +
            "出发，" +
            names[c.mode] +
            "约 " +
            c.minutes +
            " 分钟" +
            (local.index === d && local.min > c.latest
              ? "，已过建议出发时间，请重新核对"
              : "，建议 " + clock(c.latest) + " 前出发"),
        );
      else lines.push("上一站到这里的路程待核实");
    }
  } else lines.push(v.items.length ? "当天已全部打卡" : "当天还没有安排");
  if (stay?.back)
    lines.push(
      (stay.backs.length > 1 ? "各组最晚 · " : "") + stayLine(stay.back),
    );
  const sky = forecastFor(t, date);
  const f = timely(t, now, date) && sky?.forecast?.find((x) => x.date === date);
  if (f && f.rain != null)
    lines.push(
      sky.city +
        " · 降水概率 " +
        f.rain +
        "%" +
        (f.high != null ? "，最高 " + f.high + "°C" : ""),
    );
  if (f?.rain >= (t.monitor?.rain ?? 50)) {
    const detail = weatherSummary(t, d, now);
    if (detail) lines.push("按停留时间　" + detail);
  }
  const delay = delaySummary(t, d);
  if (delay.count) lines.push(delay.summary);
  const bookings = dueList(t, d).filter((r) => !r.done);
  if (bookings.length)
    lines.push(
      "到场提醒　" +
        bookings
          .map((x) => {
            const v = accessTime(t, x);
            return (
              x.kind +
              " " +
              (v.hint && !v.arrived ? v.hint + "，" : "") +
              v.by +
              " 前"
            );
          })
          .join("、"),
    );
  for (const g of t.groups || [])
    if (g.d === d) lines.push("分组汇合　" + g.until + " " + g.meet);
  for (const r of t.conditions || [])
    if (
      r.until > now &&
      r.d === d &&
      open.some((x) => x.id === r.id && x.title === r.title)
    )
      lines.push("现场反馈　" + r.title + " · " + reportText(r));
  const n = (t.variants || []).filter((x) => x.d === d).length;
  if (n) lines.push("当天有 " + n + " 条备选，队长确认前仍按主线走");
  return lines.join("\n").slice(0, 1450);
}
function activeReport(r, s, now) {
  return r.reports && !s.done && s.report?.until > now ? s.report : null;
}
// Only the shared schedule is available here. Do not infer ticket names,
// individual approach times, lodging locations or personal commitments.
function downstream(r, i, now, depart) {
  const first = r.items[i - 1],
    report = activeReport(r, r.items[i], now);
  if (first?.buffer == null || !Number.isFinite(first.minutes)) return "";
  const wait = report?.wait || 0;
  let arrival = Math.max(
    mins(r.items[i].time),
    depart + first.minutes + first.buffer,
  );
  let hint = report ? "队友报告" + reportText(report) + "。" : "";
  if (report?.state === "临时关闭" || report?.state === "路段受阻")
    return hint + "请先和队长确认下一站。";
  if (wait) hint += "已把排队时间加在本站停留之外。";
  for (let k = i; k < r.items.length - 1; k++) {
    const stop = r.items[k],
      next = r.items[k + 1];
    if (
      next.done ||
      stop.visit == null ||
      stop.leave == null ||
      stop.minutes == null ||
      stop.buffer == null
    )
      return hint + "后续路程待核对。";
    const leave = arrival + stop.visit + (k === i ? wait : 0);
    if (leave > stop.leave)
      return (
        hint +
        "若按原计划停留，去" +
        next.title +
        "可能比建议出发时间晚 " +
        (leave - stop.leave) +
        " 分钟。"
      );
    arrival = Math.max(mins(next.time), leave + stop.minutes + stop.buffer);
  }
  return hint;
}
export function groupTiming(r, now = Date.now(), delay = 0) {
  const i = r.items.findIndex((x) => !x.done);
  if (i < 0) return "没有剩余的行程。";
  const leg = r.items[i - 1];
  if (!leg) return "请从自己的位置导航至首站，按集合时间预留余量。";
  if (!Number.isFinite(leg.leave)) return "前往下一站的时间还没有核实。";
  const local = tripClock(
    { start: r.date, end: r.date, monitor: { zone: r.zone } },
    now,
  );
  const by = clock(leg.leave);
  const base = "从" + leg.title + "出发，建议 " + by + " 前动身。";
  if (!local.active) return base + "以目的地当地时间为准。";
  const left = leg.leave - local.min - delay;
  const estimate = Number.isFinite(leg.minutes)
    ? " 按原路程预计 " +
      clock(local.min + delay + leg.minutes) +
      " 到" +
      r.items[i].title +
      "。"
    : "";
  return (
    base +
    (delay ? "晚 " + delay + " 分钟再走，" : "") +
    (left > 0
      ? "还留有 " + left + " 分钟。"
      : left === 0
        ? "正好到出发时间。"
        : "比建议时间晚 " + -left + " 分钟。") +
    estimate +
    downstream(r, i, now, local.min + delay) +
    "路况和班次请另查。"
  );
}
export function matchQuestion(s) {
  const text = s.trim().replace(/[?？。！!\s]+/g, "");
  const delay = text.match(/(?:晚|推迟|再等|延误)(\d{1,3})(?:分钟|分)/);
  if (delay)
    return +delay[1] > 0 && +delay[1] <= 180
      ? { index: 5, delay: Number(delay[1]) }
      : null;
  const index = [
    /集合|碰头|见面|汇合/,
    /^(?:下一站|接下来)(?:去哪[儿里]?|是什么|在哪[儿里]?)?(?:呢|啊)?$/,
    /交通|地铁|打车|怎么去|怎么走|公交|走多久|怎么过去/,
    /行李|寄存|箱子/,
    /下雨|带伞|天气|降水/,
    /几点出发|来得及|还要多久|赶得上|出门|动身/,
    /吃|餐|夜宵|午饭|晚饭/,
    /进度|走完|剩几|还有几|还剩/,
    /排队|现场|人多|拥挤|关闭|人流|受阻/,
  ].findIndex((r) => r.test(text));
  if (index < 0 && /去哪|下一站|接下来/.test(text))
    return { index: 1, delay: 0 };
  return index < 0 ? null : { index, delay: 0 };
}
export function shareAnswers(r, now = Date.now(), delay = 0) {
  const index = r.items.findIndex((x) => !x.done);
  const next = r.items[index],
    before = r.items[index - 1];
  const meal = r.items.find((x) => !x.done && x.meal);
  const reports = r.items
    .filter((s) => activeReport(r, s, now))
    .map((s) => s.title + " · " + reportText(s.report));
  const place = next
    ? next.time + "　" + next.title
    : r.items.length
      ? "今天已走完"
      : "还没排当天行程";
  return [
    ["在哪集合？", r.meet],
    [
      "下一站去哪？",
      place +
        (next && activeReport(r, next, now)
          ? " · " + reportText(next.report)
          : ""),
    ],
    [
      "怎么过去？",
      !next
        ? "没有待完成的行程"
        : !before
          ? "请按个人出发位置导航到首站"
          : before.ride
            ? "从" + before.title + "出发 · " + before.ride
            : "这段路还没核实，先和同伴确认",
    ],
    ["行李放哪？", r.bags || "今天没有已确认的行李安排，请先问队长。"],
    ["需要带伞吗？", r.rain || "暂无可用的降水预报。"],
    [
      delay ? "晚 " + delay + " 分钟呢？" : "几点出发？",
      groupTiming(r, now, delay),
    ],
    [
      "接下来吃什么？",
      meal
        ? meal.time + " " + meal.title
        : "剩余行程没有标为用餐的地点，请和队友确认。",
    ],
    [
      "还剩几站？",
      "还剩 " +
        r.items.filter((x) => !x.done).length +
        " 站。" +
        r.items
          .filter((x) => !x.done)
          .slice(0, 6)
          .map((x) => x.title)
          .join(" → "),
    ],
    [
      "要排队吗？",
      r.reports
        ? reports.join("。") || "近一小时没有现场报告，请现场确认。"
        : "队长未在这个链接中分享现场情况。",
    ],
  ];
}

export function sharedDay(root, share, request, esc) {
  let delay = 0,
    selected = 1,
    latest = null,
    stale = false,
    lastSync = 0,
    loading = false,
    expires;
  const render = () => {
    if (!latest || Date.now() >= latest.expires) {
      latest = null;
      root.textContent = "分享已过期，请联系队长。";
      return;
    }
    const r = stale ? { ...latest, reports: false, rain: "" } : latest,
      next = r.items.find((x) => !x.done);
    const answers = shareAnswers(r, Date.now(), delay);
    const oldInput = root.querySelector("[name=question]");
    const previous = oldInput?.value || "";
    const focused = document.activeElement === oldInput;
    const mapTarget =
      selected === 6
        ? r.items.find((x) => x.meal && !x.done)?.title
        : [1, 2, 5].includes(selected)
          ? next?.title
          : "";
    const line = answers[selected][1],
      count = r.items.filter((x) => x.done).length;
    root.innerHTML = `<section class="dayShare">
 <small>出逃计划　/　同行只读 · ${esc(r.date)}</small>
 <h1>${esc(r.title)}</h1>
 ${stale ? '<p role="status" class="briefRetry">连接中断，下方是 ' + new Date(lastSync).toLocaleTimeString() + ' 的行程。进度可能有变，现场报告暂不显示。 <button type="button" data-reload>重新连接</button></p>' : ""}
 <p>已走 ${count} / ${r.items.length} 站　·　路上 ${r.rideMinutes} 分钟${r.rideIncomplete ? "（部分待查）" : ""}</p>
 <form id="groupQuestion"><label>问当天安排<input name="question" maxlength="60" placeholder="比如，晚 15 分钟出发来得及吗" value="${esc(previous)}" required></label><button type="submit">查一下</button></form><small id="questionHint" role="status">只在本机匹配问题，按小队已保存的路线估算。</small>
 <div class="quickQuestions">${answers.map(([label], i) => `<button type="button" data-question="${i}" aria-pressed="${i === selected}">${label}</button>`).join("")}</div>
 <div class="shareAnswer"><strong aria-live="polite">${esc(line)}</strong>
 ${mapTarget ? `<p><a rel="noreferrer" target="_blank" href="https://uri.amap.com/search?keyword=${encodeURIComponent(mapTarget)}&amp;callnative=0">高德查地点 ↗</a>　<a rel="noreferrer" target="_blank" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(mapTarget)}">Google 地图 ↗</a></p><small>按名称搜索，请核对城市和入口。</small>` : ""}
 <button type="button" data-copy-answer>复制到聊天</button>${navigator.share ? '<button type="button" data-send-answer>系统分享</button>' : ""}</div>
 <h3>当天行程</h3>
 ${r.items.map((x) => `<div class="shareStop ${x === next ? "next" : ""}"><time>${esc(x.time)}</time><div><b>${esc(x.title)}${x.done ? " · 已完成" : x === next ? " · 下一站" : ""}</b>${activeReport(r, x, Date.now()) ? `<p>队友报告 · ${esc(reportText(x.report))}</p>` : ""}${x.ride ? `<p>去下一站 · ${esc(x.ride)}</p>` : ""}</div></div>`).join("")}
 <p><small>每 30 秒自动更新 · 有效至 ${new Date(r.expires).toLocaleString()}</small></p>
 </section>`;
    const retry = root.querySelector("[data-reload]");
    if (retry) retry.onclick = () => void update();
    const form = root.querySelector("#groupQuestion");
    if (focused) form.elements.question.focus({ preventScroll: true });
    form.onsubmit = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const found = matchQuestion(form.elements.question.value);
      if (!found) {
        root.querySelector("#questionHint").textContent =
          "没找到对应的安排，请选择下方问题。支持晚 1 至 180 分钟的试算。";
        return;
      }
      selected = found.index;
      delay = found.delay;
      form.elements.question.value = "";
      form.elements.question.blur();
      render();
      root.querySelector(".shareAnswer").scrollIntoView({ block: "nearest" });
    };
    const send = root.querySelector("[data-send-answer]");
    if (send)
      send.onclick = async () => {
        try {
          await navigator.share({
            text: r.date + " · " + answers[selected][0] + "\n" + line,
          });
        } catch (e) {
          if (e.name !== "AbortError") send.textContent = "请改用复制";
        }
      };
    root.querySelectorAll("[data-question]").forEach(
      (button) =>
        (button.onclick = () => {
          selected = Number(button.dataset.question);
          delay = 0;
          form.elements.question.value = "";
          render();
          root
            .querySelector('[aria-pressed="true"]')
            ?.focus({ preventScroll: true });
        }),
    );
    root.querySelector("[data-copy-answer]").onclick = async (e) => {
      const el = e.currentTarget;
      try {
        await navigator.clipboard.writeText(
          r.date + " · " + answers[selected][0] + "\n" + line,
        );
        el.textContent = "已复制";
      } catch {
        el.textContent = "请长按文字复制";
      }
    };
  };
  const update = async () => {
    if (loading) return;
    loading = true;
    try {
      const r = await request("brief", { share });
      lastSync = Date.now();
      if (
        stale ||
        JSON.stringify(latest) !== JSON.stringify(r) ||
        (selected === 5 && !root.contains(document.activeElement))
      ) {
        stale = false;
        latest = r;
        render();
        clearTimeout(expires);
        expires = setTimeout(render, Math.max(0, r.expires - Date.now() + 100));
      }
    } catch (e) {
      if (
        e instanceof TypeError ||
        e.name === "TimeoutError" ||
        e.name === "AbortError"
      ) {
        if (latest) {
          stale = true;
          render();
        } else {
          root.innerHTML =
            '<p role="status">连接中断，暂时无法读取路书。 <button type="button" data-reload>重新连接</button></p>';
          root.querySelector("[data-reload]").onclick = () => void update();
        }
        return;
      }
      latest = null;
      clearTimeout(expires);
      root.textContent = e.message;
    } finally {
      loading = false;
    }
  };
  root.className = "sectionPage";
  window.addEventListener("online", update);
  void update();
  setInterval(() => {
    if (!document.hidden) void update();
  }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void update();
  });
}
