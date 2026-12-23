import { randomUUID, createHash } from "node:crypto";
import { rhythm } from "./public/rhythm.js";

// Neither the trip payload nor a model request should ever contain a notebook.
// Paired devices share the authenticated member, never a display name.
export function archives(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS notebooks(code TEXT,member TEXT,version TEXT,body TEXT,PRIMARY KEY(code,member));
 CREATE TABLE IF NOT EXISTS highlights(code TEXT,member TEXT,version TEXT,picks TEXT,PRIMARY KEY(code,member));
 CREATE TABLE IF NOT EXISTS signoffs(code TEXT,member TEXT,edition TEXT,confirmed INTEGER,PRIMARY KEY(code,member))`);
  return function handle(t, me, p) {
    const keys = [t.code, me];
    if (["notebook", "saveNotebook", "eraseNotebook"].includes(p.action)) {
      const saved = db
        .prepare("SELECT version,body FROM notebooks WHERE code=? AND member=?")
        .get(...keys);
      const version = saved?.version || "";
      if (p.action === "notebook")
        return { version, ...(saved?.body ? JSON.parse(saved.body) : {}) };
      if (p.version !== version)
        throw Error("另一台设备更新了旅行记忆，请重新打开");
      let content = null;
      if (p.action === "saveNotebook") {
        if (typeof p.wish !== "string" || p.wish.length > 2500)
          throw Error("兴趣与偏好最多 2500 字");
        const wish = p.wish.trim(),
          pace = rhythm(p.rhythm || {});
        if (!wish && !Object.keys(pace).length)
          throw Error("请至少保存一项偏好");
        content = JSON.stringify({ wish, rhythm: pace, at: Date.now() });
      }
      const next = randomUUID();
      db.prepare("INSERT OR REPLACE INTO notebooks VALUES(?,?,?,?)").run(
        ...keys,
        next,
        content,
      );
      return { version: next };
    }
    if (p.action === "highlights") {
      const available = t.items.filter(
        (x) => x.done && !["住宿", "集合", "交通"].includes(x.category),
      );
      const key = (x) =>
        createHash("sha256")
          .update(JSON.stringify([x.id, x.d, x.title, x.category]))
          .digest("hex");
      const options = new Map(
        available.map((x) => [
          key(x),
          {
            id: x.id,
            title: x.title,
            d: x.d,
            meal: x.category === "用餐",
            count: 0,
            mine: false,
          },
        ]),
      );
      const previous =
        db
          .prepare("SELECT version FROM highlights WHERE code=? AND member=?")
          .get(...keys)?.version || "";
      let version = previous;
      if (p.picks !== undefined) {
        if (p.version !== previous)
          throw Error("另一台设备已更新选择，请重新打开");
        if (
          !Array.isArray(p.picks) ||
          new Set(p.picks).size !== p.picks.length ||
          !p.picks.every((k) => options.has(k))
        )
          throw Error("站点或打卡有变化，请重新选择");
        version = randomUUID();
        db.prepare("INSERT OR REPLACE INTO highlights VALUES(?,?,?,?)").run(
          ...keys,
          version,
          JSON.stringify(p.picks),
        );
      }
      for (const row of db
        .prepare("SELECT member,picks FROM highlights WHERE code=?")
        .all(t.code)) {
        if (!t.members.some((m) => m.id === row.member)) continue;
        for (const k of JSON.parse(row.picks)) {
          const x = options.get(k);
          if (x) {
            x.count++;
            if (me === row.member) x.mine = true;
          }
        }
      }
      return {
        version,
        rows: [...options]
          .map(([key, x]) => ({ key, ...x }))
          .sort((a, b) => b.count - a.count || a.d - b.d),
      };
    }
    if (p.action !== "reviewLedger") throw Error("未识别的操作");
    const edition = ledgerEdition(t);
    if (p.confirmed !== undefined) {
      if (p.edition !== edition || typeof p.confirmed !== "boolean")
        throw Error("账目或参与人已变化，请重新核对");
      if (p.confirmed) {
        if (
          !t.bills.length ||
          t.advances?.some((x) => !x.closed) ||
          t.payments?.some((x) => x.status === "待收款人确认")
        )
          throw Error("请先记账并处理押金、预付和待确认的转账");
        db.prepare("INSERT OR REPLACE INTO signoffs VALUES(?,?,?,?)").run(
          ...keys,
          edition,
          Date.now(),
        );
      } else
        db.prepare("DELETE FROM signoffs WHERE code=? AND member=?").run(
          ...keys,
        );
    }
    return {
      edition,
      rev: t.rev,
      confirmed: db
        .prepare(
          "SELECT member,confirmed FROM signoffs WHERE code=? AND edition=?",
        )
        .all(t.code, edition),
    };
  };
}
function ledgerEdition(t) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        t.code,
        t.currency,
        t.members.map((m) => m.id),
        t.bills,
        t.payments || [],
        t.advances || [],
        t.hub,
      ]),
    )
    .digest("hex");
}
export function stopMessage(t, me, p) {
  const stop = t.items.find((x) => x.id === p.id);
  if (!stop || p.title !== stop.title || p.d !== stop.d || p.time !== stop.time)
    throw Error("站点已变更，请刷新后再留言");
  const posts = (t.discussion ??= []);
  const live = (x) =>
    x.stop === stop.id && x.title === stop.title && x.d === stop.d;
  if (p.remove) {
    const row = posts.find((x) => x.id === p.remove && live(x));
    if (!row || row.by !== me) throw Error("只能撤回自己的留言");
    t.discussion = posts.filter((x) => x !== row);
    return;
  }
  const text = typeof p.text === "string" ? p.text.trim() : "";
  if (!text || text.length > 350) throw Error("请输入 1 至 350 字");
  if (
    posts.some(
      (x) =>
        live(x) && x.by === me && x.text === text && Date.now() - x.at < 30000,
    )
  )
    throw Error("这条留言刚刚发过");
  if (p.reply && !posts.some((x) => live(x) && x.id === p.reply))
    throw Error("回复的留言已撤回");
  if (posts.length >= 500) throw Error("小队留言已满，请先整理旧留言");
  posts.unshift({
    id: randomUUID(),
    stop: stop.id,
    title: stop.title,
    d: stop.d,
    at: Date.now(),
    by: me,
    text,
    reply: p.reply || "",
  });
}
