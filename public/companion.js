import { rainKey, rainTrial } from "./review.js";
import { albumTools } from "./album.js";
import { progressChecks } from "./field.js";
import { forecastFor, timely } from "./weather.js";
import { day, days, settle, billParts, balances, leave } from "./core.js";
import { expense } from "./expenses.js";
import { rooms } from "./rooms.js";
import { plan, clock, mins } from "./legs.js";
import {
  reportText,
  variantReview,
  meetFor,
  tripClock,
  rolls,
} from "./field.js";
import { coords } from "./map.js";

const allDates = (t) => Array.from({ length: days(t) }, (_, i) => day(t, i));
const today = (t) => tripClock(t).date;
// Convert local wall time at the departure city to an instant. Never guess at a DST gap or repeated hour.
export function instant(wall, zone) {
  if (!wall || !zone || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall))
    return null;
  const epoch = Date.parse(wall + "Z");
  if (
    !Number.isFinite(epoch) ||
    new Date(epoch).toISOString().slice(0, 16) !== wall
  )
    return null;
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    });
    const asTime = (ms) => {
      const parts = Object.fromEntries(
        fmt.formatToParts(ms).map((p) => [p.type, p.value]),
      );
      return Date.parse(
        parts.year +
          "-" +
          parts.month +
          "-" +
          parts.day +
          "T" +
          parts.hour +
          ":" +
          parts.minute +
          "Z",
      );
    };
    const candidates = new Set();
    for (const ms of [epoch - 86400000, epoch, epoch + 86400000]) {
      const value = epoch - (asTime(ms) - ms);
      if (asTime(value) === epoch) candidates.add(value);
    }
    return candidates.size === 1 ? [...candidates][0] : null;
  } catch {
    return null;
  }
}
export const depart = (p) => {
  const time = instant(p?.meetTime, p?.zone);
  if (time == null) return null;
  return time - 60000 * (Number(p.buffer) + Number(p.travel));
};
export const localTime = (ms, zone) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone,
    month: "numeric",
    day: "numeric",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
const labels = ["餐饮", "交通", "住宿", "门票", "购物", "其他"];
export function recallChoices(t) {
  const visited = new Set(t.items.filter((x) => x.done).map((x) => x.title));
  const choices = new Map();
  for (const x of t.hearts || [])
    if (x.mine && x.title)
      choices.set(
        x.title,
        visited.has(x.title) ? "曾想去 · 已打卡" : "想去 · 还没打卡",
      );
  for (const x of t.memories || [])
    if (t.me && x.by === t.me && x.favorite?.trim())
      choices.set(x.favorite.trim(), "我的旅行手记");
  return [...choices]
    .map(([title, reason]) => ({ title, reason }))
    .slice(0, 60);
}
export function companion({
  get,
  esc,
  field,
  select,
  grid,
  area,
  row,
  btn,
  choice,
  join,
  modal,
  money,
  name,
  cap,
  request,
  mutate,
  render,
  toast,
  act,
  hydrate,
}) {
  let dining, pool, preview, previewBatch;
  const key = (t) => "escape-outbox-" + t.code + "-" + t.me;
  const queue = (t) => JSON.parse(localStorage.getItem(key(t)) || "[]");
  const remove = (t, id) =>
    localStorage.setItem(
      key(t),
      JSON.stringify(queue(t).filter((x) => x.key !== id)),
    );
  function hold(t, a, p) {
    const list = queue(t);
    const k = a === "bill" ? p.entry : a + p.id;
    const x = {
      key: k,
      action: a,
      p,
      original:
        a === "done" ? t.items.find((s) => s.id === p.id)?.title : undefined,
      at: Date.now(),
      title:
        a === "bill"
          ? p.title + " · " + money(Math.round(+p.amount * 100))
          : (a === "pack" ? "个人核对 · " : "打卡 · ") +
            (a === "pack" ? t.tasks : t.items).find((s) => s.id === p.id)
              ?.title,
    };
    localStorage.setItem(
      key(t),
      JSON.stringify([...list.filter((v) => v.key !== k), x]),
    );
  }
  // Project personal drafts only on an offline copy. Server state always wins on reconnect.
  function offlineView(t) {
    for (const { action, p, original } of queue(t)) {
      if (action === "done") {
        const stop = t.items.find((x) => x.id === p.id && x.title === original);
        if (stop) stop.done = p.value;
      }
      if (action === "pack") {
        const task = t.tasks.find((x) => x.id === p.id);
        if (!task) continue;
        const ids = new Set(task.checked || []);
        if (p.value) ids.add(t.me);
        else ids.delete(t.me);
        task.checked = [...ids];
      }
    }
  }
  function banner(t) {
    const q = queue(t);
    return q.length
      ? btn(
          "pending",
          "本机有 " + q.length + " 项待同步，点此核对",
          "history",
          "priceAlert",
        )
      : "";
  }
  const split = (b, k) =>
    Object.entries(billParts(b)[k])
      .map(([id, n]) => name(id) + " " + money(n))
      .join("、");
  function billFields(t) {
    return (
      `<input name="entry" type="hidden" value="${uid()}">` +
      grid(
        select("category", "分类", labels, "其他") +
          field("spentOn", "消费日期", today(t), "date"),
      ) +
      `<details><summary>多人垫付或不等额分摊</summary><p>按列填写。实付留空时使用上方付款人，分摊留空时按勾选成员均分。填过的列需要凑齐总金额，空白算零。</p>
   <div class="splitRow"><small>成员</small><small>实付</small><small>分摊</small></div>${join(t.members, (m) => `<div class="splitRow"><span>${esc(m.name)}</span>${["paid", "owed"].map((k) => `<input aria-label="${esc(m.name)}${k === "paid" ? "实付" : "分摊"}" name="${k}_${m.id}" type="number" step="0.01" min="0" inputmode="decimal">`).join("")}</div>`)}
   <small id="splitTotals"></small></details><details><summary>外币原单</summary>${grid(field("originalCurrency", "原币种，如 CAD", "", "text", "maxlength=3") + field("originalAmount", "原币金额", "", "number", 'min=".01" step=".01"'))}<small>主金额填实际折合的 ${esc(t.currency)} 金额，原币只做对账参考。</small></details>`
    );
  }
  document.addEventListener("input", (e) => {
    if (!e.target.form?.querySelector("#splitTotals")) return;
    const form = e.target.form;
    const delta = (k) =>
      Array.from(form.querySelectorAll('[name^="' + k + '_"]')).reduce(
        (s, x) => s + Math.round(+x.value * 100),
        0,
      );
    const total = Math.round(+form.elements.amount.value * 100);
    form.querySelector("#splitTotals").textContent = ["paid", "owed"]
      .map((k) => {
        const sum = delta(k);
        return (
          (k === "paid" ? "实付" : "分摊") +
          (sum
            ? money(sum) +
              (sum === total ? " 已齐" : "，差 " + money(total - sum))
            : "按默认")
        );
      })
      .join("　");
  });
  function collectBill(t, p) {
    for (const k of ["paid", "owed"]) {
      p[k] = {};
      for (const m of t.members) {
        const field = k + "_" + m.id;
        if (p[field]) p[k][m.id] = p[field];
        delete p[field];
      }
    }
    expense(t, p);
  }
  function account(t) {
    const rows = balances(t.members, t.bills, t.payments);
    const transfers = settle(t.members, t.bills, t.payments, t.hub);
    const history = t.payments || [],
      waiting = history.filter((x) => x.status === "待收款人确认");
    const typeTotals = new Map();
    for (const b of t.bills) {
      const k = b.category || "未分类";
      typeTotals.set(k, (typeTotals.get(k) || 0) + b.cents);
    }
    const active = history.some((x) => x.status === "待收款人确认");
    return `<details><summary>每人垫付与分摊</summary>${join(t.members, (m) => {
      const x = rows[m.id];
      return `<div class="entry"><div class="line"><b>${esc(m.name)}</b><span class="fill"></span>${x.net === 0 ? "已平账" : (x.net > 0 ? "应收 " : "应付 ") + money(Math.abs(x.net))}</div><small>垫付 ${money(x.paid)} · 分摊 ${money(x.owed)} · 已转 ${money(x.sent)} · 已收 ${money(x.received)}</small></div>`;
    })}</details>
   <details><summary>开销分类</summary>${
     [...typeTotals]
       .sort((a, b) => b[1] - a[1])
       .map(([k, n]) => `<p>${esc(k)}　${money(n)}</p>`)
       .join("") || "暂无开销"
   }</details>
   <div class="line"><h3>${t.hub ? "统一经 " + name(t.hub) + " 结算" : "抵扣后的转账建议"}</h3>${cap(btn("settlement", "结算方式", "sliders-horizontal", "link"))}</div>
   <small>仅记录你们在别处完成的转账。收款人确认后才会抵扣，不计入消费。</small>
   ${join(waiting, (x) => `<div class="entry"><b>${name(x.from)} → ${name(x.to)}　${money(x.amount)}</b><p>等待收款人确认</p>${row((x.to === t.me ? btn("received", "确认收到", "check", "primary", x.id) : "") + ([x.to, x.from].includes(t.me) ? btn("voidTransfer", x.from === t.me ? "撤回记录" : "未收到", "", "soft", x.id) : ""))}</div>`)}
   ${active ? "<p>请先核实上面的转账，余额更新后再结算剩余款项。</p>" : join(transfers, (x) => `<div class="line entry">${name(x.from)} → ${name(x.to)}　<b>${money(x.amount)}</b>${x.from === t.me ? btn("sent", "已转账", "", "soft", x.to + "-" + x.amount) : ""}</div>`) || "<p>暂无待结算金额</p>"}
   ${history.length ? `<details><summary>转账记录</summary>${join(history, (x) => `<p>${name(x.from)} → ${name(x.to)} · ${money(x.amount)} · ${x.status}</p>`)}</details>` : ""}`;
  }
  function line(b) {
    return `<small>${esc([b.spentOn, b.category].filter(Boolean).join(" · "))} ${b.original ? "原单 " + esc(b.original.currency) + " " + (b.original.cents / 100).toFixed(2) : ""}</small><p>付款　${split(b, "paid")}<br>分摊　${split(b, "owed")}</p>`;
  }
  function csv(t, b) {
    const breakdown = (k) =>
      Object.entries(billParts(b)[k])
        .map(
          ([id, v]) =>
            t.members.find((m) => m.id === id).name +
            " " +
            (v / 100).toFixed(2),
        )
        .join("、");
    return [
      b.title,
      t.currency,
      (b.cents / 100).toFixed(2),
      breakdown("paid"),
      breakdown("owed"),
      b.spentOn || "",
      b.category || "",
      b.original?.currency || "",
      b.original ? (b.original.cents / 100).toFixed(2) : "",
    ];
  }

  function schedule(t, d) {
    const variants = (t.variants || []).filter((x) => x.d === d);
    const currentRain = variants.some((v) => v.rain)
      ? rainKey(rainTrial(t, t.items, d))
      : "";
    const groups = (t.groups || []).filter((x) => x.d === d);
    const rain = forecastFor(t, day(t, d))?.forecast?.find(
      (f) => f.date === day(t, d),
    )?.rain;
    const statuses = rolls(t, d);
    const counts = t.members.filter((m) => statuses[m.id]);
    return `<details class="tripDrawer" ${groups.length || (timely(t, Date.now(), day(t, d)) && rain >= (t.monitor?.rain ?? 50) && variants.length) ? "open" : ""}><summary>${variants.length ? "当天备选 " + variants.length + " 条" : "当天备选"} · ${groups.length ? "分组 " + groups.length + " 场" : "自由活动"}${counts.length ? " · 已到 " + counts.filter((m) => statuses[m.id].state === "已到达").length + " 人" : ""}</summary>
  ${row(btn("mix", "拼一条路线", "layers", "soft") + btn("rollForm", "报个到", "users", "soft") + cap(btn("breakout", "新建分组", "plus", "link")))}
  ${counts.length ? join(counts, (m) => `<p>${esc(m.name)} · ${esc(statuses[m.id].state)}　${esc(statuses[m.id].detail)} <small>${tripClock(t, statuses[m.id].at).time}</small></p>`) : ""}
  ${join(
    groups,
    (
      g,
    ) => `<section class="entry"><b>${g.startAt} 分开 · ${g.until} 在 ${esc(g.meet)} 汇合</b>
  ${join(
    g.choices,
    (v, i) =>
      `<div class="line">${btn("pickGroup", v, "", g.picks[t.me] === i ? "primary" : "soft", g.id + "-" + i)}<small>${
        t.members
          .filter((m) => g.picks[m.id] === i)
          .map((m) => esc(m.name))
          .join("、") || "暂无成员"
      }</small></div>`,
  )}
  ${row((g.picks[t.me] != null ? btn("pickGroup", "退出分组", "", "link", g.id + "-exit") : "") + cap(btn("endGroup", "结束分组", "", "link", g.id)))}</section>`,
  )}
  ${join(variants, (v) => {
    const route = variantReview(t, d, v.items);
    const outdated = v.rain && v.rain.idea !== currentRain;
    return `<section class="entry"><b>${esc(v.title)}</b> <small>${name(v.by)} 提出</small>
    ${outdated ? '<p class="warn">避雨依据已变化，请回到天气页重新试排。</p>' : v.rain ? "<small>切换前将再核对预报与原路程，切换后请重新查路。</small>" : ""}
    ${join(v.items, (x) => `<p>${x.time}　${esc(x.title)} ${x.cost ? money(x.cost * 100) + "/人" : ""}</p>`)}
    <small>已知交通 ${route.minutes} 分钟${t.stayId || t.lodging?.some((x) => x.block) ? " · 含计划住处" : ""}　${esc(route.warnings.join(" · "))}</small>
    ${row(btn("support", "赞同 " + v.votes.length, "thumbs-up", v.votes.includes(t.me) ? "soft" : "link", v.id) + (outdated ? btn("roadWeather", "查看天气", "cloud-rain", "soft") : cap(btn("useVariant", "换到当天主线", "", "primary", v.id))) + (v.by === t.me || t.captain ? btn("removeVariant", "移除", "", "link", v.id) : ""))}</section>`;
  })}
  </details>`;
  }
  function mix(t, d) {
    pool = [];
    const sources = [
      ["主线中还没去的地方", t.items.filter((x) => !x.done && x.d === d)],
      ...t.plans.map((v) => [v.name, v.items.filter((x) => x.d === d)]),
      ...(t.variants || [])
        .filter((v) => v.d === d)
        .map((v) => [v.title, v.items]),
      [
        "收藏地点",
        t.notes.flatMap((n) =>
          (n.spots || []).map((s) => ({
            ...s,
            guide: n.text.split("\n").slice(0, 2).join("\n"),
            time: "14:00",
          })),
        ),
      ],
    ];
    modal(
      "拼一条当天备选",
      "<p>第 " +
        (d + 1) +
        " 天 · 勾选不同方案里的安排，改好时间后按先后排序。已打卡的站点保留，队长确认后才切换。</p>" +
        field(
          "title",
          "方案名称",
          "",
          "text",
          'required maxlength="60" placeholder="例如 雨天改逛展"',
        ) +
        sources
          .filter(([, v]) => v.length)
          .map(
            ([k, items]) =>
              "<h3>" +
              esc(k) +
              "</h3>" +
              join(items.slice(0, 80), (x) => {
                const i = pool.push(x) - 1;
                return `<div class="mixRow">${choice("add" + i, esc(x.title))}<input aria-label="开始时间" type="time" name="time${i}" value="${esc(x.time)}"></div>`;
              }),
          )
          .join("") +
        "<h3>其他安排</h3>" +
        area(
          "extras",
          "每行填写 时间 地点，例如 14:30 美术馆",
          "",
          'placeholder="14:30 美术馆&#10;17:30 晚餐"',
        ),
      "buildRoute",
      "预览路线",
    );
  }
  const cleanStop = (x, time) => ({
    title: x.title,
    cost: x.cost || 0,
    note: x.note || "",
    guide: x.guide || "",
    time,
    stay: x.stay ?? 45,
    exposure: x.exposure,
    loc: x.loc || null,
  });
  function buildRoute(t, d, p) {
    const stops = pool.flatMap((x, i) =>
      p["add" + i] ? [cleanStop(x, p["time" + i])] : [],
    );
    for (const line of p.extras.split("\n").filter((s) => s.trim())) {
      const m = line.trim().match(/^([01]\d|2[0-3])[:：]([0-5]\d)\s+(.+)$/);
      if (!m) throw Error("请按 14:30 美术馆 这样的格式填写");
      stops.push(cleanStop({ title: m[3] }, m[1] + ":" + m[2]));
    }
    if (
      !stops.length ||
      stops.length > 40 ||
      new Set(stops.map((x) => x.time)).size !== stops.length ||
      stops.some((x) => !x.time)
    )
      throw Error("请勾选 1 至 40 站，检查是否有重复或缺少的时间");
    stops.sort((x, y) => x.time.localeCompare(y.time));
    if (t.items.some((x) => x.d === d && x.done && x.time >= stops[0].time))
      throw Error("请选择最后一处已打卡地点之后的时间");
    preview = { code: t.code, d, stops, title: p.title };
    const v = variantReview(t, d, stops);
    modal(
      "核对当天安排",
      join(v.warnings, (s) => '<p class="warn">' + esc(s) + "</p>") +
        join(v.items, (x, i) => {
          const leg = v.legs[i];
          return `<div class="entry"><b>${x.time}　${esc(x.title)}</b> ${x.done ? "已完成" : ""}<p>${esc(x.note)}</p>${leg ? `<small>${leg.choice ? leg.choice.minutes + " 分钟" + (leg.late ? " · 可能迟到 " + leg.late + " 分钟" : "") : "交通待查"}</small>` : ""}</div>`;
        }) +
        "<p>" +
        "全天已知路程 " +
        v.minutes +
        " 分钟" +
        "</p>" +
        btn("reviseRoute", "继续调整", "edit", "soft"),
      "postRoute",
      "保存到当天备选",
    );
  }
  function pack(t) {
    const personal = t.tasks.filter((x) => /^(行李|出门前) · /.test(x.title));
    const mine = personal.filter((x) => x.checked?.includes(t.me));
    return `<h3>我的行李与出门检查 · ${mine.length}/${personal.length}</h3><small>各自核对，下面的全队待办另算。小队能看到每人的核对进度。</small>${join(
      personal,
      (x) => {
        const done = x.checked?.includes(t.me);
        return `<div class="checkrow">${btn("pack", x.title, done ? "square-check" : "square", done ? "done" : "", x.id)}<small>${x.checked?.length || 0}/${t.size}</small></div>`;
      },
    )}<details><summary>谁还没收拾好</summary>${join(
      t.members,
      (m) =>
        `<p>${esc(m.name)} · ${
          personal
            .filter((x) => !x.checked?.includes(m.id))
            .map((x) => esc(x.title.split(" · ").slice(1).join(" · ")))
            .join("、") || "已核对"
        }</p>`,
    )}</details>`;
  }
  const roomField = (k, label) =>
    field(k, label, dining?.[k] || "", "number", 'min="0" step="0.01"');
  function roomForm(t) {
    if (dining?.code !== t.code) dining = null;
    modal(
      "分房与比价",
      `<p>共 ${t.size} 人。先分出独住和固定两人同住，再填写剩下的人可以怎样拼房。</p>` +
        grid(
          field(
            "singles",
            "独住人数",
            dining?.singles || 0,
            "number",
            'min="0" required',
          ) +
            field(
              "couples",
              "固定两人同住（对）",
              dining?.couples || 0,
              "number",
              'min="0" required',
            ),
        ) +
        field(
          "pools",
          "其余拼房组人数，用逗号分开",
          dining?.pools ?? String(t.size),
        ) +
        "<small>例如 5,4 表示两组各自拼房。无人拼房时留空。</small>" +
        field("title", "住处或区域", dining?.title || "", "text", "required") +
        "<h3>每晚报价 · " +
        esc(t.currency) +
        "</h3><small>没有报价的房型留空。固定同行两人按大床房计。</small>" +
        grid(
          roomField("one", "单人间") +
            roomField("two", "双床间") +
            roomField("family", "三人间") +
            roomField("pair", "双人大床房"),
        ) +
        choice("spare", "允许少住一人或多人，按整间计费", !!dining?.spare) +
        "<details " +
        (dining?.flat ? "open" : "") +
        "><summary>同时比较整套民宿</summary><p>允许不同组共用客厅。除固定两人同住，每人独立卧室。</p>" +
        roomField("flat", "整套每晚") +
        grid(
          field(
            "bedrooms",
            "每套卧室数",
            dining?.bedrooms || 3,
            "number",
            'min="1"',
          ) +
            field(
              "capacity",
              "每套人数上限",
              dining?.capacity || 5,
              "number",
              'min="1"',
            ),
        ) +
        "</details>" +
        grid(
          field(
            "commute",
            "每人每日往返费用",
            dining?.commute ?? "",
            "number",
            'min="0" step="0.01"',
          ) +
            field(
              "minutes",
              "每日往返分钟",
              dining?.minutes ?? "",
              "number",
              'min="0" max="1440"',
            ),
        ) +
        "<small>不清楚通勤时可以两项都不填，加入比价后再算路。</small>" +
        area("note", "报价日期、门店和其他限制", dining?.note || ""),
      "roomPreview",
      "算算怎么住",
    );
  }

  function download(blob, file) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const album = albumTools({
    get,
    esc,
    btn,
    area,
    modal,
    request,
    mutate,
    download,
  });
  function story(t, index = null) {
    const selected = allDates(t)
      .map((date, d) => ({ date, d }))
      .filter((x) => index == null || x.d === index);
    return selected
      .map(({ date, d }) => {
        const visited = t.items
          .filter((x) => x.d === d && x.done)
          .sort((a, b) => a.time.localeCompare(b.time));
        const thoughts = (t.memories || []).filter((x) => x.d === d);
        const photos = t.photos.filter((x) => x.d === d);
        if (
          index == null &&
          !visited.length &&
          !thoughts.length &&
          !photos.length
        )
          return "";
        return `<section class="travelPage"><small>第 ${d + 1} 天　${date}</small>
    <h3>${visited.map((x) => esc(x.title)).join(" → ") || "沿途片刻"}</h3>
    ${join(thoughts, (x) => `<div class="entry"><b>${name(x.by)}${x.favorite ? " · " + esc(x.favorite) : ""}</b><p>${esc(x.text)}</p>${index != null && (x.by === t.me || t.captain) ? btn("forgetMemory", "移除", "", "link", x.id) : ""}</div>`)}
    <div class="grid">${join(photos, (x) => `<figure><img data-id="${x.id}" alt="${esc(x.title)}"><p>${name(x.by)} · ${esc(x.title)}</p></figure>`)}</div>
    </section>`;
      })
      .join("");
  }
  let gallery;
  function photoList(t) {
    if (gallery?.code !== t.code)
      gallery = { code: t.code, day: "all", page: 0 };
    return t.photos.filter(
      (x) => gallery.day === "all" || String(x.d ?? -1) === gallery.day,
    );
  }
  function galleryView(t) {
    const photos = photoList(t),
      per = 12;
    const pages = Math.ceil(photos.length / per);
    gallery.page = Math.max(0, Math.min(pages - 1, gallery.page));
    const i = gallery.page;
    const dates = [...new Set(t.photos.map((x) => x.d ?? -1))].sort(
      (a, b) => a - b,
    );
    return (
      (dates.length > 1
        ? '<div class="albumDates">' +
          ["all", ...dates]
            .map(
              (d) =>
                '<button data-a="photoDate" data-id="' +
                d +
                '" aria-pressed="' +
                (gallery.day === String(d)) +
                '">' +
                (d === "all"
                  ? "全部"
                  : d === -1
                    ? "其他"
                    : "第 " + (d + 1) + " 天") +
                "</button>",
            )
            .join("") +
          "</div>"
        : "") +
      '<div class="photoGrid">' +
      join(
        photos.slice(i * per, (i + 1) * per),
        (x) =>
          `<button type="button" data-a="enlargePhoto" data-id="${x.id}" aria-label="查看${esc(x.title || "照片")}"><img data-id="${x.id}" alt="${esc(x.title || "小队照片")}"></button>`,
      ) +
      "</div>" +
      (pages > 1
        ? row(
            (i
              ? btn("photoPage", "上一页", "chevron-left", "simple", i - 1)
              : "") +
              "<span>" +
              (i + 1) +
              " / " +
              pages +
              "</span>" +
              (i + 1 < pages
                ? btn("photoPage", "下一页", "chevron-right", "simple", i + 1)
                : ""),
          )
        : "")
    );
  }
  function memory(t) {
    const n = t.items.filter((x) => x.done).length;
    return (
      '<div class="albumActions">' +
      btn("memory", "写个片刻", "pen-line", "link") +
      btn("replay", "回放", "images", "link", 0) +
      btn("albumMenu", "整理与下载", "download", "link") +
      "</div>" +
      album.cover(t) +
      '<p class="albumStats">已走过 ' +
      n +
      " 站　·　" +
      t.photos.length +
      " 张照片　·　" +
      (t.memories?.length || 0) +
      " 个片刻</p>" +
      '<section id="gallery">' +
      galleryView(t) +
      "</section>" +
      (recallChoices(t).length
        ? btn("recallChoices", "下次还想去", "heart", "link")
        : "") +
      join(
        (t.memories || []).slice(0, 5),
        (x) =>
          `<div class="entry"><b>第 ${x.d + 1} 天 · ${name(x.by)}</b><p>${esc(x.text)}</p></div>`,
      )
    );
  }
  function batch(t) {
    return queue(t)
      .filter((r) => {
        try {
          progressChecks(t, t.me, [r]);
          return true;
        } catch {
          return false;
        }
      })
      .slice(0, 80);
  }
  function openQueue(t) {
    const eligible = get().offline ? [] : batch(t);
    modal(
      "本机待同步",
      (get().offline
        ? btn("retrySync", "重新连接", "refresh-cw", "soft")
        : "") +
        (eligible.length
          ? btn(
              "reviewProgress",
              "一起核对 " + eligible.length + " 项进度",
              "list-checks",
              "primary",
            )
          : "") +
        "<p>打卡和清单勾选可以一起同步。消费、撤销和变动过的安排请逐条核对。移除只删除本机草稿。</p>" +
        join(
          queue(t),
          (x) =>
            `<div class="entry"><b>${esc(x.title)}</b><p>${new Date(x.at).toLocaleString()}</p>${row(btn("postHeld", "核对并同步", "check", "soft", x.key) + btn("dropHeld", "移除", "", "link", x.key))}</div>`,
        ),
    );
  }
  function reports(t, d) {
    return (t.conditions || [])
      .filter(
        (x) =>
          x.d === d &&
          x.until > Date.now() &&
          t.items.some(
            (s) => s.id === x.id && s.title === x.title && s.d === d && !s.done,
          ),
      )
      .map(
        (x) =>
          `<div class="fieldReport"><b>${esc(x.title)} · ${esc(reportText(x))}</b><p>${esc(x.detail)}</p><small>${name(x.by)} 报告于 ${new Date(x.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · 1 小时有效</small>${btn("idea", "准备替代方案", "git-branch", "link", x.id)}</div>`,
      )
      .join("");
  }
  function condition(t, d, id) {
    const stop = t.items.find((s) => s.id === id);
    if (!stop || stop.done) throw Error("请先选择未完成的地点");
    modal(
      "报告现场情况",
      `<input type="hidden" name="id" value="${stop.id}"><p>${esc(stop.title)}</p>` +
        select("state", "刚刚看到", [
          "排队较长",
          "人流正常",
          "临时关闭",
          "下雨",
          "路段受阻",
          "已恢复",
        ]) +
        field(
          "wait",
          "额外排队几分钟？",
          "",
          "number",
          'inputmode="numeric" min="1" max="240" placeholder="不清楚可留空"',
        ) +
        field("detail", "补充说明", "", "text", 'maxlength="160"') +
        "<small>全队可见，一小时内显示最新一条。仅报告亲眼所见，发布后仍保留原行程。</small>",
      "condition",
      "告知小队",
    );
    const form = document.querySelector("dialog form");
    form.elements.state.onchange = () => {
      const hide = form.elements.state.value !== "排队较长";
      form.elements.wait.disabled = hide;
      form.elements.wait.parentElement.hidden = hide;
    };
  }
  function nextAlert(t) {
    const p = t.profile;
    if (!p || t.meetChanged || !p.zone || !p.meetTime) return "";
    const at = depart(p);
    if (at == null) return "";
    const remain = Math.ceil((at - Date.now()) / 60000);
    if (remain > 90 || remain < -(p.travel + p.buffer)) return "";
    if (
      ["已出发", "已到达"].includes(rolls(t, 0)[t.me]?.state) &&
      rolls(t, 0)[t.me].at >= at - 2 * 3600000
    )
      return "";
    return btn(
      "rollForm",
      remain > 0
        ? "建议 " + remain + " 分钟后出门，出发前记得报到"
        : "已到建议出门时间，点击更新进度",
      "bell",
      "priceAlert",
    );
  }
  function profilePreview() {
    const form = document.querySelector("dialog form");
    const target = form?.querySelector("#departureHint");
    if (!target) return;
    const p = Object.fromEntries(new FormData(form));
    if (!p.meetTime) {
      target.textContent = "填好发车或集合时间，可预览建议出门时间。";
      return;
    }
    const at = depart(p);
    target.textContent =
      at == null
        ? "时区无效或当地时刻有歧义，请核对城市时区和出发时间。"
        : "建议在出发地 " +
          localTime(at, p.zone) +
          " 出门" +
          (p.method === "飞机" && +p.buffer < 120
            ? " · 当前预留不足两小时，请核对航司要求。"
            : "");
  }
  document.addEventListener("input", (e) => {
    if (e.target.form?.querySelector("#departureHint")) profilePreview();
  });
  document.addEventListener("change", (e) => {
    if (
      e.target.name === "method" &&
      e.target.form?.querySelector("#departureHint")
    ) {
      const limit = e.target.form.elements.buffer;
      if (e.target.value === "飞机" && Number(limit.value) < 120)
        limit.value = "150";
      profilePreview();
    }
  });
  function departure(t) {
    const p = t.profile;
    if (!p || t.meetChanged || !leave(p)) return "";
    return `<p>${p.zone && depart(p) != null ? "出发地 " + esc(localTime(depart(p), p.zone)) + " · " : ""}${esc(p.method || "出发")} · 路上 ${+p.travel} 分钟 · 提前 ${+p.buffer} 分钟到达${p.zone ? " · " + esc(p.zone) : ""}</p>
   ${p.arrival ? `<p>预计抵达 ${esc(p.arrival.replace("T", " "))} · ${esc(p.lastLeg)}</p>` : ""}
   ${btn("calendar", "导出出门提醒", "download", "link")}`;
  }
  function checkin(t, d) {
    const s = rolls(t, d)[t.me],
      meet = meetFor(t, d);
    modal(
      "集合报到",
      "<p>第 " +
        (d + 1) +
        " 天 · " +
        esc(
          [meet.time, meet.place || "集合地点待定"].filter(Boolean).join(" "),
        ) +
        '</p><input type="hidden" name="meetKey" value="' +
        esc(meet.key) +
        '">' +
        select(
          "state",
          "当前进度",
          ["准备中", "已出发", "已到达", "可能迟到"],
          s?.d === d ? s.state : "准备中",
        ) +
        field(
          "detail",
          "发给全队的备注，如出口或接头提示",
          s?.d === d ? s.detail : "",
          "text",
          'maxlength="100"',
        ) +
        field(
          "eta",
          "预计到达 · 当天当地时间（已出发或迟到时可填）",
          s?.eta || "",
          "time",
        ) +
        "<small>预计时间对小队可见，简报会显示迟到人数和最晚预计时间。不公开个人出发地与私人需求。</small>",
      "roll",
      "更新报到",
    );
  }
  function showRoute(t, d, stops) {
    modal(
      "继续调整",
      field("title", "方案名称", preview.title, "text", "required") +
        join(
          stops,
          (x, i) =>
            `<div class="mixRow">${choice("add" + i, esc(x.title), true)}<input type="time" name="time${i}" value="${esc(x.time)}"></div>`,
        ) +
        area("extras", "追加安排，每行填 时间 地点"),
      "buildRoute",
      "预览路线",
    );
    pool = stops;
  }
  function requirements(c = {}, newTrip = false) {
    return (
      grid(
        field("via", "途经城市", c.via) +
          field("endAt", "最后一站或返程地", c.endAt),
      ) +
      (newTrip
        ? ""
        : field(
            "count",
            "每天最多游玩地点数",
            c.count || 4,
            "number",
            'required min="1" max="15"',
          )) +
      area("must", "一定要去或吃，用逗号分隔", c.must) +
      field("avoid", "想避开的地点或内容", c.avoid) +
      grid(
        field(
          "hotelScore",
          "酒店最低分（满分 5）",
          c.hotelScore || "",
          "number",
          'min="0" max="5" step=".1"',
        ) +
          field(
            "foodScore",
            "餐厅最低分（满分 5）",
            c.foodScore || "",
            "number",
            'min="0" max="5" step=".1"',
          ),
      ) +
      choice("exception", "允许单列低分但有特色的餐馆", c.exception) +
      choice("brunch", "午餐开始，早上留空", c.brunch ?? true) +
      choice("noRepeat", "尽量少吃重复菜系", c.noRepeat ?? true) +
      choice("supper", "提供夜宵备选", c.supper) +
      choice("sideTrip", "可以绕去周边城市，考虑一两日团", c.sideTrip) +
      area("mealNotes", "饮食限制、房型与其他硬性要求", c.food)
    );
  }
  let suggested;
  async function alternatives(t, d, id) {
    const form = document.querySelector("dialog form");
    const why = form.elements.why.value.trim();
    if (!why) throw Error("先写下换地方的原因，例如排队过长或想避雨");
    const research = !!form.elements.research?.checked;
    const option = form.elements.topic.value;
    const b = form.querySelector("[data-a=alternatives]");
    const status = form.querySelector("[role=alert]");
    b.disabled = true;
    status.textContent = "正在结合前后两站找替代地点…";
    try {
      const answer = await request("alternatives", {
        id,
        why,
        research,
        topic: option,
      });
      if (
        !form.isConnected ||
        get().t.code !== t.code ||
        !document.querySelector("dialog").open
      )
        return;
      suggested = {
        ...answer,
        why,
        id,
        code: t.code,
        anonymous: form.elements.anon.checked,
      };
      modal(
        "换个去处",
        "<p>仅自己预览。核对时间和依据后，可以编辑并提交队长。</p>" +
          join(answer.options, (x, i) => {
            const v = plan(
              { ...t, items: t.items.map((s) => (s.id === id ? x : s)) },
              x.d,
            );
            const known = v.legs.filter(
              (l) => l.a.id === x.id || l.b.id === x.id,
            );
            return `<section class="entry"><b>${esc(x.title)}</b><p>${esc(x.note)}</p><small>停留 ${x.stay ?? 45} 分钟 · ${x.cost ? "人均约 " + money(x.cost * 100) : "费用待核对"}</small>
       <p>${join(known, (l) => esc(l.a.title) + " → " + esc(l.b.title) + "　" + (l.choice ? l.choice.minutes + " 分钟" : "待查") + "<br>")}</p><p>${esc(v.warnings.join(" · "))}</p>
       ${btn("takeOption", "编辑后提议", "edit", "soft", i)}</section>`;
          }) +
          join(
            answer.sources,
            (x) =>
              `<p><a href="${esc(x.url)}" target="_blank" rel="noreferrer">${esc(x.title)}</a></p>`,
          ),
      );
    } finally {
      b.disabled = false;
    }
  }
  async function takeOption(t, d, id) {
    if (
      suggested?.code !== t.code ||
      !t.items.some((x) => x.id === suggested.id)
    )
      throw Error("行程已变化，请重新选择");
    const x = suggested.options[+id];
    await act("idea", suggested.id);
    const f = document.querySelector("dialog form");
    for (const key of ["title", "time", "note", "guide", "cost", "stay"])
      if (f.elements[key])
        f.elements[key].value = x[key] ?? (key === "stay" ? 45 : "");
    f.elements.why.value = suggested.why;
    f.elements.anon.checked = suggested.anonymous;
    if (suggested.sources.length)
      f.elements.guide.value +=
        "\n候选查询结果（需核对）\n" +
        suggested.sources
          .slice(0, 3)
          .map((x) => x.url)
          .join("\n");
  }
  let locations;
  async function pinpoint(t, d) {
    if (!t.amap) return act("services");
    const missing = plan(t, d)
      .items.filter((x) => !coords(x, t))
      .slice(0, 10);
    if (!missing.length) throw Error("本日地点都已标记");
    if (
      !confirm(
        "将 " +
          missing.length +
          " 个未定位的地点名称和城市发送给高德查询，可能消耗配额。每个地点需手动选定，未选项保持原样。",
      )
    )
      return;
    modal("查找当天地点", '<p id="poiStatus"></p>');
    const status = document.querySelector("#poiStatus");
    const found = [];
    for (const x of missing) {
      if (
        !status.isConnected ||
        !document.querySelector("dialog").open ||
        get().t.code !== t.code
      )
        return;
      status.textContent =
        "正在查找 " +
        x.title +
        " · " +
        (found.length + 1) +
        "/" +
        missing.length;
      try {
        const r = await request("places", { city: t.city, q: x.title });
        found.push({ x, pois: r.places.slice(0, 8) });
      } catch (e) {
        found.push({ x, pois: [], error: e.message });
      }
    }
    if (
      !status.isConnected ||
      !document.querySelector("dialog").open ||
      get().t.code !== t.code
    )
      return;
    locations = { code: t.code, d, found };
    modal(
      "核对分店与入口",
      join(
        found,
        ({ x, pois, error }, i) =>
          `<label>${esc(x.title)}<select name="poi${i}"><option value="">${esc(error || (!pois.length ? "未找到，稍后手动标点" : "暂不标点"))}</option>${join(pois, (v, k) => `<option value="${k}">${esc(v.name)} · ${esc(v.address)}</option>`)}</select></label>`,
      ) + "<small>确认后可在当天交通页联网计算相邻路段。</small>",
      "applyPins",
      "保存选中的位置",
    );
  }
  function shift(t, d, eta) {
    const v = plan(t, d);
    const remain = v.items.filter((x) => !x.done);
    if (!remain.length) throw Error("当天已全部打卡");
    modal(
      "调整接下来的时间",
      `<p>保留已完成的站点和原来留出的空闲，只往后调整。未查明的路段不估算车程。</p>` +
        field(
          "time",
          "下一站「" + esc(remain[0].title) + "」最早几点开始",
          /^\d\d:\d\d$/.test(eta) && eta > remain[0].time
            ? eta
            : remain[0].time,
          "time",
          "required",
        ) +
        "<small>下一步可以去掉不想去的地点，手动校正预约、车次和闭馆时间。</small>",
      "retime",
      "查看调整结果",
    );
  }
  function retime(t, d, p) {
    const v = plan(t, d);
    const stops = [];
    let start = 0,
      last;
    for (const [i, x] of v.items.entries()) {
      if (x.done) {
        last = x;
        start = mins(x.time);
        continue;
      }
      const l = v.legs[i - 1];
      const required =
        last && l?.choice
          ? start + l.stay + l.rest + l.choice.minutes + l.pref.buffer
          : 0;
      const next = Math.max(
        mins(x.time),
        required,
        stops.length ? 0 : mins(p.time),
      );
      if (next >= 1440) throw Error("行程会跨到第二天，请在拼路线时减少站点");
      start = next;
      last = x;
      stops.push(cleanStop(x, clock(next)));
    }
    preview = {
      title: "晚点出发 · 第 " + (d + 1) + " 天",
      code: t.code,
      d,
      stops,
    };
    showRoute(t, d, stops);
  }

  const actions = {
    ...album.actions,
    photoDate(t, d, id) {
      gallery = { code: t.code, day: id, page: 0 };
      actions.photoPage(t, d, 0);
    },
    photoPage(t, d, id) {
      const node = document.querySelector("#gallery");
      if (!node || gallery?.code !== t.code) return;
      gallery.page = Number(id);
      node.innerHTML = galleryView(t);
      hydrate();
      node
        .querySelector("[aria-pressed=true]")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (node.getBoundingClientRect().top < 0)
        node.scrollIntoView({ block: "start" });
    },
    enlargePhoto(t, d, id) {
      const rows = photoList(t),
        i = rows.findIndex((x) => x.id === id);
      const x = rows[i];
      if (!x) throw Error("照片已变化，请重新打开");
      modal(
        i + 1 + " / " + rows.length,
        '<img class="photoFull" data-id="' +
          x.id +
          '" alt="' +
          esc(x.title || "小队照片") +
          '"><p>' +
          name(x.by) +
          (x.d == null ? "" : " · 第 " + (x.d + 1) + " 天") +
          "</p><p>" +
          esc(x.title) +
          "</p>" +
          row(
            (i
              ? btn(
                  "enlargePhoto",
                  "上一张",
                  "chevron-left",
                  "simple",
                  rows[i - 1].id,
                )
              : "") +
              btn("photoSave", "保存照片", "download", "soft", x.id) +
              (i + 1 < rows.length
                ? btn(
                    "enlargePhoto",
                    "下一张",
                    "chevron-right",
                    "simple",
                    rows[i + 1].id,
                  )
                : ""),
          ),
      );
      hydrate();
    },
    pinpoint,
    shift,
    alternatives,
    takeOption,
    condition,
    criteria(t) {
      modal(
        "路线要求",
        requirements(t.criteria) +
          "<small>用于下一次生成。收藏排线使用已保存的地点与交通信息，其余要求交给规划模型。</small>",
        "criteria",
      );
    },
    pending: openQueue,
    dropHeld(t, d, id) {
      if (!confirm("要移除这条尚未同步的记录吗？")) return;
      const held = queue(t).find((x) => x.key === id);
      remove(t, id);
      if (get().offline && held && held.action !== "bill") {
        const cache = JSON.parse(localStorage["trip" + t.code] || "null");
        if (cache?.me === t.me) {
          t.items = cache.items;
          t.tasks = cache.tasks;
          offlineView(t);
        }
      }
      render();
      if (queue(t).length) openQueue(t);
      else document.querySelector("dialog").close();
    },
    reviewProgress(t) {
      const rows = batch(t),
        checks = progressChecks(t, t.me, rows);
      previewBatch = { code: t.code, me: t.me, rows };
      modal(
        "确认这些进度",
        "<p>地点打卡对全队生效。清单只勾选你自己的物品。</p>" +
          join(
            checks,
            ({ x, stop, already }) =>
              '<div class="entry"><small>' +
              (stop
                ? "全队打卡 · 第 " + (x.d + 1) + " 天 " + x.time
                : "个人清单") +
              (already ? " · 已同步，仅清理草稿" : "") +
              "</small><b>" +
              esc(x.title) +
              "</b></div>",
          ) +
          btn(
            "syncBatch",
            "确认同步 " + rows.length + " 项",
            "check",
            "primary",
          ),
      );
    },
    async syncBatch(t) {
      if (
        get().busy ||
        get().offline ||
        previewBatch?.code !== t.code ||
        previewBatch.me !== t.me
      )
        throw Error("请联网后重新核对");
      const { rows } = previewBatch;
      progressChecks(t, t.me, rows);
      const unchanged = (x, y) =>
        x.key === y.key &&
        x.at === y.at &&
        JSON.stringify(x.p) === JSON.stringify(y.p);
      if (rows.some((x) => !queue(t).some((y) => unchanged(x, y))))
        throw Error("本机草稿有变化，请重新核对");
      if (
        !(await mutate("syncProgress", {
          rows: rows.map(({ action, p }) => ({ action, p })),
        }))
      )
        return;
      localStorage.setItem(
        key(t),
        JSON.stringify(
          queue(t).filter((y) => !rows.some((x) => unchanged(x, y))),
        ),
      );
      previewBatch = null;
      render();
      if (queue(t).length) openQueue(get().t);
      else toast("进度已同步");
    },
    async postHeld(t, d, id) {
      const x = queue(t).find((x) => x.key === id);
      if (!x || !["bill", "pack", "done"].includes(x.action))
        throw Error("本机草稿已变更");
      if (
        x.action === "done" &&
        t.items.find((s) => s.id === x.p.id)?.title !== x.original
      )
        throw Error("原地点已变化，请核对最新行程后重新打卡");
      const stop = x.action === "done" && t.items.find((v) => v.id === x.p.id);
      if (
        stop &&
        x.p.wasTitle != null &&
        (stop.d !== x.p.wasDay || stop.time !== x.p.wasTime)
      )
        throw Error("行程日期或时间已变化，请重新核对后打卡");
      if (stop && !!stop.done === x.p.value) {
        if (confirm("小队已有相同进度。只移除这条本机草稿？")) {
          remove(t, id);
          render();
          if (queue(t).length) openQueue(t);
          else document.querySelector("dialog").close();
        }
        return;
      }
      const summary =
        x.action === "bill"
          ? "\n付款 " +
            split(expense(t, x.p), "paid") +
            "\n分摊 " +
            split(expense(t, x.p), "owed")
          : x.p.value
            ? "，标为已完成"
            : "，标为未完成";
      if (!confirm("确认同步 " + x.title + summary + "？")) return;
      if (get().offline || get().busy) throw Error("请在网络恢复后再试");
      if ((await mutate(x.action, x.p)) === false) return;
      remove(t, id);
      render();
      if (queue(t).length) openQueue(get().t);
    },
    settlement(t) {
      modal(
        "结算方式",
        `<label>选一位成员统一收付<select name="hub"><option value="">直接抵扣，按净额互转</option>${join(t.members, (m) => `<option value="${m.id}" ${t.hub === m.id ? "selected" : ""}>${esc(m.name)}</option>`)}</select></label><p>统一收付时，先让应付成员把钱交给指定成员，再由该成员转给应收成员。已确认转账继续抵扣。</p>`,
        "hub",
      );
    },
    sent(t, d, id) {
      const [to, amount] = id.split("-");
      if (
        confirm(
          "你已在其他应用向 " +
            t.members.find((m) => m.id === to)?.name +
            " 转账 " +
            money(+amount) +
            "？这里只记录，不发起付款。",
        )
      )
        return mutate("sent", { to, amount });
    },
    received(t, d, id) {
      if (confirm("已在自己的收款账户确认到账？"))
        return mutate("received", { id });
    },
    voidTransfer(t, d, id) {
      if (confirm("撤回待确认记录？这不会撤回实际转账。"))
        return mutate("voidTransfer", { id });
    },
    pack(t, d, id) {
      return mutate("pack", {
        id,
        wasTitle: t.tasks.find((x) => x.id === id).title,
        value: !t.tasks.find((x) => x.id === id).checked?.includes(t.me),
      });
    },
    rollForm: checkin,
    mix,
    roomForm,
    reviseRoute(t, d) {
      showRoute(t, d, preview.stops);
    },
    support(t, d, id) {
      return mutate("support", { id });
    },
    async useVariant(t, d, id) {
      const option = t.variants.find((x) => x.id === id);
      const warn = variantReview(t, option.d, option.items).warnings;
      if (
        !confirm(
          [
            ...warn,
            "只切换这一天没走完的部分？旧安排会保留在当天备选中。",
          ].join("\n"),
        )
      )
        return;
      await mutate("useVariant", { id });
    },
    removeVariant(t, d, id) {
      if (confirm("移除这条备选？")) return mutate("removeVariant", { id });
    },
    breakout(t, d) {
      modal(
        "分开逛，稍后汇合",
        "<p>第 " +
          (d + 1) +
          " 天 · 自愿选组，原行程保持不变。</p>" +
          grid(
            field("startAt", "分开时间", "14:00", "time", "required") +
              field("until", "汇合时间", "17:00", "time", "required"),
          ) +
          field(
            "meet",
            "汇合位置和出口",
            meetFor(t, d).place,
            "text",
            "required",
          ) +
          area(
            "choices",
            "分组安排，每行一组",
            "",
            'required placeholder="拍照组 · 老街散步&#10;休息组 · 茶馆喝茶"',
          ),
        "activity",
        "发布分组",
      );
    },
    pickGroup(t, d, id) {
      const [group, index] = id.split("-");
      return mutate("pickGroup", {
        id: group,
        index: index === "exit" ? -1 : +index,
      });
    },
    endGroup(t, d, id) {
      if (confirm("结束并移除分组？")) return mutate("endGroup", { id });
    },
    quoteLayout(t, d, id) {
      if (dining?.code !== t.code) throw Error("请重新选择报价");
      const { code, ...p } = dining;
      return mutate("roomQuote", { ...p, type: rooms(t, p)[+id].type });
    },
    calendar(t) {
      const p = t.profile;
      if (!p || !leave(p) || t.meetChanged) throw Error("请先核对出发时间");
      const at = depart(p);
      if (at == null)
        throw Error("请在出行需求里填写有效的出发地时区和当地时间");
      const start = new Date(at)
        .toISOString()
        .replace(/[.]\d+Z/, "Z")
        .replace(/[:-]/g, "");
      const clean = (s) => s.replace(/[\r\n\\;,]/g, " ");
      const stamp = new Date()
        .toISOString()
        .replace(/[.]\d+Z/, "Z")
        .replace(/[:-]/g, "");
      const value = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Escape Plan//CN",
        "BEGIN:VEVENT",
        "UID:" + uid() + "-escape",
        "DTSTAMP:" + stamp,
        "DTSTART:" + start,
        "DURATION:PT15M",
        "SUMMARY:" + clean("该出门了 · " + t.title),
        "DESCRIPTION:" +
          clean(
            [p.method, p.from, p.zone, "预留 " + p.buffer + " 分钟"]
              .filter(Boolean)
              .join(" · "),
          ),
        "BEGIN:VALARM",
        "TRIGGER:-PT15M",
        "ACTION:DISPLAY",
        "DESCRIPTION:准备出门",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
      ].join("\r\n");
      download(
        new Blob([value], { type: "text/calendar;charset=utf-8" }),
        "出门提醒.ics",
      );
      toast("请导入日历并核对出发地当地时间和提醒设置");
    },
    memory(t, d) {
      modal(
        "写个片刻",
        select("date", "哪一天", allDates(t), day(t, d)) +
          field("favorite", "记住的地点或食物", "", "text", 'maxlength="80"') +
          area("text", "想留给小队的话", "", "required maxlength=900") +
          choice(
            "keepFavorite",
            "把这个地点或食物记到本机偏好，下次旅行可套用",
          ) +
          "<small>会显示在全队回放和导出的手记里。</small>",
        "memory",
        "收进回忆",
      );
    },
    forgetMemory(t, d, id) {
      if (confirm("从小队回忆中移除这条记录？"))
        return mutate("forgetMemory", { id });
    },
    replay(t, d, id) {
      const i = Number(id);
      modal(
        "旅行回放",
        (i === 0 ? album.cover(t) : "") +
          story(t, i) +
          row(
            (i > 0 ? btn("replay", "上一天", "", "soft", i - 1) : "") +
              (i + 1 < days(t)
                ? btn("replay", "下一天", "", "primary", i + 1)
                : btn("journal", "导出手记", "download", "soft")),
          ),
      );
      hydrate();
    },
    async photoSave(t, d, id) {
      download(await request("image", { id }, true), "出逃计划-" + id + ".jpg");
    },
    async journal(t) {
      let html = album.cover(t) + story(t);
      const extra = t.photos.filter((x) => x.d == null);
      if (extra.length)
        html +=
          "<h3>更多照片</h3>" +
          join(
            extra,
            (x) =>
              `<figure><img data-id="${x.id}"><p>${name(x.by)} · ${esc(x.title)}</p></figure>`,
          );
      if (!html) throw Error("打卡、写下回忆或分享照片后即可导出");
      const photos =
        t.photos.length &&
        confirm("包含全队分享的压缩照片？仅保存在这台设备，取消则导出文字版。");
      const blocks = [
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>出逃计划 · 手记</title><style>body{max-width:740px;margin:auto;padding:6%;background:#fffefa;color:#273536;font:17px/1.8 system-ui}section.recapCover{padding:1rem 1.5rem;background:#f3edda;border-left:4px solid #ba3c24}section{padding:2rem 0;border-bottom:1px dashed #ddc}small{color:#b43a21}figure{margin:20px 0;break-inside:avoid}img{width:100%;border-radius:18px}p{white-space:pre-wrap}</style><h1>' +
          esc(t.title) +
          "</h1><p>" +
          esc(t.start) +
          " — " +
          esc(t.end) +
          "</p>",
      ];
      let last = 0;
      for (const m of html.matchAll(/<img data-id="([a-f0-9]+)"[^>]*>/g)) {
        blocks.push(html.slice(last, m.index));
        last = m.index + m[0].length;
        if (!photos) continue;
        if (t.code !== get().t.code) throw Error("旅行已切换，请重新导出");
        const img = await request("image", { id: m[1] }, true);
        const url = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(Error("照片读取失败"));
          r.readAsDataURL(img);
        });
        blocks.push('<img src="' + url + '">');
      }
      blocks.push(html.slice(last), "</html>");
      download(
        new Blob(blocks, { type: "text/html;charset=utf-8" }),
        "出逃计划-旅行手记.html",
      );
    },
  };
  return {
    reports,
    profilePreview,
    nextAlert,
    requirements,
    schedule,
    departure,
    memory,
    pack,
    csv,
    account,
    queue,
    billFields,
    line,
    banner,
    hold,
    offlineView,
    collectBill,
    uid,
    async run(a, id) {
      if (!Object.hasOwn(actions, a)) return false;
      const { t, d } = get();
      await actions[a](t, d, id);
      return true;
    },
    async submit(a, p) {
      const { t, d } = get();
      if (a === "draftRecap") {
        await album.draft(t, p);
        return true;
      }
      if (a === "retime") {
        retime(t, d, p);
        return true;
      }
      if (a === "applyPins") {
        if (locations?.code !== t.code || locations.d !== d)
          throw Error("请重新选择地点");
        const pins = locations.found.flatMap(({ x, pois }, i) => {
          const match = pois[p["poi" + i]];
          return match ? [{ id: x.id, title: x.title, loc: match.loc }] : [];
        });
        if (!pins.length) throw Error("请选择至少一处匹配地点");
        await mutate("multiPin", { pins, d });
        return true;
      }
      if (a === "roomPreview") {
        if ((p.minutes === "") !== (p.commute === ""))
          throw Error("往返时间与费用请同时填写或同时留空");
        const options = rooms(t, p);
        dining = { ...p, code: t.code };
        modal(
          "分房测算",
          join(
            options,
            (o, i) =>
              `<section class="entry"><b>${o.type} · ${o.units} 间或套</b><p>${o.detail}</p><p>每晚合计 ${money(o.nightly)} · ${days(t) - 1} 晚房费 ${money(o.nightly * (days(t) - 1))}</p>${p.minutes === "" ? "" : `<p>含全队每日往返约 ${money(o.nightly * (days(t) - 1) + Math.round(+p.commute * 100) * days(t) * t.size)}</p>`}${btn("quoteLayout", "加入住宿比价", "plus", "soft", i)}</section>`,
          ) + btn("roomForm", "调整条件", "edit", "link"),
        );
      } else if (a === "buildRoute") buildRoute(t, d, p);
      else if (a === "postRoute") {
        if (preview?.code !== t.code) throw Error("请重新选择路线");
        await mutate("variant", {
          d: preview.d,
          stops: preview.stops,
          title: preview.title,
        });
      } else if (a === "roll" || a === "activity") await mutate(a, { ...p, d });
      else return false;
      return true;
    },
  };
}
