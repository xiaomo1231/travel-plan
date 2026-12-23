import { rainKey, rainTrial, rainText } from "./public/review.js";
import { arrivalPlan } from "./public/arrival.js";
import { trackReply } from "./public/pulse.js";
import { submitListings } from "./prices.js";
import { memberChats, normalizeQuestion } from "./chat-travel.js";
import { forecastFor, weatherSummary, timely } from "./public/weather.js";
import { activeStay, stayLine } from "./public/stay.js";
import { dailyBrief } from "./public/brief.js";
import { compareQuotes, quoteState } from "./public/quotes.js";
import { linksFrom, guideProgress, inboxGuides } from "./guide-queue.js";
import { bagResult } from "./public/bags.js";
import { challenged, gate } from "./availability.js";
import {
  project,
  pendingIdeas,
  timeLimit,
  recoverTime,
} from "./public/outing.js";
import { onDay, reportText } from "./public/field.js";
import { plan, names, clock, dayList } from "./public/legs.js";
import { randomBytes, createHash } from "node:crypto";
import {
  stopParty,
  meetFor,
  tripClock,
  rolls,
  dueList,
  accessTime,
  delaySummary,
} from "./public/field.js";
import { day, days } from "./public/core.js";
// Stage all inbox edits until every URL validates. No browser session,
// access token or model credit is needed to collect shares.
function collectShares(t, q, link) {
  const raw = q.match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/gi) || [];
  if (!raw.length || raw.length > 6) throw Error("一次收集 1 到 6 条");
  const tmp = {
    guideInbox: [...(t.guideInbox || [])],
    priceInbox: [...(t.priceInbox || [])],
  };
  const counts = { 攻略: 0, 酒店: 0, 机票: 0, 优惠: 0 };
  for (const text of raw) {
    let result;
    try {
      result = linksFrom(text);
    } catch {}
    if (result) {
      if (tmp.guideInbox.some((x) => x.url === result[0].link)) continue;
      counts.攻略 += inboxGuides(tmp, result, link.id, link.kind).length;
      continue;
    }
    const u = new URL(text);
    const type =
      u.hostname === "live.douyin.com"
        ? "优惠"
        : /^(?:flights?|air)\.|\/(?:flights?|airticket)/i.test(
              u.hostname + u.pathname,
            )
          ? "机票"
          : "酒店";
    counts[type] += submitListings(tmp, type, text, link.kind, true);
  }
  const summary = Object.entries(counts)
    .filter(([, n]) => n)
    .map(([type, n]) => type + " " + n + " 条")
    .join("、");
  if (!summary) return;
  if (counts.攻略) t.guideInbox = tmp.guideInbox;
  if (counts.酒店 + counts.机票 + counts.优惠) t.priceInbox = tmp.priceInbox;
  return summary;
}
// Read-only. Use the group route only. A personal meeting, ticket title,
// free-text reason or room assignment must never appear in a chat response.
export function timingReply(t, text, now = Date.now()) {
  const q = text.trim().replace(/[，,。？！!?\s]/g, "");
  const match = q.match(
    /^(?:晚|推迟)(\d{1,3})分钟(?:出发|走)?(?:还)?(?:赶得上吗|来得及吗)?$/,
  );
  if (
    !match &&
    !/^(?:试算|现在出发|现在走|还来得及吗|来得及吗|现在(?:出发|走)(?:还)?(?:来得及吗|赶得上吗))$/.test(
      q,
    )
  )
    return "";
  const local = tripClock(t, now);
  if (!local.active) return "今天不在旅行日期内。可在网页选日期试算出发时间。";
  const extra = Number(match?.[1] || 0);
  if (extra > 240) return "可试算晚 0 到 240 分钟出发。跨天调整请在网页核对。";
  const day = onDay(t, local.index, now);
  if (!day.next) return "今天没有待出发的站点。";
  const input = {
    ...day,
    buffer: t.traffic?.buffer ?? 8,
    wait: day.queueReport?.wait || 0,
  };
  const rows = project(input, local.min + extra);
  const { tight } = timeLimit(rows);
  const solution = recoverTime(input, local.min + extra, undefined, rows)[0];
  const risky = rows.find((r) => r.missed.length);
  const late = rows.find((r) => r.late);
  const missing = rows.some((r) => r.uncertain);
  const route = rows
    .slice(0, 4)
    .map((r) =>
      [
        r.uncertain ? "时间待查" : r.label,
        r.s.title,
        r.ride != null ? names[r.mode] + r.ride + " 分钟" : "",
        r.late ? (r.uncertain ? "至少" : "") + "晚 " + r.late + " 分钟" : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  const other = day.open.some(
    (r) => !rows.some((v) => v.s.id === r.stop && v.s.title === r.stopTitle),
  );
  return [
    "当地 " + clock(local.min + extra) + " 出发 · 仅试算，未改行程",
    risky
      ? "可能赶不上集合或预约，需在 " + clock(risky.missed[0].due) + " 前到场。"
      : late
        ? "有站点受影响，先看第一个延误的地点 " + late.s.title
        : missing
          ? "仍有未查路段，无法判断能否准时。"
          : "按已存路程能赶上所列安排。",
    input.wait
      ? "本站按队友报告额外排队 " + input.wait + " 分钟试算，请现场复核。"
      : "",
    tight && !tight.stuck
      ? "按已知路程推算，最迟 " + clock(tight.latest) + " 出发。"
      : "",
    solution
      ? "赶时间可试：" +
        [
          solution.change ? "首段改" + names[solution.mode] : "",
          ...solution.cuts.map((r) => r.s.title + " 少停留 " + r.cut + " 分钟"),
        ]
          .filter(Boolean)
          .join("，")
      : "",
    ...route,
    other ? "另有未对应到剩余站点的预约，请在随身夹核对。" : "",
    (missing ? "部分路段时间待查。" : "") +
      "含原计划停留和缓冲，实时班次和路况请另查。",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1150);
}
// Only the referenced public stop is remembered, never raw conversation.
// Groups must name a stop on each request to avoid crossing speakers.
export function journeyThread() {
  const refs = new Map();
  return (t, link, q, now = Date.now()) => {
    const text = q.replace(/[呢啊吗？?。！!]+$/, "").trim();
    const explicit = text.match(
      /^第\s*(\d{1,2})\s*天\s*第?\s*(\d{1,2})\s*站(?:\s*(怎么走|怎么去|交通|打车|步行|坐地铁|公交))?$/,
    );
    const start =
      /^(?:我们)?(?:下一站|接下来)(?:去哪里|去哪儿?|是什么|去什么地方)?$/.test(
        text,
      );
    const again =
      /^(?:那|然后)?(?:再下一站|再下一个地方|再然后|接着去哪)$/.test(text);
    const detail = text.match(
      /^(?:那|到那|到那里|换成)?(打车|步行|走路|地铁|坐地铁|公交|公共交通|坐公交|怎么去那里|到那怎么走|几时动身)(?:要多久|多少钱|要多少钱|多久|去|行不行|可以)?$/,
    );
    if (!start && !explicit && !again && !detail) return;
    const local = tripClock(t, now);
    const list = [...t.items].sort(
      (a, b) => a.d - b.d || a.time.localeCompare(b.time),
    );
    const isPrivate = ["微信私聊", "QQ私聊"].includes(link.kind);
    const first = list.find(
      (x) => !x.done && (!local.active || x.d >= local.index),
    );
    let target;
    if (explicit) target = dayList(t, +explicit[1] - 1)[+explicit[2] - 1];
    else if (start) target = first;
    else {
      if (!isPrivate) return "群里请带上天数和站号，例如 /trip 第1天第2站 打车";
      const old = refs.get(link.id);
      if (
        !old ||
        now >= old.until ||
        old.date !== local.date ||
        old.code !== t.code
      )
        return "请先发 /trip 下一站 或 /trip 第1天第2站";
      target = list.find(
        (x) =>
          x.id === old.id &&
          x.title === old.title &&
          x.d === old.d &&
          x.time === old.time,
      );
      if (!target || target.done !== old.done) {
        refs.delete(link.id);
        return "这站或打卡进度已变化，请重新问下一站。";
      }
      if (again)
        target = list.slice(list.indexOf(target) + 1).find((x) => !x.done);
    }
    if (!target)
      return explicit
        ? "未找到这一站，请核对天数和站号。"
        : "当前没有待完成的安排。";
    const n = dayList(t, target.d).findIndex((x) => x.id === target.id) + 1;
    if (isPrivate) {
      for (const [id, r] of refs) if (r.until <= now) refs.delete(id);
      refs.set(link.id, {
        code: t.code,
        date: local.date,
        until: now + 600000,
        id: target.id,
        d: target.d,
        time: target.time,
        title: target.title,
        done: target.done,
      });
    }
    const label =
      "第" +
      (target.d + 1) +
      "天第" +
      n +
      "站 · " +
      target.time +
      " " +
      target.title +
      (target.done ? "（已打卡）" : "");
    const how = explicit?.[3] || detail?.[1];
    if (!how)
      return (
        (start ? "按全队打卡进度，下一站是 " : "") +
        label +
        (isPrivate ? "\n可追问 /trip 再下一站呢 或 /trip 打车要多久" : "")
      );
    const leg = plan(t, target.d).legs.find((l) => l.b.id === target.id);
    if (!leg) return label + "\n这是当天首站，需按个人出发地或住处查路。";
    const mode = /打车/.test(how)
      ? "taxi"
      : /步行|走路/.test(how)
        ? "walk"
        : /地铁|公交|公共交通/.test(how)
          ? "transit"
          : null;
    const c = mode ? leg.options.find((x) => x.mode === mode) : leg.choice;
    const journey = label + "\n" + leg.a.title + " → " + target.title;
    if (!c) return journey + "\n缺少这种方式的路线，请在网页查路。";
    return [
      journey,
      names[c.mode] +
        "约 " +
        c.minutes +
        " 分钟 · " +
        clock(c.latest) +
        " 前出发",
      c.total == null
        ? "费用待查"
        : c.mode === "walk"
          ? "步行免费"
          : "全队约 " +
            c.currency +
            " " +
            c.total +
            (c.mode === "taxi" ? " · " + c.count + " 辆" : ""),
      ...(c.steps || []).slice(0, 5),
      c.source,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1100);
  };
}
export function makeBridge(db, read, save, monitor, guides, priceStatus) {
  const thread = journeyThread();
  const personal = memberChats(db, save, monitor?.dropCaptain);
  const tickets = new Map();
  const scans = new Map();
  let origin = "";
  try {
    const u = new URL(process.env.TRIP_PUBLIC_URL);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/"
    )
      origin = u.origin;
  } catch {}
  function revoke(id) {
    for (const [k, v] of tickets)
      if (v.link === id || v.exp <= Date.now()) tickets.delete(k);
  }
  function allowed(id) {
    return !!db
      .prepare(
        "SELECT link FROM prefs JOIN links ON id=link WHERE link=? AND slips=1",
      )
      .get(id);
  }
  const pending = new Map();
  db.exec(
    "CREATE TABLE IF NOT EXISTS links (room TEXT PRIMARY KEY, code TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, id TEXT UNIQUE)",
  );
  const key = process.env.TRIP_GATEWAY_KEY;
  const enabled = Boolean(key && key.length >= 24);
  db.exec(
    "CREATE TABLE IF NOT EXISTS chat_receipts (event TEXT PRIMARY KEY,expire INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS chat_expiry ON chat_receipts(expire)",
  );
  // A chat may return only the current single-day link explicitly shared by
  // its captain. No new publication or extension of the expiry from chat.
  const hasBriefs = !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='briefs'")
    .get();
  if (
    hasBriefs &&
    !db
      .prepare("PRAGMA table_info(briefs)")
      .all()
      .some((x) => x.name === "rooms")
  )
    db.exec("ALTER TABLE briefs ADD COLUMN rooms TEXT NOT NULL DEFAULT '[]'");
  const api = {
    enabled,
    personal: personal.manage,
    slips: enabled && !!origin,
    publicOrigin: enabled ? origin : "",
    revoke,
    slip(token, action) {
      const pass = tickets.get(token);
      if (!enabled || !pass || pass.exp <= Date.now() || !allowed(pass.link))
        throw Error("链接已使用或过期，请重新发送 /trip 晒单");
      if (
        pass.payer &&
        personal.claimed({
          id: pass.link,
          code: pass.code,
          kind: pass.kind,
        }) !== pass.payer
      )
        throw Error("个人关联有变，请重新发送 /trip 晒单");
      if (action === "scan") {
        if (pass.scanned) throw Error("每个链接只能识别一次，请手动核对");
        const now = Date.now();
        for (const [k, v] of scans) if (v.at <= now - 3600000) scans.delete(k);
        const recent = scans.get(pass.code) || { at: now, count: 0 };
        if (recent.count >= 12)
          throw Error("本队这一小时的晒单识别次数已用完，请手动填写");
        recent.count++;
        scans.set(pass.code, recent);
        pass.scanned = true;
      }
      return pass;
    },
    list(code) {
      return db
        .prepare("SELECT kind,label,id FROM links WHERE code=?")
        .all(code);
    },
    bind(t, p) {
      const ticket = p.pin?.trim().toUpperCase();
      const grant = pending.get(ticket);
      if (!grant || grant.exp < Date.now()) throw Error("会话码不正确或已超时");
      if (db.prepare("SELECT code FROM links WHERE room=?").get(grant.room))
        throw Error("会话已经绑定，请先解绑");
      db.prepare("INSERT INTO links VALUES(?,?,?,?,?)").run(
        grant.room,
        t.code,
        grant.kind,
        String(p.label || grant.kind).slice(0, 50),
        randomBytes(12).toString("hex"),
      );
      pending.delete(ticket);
    },
    remove(t, id) {
      if (
        db.prepare("DELETE FROM links WHERE code=? AND id=?").run(t.code, id)
          .changes
      ) {
        if (hasBriefs)
          db.prepare(
            "DELETE FROM briefs WHERE code=? AND EXISTS(SELECT 1 FROM json_each(briefs.rooms) WHERE value=?)",
          ).run(t.code, id);
        revoke(id);
        personal.forget(id);
        monitor?.unlink(id);
      }
    },
    message(auth, p) {
      let { room, kind, q } = p;
      if (!enabled || auth !== "Bearer " + key) throw Error("未获授权");
      if (monitor && ["pulse", "claim", "ack"].includes(p.op))
        return monitor.relay(p);
      if (
        !/^[0-9a-f]{64}$/.test(room) ||
        !["QQ群", "QQ私聊", "微信私聊"].includes(kind) ||
        typeof q !== "string"
      )
        throw Error("未获授权");
      let link = db
        .prepare("SELECT code,kind,id FROM links WHERE room=?")
        .get(room);
      if (/^(需求|通勤\s+(AI|队长))\s/i.test(q.trim()) && q.trim().length > 520)
        return "请将需求缩短到 500 字以内。";
      if (
        /^(?:收集(?:\s|$)|https?:\/\/)/i.test(q.trim()) &&
        q.trim().length >= 4096
      )
        return "链接或分享文案太长，请分开发送。";
      q = q
        .trim()
        .slice(
          0,
          /^(攻略|送查价|需求|通勤|收集|https?:\/\/)/i.test(q.trim())
            ? 4096
            : 160,
        );
      if (!link) {
        if (q !== "绑定") return "请先发送 /trip 绑定，由队长在网页中确认。";
        for (let [k, v] of pending)
          if (v.exp < Date.now() || v.room === room) pending.delete(k);
        let pin = randomBytes(6).toString("hex").toUpperCase();
        pending.set(pin, { exp: Date.now() + 600000, room, kind });
        return `请队长在「聊天连接」输入会话码 ${pin}，10 分钟内有效。`;
      }
      if (link.kind !== kind) throw Error("会话不匹配");
      if (/^(?:会话|会话编号|连接编号)[？?]?$/.test(q))
        return (
          kind +
          " · 会话编号 " +
          link.id.slice(-8).toUpperCase() +
          "。队长可在分享当天时核对编号。"
        );
      const answer = monitor?.incoming(link, q, p.canSubscribe === true);
      if (answer) return answer;
      if (q === "晒单") {
        if (!origin || !monitor || !allowed(link.id))
          return "请部署者配置 HTTPS 访问地址，并由队长为这个会话开启晒单。";
        revoke(link.id);
        const token = randomBytes(32).toString("hex");
        tickets.set(token, {
          link: link.id,
          code: link.code,
          kind,
          payer: personal.claimed(link),
          exp: Date.now() + 600000,
        });
        return (
          "仅供本次提交消费草稿，10 分钟有效，请勿转发。新申请会替换旧链接。\n" +
          origin +
          "/#slip=" +
          token
        );
      }
      const t = read(link.code);
      if (/^(收集(?:\s|$)|https?:\/\/\S+$)/i.test(q)) {
        let summary;
        try {
          summary = collectShares(t, q, link);
        } catch {
          return "本批未新增。请核对公开链接和收件箱容量，或用 /trip 攻略 和 /trip 送查价 分开发送。";
        }
        if (!summary) return "这些链接已经在队长收件箱。";
        save(t);
        return (
          "已送交队长 · " +
          summary +
          "。仅收集链接，尚未读取、查价或调用模型。点评门店按攻略收集，如需查房价请用 /trip 送查价 酒店 加链接。"
        );
      }
      const own = personal.incoming(t, link, q);
      if (own) return own;
      const followup = thread(t, link, q);
      if (followup) return followup;
      q = normalizeQuestion(q);
      if (q === "我的接驳") return personal.incoming(t, link, q);
      if (q === "绑定") return "已绑定 " + t.title;
      if (q === "需求进度")
        return (
          "已提交个人需求 " +
          t.members.filter((x) => t.profiles?.[x.id]).length +
          " / " +
          t.size +
          " 人。已认领的私聊可发 /trip 我的需求 查看填写方式。"
        );
      if (/^送查价(?:\s|$)/.test(q)) {
        const match = q.match(/^送查价\s+(酒店|机票|优惠)\s+([\s\S]+)$/);
        if (!match || q.length >= 4096)
          return "请发送 /trip 送查价 酒店 加公开详情链接，也可把酒店改为机票或优惠。";
        let count;
        try {
          count = submitListings(t, match[1], match[2], kind);
        } catch {
          return "未新增。请检查是否重复、类型不符或收件箱已满。只接受公开酒店、航班页面或抖音直播间。";
        }
        save(t);
        return (
          "已送交队长 " +
          count +
          " 条" +
          match[1] +
          "链接。队长确认后才会打开页面或开启监控。"
        );
      }
      if (q === "攻略进度")
        return guideProgress(t, link.id, guides?.summary(t.code) || []);
      if (/^攻略(?:\s|$)/.test(q)) {
        let entries;
        try {
          entries = linksFrom(q.slice(2));
        } catch {
          return "请发送 /trip 攻略 加 1 至 6 条大众点评、抖音、小红书或 B 站分享链接。";
        }
        let fresh;
        try {
          fresh = inboxGuides(t, entries, link.id, kind);
        } catch (e) {
          return e.message;
        }
        save(t);
        return (
          "已送交队长 " +
          fresh.length +
          " 条攻略。确认后再读取，发 /trip 攻略进度 可查本会话处理情况。"
        );
      }
      const compare = q.match(/^(?:对照|方案对照)\s*(\d+)$/);
      if (compare) {
        if (!t.round || t.round.closed) return "暂无开放中的候选。";
        const d = Number(compare[1]) - 1;
        if (!(d >= 0 && d < days(t))) return "请填写第几天，例如 /trip 对照 2";
        return [
          day(t, d) + " · 第 " + (d + 1) + " 天候选",
          ...t.plans.map((p, k) => {
            const v = plan({ ...t, items: p.items }, d);
            if (!v.items.length) return "方案 " + (k + 1) + " 当天未排";
            const missing = v.legs.filter((l) => !l.choice).length;
            const votes = Object.values(t.ballots || {}).filter(
              (x) => x.days?.[d] === k,
            ).length;
            return (
              "方案 " +
              (k + 1) +
              " · " +
              votes +
              " 张当天票 · 站间已查 " +
              v.minutes +
              " 分钟" +
              (missing ? "，另有 " + missing + " 段待查" : "") +
              "\n" +
              v.items
                .map((x) => x.time + " " + x.title)
                .join(" → ")
                .slice(0, 230)
            );
          }),
          "在认领的私聊发 /trip 选日 " + (d + 1) + " 1 选择这天的方案一。",
        ]
          .join("\n")
          .slice(0, 1250);
      }
      if (/^(方案|投票|规划进度)$/.test(q)) {
        if (!t.round) return "还没有发起候选投票。";
        if (t.round.closed) return "本轮已经结束，请以网页主线为准。";
        const votes = Object.values(t.ballots || {});
        return [
          "已有 " +
            votes.length +
            " 人提交选择。可在路线工坊投票，已认领的私聊可发 /trip 我的投票。",
          ...t.plans.map(
            (v, i) =>
              "方案 " +
              (i + 1) +
              " · " +
              v.items.length +
              " 站 · " +
              votes.filter((x) => x.pick === i).length +
              " 票",
          ),
        ].join("\n");
      }
      if (q === "监控" || q === "查价进度") {
        const local = tripClock(t);
        const running = (t.watches || []).filter(
          (w) => w.active && (!w.date || w.date >= local.date),
        );
        const blocked = (w) => w.loginRequired || challenged(t, w, local.date);
        const valid = running.filter((w) => !quoteState(w)).length;
        const overdue = running.filter(
          (w) => w.error || blocked(w) || gate(t, w),
        ).length;
        const cooling = running.filter((w) => !blocked(w) && gate(t, w)).length;
        const stats = priceStatus?.(t.code);
        const next = running
          .filter((w) => !blocked(w) && w.next)
          .map((w) => Math.max(w.next, gate(t, w)?.until || 0));
        const earliest = stats
          ? stats.due
            ? Date.now()
            : stats.next
          : next.length
            ? Math.min(...next)
            : null;
        return !running.length
          ? "目前没有进行中的价格监控。"
          : [
              "正在跟踪 " +
                running.length +
                " 项，已核实或接口有效 " +
                valid +
                " 项。",
              overdue ? "有 " + overdue + " 项复查受阻，请队长查看。" : "",
              cooling
                ? cooling + " 项因平台限制或连接异常延后，恢复后自动复查。"
                : "",
              stats?.busy ? "正在复查 " + stats.busy + " 项。" : "",
              stats?.recovering
                ? "重启后保留 " + stats.recovering + " 项复查间隔。"
                : "",
              stats?.waiting
                ? "浏览器占用，" + stats.waiting + " 项等候。"
                : "",
              earliest
                ? "下一轮计划复查 · " +
                  (earliest > Date.now()
                    ? new Date(earliest).toLocaleString("zh-CN", {
                        timeZone: tripClock(t).zone,
                      })
                    : "已到期，等待调度")
                : "",
              "发 /trip 比价 查看近期总价。",
            ]
              .filter(Boolean)
              .join("\n");
      }
      if (q === "比价") {
        return (
          (compareQuotes(t)
            .map(
              (g) =>
                g.label +
                "\n" +
                g.quotes.map((x) => x.source + " " + x.price).join("，"),
            )
            .join("\n")
            .slice(0, 1150) || "暂时没有可比较的总价。") +
          "\n仅含复查周期内已核实或接口返回的总价。具体房型、行李额、税费和退改请在网页核对。"
        );
      }
      if (/^(查价|酒店价格|机票价格)$/.test(q)) {
        const prices = (t.watches || []).filter(
          (w) =>
            !w.reference &&
            !w.coupon &&
            w.history?.length &&
            (q === "查价" || w.hotel === q.startsWith("酒店")),
        );
        return (
          prices
            .map((w) => {
              const v = w.history[0];
              const state = quoteState(w)
                ? "待复核"
                : w.page
                  ? "人工核实"
                  : "接口查询";
              const stamp = new Date(v.at).toLocaleString("zh-CN", {
                timeZone: tripClock(t).zone,
                hour12: false,
              });
              return [
                w.hotel ? w.query : w.from + " → " + w.to,
                w.date + (w.hotel ? " 至 " + w.end : ""),
                w.adults + " 成人",
                state === "待复核"
                  ? "旧金额已停用"
                  : (w.currency || t.currency) + " " + v.price,
                stamp + " " + tripClock(t).zone + " · " + state,
              ].join("　");
            })
            .join("\n")
            .slice(0, 1400) ||
          "还没有已记录的酒店或机票总价。公开参考价与优惠券不计入。"
        );
      }
      if (
        /^(?:(?:今天|明天|第\d+天)?(?:路书|行程链接|只读行程))(?:\s+\d+)?[?？]?$/.test(
          q,
        )
      ) {
        if (!origin || !hasBriefs)
          return "请让队长配置旅行网页地址，并在「分享当天」中勾选这个会话。";
        const local = tripClock(t),
          d = q.startsWith("明天")
            ? local.index + 1
            : q.startsWith("今天")
              ? local.index
              : q.match(/\d+/)
                ? +q.match(/\d+/)[0] - 1
                : local.active
                  ? local.index
                  : 0;
        if (d < 0 || d >= days(t))
          return "不在行程日期内，请用 /trip 路书 1 指定天数。";
        const brief = db
          .prepare(
            "SELECT token FROM briefs WHERE code=? AND d=? AND expires>? AND EXISTS(SELECT 1 FROM json_each(briefs.rooms) WHERE value=?)",
          )
          .get(t.code, d, Date.now(), link.id);
        return brief
          ? day(t, d) +
              " · 同行只读路书，含集合点和当天进度。请勿转发给无关人员。\n" +
              origin +
              "/#day=" +
              brief.token
          : "本会话暂无这一天的有效路书，请队长在「分享当天」里勾选该会话再创建链接。";
      }
      if (
        /^(?:到站情况|谁还没到站|下一站到齐了吗|还有人没到吗|到站进度)[?？]?$/.test(
          q,
        )
      ) {
        const r = stopParty(t);
        return r
          ? "第 " +
              r.number +
              " 站 · " +
              r.stop.title +
              "\n已到站 " +
              r.arrived +
              " 人，在路上 " +
              Object.values(r.people).filter((v) => v.state === "在路上")
                .length +
              " 人，" +
              r.waiting +
              " 人希望等一下。仅统计近两小时主动报到的队友。\n认领私聊后发 /trip 到站 或 /trip 等我。"
          : "今天没有待报到的地点。";
      }
      const timing = timingReply(t, q);
      if (timing) return timing;
      if (q === "今日站点") {
        const local = tripClock(t);
        if (!local.active)
          return "今天不在旅行日期内。发 /trip 行程 1 查看第一天。";
        return [
          local.date + " · 已打卡的站点也占编号",
          ...dayList(t, local.index).map(
            (s, i) =>
              i + 1 + " · " + s.time + " " + s.title + (s.done ? " ✓" : ""),
          ),
          "请在已认领的私聊中发 /trip 报告现场 2 排队 35 或 /trip 建议换站 2 交通茶馆 避雨",
        ]
          .join("\n")
          .slice(0, 1400);
      }
      if (/^(换站|替代建议|改安排)$/.test(q)) {
        const pending = pendingIdeas(t);
        if (!pending.length) return "暂时没有待决定的换站建议。";
        return [
          "主线还没变。请在旅行网页的小队页核对后决定。私聊可发 /trip 赞同换站 1。",
          ...pending
            .slice(0, 6)
            .map(
              (x, i) =>
                i +
                1 +
                " · " +
                x.votes.length +
                " 人赞同 · 第 " +
                (x.old.d + 1) +
                " 天 " +
                x.old.time +
                " " +
                x.old.title +
                " → " +
                x.alt.title +
                (x.around?.summary ? "，" + x.around.summary.label : ""),
            ),
        ]
          .join("\n")
          .slice(0, 1100);
      }
      const items = t.items
        .slice()
        .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
      const local = tripClock(t);
      const on = local.active ? local.index : 0;
      const number = q.includes("明天")
        ? local.index + 1
        : Number(q.match(/\d+/)?.[0] || on + 1) - 1;
      if (
        /^(出行动态|动态|航班动态|列车动态|余票|景点公告|航班.*延误|高铁.*有票|.*有没有闭馆)/.test(
          q,
        )
      ) {
        if (q === "动态 今天" || q === "动态 明天")
          return trackReply(
            t,
            Date.now(),
            q.endsWith("今天") ? local.date : day(t, local.index + 1),
          );
        if (/^动态\s*\d+$/.test(q))
          return number < 0 || number >= days(t)
            ? "请核对行程天数"
            : trackReply(t, Date.now(), day(t, number));
        return trackReply(t);
      }
      if (
        /^(下一顿|早餐|午餐|晚餐|夜宵|雨天方案|剩余行程)(?: (?:明天|\d+))?$/.test(
          q,
        )
      ) {
        if (number < 0 || number >= days(t)) return "请核对行程天数";
        if (q.startsWith("雨天方案")) {
          const trial = rainTrial(t, t.items, number);
          const suggestions = (t.variants || []).filter(
            (v) =>
              v.d === number && (!v.rain || v.rain.idea === rainKey(trial)),
          );
          return [
            day(t, number) + " · 保留原行程",
            timely(t, Date.now(), day(t, number))
              ? weatherSummary(t, number)
              : "没有近期天气预报，请核对现场天气。",
            ...(trial
              ? [
                  rainText(trial),
                  "在已认领私聊发 /trip 提交避雨 " +
                    (number + 1) +
                    " 可保存为备选。",
                ]
              : []),
            suggestions.length
              ? "以下是小队备选，出发前请核对是否适合避雨。"
              : "还没保存备选，可在旅行页的改安排里提出换站。",
            ...suggestions
              .slice(0, 3)
              .map(
                (v, i) =>
                  i +
                  1 +
                  " · " +
                  v.items.map((x) => x.time + " " + x.title).join(" → "),
              ),
          ]
            .filter(Boolean)
            .join("\n")
            .slice(0, 1100);
        }
        const route = plan(t, number),
          left = route.items.filter((x) => !x.done);
        if (q.startsWith("剩余行程"))
          return (
            day(t, number) +
            " · 还剩 " +
            left.length +
            " 站\n" +
            left
              .map((x) => x.time + " " + x.title)
              .join(" → ")
              .slice(0, 1100)
          );
        const period = q.split(" ")[0],
          ranges = {
            早餐: [0, 11],
            午餐: [11, 15],
            晚餐: [17, 21],
            夜宵: [21, 24],
            下一顿: [0, 24],
          };
        const [a, b] = ranges[period];
        const target = left.find(
          (x) =>
            x.category === "用餐" &&
            +x.time.split(":")[0] >= a &&
            +x.time.split(":")[0] < b,
        );
        if (!target)
          return (
            day(t, number) +
            " · " +
            (period === "下一顿"
              ? "剩余行程没有标为用餐的地点。"
              : a + " 至 " + b + " 点没有待去的用餐地点。")
          );
        const leg = route.legs.find((l) => l.b.id === target.id),
          c = leg?.choice;
        const report = t.conditions?.find(
          (r) =>
            r.d === number &&
            r.id === target.id &&
            r.title === target.title &&
            r.until > Date.now(),
        );
        return [
          day(t, number) + " " + target.time + " · " + target.title,
          report && reportText(report),
          leg &&
            (c
              ? "从" +
                leg.a.title +
                "出发，" +
                names[c.mode] +
                "约 " +
                c.minutes +
                " 分钟，计划 " +
                clock(c.latest) +
                " 前动身。"
              : "从" + leg.a.title + "过去的交通还需核对。"),
          left[0] !== target
            ? "之前还有 " + left.indexOf(target) + " 站未打卡。"
            : "",
        ]
          .filter(Boolean)
          .join("\n");
      }
      if (/^(住宿|回住处|回酒店|酒店通勤)/.test(q)) {
        if (!Number.isInteger(number) || number < 0 || number >= days(t))
          return "请核对行程天数";
        const stay = activeStay(t, number);
        if (!stay) return "请队长在住宿比价里标记并选定计划住处。";
        return [
          day(t, number),
          ...(stay.change ? ["换住处，请核对行李和跨城交通。"] : []),
          ...stay.rows.flatMap((row, i) => {
            const legs = stay.edges.filter((e) => e.owner === row.id);
            const prefix =
              stay.rows.length > 1 ? "住处 " + (i + 1) + " · " : "";
            return legs.length
              ? legs.map((e) => prefix + stayLine(e))
              : [prefix + "通勤待核实"];
          }),
          ...stay.rows
            .filter(
              (x) =>
                x.block &&
                (x.block.from === day(t, number) ||
                  x.block.until === day(t, number)),
            )
            .map((x) =>
              x.block.until === day(t, number)
                ? "退房 " + (x.block.outAt || "时限待确认")
                : "入住 " +
                  (x.block.inAt || "时间待确认") +
                  "，行李" +
                  x.block.bags,
            ),
          stay.edges.length
            ? "请在旅行页核对分组、入口与实时班次。私聊可查 /trip 我的住宿。"
            : "当天没有首末站，暂时算不了通勤。",
        ].join("\n");
      }
      if (/^(简报|早报|晚报|今天安排|明天安排|明天行程)/.test(q))
        return [dailyBrief(t, number), !number && arrivalPlan(t)?.summary]
          .filter(Boolean)
          .join("\n");
      if (/^备选/.test(q)) {
        const list = (t.variants || []).filter((x) => x.d === number);
        return list.length
          ? list
              .map(
                (v, k) =>
                  "备选 " +
                  (k + 1) +
                  " · " +
                  v.items.map((s) => s.time + " " + s.title).join(" → ") +
                  " · " +
                  v.votes.length +
                  " 人赞同",
              )
              .join("\n")
              .slice(0, 1150) + "\n仍按主线走，队长在网页确认后再换。"
          : "当天没有待选路线。";
      }
      if (
        /^(集合|报到|预约|随身夹)/.test(q) &&
        (!Number.isInteger(number) || number < 0 || number >= days(t))
      )
        return "请核对行程天数";
      if (/^(预约|随身夹)/.test(q)) {
        return (
          dueList(t, number)
            .filter((x) => !x.done)
            .map((x) => {
              const v = accessTime(t, x);
              return (
                x.kind +
                " · " +
                x.time +
                "，" +
                (v.hint && !v.arrived ? v.hint + "，" : "") +
                v.by +
                " 前到场，请在网页核对详情。"
              );
            })
            .join("\n")
            .slice(0, 900) || "当天没有待办的预约。"
        );
      }
      const line = (x) => `${day(t, x.d)} ${x.time}　${x.title}`;
      if (/^(分组|自由活动|现场|排队|天气)/.test(q)) {
        const d = number;
        if (!Number.isInteger(d) || d < 0 || d >= 60) return "请核对行程天数";
        if (/^(分组|自由活动)/.test(q))
          return (
            (t.groups || [])
              .filter((g) => g.d === d)
              .map(
                (g) =>
                  g.startAt +
                  " 分组 · " +
                  g.choices.join(" / ") +
                  "\n" +
                  g.until +
                  " 回到 " +
                  g.meet,
              )
              .join("\n")
              .slice(0, 1300) || "当天没有分组安排。"
          );
        const w =
          timely(t, Date.now(), day(t, d)) &&
          forecastFor(t, day(t, d)).forecast?.find((x) => x.date === day(t, d));
        const reports = (t.conditions || []).filter(
          (x) =>
            x.until > Date.now() &&
            x.d === d &&
            items.some(
              (s) =>
                s.id === x.id && !s.done && s.title === x.title && s.d === d,
            ),
        );
        return (
          [
            w
              ? day(t, d) +
                " " +
                forecastFor(t, day(t, d)).place +
                " · 降水概率 " +
                (w.rain ?? "待查") +
                "%"
              : "",
            w
              ? weatherSummary(t, d)
              : t.weather
                ? "预报待更新，请在旅行页复核。"
                : "",
            ...reports.map(
              (x) => x.title + " · 队友报告" + reportText(x) + "（一小时内）",
            ),
          ]
            .filter(Boolean)
            .join("\n")
            .slice(0, 1300) || "当天暂无天气或有效现场报告。"
        );
      }
      if (/集合|报到|在哪见|哪里见|几点见/.test(q) && !q.startsWith("记账")) {
        if (number < 0 || number >= days(t)) return "请核对行程天数";
        const first = items.find((x) => x.d === number),
          m = meetFor(t, number);
        const arrived = Object.values(rolls(t, number)).filter(
          (x) => x.state === "已到达",
        ).length;
        return [
          (m.confirmed ? "集合地点 · " : "首站参考，待确认 · ") +
            (m.place || "待定"),
          day(t, number) + " " + m.time,
          "已报到 " + arrived + "/" + t.members.length + " 人",
          number === 0 && arrivalPlan(t)?.summary,
          delaySummary(t, number).summary,
          first && bagResult(t, first)?.title,
        ]
          .filter(Boolean)
          .join("\n");
      }
      if (/行李|寄存/.test(q) && !q.startsWith("记账")) {
        const tasks = items.filter(
          (x) => x.bag || /寄存|取件/.test(x.note) || bagResult(t, x),
        );
        return (
          tasks
            .map((x) => line(x) + " " + (bagResult(t, x)?.title || x.note))
            .join("\n")
            .slice(0, 1200) ||
          "暂未安排行李。请队长在当天行程填写酒店和取件时间。"
        );
      }
      if (/^(通勤|今天坐多久|今日交通|路上多久)/.test(q)) {
        const d = number;
        const v = plan(t, d);
        if (!v.items.length) return "当天暂无安排。";
        const hotel = activeStay(t, d);
        const longest = v.legs
          .filter((l) => l.choice)
          .sort((a, b) => b.choice.minutes - a.choice.minutes)[0];
        return [
          day(t, d) +
            (hotel ? " · 含住处已知路程 " : " · 已排路程 ") +
            (hotel?.combined ?? v.minutes) +
            " 分钟" +
            (hotel?.missing || v.legs.some((l) => !l.choice)
              ? "，部分路段待查"
              : ""),
          longest &&
            "最长一段 " +
              longest.a.title +
              " → " +
              longest.b.title +
              " · " +
              names[longest.choice.mode] +
              longest.choice.minutes +
              " 分钟",
          ...v.warnings,
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 1200);
      }
      if (/怎么走|交通|怎么去|几点出发/.test(q) && !q.startsWith("记账")) {
        const next = items.find((x) => !x.done && (!local.active || x.d >= on));
        if (!next) return "暂无待完成安排。";
        const legs = plan(t, next.d).legs;
        const l = legs.find((x) => x.b.id === next.id),
          c = l?.choice;
        if (!l) {
          const e = activeStay(t, next.d)?.out;
          if (e) return stayLine(e) + "，请核对当天交通。";
          const onward = legs.find((x) => x.a.id === next.id && !x.b.done);
          const meet = meetFor(t, next.d);
          const leg = onward?.choice;
          return [
            (meet.confirmed && meet.place === next.title
              ? "集合 · "
              : "首站 · ") + line(next),
            "到首站请按个人出发地导航，预留路程和进站时间。",
            bagResult(t, next)?.title,
            leg
              ? "离开" +
                next.title +
                "去" +
                onward.b.title +
                "，建议 " +
                clock(leg.latest) +
                " 前出发，" +
                names[leg.mode] +
                "约 " +
                leg.minutes +
                " 分钟。" +
                (local.index === next.d && local.min > leg.latest
                  ? "已过建议时间，请核对进度。"
                  : "")
              : "",
          ]
            .filter(Boolean)
            .join("\n");
        }
        if (!c) return "这段还没有核实的路线，请先查看地图。";
        return [
          l.a.title + " → " + l.b.title,
          clock(c.latest) +
            " 前出发，" +
            names[c.mode] +
            "约 " +
            c.minutes +
            " 分钟" +
            (c.total == null
              ? "，价格待查"
              : "，全队约 " + c.currency + " " + c.total),
          ...(c.steps || []).slice(0, 6),
          c.source,
        ]
          .join("\n")
          .slice(0, 1300);
      }
      if (/下一|接下来|去哪/.test(q) && !q.startsWith("记账")) {
        const next = items.find((x) => !x.done && (!local.active || x.d >= on));
        return next
          ? "按全队打卡进度，下一站是 " + line(next)
          : "当前没有待完成的安排。";
      }
      if (/^行程/.test(q)) {
        const d = number;
        return (
          items
            .filter((x) => x.d === d)
            .map(line)
            .join("\n")
            .slice(0, 1600) || "当天暂无安排。"
        );
      }
      if (q.startsWith("记账")) {
        let m = q.match(/^记账\s+(\d{1,7}(?:\.\d{1,2})?)\s+(.{1,80})$/);
        if (!m || !Number(m[1])) return "例如 /trip 记账 168.50 晚饭 小林垫付";
        let drafts = (t.drafts ??= []);
        if (drafts.length >= 50) return "请队长先处理积压的消费草稿。";
        if (drafts.some((x) => x.text === m[2] && x.amount === Number(m[1])))
          return "已有相同草稿，请先核对。";
        drafts.push({
          id: randomBytes(12).toString("hex"),
          text: m[2],
          amount: Number(m[1]),
          kind,
        });
        save(t);
        return `已送交队长核对 ${t.currency} ${m[1]}，尚未入账。`;
      }
      return "/trip 会话编号 · /trip 到站情况 · /trip 路书 · /trip 接下来吃什么 · /trip 明天下雨去哪 · /trip 还剩几站 · /trip 认领 · /trip 我的住宿 · /trip 我的出发 · /trip 我的接驳 · /trip 我的报到 · /trip 我的行李 · /trip 需求进度 · /trip 我的需求 · /trip 适合我 2 · /trip 我的投票 · /trip 我的账单 · /trip 我垫付 68 午餐 · /trip 简报 · /trip 备选 · /trip 提醒 · /trip 订阅状态 · /trip 订阅 · /trip 退订 · /trip 晒单 · /trip 收集 多条链接 · /trip 攻略 链接 · /trip 攻略进度 · /trip 方案 · /trip 对照 2 · /trip 分摊名单 · /trip 我的垫付 · /trip 监控 · /trip 动态 · /trip 比价 · /trip 住宿 2 · /trip 查价 · /trip 送查价 酒店 链接 · /trip 晚15分钟出发 · /trip 今日站点 · /trip 报告现场 2 排队 35 · /trip 建议换站 2 交通茶馆 避雨 · /trip 换站 · /trip 通勤 2 · /trip 交通 · /trip 行李 · /trip 集合 · /trip 下一站 · /trip 行程 2 · /trip 记账 68 午餐";
    },
  };
  const receive = api.message;
  api.message = (auth, p) => {
    if (!enabled || auth !== "Bearer " + key) throw Error("未获授权");
    if (!p.event || p.op) return receive(auth, p);
    if (
      typeof p.event !== "string" ||
      !/^[a-f0-9]{64}$/.test(p.event) ||
      typeof p.room !== "string" ||
      !/^[a-f0-9]{64}$/.test(p.room)
    )
      throw Error("消息编号格式不正确");
    const link = db.prepare("SELECT kind FROM links WHERE room=?").get(p.room);
    if (!link || link.kind !== p.kind) return receive(auth, p);
    const event = createHash("sha256")
      .update(p.room + p.event)
      .digest("hex");
    const now = Date.now();
    db.exec("SAVEPOINT chat_command");
    try {
      db.prepare("DELETE FROM chat_receipts WHERE expire<=?").run(now);
      const inserted = db
        .prepare("INSERT OR IGNORE INTO chat_receipts VALUES(?,?)")
        .run(event, now + 86400000).changes;
      const result = inserted
        ? receive(auth, p)
        : "此消息已处理，未重复提交。请核对网页记录，若需要确认码请重新发起。";
      db.exec("RELEASE chat_command");
      return result;
    } catch (e) {
      db.exec("ROLLBACK TO chat_command; RELEASE chat_command");
      throw e;
    }
  };
  return api;
}
