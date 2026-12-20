import { day } from "./core.js";
import { dayList, mins, clock, leg, straight, legKey } from "./legs.js";
import { coords } from "./map.js";
export function baggage(t, p) {
  const all = dayList(t, +p.d);
  const first = all[0],
    second = all[1],
    last = all.at(-1);
  if (!second) throw Error("请先排好集合点和下一站");
  const watch = t.watches?.find((w) => w.id === p.hotel && w.hotel),
    quote = watch?.history[0];
  const anchor = t.items.find((x) => x.id === p.hotel);
  const hotel = {
    id: "hotel-" + p.hotel,
    title:
      quote?.name || String(p.hotelName || anchor?.title || "").slice(0, 100),
    loc: quote?.loc || (anchor && coords(anchor, t)),
    time: last.time,
    d: first.d,
  };
  if (!hotel.loc || !hotel.title)
    throw Error("请选择有坐标的酒店报价或已标点的酒店附近地标");
  if (
    ![p.checkin, p.deadline].every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x))
  )
    throw Error("需要入住与取件时间");
  const checkin = mins(p.checkin),
    deadline = mins(p.deadline);
  const start = mins(first.time),
    target = mins(second.time);
  const gap = t.traffic?.buffer ?? 8;
  const leave = start + (+p.meetMinutes || 0);
  const arrive = mins(last.time) + (last.stay ?? 45);
  function trip(a, b) {
    const delta = straight(coords(a, t), coords(b, t));
    if (delta == null) throw Error("请先为首站、第二站和最后一站标点");
    if (delta < 50)
      return { mode: "walk", time: 0, desc: "同一位置，未计楼内移动", cost: 0 };
    const l = leg(t, a, b);
    const c =
      l.options.find((x) => x.mode === "walk" && x.minutes <= 12) ||
      l.options.find((x) => x.mode === "taxi") ||
      l.choice;
    if (c)
      return {
        mode: c.mode,
        time: c.minutes,
        desc:
          (c.mode === "walk" ? "步行" : c.mode === "taxi" ? "打车" : "公交") +
          " " +
          c.minutes +
          " 分钟",
        cost: c.currency === t.currency || !c.total ? c.total : null,
      };
    const time = Math.ceil((delta * 1.5) / 300) + 10;
    return {
      time,
      desc: "粗估 " + time + " 分钟（直线 × 1.5，18 km/h 加 10 分钟）",
      rough: true,
      cost: null,
    };
  }
  const [toHotel, toPlay, direct, back, end] = [
    trip(first, hotel),
    trip(hotel, second),
    trip(first, second),
    trip(last, first),
    trip(last, hotel),
  ];
  const hotelAt = leave + toHotel.time + gap,
    canCheckin = hotelAt >= checkin,
    wait = canCheckin || p.early === "已确认能寄存" ? 0 : checkin - hotelAt;
  const use = canCheckin || wait > 0 ? "办理入住" : "前台寄存";
  const service = use === "办理入住" ? 20 : 12;
  const after = hotelAt + service + wait;
  const late = Math.max(0, after + toPlay.time + gap - target);
  const getAt = arrive + back.time + gap;
  const cost = (legs) =>
    legs.some((l) => l.cost == null)
      ? null
      : +legs.reduce((a, l) => a + l.cost, 0).toFixed(2);
  const a = [toHotel, toPlay, end],
    b = [direct, back, toHotel];
  const fast = toHotel.time + toPlay.time + wait + service + end.time + gap * 3,
    station = direct.time + back.time + toHotel.time + 25 + gap * 3;
  const manual = !quote && +p.manualPrice > 0 ? +p.manualPrice : null;
  if (!quote && !!p.manualPrice !== !!p.manualTarget)
    throw Error("请同时填写实价与可接受上限，或同时留空");
  const above = quote
    ? quote.price > watch.target
    : manual && manual > +p.manualTarget;
  const uncertain =
    watch &&
    (watch.date !== day(t, first.d) ||
      p.reviewed !== quote.at ||
      watch.error ||
      Date.now() - quote.at > 3600000 * watch.hours);
  const recommend = above
    ? "报价高于目标，先确认是否仍选这家酒店。"
    : uncertain
      ? "报价可能过期，请重新查价。"
      : late > 0 && getAt + 10 > deadline
        ? "两个方案都有时间冲突，建议改约或在游玩区另找寄存点。"
        : late > 0
          ? "先去酒店会压缩游玩时间，考虑在车站寄存。"
          : getAt + 10 > deadline
            ? "回站可能错过取件，优先考虑酒店。"
            : fast <= station
              ? "酒店方案少折返，优先确认酒店。"
              : "比较两边交通费与寄存费，再选更合适的地点。";
  return {
    gap,
    manual,
    hotelEnd: arrive + end.time + gap,
    stationEnd: getAt + 10 + toHotel.time + gap,
    hotel,
    watch,
    quote,
    above,
    uncertain,
    first,
    second,
    last,
    all,
    a,
    b,
    fast,
    station,
    late,
    leave,
    service,
    canCheckin,
    hotelAt,
    wait,
    use,
    getAt,
    deadline,
    recommend,
    after,
    hotelCost: cost(a),
    stationCost: cost(b),
    stationLate: Math.max(0, leave + 15 + direct.time + gap - target),
    rough: [...a, ...b].some((x) => x.rough),
  };
}
export function applyBag(t, p, mode, make) {
  const v = baggage(t, p);
  const {
    first,
    all,
    last,
    hotel,
    leave,
    getAt,
    deadline,
    hotelAt,
    service,
    use,
    wait,
  } = v;
  if (
    all.some((x) => x.bag) ||
    first.done ||
    !Number.isInteger(+p.meetMinutes) ||
    +p.meetMinutes < 1 ||
    +p.meetMinutes > 240
  )
    throw Error("首站已完成、当天已有寄存安排或集合时间无效");
  if (
    v.above ||
    v.uncertain ||
    (mode === "hotel" && (v.late || hotelAt >= 1440)) ||
    (mode === "station" &&
      (getAt + 10 > deadline || v.stationLate || getAt >= 1440))
  )
    throw Error("有时间冲突或报价待确认，请先核对并调整");
  first.stay = +p.meetMinutes + (mode === "station" ? 15 : 0);
  first.note =
    mode === "station"
      ? "集合后按寄存指南存包，确认所有人已存好并记下取件期限。"
      : "先集合清点行李，再一起前往" + hotel.title + "。";
  const point =
    mode === "station"
      ? {
          title: "取件 · " + first.title,
          loc: coords(first, t),
          time: clock(getAt),
          stay: 10,
          note:
            "取件截止按 " +
            clock(deadline) +
            " 预留，取齐后前往 " +
            hotel.title,
        }
      : {
          title: use + " · " + hotel.title,
          loc: hotel.loc,
          time: clock(hotelAt),
          stay: service + wait,
          note:
            (wait ? "等到 " + p.checkin + " 再办理。" : "") +
            (use === "前台寄存"
              ? "已确认提前寄存，保存凭据，入住时记得领取。"
              : "先安顿行李，再出门。"),
        };
  if (mode === "station" && getAt <= mins(last.time))
    throw Error("请先核对最后一站停留时间");
  const finish = mode === "station" ? v.stationEnd : v.hotelEnd;
  if (finish >= 1440) throw Error("回酒店时间跨日，请单独规划次日行程");
  const inserted = { ...make({ ...point, d: first.d }, t), bag: true };
  t.items.push(inserted);
  const finalStop = {
    ...make(
      {
        title:
          (mode === "station" || use === "前台寄存" ? "入住 · " : "返回 · ") +
          hotel.title,
        d: first.d,
        time: clock(finish),
        loc: hotel.loc,
        stay: 20,
        note:
          mode === "hotel" && use === "前台寄存"
            ? "凭前台寄存凭据领取行李，再办理入住。"
            : "核对预订、房型及同行人证件。",
      },
      t,
    ),
    bag: true,
  };
  t.items.push(finalStop);
  const links =
    mode === "station"
      ? [
          [first, v.second],
          [last, inserted],
          [inserted, finalStop],
        ]
      : [
          [first, inserted],
          [inserted, v.second],
          [last, finalStop],
        ];
  t.legs ??= {};
  links.forEach(([a, b], i) => {
    const step = (mode === "hotel" ? v.a : v.b)[i];
    const key = legKey(t, a, b);
    const entry = (t.legs[key] ??= {});
    entry.mode = step.mode || "taxi";
    if (step.rough)
      entry.data = {
        taxi: {
          minutes: Math.max(1, step.time - (t.traffic?.pickup ?? 10)),
          price: null,
          source: "仅为直线粗估，请重算",
          steps: [step.desc],
        },
      };
  });
}
