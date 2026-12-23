import { day, days } from "./core.js";

// Hotel dates are local calendar dates. Checkout belongs to the next booking.
export function period(t, row) {
  const b = row.block || row.range;
  const from = b?.from || t.start,
    until = b?.until || t.end;
  const index = (s) => (Date.parse(s) - Date.parse(t.start)) / 86400000;
  const start = index(from),
    end = index(until);
  return {
    from,
    until,
    start,
    end,
    nights: end - start,
    city: row.block?.city || t.city,
    size:
      row.block && !row.block.all
        ? row.block.people.length + row.block.extra
        : t.size,
  };
}
export function scheduled(t, d) {
  const rows = (t.lodging || []).filter((x) => x.block);
  if (!rows.length)
    return (t.lodging || []).filter((x) => x.id === t.stayId && x.base);
  return rows
    .filter((x) => {
      const { start, end } = period(t, x);
      return d == null || (d >= start && d <= end);
    })
    .sort(
      (a, b) =>
        a.block.from.localeCompare(b.block.from) ||
        a.block.city.localeCompare(b.block.city),
    );
}
export function mine(row, me) {
  return !row.block || row.block.all || row.block.people.includes(me);
}
export function nightSheet(t) {
  const rows = scheduled(t);
  return Array.from({ length: days(t) - 1 }, (_, d) => {
    const date = day(t, d);
    const list = rows.filter((x) => {
      const b = period(t, x);
      return b.start <= d && d < b.end;
    });
    const covered = list.reduce((n, x) => n + period(t, x).size, 0);
    const missing = t.members.filter((m) => !list.some((x) => mine(x, m.id)));
    return { d, date, list, covered, missing };
  });
}
export function changeover(t, d, person) {
  const selected = scheduled(t, d).filter(
    (x) => x.block && (!person || mine(x, person)),
  );
  const out = selected.filter((x) => period(t, x).end === d);
  const back = selected.filter((x) => period(t, x).start === d);
  if (!out.length || !back.length) return "";
  const city = (rows) => [...new Set(rows.map((x) => x.block.city))].join("、");
  return city(out) === city(back)
    ? "今天换住处，退房前确认行李交接和新住处寄存。"
    : city(out) + " → " + city(back) + "，退房前确认行李、车站和跨城车次。";
}
export function groupBase(t, d) {
  const rows = scheduled(t, d);
  return rows.find(
    (x) => x.base && period(t, x).start === d && (!x.block || x.block.all),
  );
}
export function routeCity(t, d) {
  if (!Number.isInteger(d)) return t.city;
  const cities = [
    ...new Set(
      scheduled(t, d)
        .filter((x) => x.block)
        .map((x) => x.block.city),
    ),
  ];
  return cities.length > 1 ? "" : cities[0] || t.city;
}
export function billKey(row) {
  const b = row?.block;
  return b
    ? JSON.stringify([
        row.id,
        b.from,
        b.until,
        row.rooms,
        b.all,
        [...b.people].sort(),
        b.extra,
      ])
    : "";
}
// Count overlaps only for people actually assigned on both sides. An
// unnamed bed does not prove which party will take the transfer.
export function transfersForDay(t, d) {
  const rows = scheduled(t, d).filter((x) => x.block);
  const from = rows.filter((x) => period(t, x).end === d);
  const to = rows.filter((x) => period(t, x).start === d);
  if (!from.length || !to.length) return null;
  const moves = [];
  for (const a of from)
    for (const b of to) {
      const count = a.block.all
        ? period(t, b).size
        : b.block.all
          ? period(t, a).size
          : a.block.people.filter((id) => b.block.people.includes(id)).length;
      if (!count) continue;
      const cross = a.block.city !== b.block.city;
      const same = !cross && a.title === b.title;
      moves.push({
        from: a.title,
        to: b.title,
        origin: a.block.city,
        destination: b.block.city,
        count,
        cross,
        same,
        checkout: a.block.outAt || null,
        checkin: b.block.inAt || null,
        oldStorage: a.block.bags || "待确认",
        newStorage: b.block.bags || "待确认",
      });
    }
  const known = moves.reduce((n, x) => n + x.count, 0);
  const unmatched = (list) =>
    Math.max(0, list.reduce((n, x) => n + period(t, x).size, 0) - known);
  return { moves, unpairedOut: unmatched(from), unpairedIn: unmatched(to) };
}
export function handoffLines(flow) {
  if (!flow) return [];
  const lines = flow.moves.map((m) => {
    const route =
      m.origin +
      " " +
      m.from +
      " → " +
      (m.cross ? m.destination + " " : "") +
      m.to;
    if (m.same)
      return m.count + " 人 · " + route + "，请前台确认续房和是否需换房。";
    const bounds = [
      m.checkout ? m.checkout + " 前退房" : "退房时间待查",
      m.checkin ? m.checkin + " 起入住" : "入住时间待查",
    ];
    const next =
      m.newStorage === "可寄存"
        ? "可先去新住处寄存，核对前台开放时间"
        : m.newStorage === "不可寄存"
          ? "新住处不寄存，另查中途寄存点和取件时间"
          : "请先问新住处能否提前寄存";
    return (
      m.count +
      " 人 · " +
      route +
      "。" +
      bounds.join("，") +
      "。" +
      (m.cross ? "换城前带走行李，核对班次和车站。" : "") +
      next +
      "。"
    );
  });
  if (flow.unpairedIn || flow.unpairedOut)
    lines.push(
      "另有退房 " +
        flow.unpairedOut +
        " 人、入住 " +
        flow.unpairedIn +
        " 人尚未对应，请核对临时离队、新加入或未指名的床位。",
    );
  return lines;
}
