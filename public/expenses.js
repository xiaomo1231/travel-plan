// Shared validation for the bill form, offline drafts and the server.
export function cents(value) {
  const v = String(value ?? "").trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(v))
    throw Error("金额需为正数，最多两位小数");
  const [a, b = ""] = v.split(".");
  return Number(a) * 100 + Number(b.padEnd(2, "0"));
}
export function expense(t, p) {
  const member = (id) => t.members.some((m) => m.id === id);
  const amount = cents(p.amount);
  if (
    !amount ||
    !member(p.payer) ||
    !Array.isArray(p.who) ||
    !p.who.length ||
    !p.who.every(member) ||
    new Set(p.who).size !== p.who.length
  )
    throw Error("请核对金额、付款人和参与人");
  const title = String(p.title || "")
    .trim()
    .slice(0, 120);
  if (!title) throw Error("请输入消费项目");
  const b = { title, payer: p.payer, cents: amount, who: p.who };
  for (const key of ["paid", "owed"]) {
    if (!p[key]) continue;
    const entries = Object.entries(p[key])
      .filter(([, v]) => v !== "" && v != null)
      .map(([id, v]) => [id, cents(v)])
      .filter(([, n]) => n > 0);
    if (!entries.length) continue;
    if (
      entries.some(([id]) => !member(id)) ||
      entries.reduce((sum, [, n]) => sum + n, 0) !== amount
    )
      throw Error(
        (key === "paid" ? "各人实付" : "各人分摊") + "合计必须等于账单金额",
      );
    b[key] = Object.fromEntries(entries);
    if (key === "paid") b.payer = entries[0][0];
    else b.who = entries.map(([id]) => id);
  }
  if (p.originalCurrency || p.originalAmount) {
    const currency = String(p.originalCurrency || "").toUpperCase();
    if (
      !/^[A-Z]{3}$/.test(currency) ||
      currency === t.currency ||
      !cents(p.originalAmount)
    )
      throw Error("请填写不同的三字币种和原币金额");
    b.original = { currency, cents: cents(p.originalAmount) };
  }
  if (p.category) b.category = String(p.category).slice(0, 16);
  if (p.spentOn) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(p.spentOn) ||
      !Number.isFinite(Date.parse(p.spentOn))
    )
      throw Error("请核对消费日期");
    b.spentOn = p.spentOn;
  }
  return b;
}
