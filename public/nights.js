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
