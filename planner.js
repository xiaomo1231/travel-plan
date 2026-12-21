import { days, routes } from "./public/core.js";
import { leg, mins, clock } from "./public/legs.js";

export function criteria(p) {
  const number = (key, max, base = 0) => {
    const n = p[key] === "" || p[key] == null ? base : Number(p[key]);
    if (!Number.isFinite(n) || n < 0 || n > max)
      throw Error("请核对每天的安排与最低评分");
    return n;
  };
  const count = number("count", 15, 4);
  if (!Number.isInteger(count) || !count) throw Error("每天至少安排一个地点");
  const text = (k) =>
    String(p[k] || "")
      .trim()
      .slice(0, 350);
  return {
    via: text("via"),
    endAt: text("endAt"),
    count,
    hotelScore: number("hotelScore", 5),
    foodScore: number("foodScore", 5),
    exception: !!p.exception,
    noRepeat: !!p.noRepeat,
    brunch: !!p.brunch,
    supper: !!p.supper,
    sideTrip: !!p.sideTrip,
    must: text("must"),
    avoid: text("avoid"),
    food: text("mealNotes"),
  };
}
const eats =
  /小吃|火锅|餐|酒家|饭店|面馆|面庄|茶馆|烧烤|咖啡|甜品|人均\s*[¥￥]|推荐菜/;
const indoor = /展馆|展览|美术馆|博物馆|图书馆|茶馆|书店|室内|电影|商场|咖啡/;
const toList = (s) =>
  (s || "")
    .split(/[,，、\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const key = (x) => x.title.replace(/\s/g, "");
export function savedPlans(t) {
  const rules = t.criteria || criteria({});
  const avoid = toList(rules.avoid),
    must = toList(rules.must);
  const favorites = Object.values(t.favorites || {}).flat();
  const candidates = [];
  const seen = new Set();
  for (const source of t.notes.slice(0, 100)) {
    const url = source.text
      .split("\n")
      .find((line) => /^https?:\/\/\S+$/.test(line));
    for (const spot of source.spots || []) {
      const k = key(spot);
      if (!k || k === t.meet || seen.has(k) || avoid.some((a) => k.includes(a)))
        continue;
      seen.add(k);
      const food = eats.test(spot.title + " " + spot.note);
      const hotel = /酒店|民宿|宾馆|客栈|旅舍/.test(k);
      if (hotel) continue;
      const rating = Number(spot.note.match(/评分\s*([0-5](?:\.\d)?)/)?.[1]);
      if (
        food &&
        rules.foodScore &&
        rating < rules.foodScore &&
        !rules.exception
      )
        continue;
      const amount =
        t.currency === "CNY"
          ? Number(spot.note.match(/人均\s*[¥￥](\d+)/)?.[1] || 0)
          : 0;
      candidates.push({
        ...spot,
        food,
        likes: favorites.filter((s) => s === spot.title).length,
        required: must.some((a) => k.includes(a)),
        inside: indoor.test(k),
        cost: amount,
        stay: food ? 60 : 75,
        guide: [
          url,
          food && rules.foodScore && !(rating >= rules.foodScore)
            ? "评分未达标或待查，出发前确认"
            : "",
          spot.note,
        ]
          .filter(Boolean)
          .join("\n"),
      });
      if (candidates.length >= 150) break;
    }
    if (candidates.length >= 150) break;
  }
  if (!candidates.length)
    throw Error("请先在攻略里保存带候选地点的餐馆或景点，也可以调整排除项");
  const results = [];
  for (const [mode, name] of [
    "顺路优先",
    "美食慢逛",
    "雨天室内优先",
  ].entries()) {
    const items = [],
      pool = [...candidates];
    const begin = mins(t.rhythm?.beginAt || (rules.brunch ? "12:00" : "09:30")),
      finish = mins(t.rhythm?.finishAt || "21:30");
    for (let d = 0; d < days(t) && pool.length; d++) {
      const stops = [];
      let travel = 0;
      if (!d && t.meet)
        stops.push({
          title: t.meet,
          d,
          time: clock(begin),
          stay: 25,
          note: "集合后清点行李，寄存安排以已确认的信息为准。",
        });
      const usedMeals = new Set();
      for (let n = 0; n < rules.count && pool.length; n++) {
        const last = stops.at(-1);
        const options = [];
        for (const [index, x] of pool.entries()) {
          const path = last ? leg(t, last, { ...x, d, time: "23:59" }) : null;
          const ride = path?.choice;
          if (
            ride &&
            ((t.rhythm?.single && ride.minutes > t.rhythm.single) ||
              (t.rhythm?.daily && travel + ride.minutes > t.rhythm.daily))
          )
            continue;
          const arrive = last
            ? mins(last.time) +
              last.stay +
              (ride?.minutes ?? 30) +
              (path.pref.buffer ?? 8) +
              (t.rhythm?.rest || 0)
            : begin;
          const meal =
            arrive < 10 * 60 && !rules.brunch
              ? "早"
              : arrive < 15 * 60
                ? "午"
                : arrive < 20 * 60
                  ? "晚"
                  : rules.supper
                    ? "夜"
                    : "";
          const slot =
            meal === "午"
              ? 11 * 60 + 30
              : meal === "晚"
                ? 17 * 60
                : meal === "夜"
                  ? 20 * 60
                  : begin;
          if (x.food && (!meal || usedMeals.has(meal))) continue;
          const start =
            Math.ceil((x.food ? Math.max(slot, arrive) : arrive) / 5) * 5;
          if (start + x.stay > finish) continue;
          const repeated =
            rules.noRepeat &&
            x.food &&
            items.some((y) =>
              ["火锅", "小面", "烧烤", "咖啡", "茶馆"].some(
                (a) => x.title.includes(a) && y.title.includes(a),
              ),
            );
          const score =
            (x.required ? -1500 : 0) -
            Math.min(60, x.likes * 12) +
            (ride?.minutes ?? (last ? 50 : 0)) +
            (start - arrive) * 0.7 +
            (mode === 2 && !x.inside ? 100 : 0) +
            (x.food ? (mode === 1 ? -130 : -35) : 0) +
            (repeated ? 180 : 0) +
            index / 5;
          options.push({ x, score, start, ride, index, meal });
        }
        const next = options.sort((a, b) => a.score - b.score)[0];
        if (!next) break;
        const { x, ride, start, index, meal } = next;
        pool.splice(index, 1);
        if (x.food) usedMeals.add(meal);
        travel += ride?.minutes || 0;
        const note = [last && !ride ? "路程待查，暂留 30 分钟" : "", x.note]
          .filter(Boolean)
          .join(" · ");
        stops.push({
          title: x.title,
          note,
          cost: x.cost,
          stay: x.stay,
          time: clock(start),
          d,
          guide: x.guide,
        });
      }
      items.push(...stops);
    }
    if (!items.some((x) => x.title !== t.meet)) continue;
    const signature = items.map((x) => x.d + x.time + x.title).join("|");
    if (!results.some((x) => x.signature === signature))
      results.push({ signature, name, items });
  }
  if (!results.length)
    throw Error("当前时段和通勤条件排不下收藏地点，请放宽时间限制");
  return results.map(({ name, items }) => ({ name, items }));
}
export function quick(t) {
  if (t.notes.some((x) => x.spots?.length)) {
    try {
      return savedPlans(t);
    } catch (e) {
      if (!t.city.includes("重庆")) throw e;
    }
  }
  const defaults = routes(t);
  if (t.demo && !t.criteria) return defaults;
  const c = t.criteria || criteria({});
  const start = mins(t.rhythm?.beginAt || (c.brunch ? "12:00" : "09:30")),
    end = mins(t.rhythm?.finishAt || "22:00");
  return defaults
    .map((v) => ({
      ...v,
      items: v.items
        .filter(
          (x) =>
            !toList(c.avoid).some((w) => x.title.includes(w)) ||
            x.title === t.meet,
        )
        .flatMap((x, i, a) => {
          const j = a.slice(0, i).filter((y) => y.d === x.d).length;
          const at = start + j * (120 + (t.rhythm?.rest || 0));
          return j < c.count + Number(!x.d && !!t.meet) && at + 45 <= end
            ? [{ ...x, time: clock(at) }]
            : [];
        }),
    }))
    .filter((x) => x.items.length);
}
