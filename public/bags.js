import { groupBase, scheduled } from "./nights.js";
import { quoteState } from "./quotes.js";
import { day } from "./core.js";
import { plan, dayList, mins, clock, leg, straight, legKey } from "./legs.js";
import { coords } from "./map.js";
export function baggage(t, p) {
  const all = dayList(t, +p.d);
  const first = all[0],
    second = all[1],
    last = all.at(-1);
  if (!second) throw Error("请先排好集合点和下一站");
  const house = groupBase(t, first.d),
    base = house && p.hotel === "stay-" + house.id ? house : null;
  if (String(p.hotel).startsWith("stay-") && !base)
    throw Error("计划住处或入住名单已变动，请重新选择");
  const watch = t.watches?.find(
      (w) => w.id === (base?.watch || p.hotel) && w.hotel,
    ),
    quote = watch?.history[0];
  const anchor = t.items.find((x) => x.id === p.hotel);
  const hotel = {
    id: "hotel-" + p.hotel,
    title:
      (base
        ? base.base.nearby
          ? base.title + "（按" + base.base.name + "附近估算）"
          : base.base.name
        : "") ||
      quote?.name ||
      String(p.hotelName || anchor?.title || "").slice(0, 100),
    loc: base?.base.loc || quote?.loc || (anchor && coords(anchor, t)),
    time: last.time,
    d: first.d,
  };
  if (!hotel.loc || !hotel.title)
    throw Error("请选择有坐标的酒店报价或已标点的酒店附近地标");
  if (
    ![p.checkin, p.deadline].every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x))
  )
    throw Error("需要入住与取件时间");
  if ((base?.watch && !watch) || (watch && !quote))
    throw Error("尚无可核实的酒店报价");
  const checkin = mins(p.checkin),
    deadline = mins(p.deadline);
  const start = mins(first.time),
    target = mins(second.time);
  const gap = t.traffic?.buffer ?? 8;
  const leave = start + (+p.meetMinutes || 0) + (t.rhythm?.rest || 0);
  const firstLeg = plan(t, first.d).legs[0];
  const arrive = mins(last.time) + (last.stay ?? 45);
  function trip(a, b) {
    const delta = straight(coords(a, t), coords(b, t));
    if (delta == null) throw Error("请先为首站、第二站和最后一站标点");
    if (delta < 50)
      return { mode: "walk", time: 0, desc: "同一位置，未计楼内移动", cost: 0 };
    const sameRoute =
      a === first &&
      (b === second || straight(coords(second, t), coords(b, t)) === 0);
    const l = sameRoute ? firstLeg : leg(t, a, b);
    const c =
      (sameRoute && l.choice) ||
      l.options.find((x) => x.mode === "walk" && x.minutes <= 12) ||
      l.options.find((x) => x.mode === "taxi") ||
      l.choice;
    if (c)
      return {
        mode: c.mode,
        time: c.minutes,
        desc:
          (c.mode === "walk"
            ? "步行"
            : c.mode === "taxi"
              ? "打车"
              : "公共交通") +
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
  if (
    !quote &&
    (!!p.manualPrice !== !!p.manualTarget ||
      (p.manualPrice && !(+p.manualPrice > 0 && +p.manualTarget > 0)))
  )
    throw Error("请同时填写实价与可接受上限，或同时留空");
  const above = quote
    ? quote.price > watch.target
    : manual && manual > +p.manualTarget;
  const uncertain =
    watch &&
    (!!quoteState(watch) ||
      (base && (quote.name !== base.product || watch.end !== t.end)) ||
      watch.candidates?.length > 0 ||
      watch.date !== day(t, first.d) ||
      p.reviewed !== quote.at ||
      watch.error ||
      Date.now() - quote.at > 3600000 * watch.hours);
  const stationLate = Math.max(0, leave + 15 + direct.time + gap - target);
  const hotelEnd = arrive + end.time + gap,
    stationEnd = getAt + 10 + toHotel.time + gap;
  const options = [];
  if (!above && !uncertain) {
    if (!late && hotelEnd < 1440) options.push("hotel");
    if (!stationLate && getAt + 10 <= deadline && stationEnd < 1440)
      options.push("station");
  }
  if (options.length === 2 && station < fast) options.reverse();
  const recommend = above
    ? "房价超预算，先换酒店或确认价格"
    : uncertain
      ? "房价已变动或待核实，请重新查价"
      : !options.length
        ? wait && p.early === "尚未确认" && late <= wait + 8 && hotelEnd < 1440
          ? "先问前台能否提前寄存，否则另找寄存点"
          : "两条路线都赶不上，改在游玩区寄存"
        : options[0] === "hotel"
          ? "先去酒店" + (use === "前台寄存" ? "寄存" : "办理入住")
          : "先在集合点寄存，晚上回来取件";
  return {
    gap,
    manual,
    hotelEnd,
    stationEnd,
    options,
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
    stationLate,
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
  const oldStay = first.stay;
  first.stay = +p.meetMinutes + (mode === "station" ? 15 : 0);
  first.note =
    mode === "station"
      ? "先在集合点寄存，" +
        clock(getAt) +
        " 回来取件，" +
        clock(deadline) +
        " 前取完。"
      : clock(leave) + " 集合出发，去" + hotel.title + use + "。";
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
    if (
      i === 0 &&
      !step.rough &&
      straight(coords(b, t), coords(v.second, t)) === 0
    ) {
      const data =
        t.legs[legKey(t, { ...first, stay: oldStay }, v.second)]?.data;
      if (data) entry.data = data;
    }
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

export function verdict(v, pick) {
  const mode = v.options.includes(pick) ? pick : v.options[0];
  if (!mode)
    return {
      title: v.recommend,
      why: "下一站与取件截止时间都要满足，暂不改动行程。",
    };
  const hotel = mode === "hotel";
  const title = hotel
    ? (v.use === "前台寄存" ? "先去酒店寄存" : "先去酒店入住") +
      "，约 " +
      clock(v.hotelAt) +
      " 到店"
    : "先在集合点寄存，" + clock(v.getAt) + " 回来取件";
  const saving = hotel ? v.station - v.fast : v.fast - v.station;
  const why =
    hotel && v.getAt + 10 > v.deadline
      ? "回站取完约 " +
        clock(v.getAt + 10) +
        "，会错过 " +
        clock(v.deadline) +
        " 的取件期限。"
      : !hotel && v.late
        ? "先到酒店会让下一站晚 " + v.late + " 分钟。"
        : saving > 0
          ? "预计节省 " + saving + " 分钟。"
          : hotel
            ? "免去晚间折返取件。"
            : "可直接前往下一站。";
  const when = hotel
    ? clock(v.leave) +
      " 出发，" +
      v.a[0].desc +
      "。" +
      (v.wait ? "需等待 " + v.wait + " 分钟，" : "") +
      clock(v.after) +
      " 离店。"
    : "请现场确认空柜、尺寸与取件时间。";
  return {
    title,
    why:
      v.hotel.title +
      " · " +
      when +
      why +
      (v.rough ? "部分路段按直线粗估。" : ""),
  };
}
export function bagKey(v) {
  return JSON.stringify([
    v.first.id,
    v.second.id,
    v.last.id,
    v.quote?.at,
    v.deadline,
    v.hotel.title,
    v.leave,
    v.hotelAt,
    v.after,
    v.getAt,
    v.hotelEnd,
    v.stationEnd,
    v.late,
    v.stationLate,
    v.options,
    v.hotelCost,
    v.stationCost,
    v.fast,
    v.station,
  ]);
}
export function bagResult(t, x) {
  if (!x || x.bag || x.done) return null;
  const saved = t.bagAdvice?.[x.d];
  const demo =
    (!saved || saved.first !== x.id) &&
    !scheduled(t, x.d).length &&
    t.demo &&
    x.note === "全员集合，确认行李寄存" &&
    x.title.includes("重庆北站北广场");
  if (!demo && saved?.first !== x.id) return null;
  const items = dayList(t, x.d);
  if (items[0]?.id !== x.id || items.some((i) => i.bag)) return null;
  if (demo && items[1]?.title !== "解放碑步行街") return null;
  const p = demo
    ? {
        d: x.d,
        hotel: items[1].id,
        hotelName: "解放碑附近酒店",
        checkin: "14:00",
        deadline: "21:00",
        early: "已确认能寄存",
        meetMinutes: 15,
      }
    : saved.input;
  try {
    const v = baggage(t, p);
    const ai =
      !demo &&
      saved?.pick &&
      saved.key === bagKey(v) &&
      v.options.includes(saved.pick);
    const answer = verdict(v, ai ? saved.pick : null);
    if (demo)
      answer.title = answer.title.replace("先去酒店", "先去解放碑附近酒店");
    return {
      ...answer,
      source: demo
        ? "示例推算 · 假设解放碑附近的酒店允许提前寄存，取件截止为 21:00，出发前需核实"
        : ai
          ? "AI 建议 · 已核对时间限制"
          : saved.aiFailed
            ? "模型未给出有效选择，已按时间推算"
            : "按时间推算",
      demo,
    };
  } catch {
    return null;
  }
}
