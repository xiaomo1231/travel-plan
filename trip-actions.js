import { createHash, randomUUID } from "node:crypto";
import { lockedStop, swapKey } from "./public/outing.js";
import {
  rainKey,
  rainTrial,
  evidence,
  support,
  venueNotes,
  venueWarnings,
} from "./public/review.js";
import { billKey } from "./public/nights.js";
import { day, days, settle } from "./public/core.js";
import {
  meetFor,
  types,
  checkParty,
  updateParty,
  stopParty,
} from "./public/field.js";
import { mins } from "./public/legs.js";
import { cents, expense } from "./public/expenses.js";
import { rooms } from "./public/rooms.js";

export function saveRainVariant(t, d, person, expected, now = Date.now()) {
  if (!Number.isInteger(d) || d < 0 || d >= days(t))
    throw Error("请核对行程天数");
  const trial = rainTrial(t, t.items, d, now);
  if (!trial || expected !== rainKey(trial))
    throw Error("预报或行程已变化，请重新查看避雨试排。");
  const stamp = routeStamp(t, { d });
  const list = (t.variants ??= []);
  if (
    list.some(
      (x) => x.d === d && x.rain?.stamp === stamp && x.rain?.idea === expected,
    )
  )
    throw Error("已有相同的避雨备选。");
  if (list.length >= 60) throw Error("备选已满，请先移除不用的方案。");
  const items = t.items
    .filter((s) => s.d === d)
    .map((x) => {
      const v = trial.shifts.find(
        (s) => s.title === x.title && s.from === x.time,
      );
      return { ...x, id: randomUUID(), time: v?.to || x.time };
    })
    .sort((a, b) => a.time.localeCompare(b.time));
  list.unshift({
    id: randomUUID(),
    d,
    title: "避雨试排 · " + trial.improvements.length + " 站错开降雨高峰",
    items,
    by: person,
    votes: [],
    at: now,
    rain: { stamp, idea: expected, checked: trial.checked },
  });
}
export function routeStamp(t, stop) {
  return createHash("sha256").update(swapKey(t, stop.d)).digest("hex");
}
// Preserve discussion, but never keep asking the captain to approve a stale
// proposal after a check-in, route recalculation or a change of date.
export function retireIdeas(t) {
  const stamps = new Map();
  const changed = (stop, stamp) => {
    if (!stamp) return false;
    if (!stamps.has(stop.d)) stamps.set(stop.d, routeStamp(t, stop));
    return stamp !== stamps.get(stop.d);
  };
  for (const x of t.ideas || []) {
    if (x.status) continue;
    const s = t.items.find((v) => v.id === x.old.id);
    if (
      !s ||
      s.done ||
      s.title !== x.old.title ||
      s.time !== x.old.time ||
      s.d !== x.old.d ||
      changed(s, x.stamp) ||
      changed(x.alt, x.targetStamp) ||
      lockedStop(t, s, !x.around)
    )
      x.status = "原安排有变，请重新提议";
  }
}
// Only the server can attach source links to a suggestion.
export function makeIdea(t, me, id, old, alt, why, around) {
  const reason = lockedStop(t, old, !around);
  if (reason) throw Error(reason);
  if (alt.title === old.title && alt.time === old.time && alt.d === old.d)
    throw Error("请填写不同的地点或时间");
  if (
    (t.ideas || []).some(
      (x) =>
        !x.status &&
        x.old.id === old.id &&
        x.alt.title === alt.title &&
        x.alt.time === alt.time &&
        x.alt.d === alt.d,
    )
  )
    throw Error("已有相同替代方案，请直接赞同");
  const venue = venueNotes({ notes: t.notes || [] }).find(
    (v) => v.title === alt.title,
  );
  const warnings = venueWarnings(t, alt, venue);
  if (venue?.disagree) warnings.push("同名资料的评分或人均有差异，请核对分店");
  const sources = support(evidence(t), alt)
    .related.filter((x) => x.cues)
    .slice(0, 3)
    .map(({ url, platform, title, at, ad, times }) => ({
      url,
      platform,
      title,
      at,
      ad,
      times,
    }));
  return {
    id,
    by: me,
    old: structuredClone(old),
    alt,
    why,
    around,
    warnings,
    sources,
    stamp: routeStamp(t, old),
    ...(alt.d !== old.d ? { targetStamp: routeStamp(t, alt) } : {}),
    votes: [],
    comments: [],
  };
}

// All writes run inside the trip's authenticated revision check in server.js.
export function tripAction(
  t,
  me,
  a,
  p,
  { cap, uid, item, check, required, backup },
) {
  const member = (id) => t.members.some((m) => m.id === id);
  const captain = () => check(cap, "仅队长可决定这项变更");
  const dateIndex = () => {
    const d = +p.d;
    check(Number.isInteger(d) && d >= 0 && d < days(t));
    return d;
  };
  const locate = (list) => {
    const x = list?.find((v) => v.id === p.id);
    check(x, "内容已变动，请刷新");
    return x;
  };
  const now = Date.now();
  switch (a) {
    case "addAdvance": {
      const row = expense(t, {
        title: p.title,
        payer: me,
        amount: p.amount,
        who: p.who,
        spentOn: p.spentOn,
      });
      const held = (t.advances ??= []);
      if (p.entry) {
        check(
          typeof p.entry === "string" && /^[a-f0-9-]{32,40}$/i.test(p.entry),
          "请重新打开登记表",
        );
        if (held.some((x) => x.payer === me && x.entry === p.entry)) break;
      }
      check(held.length < 200, "预付款记录已满");
      held.unshift({
        ...row,
        id: uid(),
        at: now,
        ...(p.entry ? { entry: p.entry } : {}),
        kind: p.kind === "预付" ? "预付" : "押金",
      });
      break;
    }
    case "closeAdvance": {
      const row = locate(t.advances);
      check(!row.closed && row.payer === me, "只有本人能结清待处理的预付款");
      const refunded = cents(p.refunded);
      check(refunded <= row.cents, "退款超过原金额，请核对");
      const remaining = row.cents - refunded;
      if (remaining) {
        check(p.convert === true, "请确认未退部分确实已消费");
        const bill = expense(t, {
          title: row.title,
          amount: (remaining / 100).toFixed(2),
          payer: me,
          who: row.who,
          spentOn: row.spentOn,
        });
        row.bill = uid();
        t.bills.unshift({
          ...bill,
          id: row.bill,
          by: me,
          at: now,
          advance: row.id,
        });
      }
      row.refunded = refunded;
      row.closed = now;
      break;
    }
    case "refundBill": {
      const bill = locate(t.bills);
      if (p.expectedCents !== undefined)
        check(bill.cents === p.expectedCents, "金额有变，请重新核对");
      const available = bill.paid
        ? bill.paid[me]
        : bill.payer === me
          ? bill.cents
          : 0;
      check(available > 0, "只有仍有垫付款的付款人可以登记退款");
      const amount = cents(p.refunded);
      check(amount > 0 && amount <= bill.cents, "退款须大于零且不超过未退金额");
      check((bill.refunds?.length || 0) < 50, "该笔退款记录已满");
      check(amount <= available, "不能超过你本人尚未退回的垫付款");
      const parts = {};
      if (bill.owed) {
        let total = 0;
        for (const [id, val] of Object.entries(p.reductions || {})) {
          const n = cents(val || "0");
          check(
            Object.hasOwn(bill.owed, id) && n <= bill.owed[id],
            "不能超过原分摊金额",
          );
          if (n) parts[id] = n;
          total += n;
        }
        check(total === amount, "各人的分摊减免合计须等于退款金额");
        for (const [id, n] of Object.entries(parts)) bill.owed[id] -= n;
      }
      if (bill.paid) bill.paid[me] -= amount;
      (bill.refunds ??= []).push({
        amount,
        at: now,
        by: me,
        ...(bill.owed ? { parts } : {}),
      });
      bill.cents -= amount;
      break;
    }
    case "undoRefund": {
      const bill = locate(t.bills);
      const last = bill.refunds?.at(-1);
      check(
        last && last.by === me && last.at === p.at,
        "请刷新后再撤销最近的退款",
      );
      if (bill.paid) bill.paid[me] += last.amount;
      for (const [id, n] of Object.entries(last.parts || {}))
        bill.owed[id] += n;
      bill.cents += last.amount;
      bill.refunds.pop();
      break;
    }
    case "bill": {
      const bill = expense(t, p);
      if (p.stayBill) {
        const row = t.lodging?.find((x) => x.id === p.stayBill);
        check(
          row?.block && p.stayKey === billKey(row),
          "入住日期或分组已变，请重新核对",
        );
        check(
          !t.bills.some((b) => b.stayBill === row.id),
          "这笔住宿已经入账，请到账本核对",
        );
        bill.stayBill = row.id;
      }
      if (p.draft) {
        check(
          cap && t.drafts?.some((x) => x.id === p.draft),
          "这笔草稿已被处理",
        );
        t.drafts = t.drafts.filter((x) => x.id !== p.draft);
      }
      if (p.entry) {
        check(
          typeof p.entry === "string" && /^[a-f0-9-]{32,40}$/i.test(p.entry),
        );
        (t.posted ??= {})[me + "-" + p.entry] = true;
      }
      t.bills.unshift({ ...bill, id: uid(), by: me, at: now });
      break;
    }
    case "hub":
      captain();
      check(!p.hub || member(p.hub));
      check(
        !t.payments?.some((x) => x.status === "待收款人确认"),
        "请先确认待处理的转账",
      );
      t.hub = p.hub || "";
      break;
    case "sent": {
      const pay = settle(t.members, t.bills, t.payments, t.hub).find(
        (x) => x.from === me && x.to === p.to && x.amount === Number(p.amount),
      );
      check(pay, "结算已更新，请重新核对金额");
      const list = (t.payments ??= []);
      check(
        !list.some((x) => x.status === "待收款人确认"),
        "这笔转账正在等待确认",
      );
      list.unshift({ ...pay, id: uid(), at: now, status: "待收款人确认" });
      break;
    }
    case "received":
    case "voidTransfer": {
      const x = locate(t.payments);
      check(
        x.status === "待收款人确认" &&
          (x.to === me || (a === "voidTransfer" && x.from === me)),
        "仅限相应收付款人确认",
      );
      x.status = a === "received" ? "已收款" : "已撤回";
      x.updated = now;
      break;
    }
    case "stopStatus":
      updateParty(t, me, p, now);
      break;
    case "catchUp": {
      const d = dateIndex();
      check(
        Array.isArray(p.ids) && p.ids.length > 0 && p.ids.length <= 100,
        "请选择已走完的地点",
      );
      const stops = t.items.filter(
        (x) => x.d === d && !x.done && p.ids.includes(x.id),
      );
      check(stops.length === p.ids.length, "小队进度有变，请核对后再补登");
      for (const x of stops) checkParty(t, x.id);
      for (const x of stops) {
        x.done = true;
        x.doneAt = now;
      }
      break;
    }
    case "meeting": {
      captain();
      const d = dateIndex(),
        place = required(p.place, 120);
      check(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time), "请核对集合时间");
      if (!d) {
        for (const profile of Object.values(t.profiles || {}))
          profile.plannedMeet ??= t.meet;
        t.meet = place;
      }
      (t.meetings ??= {})[d] = {
        date: day(t, d),
        place,
        time: p.time,
        detail: String(p.detail || "")
          .trim()
          .slice(0, 160),
        version: uid(),
        at: now,
      };
      break;
    }
    case "reservation": {
      captain();
      const d = dateIndex(),
        buffer = Number(p.buffer);
      check(
        types.includes(p.kind) && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time),
        "请核对类型与时间",
      );
      check(
        Number.isInteger(buffer) &&
          buffer >= 0 &&
          buffer <= 360 &&
          (mins(p.time) >= buffer || !!p.previousDay),
        "提前到场时间落在前一天，请确认跨日提醒",
      );
      const approach = Number(p.approach || 0);
      check(
        Number.isInteger(approach) && approach >= 0 && approach <= 720,
        "请核对前往预约地点的路程",
      );
      check(
        mins(p.time) >= buffer + approach || !!p.previousDay,
        "出发时间在前一天，请勾选允许跨日提醒",
      );
      const stop = t.items.find((x) => x.d === d && x.id === p.stop);
      check(
        !stop || mins(p.time) >= buffer,
        "需要前一天到场，请取消关联当天地点并填入前往时间",
      );
      check(!p.stop || stop, "地点已变更，请重新选择");
      const list = (t.reservations ??= []);
      const prior = p.id ? locate(list) : null;
      check(prior || list.length < 150, "最多 150 条安排");
      const value = {
        id: prior?.id || uid(),
        d,
        date: day(t, d),
        kind: p.kind,
        title: required(p.title, 90),
        time: p.time,
        place: required(p.place, 120),
        detail: String(p.detail || "")
          .trim()
          .slice(0, 300),
        buffer,
        approach,
        stop: stop?.id || "",
        stopTitle: stop?.title || "",
        done: false,
        updated: now,
      };
      if (prior) Object.assign(prior, value);
      else list.push(value);
      break;
    }
    case "finishBooking":
    case "deleteBooking": {
      captain();
      const r = locate(t.reservations);
      if (a === "deleteBooking")
        t.reservations = t.reservations.filter((x) => x.id !== p.id);
      else {
        r.done = !r.done;
        r.updated = now;
      }
      break;
    }
    case "roll": {
      check(["准备中", "已出发", "已到达", "可能迟到"].includes(p.state));
      const d = dateIndex(),
        meet = meetFor(t, d);
      check(!p.meetKey || !!meet.place, "请先确认当天的集合地点");
      check(
        !p.meetKey || p.meetKey === meet.key,
        "集合安排有变，请核对后重新报到",
      );
      const eta = ["可能迟到", "已出发"].includes(p.state)
        ? String(p.eta || "")
        : "";
      check(
        !eta || /^([01]\d|2[0-3]):[0-5]\d$/.test(eta),
        "请核对当天预计到达时间",
      );
      const result = {
        state: p.state,
        eta,
        detail: String(p.detail || "")
          .trim()
          .slice(0, 100),
        at: now,
        meet: meet.place,
        key: meet.key,
        d,
      };
      const party = stopParty(t, now);
      if (party?.meeting && party.stop.d === d) {
        if (p.state === "准备中") delete party.people[me];
        else
          party.people[me] = {
            state:
              p.state === "已到达"
                ? "已到站"
                : p.state === "已出发"
                  ? "在路上"
                  : party.people[me]?.state === "等我"
                    ? "等我"
                    : "在路上",
            at: now,
          };
        t.rendezvous = { key: party.key, people: party.people };
      }
      (t.roll ??= {})[me] = result;
      ((t.rollDays ??= {})[d] ??= {})[me] = result;
      break;
    }
    case "condition": {
      const stop = locate(t.items);
      check(
        !stop.done &&
          [
            "排队较长",
            "人流正常",
            "临时关闭",
            "下雨",
            "路段受阻",
            "已恢复",
          ].includes(p.state),
        "请核对地点和现场状态",
      );
      const wait =
        p.state === "排队较长" && p.wait != null && p.wait !== ""
          ? Number(p.wait)
          : undefined;
      check(
        wait === undefined ||
          (Number.isInteger(wait) && wait >= 1 && wait <= 240),
        "排队时间请填 1 到 240 分钟，未知留空",
      );
      const history = (t.conditions || []).filter(
        (v) => v.until > now && v.id !== stop.id,
      );
      history.unshift({
        id: stop.id,
        title: stop.title,
        d: stop.d,
        by: me,
        at: now,
        until: now + 3600000,
        ...(wait ? { wait } : {}),
        state: p.state,
        detail: String(p.detail || "")
          .trim()
          .slice(0, 160),
      });
      t.conditions = history.slice(0, 100);
      break;
    }
    case "pack": {
      const x = locate(t.tasks);
      check(p.value === true || p.value === false);
      const list = (x.checked ??= []);
      if (p.value === true && !list.includes(me)) list.push(me);
      if (p.value === false) x.checked = list.filter((id) => id !== me);
      break;
    }
    case "activity": {
      captain();
      const d = dateIndex();
      const choices = String(p.choices || "")
        .split("\n")
        .map((s) => s.trim().slice(0, 100))
        .filter(Boolean);
      check(
        choices.length >= 2 &&
          choices.length <= 8 &&
          new Set(choices).size === choices.length,
        "请填写 2 到 8 条不同的路线",
      );
      check(
        /^([01]\d|2[0-3]):[0-5]\d$/.test(p.until) &&
          /^([01]\d|2[0-3]):[0-5]\d$/.test(p.startAt) &&
          p.startAt < p.until,
        "请核对同一天的分组与集合时间",
      );
      const list = (t.groups ??= []);
      check(
        !list.some(
          (x) => x.d === d && x.startAt < p.until && x.until > p.startAt,
        ),
        "这段时间已有分组",
      );
      list.push({
        id: uid(),
        d,
        startAt: p.startAt,
        until: p.until,
        meet: required(p.meet, 120),
        choices,
        picks: {},
      });
      break;
    }
    case "pickGroup": {
      const x = locate(t.groups);
      if (p.index === -1) delete x.picks[me];
      else {
        check(Number.isInteger(p.index) && !!x.choices[p.index]);
        x.picks[me] = p.index;
      }
      break;
    }
    case "endGroup":
      captain();
      locate(t.groups);
      t.groups = t.groups.filter((x) => x.id !== p.id);
      break;
    case "multiPin": {
      captain();
      const d = dateIndex();
      check(Array.isArray(p.pins) && p.pins.length && p.pins.length <= 10);
      backup();
      for (const pin of p.pins) {
        const x = t.items.find(
          (v) => v.id === pin.id && v.title === pin.title && v.d === d,
        );
        check(x, "地点已更新，请重新核对");
        const loc = item({ ...x, loc: pin.loc }, t).loc;
        check(loc, "地点坐标无效");
        x.loc = loc;
      }
      break;
    }
    case "variant": {
      const d = dateIndex();
      if (p.rainCheck) {
        saveRainVariant(t, d, me, p.rainCheck, now);
        break;
      }
      check(
        Array.isArray(p.stops) && p.stops.length > 0 && p.stops.length <= 40,
        "请至少选择一站，每天最多 40 站",
      );
      const list = (t.variants ??= []);
      check(list.length < 60, "备选已达 60 条，请先移除不用的方案");
      const items = p.stops
        .map((x) => item({ ...x, d }, t))
        .sort((x, y) => x.time.localeCompare(y.time));
      check(
        new Set(items.map((x) => x.time)).size === items.length,
        "同一时间有多个安排，请调整时间",
      );
      list.unshift({
        id: uid(),
        d,
        title: required(p.title, 60),
        items,
        by: me,
        votes: [],
        at: now,
      });
      break;
    }
    case "support": {
      const x = locate(t.variants);
      x.votes = x.votes.includes(me)
        ? x.votes.filter((id) => id !== me)
        : [...x.votes, me];
      break;
    }
    case "removeVariant": {
      const x = locate(t.variants);
      check(cap || x.by === me);
      t.variants = t.variants.filter((v) => v.id !== x.id);
      break;
    }
    case "useVariant": {
      captain();
      const x = locate(t.variants);
      if (x.rain) {
        check(
          x.rain.stamp === routeStamp(t, x) &&
            x.rain.idea === rainKey(rainTrial(t, t.items, x.d, now)),
          "避雨试排的依据已变化，请重新看天气和路程后再排。",
        );
      }
      const old = t.items.filter((s) => s.d === x.d && !s.done);
      const done = t.items.filter((s) => s.d === x.d && s.done);
      check(
        !x.items.some((s) =>
          done.some(
            (o) =>
              o.time >= s.time || (s.title === o.title && s.time === o.time),
          ),
        ),
        "备选中有已完成时段，请移除这些站再保存",
      );
      backup();
      t.items = t.items.filter((s) => s.d !== x.d || s.done);
      if (x.rain) {
        // Only move the clock on the original objects. Keep references,
        // personal pins, image associations and edits made after the vote.
        const shifts = JSON.parse(x.rain.idea).shifts;
        for (const before of old) {
          const move = shifts.find(
            (s) => s.title === before.title && s.from === before.time,
          );
          t.items.push({ ...before, time: move?.to || before.time });
        }
      } else
        for (const candidate of x.items) {
          const matches = old.filter((o) => o.title === candidate.title);
          const same =
            matches.find((o) => o.time === candidate.time) ||
            (matches.length === 1 &&
            x.items.filter((o) => o.title === candidate.title).length === 1
              ? matches[0]
              : null);
          const next = item(candidate, t);
          if (same) {
            next.id = same.id;
            if (!next.loc) next.loc = same.loc;
          }
          t.items.push(next);
        }
      t.variants = t.variants.filter((v) => v.id !== x.id);
      if (old.length)
        t.variants.unshift({
          id: uid(),
          d: x.d,
          title: "切换前的安排 · 第 " + (x.d + 1) + " 天",
          items: old,
          at: now,
          by: me,
          votes: [],
        });
      break;
    }
    case "roomQuote": {
      captain();
      const match = rooms(t, p).find((o) => o.type === p.type);
      check(match, "报价不足或房型不可用");
      const minutes = Number(p.minutes),
        commute = Number(p.commute);
      const pending = p.minutes === "" && p.commute === "";
      check((t.lodging || []).length < 40, "住宿方案已满，请先移除不用的方案");
      check(
        pending ||
          (p.minutes !== "" &&
            p.commute !== "" &&
            Number.isInteger(minutes) &&
            minutes >= 0 &&
            minutes <= 1440 &&
            Number.isFinite(commute) &&
            commute >= 0 &&
            commute < 1e7),
      );
      (t.lodging ??= []).push({
        title: required(p.title, 80) + " · " + match.type,
        id: uid(),
        night: match.nightly / match.units / 100,
        rooms: match.units,
        nightlyCents: match.nightly,
        pending,
        minutes,
        commute,
        note: match.detail + " · " + String(p.note || "").slice(0, 200),
      });
      break;
    }
    case "memory": {
      const d = dateIndex();
      const list = (t.memories ??= []);
      check(list.length < 400, "回忆条数已满");
      list.unshift({
        id: uid(),
        d,
        by: me,
        at: now,
        text: required(p.text, 900),
        favorite: String(p.favorite || "").slice(0, 80),
      });
      break;
    }
    case "forgetMemory": {
      const x = locate(t.memories);
      check(x.by === me || cap);
      t.memories = t.memories.filter((v) => v.id !== p.id);
      break;
    }
    default:
      return false;
  }
  return true;
}
