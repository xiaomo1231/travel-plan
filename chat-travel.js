import { personalDeparture, connectionText } from "./public/arrival.js";
import { personalFit, rainKey, rainTrial, rainText } from "./public/review.js";
import { rhythm, describe } from "./public/rhythm.js";
import { randomBytes } from "node:crypto";
import { pendingIdeas, lockedStop } from "./public/outing.js";
import { dayList } from "./public/legs.js";
import {
  saveRainVariant,
  tripAction,
  makeIdea,
  routeStamp,
} from "./trip-actions.js";
import {
  stopParty,
  updateParty,
  meetFor,
  tripClock,
  rolls,
  accessTime,
  dueList,
  preparation,
} from "./public/field.js";
import { scheduled, period, mine } from "./public/nights.js";
import { activeStay, stayLine } from "./public/stay.js";
import { vote, results } from "./rounds.js";
import { days, day, balances, settle, billParts } from "./public/core.js";

export function memberChats(db, save, dropCaptain) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS member_chats(link TEXT PRIMARY KEY,code TEXT NOT NULL,person TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(code,person,kind))",
  );
  const codes = new Map(),
    pending = new Map();
  const get = (link) =>
    db
      .prepare("SELECT person FROM member_chats WHERE code=? AND link=?")
      .get(link.code, link.id)?.person;
  function forget(id) {
    dropCaptain?.(id);
    pending.delete(id);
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
  function confirmable(link, person, type, details, message) {
    const pin = randomBytes(3).toString("hex").toUpperCase();
    const until = Date.now() + 300000;
    for (const [id, v] of pending)
      if (v.until <= Date.now()) pending.delete(id);
    pending.set(link.id, {
      code: link.code,
      person,
      pin,
      type,
      details,
      until,
    });
    return (
      message +
      "\n5 分钟内发 /trip 确认" +
      type +
      " " +
      pin +
      " 生效。发 /trip 取消操作 可放弃。"
    );
  }
  function ledger(t, person) {
    const me = balances(t.members, t.bills, t.payments)[person];
    const money = (n) => t.currency + " " + (n / 100).toFixed(2);
    const name = (id) => t.members.find((x) => x.id === id)?.name || "成员";
    const waiting = t.payments?.some((x) => x.status === "待收款人确认");
    const lines = [
      "已垫付 " + money(me.paid) + " · 应摊 " + money(me.owed),
      "已转 " + money(me.sent) + " · 已收 " + money(me.received),
      me.net
        ? (me.net > 0 ? "净应收 " : "净应付 ") + money(Math.abs(me.net))
        : "个人净额已平",
    ];
    if (waiting) lines.push("队内还有转账待确认，先在账本核对，避免重复转账。");
    else {
      const rows = settle(t.members, t.bills, t.payments, t.hub).filter(
        (x) => x.from === person || x.to === person,
      );
      if (rows.length)
        lines.push(
          t.hub ? "统一收付建议" : "抵扣后建议",
          ...rows.map(
            (x) =>
              (x.from === person
                ? "转给 " + name(x.to)
                : "向 " + name(x.from) + " 收取") +
              " " +
              money(x.amount),
          ),
          "请在账本核对后再操作。",
        );
    }
    const drafts = (t.drafts || []).filter((x) => x.payer === person);
    if (drafts.length)
      lines.push(drafts.length + " 笔垫付草稿待队长确认，尚未计入。");
    return lines.join("\n").slice(0, 1200);
  }
  function duplicate(t, value) {
    const { payer, spentOn, text, amount } = value;
    return (
      (t.drafts || []).some(
        (x) =>
          x.payer === payer &&
          x.spentOn === spentOn &&
          x.text === text &&
          x.amount === amount,
      ) ||
      t.bills.some(
        (x) =>
          x.spentOn === spentOn &&
          x.title === text &&
          billParts(x).paid[payer] === Math.round(amount * 100),
      )
    );
  }
  function fieldRequest(t, link, person, q) {
    const voteRequest = q.match(/^(赞同换站|撤回赞同)\s*(\d+)$/);
    if (voteRequest) {
      const idea = pendingIdeas(t)[Number(voteRequest[2]) - 1];
      if (!idea) return "请发 /trip 换站 查看待决定的建议编号。";
      const remove = voteRequest[1] === "撤回赞同";
      if (idea.votes.includes(person) !== remove)
        return remove ? "还没赞同这项建议。" : "已经赞同这项建议。";
      return confirmable(
        link,
        person,
        remove ? "撤回赞同" : "赞同换站",
        {
          idea: idea.id,
          remove,
          id: idea.old.id,
          key: routeStamp(t, idea.old),
        },
        voteRequest[1] +
          " · 第 " +
          (idea.old.d + 1) +
          " 天 " +
          idea.old.time +
          " " +
          idea.old.title +
          " → " +
          idea.alt.title +
          "\n网页可见赞同者，仍需队长决定。",
      );
    }
    if (/^(赞同换站|撤回赞同)/.test(q))
      return "请发 /trip 换站 查看编号，例如 /trip 赞同换站 1";
    const local = tripClock(t);
    if (!local.active) return "今天不在旅行日期内，改其他日期请用旅行网页。";
    const report = q.match(
      /^报告现场\s+(\d+)\s+(排队(?:较长)?|人流正常|临时关闭|下雨|路段受阻|已恢复)(?:\s+(\d{1,3})(?:分(?:钟)?)?)?$/,
    );
    const swap = q.match(
      /^(匿名换站|建议换站)\s+(\d+)\s+("[^"\n]{1,90}"|\S{1,90})\s+(.{1,90})$/,
    );
    const s = dayList(t, local.index)[Number(report?.[1] || swap?.[2]) - 1];
    if (!s || s.done)
      return "请先发 /trip 今日站点 核对编号。示例\n/trip 报告现场 2 排队 35\n/trip 建议换站 2 交通茶馆 下雨想找室内";
    const base = { id: s.id, key: routeStamp(t, s), date: local.date };
    if (report) {
      const state = report[2] === "排队" ? "排队较长" : report[2],
        wait = Number(report[3]);
      if (report[3] && (state !== "排队较长" || wait < 1 || wait > 240))
        return "只有排队可带分钟数，范围 1 到 240 分钟。";
      return confirmable(
        link,
        person,
        "现场",
        {
          ...base,
          state,
          wait: wait || undefined,
          last: t.conditions?.find((x) => x.id === s.id)?.at,
        },
        s.time +
          " " +
          s.title +
          " · " +
          state +
          (wait ? "约 " + wait + " 分钟" : "") +
          "\n实名向小队更新，保留 1 小时，不改行程。",
      );
    }
    const title = swap[3].replace(/^"|"$/g, "").trim(),
      why = swap[4].trim();
    if (!title || !why || /https?:\/\//i.test(title + why))
      return "请直接填地点和原因，不要附链接。";
    const anon = swap[1] === "匿名换站";
    const alt = {
      d: s.d,
      time: s.time,
      title,
      stay: s.stay,
      note: "",
      guide: "",
      cost: 0,
      exposure: "未标注",
    };
    const idea = makeIdea(
      t,
      anon ? "" : person,
      randomBytes(16).toString("hex"),
      s,
      alt,
      why,
    );
    return confirmable(
      link,
      person,
      "换站",
      { ...base, alt, anon, why },
      [
        s.time + " " + s.title + " → " + title,
        why,
        ...idea.warnings,
        "建议和原因" +
          (anon ? "匿名" : "实名") +
          "展示给全队。路程和费用待查，队长同意前仍走原路线。",
      ].join("\n"),
    );
  }
  function commitField(t, person, v) {
    const p = v.details,
      s = t.items.find((x) => x.id === p.id);
    if (
      !s ||
      s.done ||
      (p.date && tripClock(t).date !== p.date) ||
      routeStamp(t, s) !== p.key
    )
      return "日期、行程或进度已变化，请重新核对。";
    if (p.idea) {
      const x = pendingIdeas(t).find((x) => x.id === p.idea);
      if (
        !x ||
        (x.stamp && x.stamp !== p.key) ||
        lockedStop(t, s, !x.around) ||
        x.votes.includes(person) !== p.remove
      )
        return "建议或赞同状态已变化，请重新核对。";
      x.votes = p.remove
        ? x.votes.filter((id) => id !== person)
        : [...x.votes, person];
      save(t);
      return p.remove ? "已撤回赞同。" : "已赞同，等待队长决定。";
    }
    if (p.state) {
      if (t.conditions?.find((x) => x.id === s.id)?.at !== p.last)
        return "已有更新的现场报告，请先核对。";
      tripAction(t, person, "condition", p, {
        check: (ok, message) => {
          if (!ok) throw Error(message);
        },
      });
      save(t);
      return "已告知小队。发 /trip 现在出发 试算剩余安排。";
    }
    const idea = makeIdea(
      t,
      p.anon ? "" : person,
      randomBytes(16).toString("hex"),
      s,
      p.alt,
      p.why,
    );
    (t.ideas ??= []).unshift(idea);
    save(t);
    return "已提交队长，主线未变。发 /trip 换站 查看进度。";
  }
  function preference(t, link, person, q) {
    const old = t.profiles?.[person];
    if (q === "我的需求")
      return [
        old
          ? "已提交 · " + (old.scope === "AI" ? "仅供模型规划" : "仅队长可见")
          : "尚未提交个人需求",
        "私聊发 /trip 需求 AI 想拍胶片，不吃辣 或 /trip 需求 队长 想住双床房。",
        "发 /trip 通勤 AI 90 35 11:00 22:00 设每日和单程上限、开始和结束时间。已有需求请沿用原权限。",
        "完整内容和修改权限请在网页查看。",
      ].join("\n");
    const args = q.match(/^(需求|通勤)\s+(AI|队长)\s+(.+)$/i);
    if (!args || /[\r\n]/.test(q))
      return "请用一行填写，例如 /trip 需求 AI 逛博物馆。发 /trip 我的需求 查看用法。";
    const scope = args[2].toUpperCase();
    if (old && old.scope !== scope)
      return "权限和已有需求不一致。为避免改变原来的可见范围，请在网页确认或使用原来的权限。";
    const profile = old || {
      scope,
      wish: "",
      travel: 0,
      buffer: 0,
      transfer: null,
      shareArrival: false,
      rhythm: {},
      plannedMeet: t.meet,
      plannedMeetTime: t.meetings?.[0]?.time || "",
    };
    const input = args[3].trim();
    let patch, text;
    if (args[1] === "需求") {
      if (!input || input.length > 500 || /https?:\/\//i.test(input))
        return "请填写 1 到 500 字需求，不要含网址。";
      if (profile.wish?.split("\n").includes(input))
        return "已提交过相同内容。";
      patch = { wish: [profile.wish, input].filter(Boolean).join("\n") };
      if (patch.wish.length > 2500) return "需求已满，请在网页整理后重试。";
      text = "追加这条个人需求 · " + input;
    } else {
      const fields = input.split(/\s+/);
      const [daily, single, beginAt, finishAt] = fields;
      if (
        ![2, 4].includes(fields.length) ||
        !fields.slice(0, 2).every((x) => /^\d{1,4}$/.test(x)) ||
        +single > +daily
      )
        return "请核对总时长和单段上限，例如 /trip 通勤 AI 90 35 或 /trip 通勤 队长 90 35 11:00 22:00";
      try {
        const limits = rhythm({ daily, single, beginAt, finishAt });
        patch = { rhythm: rhythm({ ...profile.rhythm, ...limits }) };
        text = "仅修改本人通勤偏好 · " + describe(limits);
      } catch {
        return "请检查通勤分钟数和起止时间。";
      }
    }
    return confirmable(
      link,
      person,
      "需求",
      {
        version: JSON.stringify([old, t.meet, t.meetings?.[0]?.time]),
        next: { ...profile, ...patch },
      },
      text +
        "\n" +
        (scope === "AI"
          ? "仅供规划使用。使用时会发给队长配置的模型，行程可能体现偏好。"
          : "仅队长可见，不交给模型。") +
        "请勿包含证件和账号信息。",
    );
  }
  function decide(t, link, person, q) {
    if (/^(?:我的需求|需求|通勤\s+(?:AI|队长))(?:\s|$)/i.test(q))
      return preference(t, link, person, q);
    if (q === "取消操作") {
      pending.delete(link.id);
      return "当前私聊没有待确认的操作了。";
    }
    const ack = q.match(
      /^确认(避雨|需求|到站|投票|撤票|垫付|现场|换站|赞同换站|撤回赞同)\s+([a-f0-9]{6})$/i,
    );
    if (q.startsWith("确认")) {
      const v = pending.get(link.id);
      if (
        !ack ||
        !v ||
        v.code !== t.code ||
        v.person !== person ||
        v.until <= Date.now() ||
        v.type !== ack[1] ||
        v.pin !== ack[2].toUpperCase()
      )
        return "确认码不匹配、已使用或已过期，请重新发起。";
      pending.delete(link.id);
      if (v.type === "避雨") {
        if (routeStamp(t, v.details) !== v.details.route)
          return "行程已变化，请重新查看避雨试排。";
        try {
          saveRainVariant(t, v.details.d, person, v.details.preview);
        } catch (e) {
          return e.message;
        }
        save(t);
        return "已提交避雨备选。保留原行程，由队长在网页核对后切换。";
      }
      if (v.type === "需求") {
        if (
          v.details.version !==
          JSON.stringify([t.profiles?.[person], t.meet, t.meetings?.[0]?.time])
        )
          return "个人需求或集合已变化，请重新提交。";
        (t.profiles ??= {})[person] = v.details.next;
        save(t);
        return "已保存个人需求，主线未改。队长下次规划时可按权限使用。";
      }
      if (v.type === "到站") {
        try {
          updateParty(t, person, v.details);
        } catch (err) {
          return err.message;
        }
        save(t);
        return v.details.state === "撤回"
          ? "已撤回本人的到站状态。"
          : "已向小队报告「" + v.details.state + "」，没有替大家打卡。";
      }
      if (v.details.key) return commitField(t, person, v);
      if (v.type === "垫付") {
        if (v.details.currency !== t.currency)
          return "结算币种变了，请重新提交。";
        if (
          v.details.who &&
          v.details.roster !==
            JSON.stringify(t.members.map((x) => [x.id, x.name]))
        )
          return "小队名单已变化，请重新查看分摊名单。";
        delete v.details.roster;
        if (duplicate(t, v.details)) return "已有相同消费，请在网页核对。";
        const list = (t.drafts ??= []);
        if (list.length >= 50) return "请队长先处理积压的草稿。";
        list.push({
          ...v.details,
          id: randomBytes(12).toString("hex"),
          kind: link.kind,
        });
        save(t);
        return "已交队长核对。确认入账前不计入分摊。";
      }
      if (
        t.round?.id !== v.details.round ||
        t.round.closed ||
        results(t, person).changed
      )
        return "候选或行程已变化，请在网页确认新方案。";
      try {
        vote(t, person, v.details);
      } catch (e) {
        return e.message;
      }
      save(t);
      if (v.details.daily != null)
        return (
          "已更新第 " + (v.details.daily + 1) + " 天的选择，整套投票保持不变。"
        );
      return v.details.remove
        ? "已撤回整张选票。"
        : "已选择方案 " +
            (v.details.pick + 1) +
            "，可以发 /trip 我的投票 核对。";
    }
    if (/^(到站|在路上|等我|撤回到站)(?:\s|$)/.test(q)) {
      const r = stopParty(t);
      if (!r) return "旅行当天有未完成的安排时才可报到。";
      const cmd = q.match(/^(到站|在路上|等我|撤回到站)(?:\s*(\d+))?$/);
      if (!cmd || (cmd[2] && +cmd[2] !== r.number))
        return "请核对今日站点。当前第 " + r.number + " 站是" + r.stop.title;
      const state =
        cmd[1] === "到站" ? "已到站" : cmd[1] === "撤回到站" ? "撤回" : cmd[1];
      return confirmable(
        link,
        person,
        "到站",
        { stopKey: r.key, state, previous: r.people[person]?.at || 0 },
        "第 " +
          r.number +
          " 站 " +
          r.stop.time +
          " " +
          r.stop.title +
          " · " +
          state +
          "。到站状态对小队实名可见，最多保留两小时，不分享定位。" +
          (r.meeting
            ? "首站和集合点相同，会同步更新集合记录，撤回也会清除本日集合报到。"
            : ""),
      );
    }
    if (q.startsWith("提交避雨")) {
      const match = q.match(/^提交避雨\s+([1-9]\d?)$/);
      if (!match || +match[1] > days(t))
        return "请指定天数，例如 /trip 提交避雨 1";
      const d = +match[1] - 1,
        idea = rainTrial(t, t.items, d);
      if (!idea)
        return "暂时没有可提交的避雨试排，请核对逐时天气、已知路程和预约。";
      return confirmable(
        link,
        person,
        "避雨",
        { d, preview: rainKey(idea), route: routeStamp(t, { d }) },
        day(t, d) + "\n" + rainText(idea) + "\n将作为小队实名备选，主线不变。",
      );
    }
    if (/^(报告现场|建议换站|匿名换站|赞同换站|撤回赞同)/.test(q))
      return fieldRequest(t, link, person, q);
    if (q === "我的账单" || q === "我该转给谁") return ledger(t, person);
    if (q === "分摊名单")
      return (
        t.members
          .map(
            (x, i) =>
              i + 1 + " · " + x.name + (x.id === person ? "（我）" : ""),
          )
          .join("\n") +
        "\n例如 /trip 我垫付 68 午餐 分给 1,3。只选实际用餐的人，自己也吃了就加上自己的序号。"
      );
    if (q === "我的垫付")
      return (
        (t.drafts || [])
          .filter((x) => x.payer === person)
          .slice(-8)
          .map((x) =>
            [
              x.spentOn,
              x.text,
              t.currency + " " + x.amount,
              x.who?.length ? x.who.length + " 人分摊" : "分摊待核对",
            ].join(" · "),
          )
          .join("\n") || "目前没有等待核对的本人垫付。"
      );
    if (q.startsWith("我垫付")) {
      const match = q.match(/^我垫付\s+(\d{1,7}(?:\.\d{1,2})?)\s+(.{1,80})$/);
      if (!match || !Number(match[1]))
        return "请用旅行结算币种填写，例如 /trip 我垫付 68.50 晚餐";
      const details = {
        payer: person,
        amount: Number(match[1]),
        text: match[2].trim(),
        spentOn: tripClock(t).date,
        currency: t.currency,
      };
      let split = "";
      if (/分给|分摊/.test(details.text)) {
        const scope = details.text.match(
          /^(.+?)\s+(?:分给|分摊)\s*[:：]?\s*(\d+(?:[\s,，、]+\d+)*)$/,
        );
        const list = scope?.[2].split(/[\s,，、]+/).map(Number) || [];
        if (
          !scope ||
          !list.length ||
          new Set(list).size !== list.length ||
          !list.every((n) => Number.isInteger(n) && t.members[n - 1]) ||
          !scope[1].trim() ||
          /分给|分摊/.test(scope[1])
        )
          return "先发 /trip 分摊名单 核对序号，再发 /trip 我垫付 68 午餐 分给 1,3";
        details.who = list.map((n) => t.members[n - 1].id);
        details.roster = JSON.stringify(t.members.map((x) => [x.id, x.name]));
        details.text = scope[1].trim();
        split =
          "\n只由 " +
          list.map((n) => n + "·" + t.members[n - 1].name).join("、") +
          " 分摊" +
          (details.who.includes(person) ? "（含你本人）" : "（不含你本人）");
        if (split.length > 800) return "分摊名单过长，请在网页记账。";
      }
      if (duplicate(t, details)) return "已有相同消费，请在网页核对。";
      return confirmable(
        link,
        person,
        "垫付",
        details,
        details.spentOn +
          " · 本人垫付 " +
          t.currency +
          " " +
          details.amount.toFixed(2) +
          " " +
          details.text +
          split +
          "\n将发给队长核对分摊。",
      );
    }
    const r = results(t, person);
    if (!r || r.closed) return "目前没有开放投票的方案。";
    if (r.changed) return "本轮依据已变化，请先在网页核对。";
    if (q.startsWith("适合我")) {
      const d = +(q.match(/^适合我\s+(\d+)$/)?.[1] || 0) - 1;
      if (d < 0 || d >= days(t)) return "请按天数查询，例如 /trip 适合我 2";
      return [
        day(t, d) + " · 仅按你的时间偏好核对，路线和票价仍需确认",
        ...t.plans.map((p, i) => {
          const fit = personalFit(
            t,
            p.items,
            d,
            person,
            t.profiles?.[person]?.rhythm,
          );
          return (
            "方案 " +
            (i + 1) +
            " · " +
            (fit?.summary ||
              "请先在个人需求中填通勤偏好，或核对当天是否有安排。")
          );
        }),
      ]
        .join("\n")
        .slice(0, 1200);
    }
    if (q.startsWith("选日")) {
      const [, which, n] = q.match(/^选日\s+(\d+)\s+(\d+|清除)$/) || [];
      const d = Number(which) - 1,
        k = n === "清除" ? -1 : Number(n) - 1;
      if (!r.my) return "先发 /trip 投票 1 选整条路线并确认，再单独选某一天。";
      if (
        !(d >= 0 && d < days(t)) ||
        (n !== "清除" && !t.plans[k]?.items.some((s) => s.d === d))
      )
        return "请核对日期和方案，例如 /trip 选日 2 1 或 /trip 选日 2 清除";
      const choices = Array.from(
        { length: days(t) },
        (_, i) => r.my.days?.[i] ?? -1,
      );
      if (choices[d] === k) return "这一天已经是该选择。";
      choices[d] = k;
      return confirmable(
        link,
        person,
        "投票",
        {
          round: r.id,
          pick: r.my.pick,
          days: choices,
          daily: d,
          previous: r.my.id,
          note: r.my.note,
        },
        day(t, d) +
          " · " +
          (k < 0
            ? "清除当天的单独选择"
            : "选择方案 " +
              (k + 1) +
              " · " +
              dayList(t.plans[k], d)
                .map((x) => x.title)
                .join(" → ")
                .slice(0, 480)) +
          "。保留整套选择和其他日期。",
      );
    }
    if (q === "我的投票")
      return [
        r.my ? "当前选了方案 " + (r.my.pick + 1) : "本轮还没投票",
        ...(r.my?.days || []).flatMap((n, i) =>
          n >= 0 ? ["第 " + (i + 1) + " 天单选方案 " + (n + 1)] : [],
        ),
        ...t.plans.map(
          (p, i) =>
            i +
            1 +
            " · " +
            String(p.name || "路线").slice(0, 55) +
            " · " +
            r.scores[i].total +
            " 票\n" +
            p.items
              .slice(0, 4)
              .map((x) => String(x.title).slice(0, 30))
              .join(" → ") +
            (p.items.length > 4 ? " 等 " + p.items.length + " 站" : ""),
        ),
        "发 /trip 投票 2 选整套，/trip 选日 2 1 选第二天方案一，/trip 撤票 撤回整张票。",
      ]
        .join("\n")
        .slice(0, 1250);
    const remove = q === "撤票",
      pick = Number(q.match(/^投票\s*(\d+)$/)?.[1]) - 1;
    if (remove && !r.my) return "本轮还没有投票。";
    if (!remove && !t.plans[pick]) return "请发 /trip 我的投票 查看可选序号。";
    if (!remove && r.my?.pick === pick) return "已经选择这条路线。";
    return confirmable(
      link,
      person,
      remove ? "撤票" : "投票",
      {
        remove,
        pick,
        round: r.id,
        previous: r.my?.id || "",
        days: r.my?.days,
        note: r.my?.note,
      },
      remove
        ? "将撤回整张票，包括每天的选择和留言。"
        : "选择方案 " +
            (pick + 1) +
            " · " +
            t.plans[pick].name +
            "。保留已有的每日选择和留言。",
    );
  }
  function incoming(t, link, q) {
    // Keep all claim, duplicate and explicit-confirmation requirements.
    const paid = q.match(
      /^([\p{L}]{1,24})[，, ]*我(?:付了|垫了|支付了|垫付了)\s*(\d{1,7}(?:\.\d{1,2})?)\s*(元|块钱|块)?[。！!]?$/u,
    );
    if (
      paid &&
      !/^(?:记账|投票|需求|确认|收集|攻略|取消|昨天|前天|明天)/.test(q)
    ) {
      if (paid[3] && t.currency !== "CNY")
        return "这趟以 " + t.currency + " 结算，请在网页核对币种及汇率。";
      q = "我垫付 " + paid[2] + " " + paid[1];
    }
    if (
      /^(?:我(?:这趟|还)?(?:该给谁钱|要转给谁|花了多少钱|垫付了多少)|谁还欠我钱)[呢吗？?]*$/.test(
        q,
      )
    )
      q = "我的账单";
    const decision =
      /^(?:提交避雨|确认避雨|我的需求|需求|确认需求|通勤\s+(?:AI|队长))(?:\s|$)/i.test(
        q,
      ) ||
      /^(?:(?:到站|在路上|等我|撤回到站)(?:\s.*)?|适合我(?:\s.*)?|选日(?:\s.*)?|分摊名单|我的垫付|我的投票|我的账单|我该转给谁|撤票|取消操作|投票\s*\d+|我垫付(?:\s.*)?|(?:报告现场|建议换站|匿名换站|赞同换站|撤回赞同).*|确认(?:到站|投票|撤票|垫付|现场|换站|赞同换站|撤回赞同)(?:\s.*)?)$/.test(
        q,
      );

    const roll = q.match(
      /^(出发|已出发|到了|我到了|迟到|可能迟到|准备中)(?:\s+([01]\d|2[0-3])[:：]([0-5]\d))?$/,
    );
    if (
      !roll &&
      !decision &&
      !/^(认领|解除认领|我的报到|我的接驳|我的(?:住宿|出发|预约)(?:\s*\d+)?|明天我的(?:住宿|出发|预约)|我的行李)$/.test(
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
    if (q === "我的接驳") return connectionText(t, t.profiles?.[person]);
    if (decision) {
      try {
        return decide(t, link, person, q);
      } catch (e) {
        return /^(这站|这是|涉及|已有相同|请填写不同)/.test(e.message)
          ? e.message
          : "提交未完成，请在旅行网页核对。";
      }
    }
    const local = tripClock(t),
      d = local.active ? local.index : 0;
    if (/住宿|我的出发|我的预约/.test(q)) {
      const n = q.includes("明天")
        ? local.index + 1
        : Number(q.match(/\d+/)?.[0] || d + 1) - 1;
      if (n < 0 || n >= days(t)) return "请核对行程天数。";
      if (!q.includes("住宿")) {
        const meeting = meetFor(t, n),
          out = activeStay(t, n, person)?.out;
        const me = rolls(t, n)[person];
        const today = dueList(t, n)
          .filter((x) => !x.done)
          .map((r) => ({ r, v: accessTime(t, r, person) }));
        const plans = [...today, ...preparation(t, n, person)];
        return [
          day(t, n) + " · " + local.zone,
          ...(!n && q.includes("出发")
            ? [personalDeparture(t, person)].map((x) => x?.issue || x?.detail)
            : []),
          meeting.place
            ? [
                meeting.confirmed ? "集合" : "首站参考",
                meeting.time,
                meeting.place,
                me?.state,
              ]
                .filter(Boolean)
                .join(" ")
            : "",
          out
            ? "本人住处 · " + stayLine(out)
            : "首站没有本人已查路线，请按实际起点导航。",
          ...plans.map(({ r, v }) => {
            const tomorrow = r.d !== n;
            const leave = v.arrived
              ? "已到关联地点"
              : v.leave == null
                ? "路程待核对"
                : v.hint;
            const late =
              local.index === n &&
              !v.arrived &&
              (v.leave ?? v.due) + (tomorrow ? 1440 : 0) < local.min;
            return [
              (tomorrow ? "次日 " : "") + r.kind + " " + r.time,
              tomorrow
                ? "今晚 " + (v.hint || v.by + " 前到场").replace("前日 ", "")
                : leave,
              !tomorrow ? v.by + " 前到场" : "",
              late ? "已过建议时间" : "",
              v.risk,
            ]
              .filter(Boolean)
              .join(" · ");
          }),
          !plans.length
            ? "当天没有待办的全队预约。"
            : "仅列全队预约。请按实际票面和现场安排核对。",
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 1200);
      }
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
  return {
    manage,
    forget,
    incoming,
    claimed: (link) =>
      ["微信私聊", "QQ私聊"].includes(link.kind) ? get(link) : undefined,
  };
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
    !when &&
    /^(?:我的接驳|我(?:的航班)?(?:赶得上集合吗|来得及集合吗|几点能到集合点)|我的行李转盘(?:在哪|是几号)?|我在哪取行李)$/.test(
      body,
    )
  )
    return "我的接驳";
  const meal = body.match(
    /^(?:我们)?(早饭|早餐|午饭|中饭|午餐|晚饭|晚餐|夜宵|下一顿|下顿|接下来|中午|晚上)?(?:吃什么|吃啥|吃什么好|去哪[里儿]?吃|在哪[里儿]?吃|吃饭去哪[里儿]?|吃饭|吃啥好)?(?:呢|啊)?$/,
  );
  if (meal && body && !/^(?:呢|啊|中午|晚上|接下来)$/.test(body)) {
    const slot = meal[1] || "";
    return (
      (/^早/.test(slot)
        ? "早餐"
        : /^(午|中)/.test(slot)
          ? "午餐"
          : /^晚/.test(slot)
            ? "晚餐"
            : slot === "夜宵"
              ? "夜宵"
              : "下一顿") + tail
    );
  }
  if (
    /^(?:突然)?下雨(?:了)?(?:去哪[里儿]?玩?|怎么办|怎么安排|换哪[里儿]?)$/.test(
      body,
    )
  )
    return "雨天方案" + tail;
  if (/^(?:还剩几站|还有几个地方|还剩多少站|还要走几站|进度怎么样)$/.test(body))
    return "剩余行程" + tail;
  if (
    /^(?:我们)?(?:住哪[里儿]?|住哪家酒店|住什么酒店|几点退房|怎么回酒店|几点入住)$/.test(
      body,
    )
  )
    return "住宿" + tail;
  if (
    /^(?:航班延误了吗|飞机晚点了吗|高铁还有票吗|还有余票吗|有什么变动|有什么变化|有没有闭馆|景点开放吗|出行动态|动态|航班动态|列车动态|景点公告)$/.test(
      body,
    )
  )
    return "动态" + (when ? tail || " 今天" : "");
  if (/^(?:最晚几点到齐|大家几点到|几点能到齐|会有人迟到吗)$/.test(body))
    return "集合" + tail;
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
