import { randomBytes } from "node:crypto";
import { tripAction } from "./trip-actions.js";
import { meetFor, tripClock, rolls } from "./public/field.js";
import { scheduled, period, mine } from "./public/nights.js";
import { activeStay, stayLine } from "./public/stay.js";
import { days, day } from "./public/core.js";

export function memberChats(db, save) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS member_chats(link TEXT PRIMARY KEY,code TEXT NOT NULL,person TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(code,person,kind))",
  );
  const codes = new Map();
  const get = (link) =>
    db
      .prepare("SELECT person FROM member_chats WHERE code=? AND link=?")
      .get(link.code, link.id)?.person;
  function forget(id) {
    db.prepare("DELETE FROM member_chats WHERE link=?").run(id);
    for (const [pin, v] of codes) if (v.link === id) codes.delete(pin);
  }
  function manage(t, me, p) {
    if (p.action === "chatConnect") {
      const pin = String(p.pin || "")
        .trim()
        .toUpperCase();
      const entry = codes.get(pin);
      if (
        !entry ||
        entry.until <= Date.now() ||
        entry.code !== t.code ||
        !db
          .prepare("SELECT id FROM links WHERE code=? AND id=? AND kind=?")
          .get(t.code, entry.link, entry.kind)
      )
        throw Error("私聊码不匹配或已过期，请从本人已绑定的私聊重新申请");
      if (
        db
          .prepare(
            "SELECT 1 FROM member_chats WHERE link=? OR (code=? AND person=? AND kind=?)",
          )
          .get(entry.link, t.code, me, entry.kind)
      )
        throw Error("该通道已有连接，请先解除旧连接");
      db.prepare("INSERT INTO member_chats VALUES(?,?,?,?,?)").run(
        entry.link,
        t.code,
        me,
        entry.kind,
        Date.now(),
      );
      codes.delete(pin);
    }
    if (p.action === "chatDisconnect") {
      const id = db
        .prepare(
          "SELECT link FROM member_chats WHERE code=? AND person=? AND link=?",
        )
        .get(t.code, me, p.id)?.link;
      if (id) forget(id);
    }
    return db
      .prepare(
        "SELECT link AS id,kind,created FROM member_chats WHERE code=? AND person=?",
      )
      .all(t.code, me);
  }
  function incoming(t, link, q) {
    const roll = q.match(
      /^(出发|已出发|到了|我到了|迟到|可能迟到|准备中)(?:\s+([01]\d|2[0-3])[:：]([0-5]\d))?$/,
    );
    if (
      !roll &&
      !/^(认领|解除认领|我的报到|我的住宿(?:\s*\d+)?|明天我的住宿|我的行李)$/.test(
        q,
      )
    )
      return;
    if (!["微信私聊", "QQ私聊"].includes(link.kind))
      return "请在已绑定的私聊中使用个人指令。群里可以发 /trip 集合 查看小队进度。";
    const person = get(link);
    if (q === "解除认领") {
      forget(link.id);
      return "已解除个人关联。会话绑定和订阅单独管理。";
    }
    if (q === "认领") {
      if (person)
        return "本会话已关联个人，可发送 /trip 我的报到 或 /trip 解除认领。";
      for (const [pin, v] of codes)
        if (v.until <= Date.now() || v.link === link.id) codes.delete(pin);
      const pin = randomBytes(6).toString("hex").toUpperCase();
      codes.set(pin, {
        link: link.id,
        kind: link.kind,
        code: t.code,
        until: Date.now() + 300000,
      });
      return (
        "只在本人旅行页「集合报到 → 关联私聊」输入 " +
        pin +
        "，5 分钟有效。请勿转发。"
      );
    }
    if (!person || !t.members.some((m) => m.id === person))
      return "请先发送 /trip 认领，并在本人旅行页确认。";
    const local = tripClock(t),
      d = local.active ? local.index : 0;
    if (q.includes("住宿")) {
      const n = q.includes("明天")
        ? local.index + 1
        : Number(q.match(/\d+/)?.[0] || d + 1) - 1;
      if (n < 0 || n >= days(t)) return "请核对行程天数。";
      const list = scheduled(t, n).filter((x) => mine(x, person));
      if (!list.length) return "当天没有指名到你的住处，请联系队长。";
      const stay = activeStay(t, n, person);
      return [
        day(t, n),
        ...list.flatMap((x) => {
          const b = period(t, x),
            status =
              n === b.start
                ? "入住 " + (x.block?.inAt || "")
                : n === b.end
                  ? "退房 " + (x.block?.outAt || "")
                  : "续住";
          return [
            status + " · " + b.city + " " + x.title,
            ...stay.edges.filter((e) => e.owner === x.id).map(stayLine),
            !x.base ? "入口待标点" : "",
            x.block ? "行李" + x.block.bags : "",
          ];
        }),
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 1250);
    }
    if (q === "我的行李") {
      const open = (t.tasks || []).filter(
        (x) =>
          /^(行李|出门前) · /.test(x.title) && !x.checked?.includes(person),
      );
      return open.length
        ? "还没勾选 " +
            open.length +
            " 项\n" +
            open
              .map((x) => x.title)
              .join("\n")
              .slice(0, 1200)
        : "目前没有未勾选的行李或出门检查事项。";
    }
    const meeting = meetFor(t, d);
    const old = rolls(t, d)[person];
    const summary = [day(t, d), meeting.time, meeting.place]
      .filter(Boolean)
      .join(" ");
    if (!roll)
      return (
        summary +
        "\n" +
        (old
          ? old.state + (old.eta ? "，预计 " + old.eta + " 到" : "")
          : "尚未报到")
      );
    if (!local.active || !meeting.confirmed || !meeting.place)
      return "仅可在旅行当天向已确认的集合点报到。请在网页核对。";
    const state = roll[1].includes("出发")
      ? "已出发"
      : roll[1].includes("到了")
        ? "已到达"
        : roll[1].includes("迟到")
          ? "可能迟到"
          : "准备中";
    const eta = roll[2] ? roll[2] + ":" + roll[3] : "";
    if (
      (state === "可能迟到" && !eta) ||
      (eta && !["可能迟到", "已出发"].includes(state))
    )
      return "预计到达时间请这样填 /trip 迟到 11:40 或 /trip 出发 10:20";
    if (eta && eta < local.time)
      return "预计抵达时间已过，请核对目的地当地时间。";
    if (old?.state !== state || (old?.eta || "") !== eta) {
      tripAction(
        t,
        person,
        "roll",
        { state, eta, d, meetKey: meeting.key, detail: old?.detail },
        {
          cap: false,
          check: (ok, msg) => {
            if (!ok) throw Error(msg || "请核对当天安排");
          },
        },
      );
      save(t);
    }
    return (
      summary +
      "\n已向小队报到 · " +
      state +
      (eta ? "，预计 " + eta + " 到" : "")
    );
  }
  return { manage, forget, incoming };
}

// A few common phrasings, intentionally local. Never infer write requests.
export function normalizeQuestion(value) {
  const q = value.replace(/[?？。！!]+$/, "").trim();
  if (/^(记账|攻略|订阅|退订|绑定|认领|出发|迟到|到了|我到了|解除认领)/.test(q))
    return value;
  const when = q.match(/^(明天|今天|第\s*(\d+)\s*天)/);
  const tail = when?.[1] === "明天" ? " 明天" : when?.[2] ? " " + when[2] : "";
  const body = q.slice(when?.[0].length || 0).trim();
  if (
    /^(?:我们)?(?:住哪[里儿]?|住哪家酒店|住什么酒店|几点退房|怎么回酒店|几点入住)$/.test(
      body,
    )
  )
    return "住宿" + tail;
  if (/^(?:会不会下雨|下雨吗|要带伞吗|天气如何|天气怎么样|热吗)$/.test(body))
    return "天气" + tail;
  if (/^(?:怎么安排|有什么安排|玩什么|去哪玩|要去哪儿玩)$/.test(body))
    return "简报" + tail;
  if (/^(?:几点出门|什么时候出发|下一站怎么走)$/.test(body) && !tail)
    return "交通";
  if (/^(?:谁到了|人齐了吗|都到了吗|几点碰头|在哪碰头)$/.test(body))
    return "集合" + tail;
  return value;
}
