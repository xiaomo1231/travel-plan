import { pageBatch } from "./prices.js";
import { quoteState, watchTitle, canPlanWith } from "./public/quotes.js";
import { challenged } from "./availability.js";
import { tripClock } from "./public/field.js";

// Price histories change independently from the planning revision. Lock the
// product, not its version (confirming a quote also increments the version).
function product(w) {
  return JSON.stringify([
    w.platform,
    w.page,
    w.hotel,
    w.query,
    w.match,
    w.from,
    w.to,
    w.date,
    w.end,
    w.adults,
    w.currency,
    w.terms,
  ]);
}
export function selectPrices(t, p) {
  if (p.depth !== "深度") return [];
  const keys = Object.keys(p).filter(
    (k) => k.startsWith("pricePick_") && (p[k] === true || p[k] === "on"),
  );
  if (keys.length > 4) throw Error("最多挑 4 项重点报价");
  return keys.map((k) => {
    const w = t.watches?.find((x) => "pricePick_" + x.id === k);
    if (!w || !canPlanWith(w)) throw Error("所选监控已变动，请重新选择");
    return {
      id: w.id,
      version: w.version,
      product: product(w),
      label: watchTitle(w),
    };
  });
}
export function priceChecklist(t, tasks = [], now = Date.now()) {
  const date = tripClock(t, now).date;
  return tasks.map((task) => {
    const w = t.watches?.find((x) => x.id === task.id);
    let reason = "";
    if (!w || task.product !== product(w)) reason = "已移除或条件已变";
    else if (!w.active) reason = "已暂停";
    else if (date > w.date) reason = "出发或入住日已过";
    else if (w.loginRequired) reason = "需要本人验证";
    else reason = quoteState(w, now);
    const eligible =
      !!w && canPlanWith(w) && task.product === product(w) && w.date >= date;
    const review =
      eligible &&
      !!w.candidates?.length &&
      (w.checked || 0) + w.hours * 3600000 > now &&
      !w.loginRequired;
    return {
      id: task.id,
      label: task.label,
      reason,
      review,
      login: eligible && !!w.loginRequired,
      value: reason
        ? ""
        : (w.currency || t.currency) + " " + w.history[0].price,
      expires: reason ? undefined : w.history[0].at + w.hours * 3600000,
    };
  });
}
export async function checkDuePrices(j, read, runPrice, step) {
  const t = read();
  const batch = pageBatch(
    (t.watches || []).filter((w) =>
      j.requiredPrices.some((x) => x.id === w.id),
    ),
  );
  for (const [index, task] of j.requiredPrices.entries()) {
    const latest = read();
    const w = latest.watches?.find((x) => x.id === task.id);
    const now = Date.now();
    if (
      !runPrice ||
      task.tried ||
      !w ||
      task.version !== w.version ||
      !canPlanWith(w) ||
      product(w) !== task.product ||
      !quoteState(w, now) ||
      w.next > now ||
      w.date < tripClock(latest, now).date ||
      (w.candidates?.length && w.checked + w.hours * 3600000 > now) ||
      challenged(latest, w, tripClock(latest, now).date)
    )
      continue;
    // Persist intent before handing off to the regular scheduler. Its normal
    // backoff, platform locks, browser consent and per-watch leases still apply.
    task.tried = true;
    step("复查到期报价 · " + (index + 1) + "/" + j.requiredPrices.length);
    try {
      await runPrice(j.code, task.id, false, batch);
    } catch {
      j.notes.push("第 " + (index + 1) + " 项复查未完成，请核对监控状态。");
    }
    step();
  }
}
// Only confirmed totals are shown to the model. No account-specific
// snippets, browser links, candidate prices, or watch identifiers.
export function focusPrices(t, tasks = []) {
  const ready = priceChecklist(t, tasks);
  return ready
    .filter((x) => !x.reason)
    .map((x) => {
      const w = t.watches.find((w) => w.id === x.id),
        q = w.history[0];
      return {
        source: w.platform || "SerpApi",
        kind: w.hotel ? "一间全程房费" : "单程机票",
        name: q.name,
        route: w.hotel ? undefined : [w.from, w.to],
        match: w.match,
        terms: w.terms,
        date: w.date,
        end: w.end,
        adults: w.adults,
        price: q.price,
        currency: w.currency || t.currency,
        expires: new Date(x.expires).toISOString(),
      };
    });
}
