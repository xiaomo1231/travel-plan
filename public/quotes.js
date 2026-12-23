const hour = 3600000;
export function canPlanWith(w) {
  return (
    w.active && !w.reference && !w.coupon && (!w.page || w.page === "price")
  );
}
export function watchTitle(w) {
  return [
    w.platform || "SerpApi",
    w.hotel ? w.query : w.from + " → " + w.to,
    w.match,
    w.date + (w.hotel ? " 至 " + w.end : ""),
    w.adults + " 成人",
    ...(w.terms || []),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function quoteState(w, now = Date.now()) {
  const q = w.history?.[0];
  if (w.reference || w.coupon) return "仅作参考";
  if (w.loginRequired) return "复查中断";
  if (w.candidates?.length || w.pendingReview) return "待人工核实";
  if (w.error) return "复查中断";
  if (!q || !Number.isFinite(q.price) || q.price <= 0) return "尚无总价";
  if (
    !(w.hours > 0) ||
    !Number.isFinite(q.at) ||
    q.at > now ||
    now - q.at >= w.hours * hour
  )
    return "报价已过期";
  return "";
}
export function compareQuotes(t, now = Date.now()) {
  const groups = new Map();
  for (const w of t.watches || []) {
    if (quoteState(w, now)) continue;
    const q = w.history[0],
      currency = w.currency || t.currency;
    const label = [
      w.hotel ? w.query : w.from + " → " + w.to,
      w.date + (w.hotel ? " 至 " + w.end : ""),
      w.adults + " 成人",
      currency,
      ...(w.match ? [w.match] : []),
      ...(w.terms || []),
    ].join(" · ");
    const key = JSON.stringify([
      w.hotel,
      w.hotel ? w.query.trim().toLowerCase() : [w.from, w.to],
      w.date,
      w.hotel ? w.end : null,
      w.adults,
      currency,
      (w.match || "").replace(/\s/g, "").toUpperCase(),
      w.terms || [],
    ]);
    if (!groups.has(key))
      groups.set(key, { label, hotel: w.hotel, currency, quotes: [] });
    groups.get(key).quotes.push({
      price: q.price,
      name: q.name,
      match: w.match,
      source: w.platform || "SerpApi",
      detail: q.detail,
      at: q.at,
      expires: q.at + w.hours * hour,
    });
  }
  return [...groups.values()].map((g) => ({
    ...g,
    quotes: g.quotes.sort((a, b) => a.price - b.price),
  }));
}
export function quotePanel(t, esc, stamp) {
  const groups = compareQuotes(t);
  if (!groups.length) return "";
  return (
    '<details class="dispatchHelp"><summary>近期可对照的总价 · ' +
    groups.length +
    " 组</summary><small>按名称或航线、日期、人数、币种、指定房型或航班及所选房价条件归组。请另核对具体房型、行李额、退改和税费。已过期、优惠券和待核实报价不参与。</small>" +
    groups
      .map(
        (g) =>
          "<h3>" +
          esc(g.label) +
          "</h3>" +
          g.quotes
            .map(
              (q, i) =>
                '<div class="entry"><strong>' +
                esc(q.source) +
                "　" +
                q.price +
                "</strong>　" +
                (i
                  ? "多 " + (q.price - g.quotes[0].price).toFixed(2)
                  : g.hotel
                    ? "每间全程"
                    : "单程报价") +
                "<p>" +
                esc([q.name, q.match, q.detail].filter(Boolean).join(" · ")) +
                "</p><small>" +
                stamp(q.at) +
                " 记录 · " +
                stamp(q.expires) +
                " 后待更新</small></div>",
            )
            .join(""),
      )
      .join("") +
    "</details>"
  );
}
export function lodgingInputs(t, now = Date.now()) {
  return (t.lodging || []).map((row) => {
    if (!row.watch) return row;
    const w = t.watches?.find((x) => x.id === row.watch);
    if (!w) return { ...row, stale: "已移除原监控" };
    const reason = quoteState(w, now),
      q = w.history?.[0];
    if (reason) return { ...row, stale: reason };
    if (
      !w.hotel ||
      w.date !== (row.range?.from || t.start) ||
      w.end !== (row.range?.until || t.end) ||
      w.date === w.end ||
      q.name !== row.product ||
      t.currency !== (w.currency || t.currency)
    )
      return { ...row, stale: "日期、币种或酒店有变化" };
    const nights = (Date.parse(w.end) - Date.parse(w.date)) / 86400000;
    return {
      ...row,
      night: q.price / nights,
      quoteAt: q.at,
      quoteTotal: q.price,
      source: w.platform || "SerpApi",
      detail: q.detail,
    };
  });
}
export function movement(w) {
  const [current, prior] = w.history || [];
  if (
    !prior ||
    w.reference ||
    w.coupon ||
    !current.name ||
    current.name !== prior.name ||
    !prior.price
  )
    return null;
  if (!w.hotel && !w.page && current.detail !== prior.detail) return null;
  if (w.page && current.detail !== prior.detail) return null;
  const change = Math.round((current.price - prior.price) * 100) / 100;
  return {
    change,
    percent: Math.trunc((10000 * change) / prior.price) / 100,
    previous: prior.price,
    at: current.at,
  };
}
export function priceSnapshot(t, now = Date.now()) {
  return (t.watches || [])
    .filter((w) => !quoteState(w, now))
    .map((w) => {
      const q = w.history[0];
      return {
        id: w.id,
        name: q.name,
        price: q.price,
        at: q.at,
        currency: w.currency || t.currency,
        detail: q.detail,
      };
    });
}
export function priceWarning(t, snapshot, now = Date.now()) {
  if (!snapshot?.length) return "";
  const current = priceSnapshot(t, now);
  const changed = snapshot.filter(
    (x) =>
      !current.some(
        (q) =>
          q.id === x.id &&
          q.name === x.name &&
          q.price === x.price &&
          q.currency === x.currency &&
          q.detail === x.detail,
      ),
  );
  return changed.length
    ? changed.length + " 项规划时参考的总价已有变化或失效，请重新核价。"
    : "";
}
