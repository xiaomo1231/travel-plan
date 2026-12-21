import { cents } from "./expenses.js";
// Each pool shares rooms only within that pool. Use exact occupancy unless an extra bed is explicitly allowed.
export function rooms(t, p) {
  const pools = String(p.pools || "")
    .split(/[\s,，、]+/)
    .filter(Boolean)
    .map(Number);
  const couples = Number(p.couples || 0),
    singles = Number(p.singles || 0);
  if (
    ![couples, singles, ...pools].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 100,
    ) ||
    pools.some((n) => n === 0) ||
    pools.length > 100 ||
    pools.reduce((s, n) => s + n, 2 * couples + singles) !== t.size
  )
    throw Error("独住人数、同行组合和拼房组人数相加需为 " + t.size + " 人");
  const cost = (k) => (p[k] ? cents(p[k]) : 0);
  const one = cost("one"),
    two = cost("two"),
    family = cost("family"),
    pair = cost("pair"),
    flat = cost("flat");
  const out = [];
  function pool(n) {
    const memo = [{ cost: 0, units: 0, counts: [0, 0, 0] }];
    for (let i = 1; i <= n; i++) {
      const candidates = [];
      for (const [j, price] of [one, two, family].entries()) {
        if (!price || (!p.spare && i < j + 1)) continue;
        const prev = memo[Math.max(i - j - 1, 0)];
        if (!prev) continue;
        const counts = [...prev.counts];
        counts[j]++;
        candidates.push({
          cost: prev.cost + price,
          counts,
          units: prev.units + 1,
        });
      }
      memo.push(
        candidates.sort((a, b) => a.cost - b.cost || a.units - b.units)[0],
      );
    }
    return memo[n];
  }
  const groups = pools.filter(Boolean).map(pool);
  const solo = p.spare
    ? pool(1)
    : one
      ? { cost: one, counts: [1, 0, 0], units: 1 }
      : null;
  if ((!singles || solo) && (!couples || pair) && groups.every(Boolean)) {
    const parts = [];
    const describe = (v) =>
      v.counts
        .map((n, i) => (n ? ["单人房", "双床房", "三人房"][i] + " × " + n : ""))
        .filter(Boolean)
        .join("、");
    if (couples) parts.push("固定两人同住 · 大床房 × " + couples);
    if (singles) parts.push("独住 " + singles + " 人 · 每人 " + describe(solo));
    groups.forEach((g, i) =>
      parts.push("第 " + (i + 1) + " 组 " + pools[i] + " 人 · " + describe(g)),
    );
    out.push({
      type: "酒店组合",
      detail: parts.join(" / "),
      units: couples + singles + groups.reduce((s, g) => s + g.units, 0),
      nightly:
        couples * pair +
        singles * (solo?.cost || 0) +
        groups.reduce((s, g) => s + g.cost, 0),
    });
  }
  if (flat) {
    const bedrooms = Number(p.bedrooms),
      max = Number(p.capacity);
    if (![bedrooms, max].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
      throw Error("请核对每套民宿的卧室数和可住人数");
    if (couples && max < 2) {
      if (out.length) return out;
      throw Error("民宿人数上限不能容纳固定两人组合");
    }
    const people = t.size - couples * 2;
    // A couple occupies one private bedroom. Limit both guests and rooms per apartment.
    const pairLimit = Math.min(bedrooms, Math.floor(max / 2));
    const units = Math.max(
      Math.ceil(t.size / max),
      Math.ceil((people + couples) / bedrooms),
      couples ? Math.ceil(couples / pairLimit) : 0,
    );
    let left = couples,
      other = people;
    const parts = [];
    // Spread pairs across apartments so a full guest cap cannot leave bedrooms stranded.
    for (let remaining = units; remaining > 0; remaining--) {
      const duos = Math.ceil(left / remaining);
      const alone = Math.min(other, bedrooms - duos, max - 2 * duos);
      left -= duos;
      other -= alone;
      parts.push(
        (duos ? duos + " 对同住" : "") +
          (duos && alone ? "、" : "") +
          (alone ? alone + " 人独立卧室" : ""),
      );
    }
    if (left || other) throw Error("人数与可住上限不匹配");
    out.push({
      type: "整套民宿",
      units: parts.length,
      nightly: flat * parts.length,
      detail: parts.map((v, i) => "第 " + (i + 1) + " 套 · " + v).join(" / "),
    });
  }
  if (!out.length)
    throw Error("这些报价无法满足分房条件，请补齐房价或调整拼房限制");
  return out.sort((a, b) => a.nightly - b.nightly);
}
