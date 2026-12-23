import webpush from "web-push";
import { createHash, randomBytes } from "node:crypto";
import { muted } from "./monitor.js";

// Accept only browser push services. Never follow a URL supplied as a callback.
export function subscription(value) {
  let url;
  try {
    url = new URL(value?.endpoint);
  } catch {
    throw Error("浏览器未返回有效的通知地址");
  }
  const provider =
    /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/;
  if (
    !provider.test(url.hostname) ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.href.length > 3000 ||
    url.pathname.length < 3
  )
    throw Error("暂不支持此浏览器的通知服务");
  const key = (s, n) => {
    if (
      typeof s !== "string" ||
      !/^[a-zA-Z0-9_-]+={0,2}$/.test(s) ||
      s.length > 100 ||
      Buffer.from(s, "base64url").length !== n
    )
      throw Error("订阅资料不完整，请重新允许通知");
    return s;
  };
  return {
    endpoint: url.href,
    keys: {
      p256dh: key(value.keys?.p256dh, 65),
      auth: key(value.keys?.auth, 16),
    },
  };
}
function contact(value) {
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value || "")) return value;
  try {
    const u = new URL(value);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.hostname !== "localhost"
    )
      return u.origin;
  } catch {}
  return "";
}
const digest = (token) => createHash("sha256").update(token).digest("hex");
const labels = {
  journey: "行程",
  brief: "简报",
  weather: "天气",
  team: "小队",
  price: "价格",
  private: "队长待办",
  depart: "本人出门",
  arrival: "本人接驳",
};
export function phoneNotices({
  db,
  read,
  inbox,
  subject = process.env.WEB_PUSH_CONTACT || process.env.TRIP_PUBLIC_URL,
  send = webpush.sendNotification.bind(webpush),
}) {
  subject = contact(subject);
  db.exec(`CREATE TABLE IF NOT EXISTS phone_keys(id INTEGER PRIMARY KEY,keys TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS phone_notices(
    device TEXT PRIMARY KEY,code TEXT NOT NULL,person TEXT NOT NULL,tag TEXT UNIQUE NOT NULL,
    sub TEXT NOT NULL,topics TEXT NOT NULL,cursor INTEGER NOT NULL,
    retry INTEGER DEFAULT 0,failures INTEGER DEFAULT 0,attempt INTEGER DEFAULT 0,success INTEGER DEFAULT 0,
    issue TEXT DEFAULT '', sample INTEGER DEFAULT 0);`);
  const rowFor = (id) =>
    db.prepare("SELECT * FROM phone_notices WHERE device=?").get(id);
  const remove = (id) =>
    db.prepare("DELETE FROM phone_notices WHERE device=?").run(id);
  const keys = () => {
    let row = db.prepare("SELECT keys FROM phone_keys WHERE id=1").get();
    if (!row) {
      const value = webpush.generateVAPIDKeys();
      db.prepare("INSERT INTO phone_keys VALUES(1,?)").run(
        JSON.stringify(value),
      );
      return value;
    }
    return JSON.parse(row.keys);
  };
  function settings(t, me, p) {
    const id = digest(String(p.token).trim());
    const old = rowFor(id);
    if (p.action === "phoneOff") remove(id);
    if (p.action === "phoneOn") {
      if (!subject) throw Error("部署者尚未填写推送联系地址");
      const sub = subscription(p.subscription),
        topics = Object.keys(labels).filter(
          (k) =>
            (k !== "private" || me === t.members[0].id) &&
            p.topics?.[k] === true,
        );
      if (!topics.length) throw Error("至少选择一类提醒");
      const key = JSON.stringify(sub);
      if (
        db
          .prepare(
            "SELECT 1 FROM phone_notices WHERE code=? AND device<>? AND sub=?",
          )
          .get(t.code, id, key)
      )
        throw Error("本机已经用另一个身份订阅了这趟旅行，请先关闭原订阅");
      const latest = db
        .prepare("SELECT coalesce(max(seq),0) AS n FROM notices WHERE code=?")
        .get(t.code).n;
      const same = old?.sub === key;
      db.prepare(
        `INSERT OR REPLACE INTO phone_notices(device,code,person,tag,sub,topics,cursor,success,sample)
        VALUES (?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        t.code,
        me,
        same ? old.tag : randomBytes(16).toString("hex"),
        key,
        topics.join(","),
        same ? old.cursor : latest,
        same ? old.success : 0,
        old?.sample || 0,
      );
    }
    const row = rowFor(id);
    return {
      enabled: !!subject,
      publicKey: subject ? keys().publicKey : "",
      active: !!row,
      topics: row?.topics.split(","),
      tag: row?.tag,
      at: row?.success,
      issue: row?.issue,
      quiet:
        t.monitor?.quietStart && t.monitor.quietStart !== t.monitor.quietEnd
          ? [t.monitor.quietStart, t.monitor.quietEnd, t.monitor.zone].join(" ")
          : "",
    };
  }
  const busy = new Set();
  async function deliver(row, sample = false) {
    const now = Date.now(),
      id = row.device;
    if (!subject || busy.has(id)) return false;
    const t = read(row.code);
    if (
      !t ||
      !Object.keys(t.auth).some(
        (token) => digest(token) === id && t.auth[token] === row.person,
      )
    ) {
      remove(id);
      return false;
    }
    if (!sample && (row.retry > now || muted(t.monitor, now))) return false;
    const list = sample
      ? []
      : inbox(t, row.person, true).rows.filter(
          (n) =>
            n.unread &&
            n.seq > row.cursor &&
            row.topics.split(",").includes(n.topic) &&
            n.expires > now + 1000,
        );
    if (!sample && !list.length) return false;
    const latest = sample ? row.cursor : Math.max(...list.map((n) => n.seq));
    const categories = [
      ...new Set(list.map((x) => labels[x.topic]).filter(Boolean)),
    ];
    const payload = JSON.stringify({
      tag: row.tag,
      seq: sample ? 0 : latest,
      body: sample
        ? "这台设备已开启旅行提醒。"
        : categories.join("、") + " · " + list.length + " 条新提醒，点开查看。",
    });
    busy.add(id);
    try {
      await send(JSON.parse(row.sub), payload, {
        vapidDetails: { subject, ...keys() },
        timeout: 10000,
        TTL: sample
          ? 60
          : Math.max(
              1,
              Math.min(
                900,
                ...list.map((x) => Math.floor((x.expires - now) / 1000)),
              ),
            ),
        urgency: list.some((x) =>
          ["journey", "depart", "arrival"].includes(x.topic),
        )
          ? "high"
          : "normal",
      });
      db.prepare(
        "UPDATE phone_notices SET cursor=max(cursor,?),success=?,issue='',retry=0,failures=0 WHERE tag=?",
      ).run(latest, now, row.tag);
      return true;
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) {
        db.prepare("DELETE FROM phone_notices WHERE tag=?").run(row.tag);
        throw Error("本机订阅已失效，请重新开启");
      }
      const issue = [401, 403].includes(e.statusCode)
        ? "推送服务未接受当前密钥或联系地址"
        : e.statusCode === 429
          ? "推送服务暂时限流"
          : "推送服务暂时无法接收提醒";
      db.prepare(
        "UPDATE phone_notices SET attempt=?,failures=failures+1,retry=?,issue=? WHERE tag=?",
      ).run(
        now,
        now + Math.min(30, 2 ** Math.min(5, row.failures)) * 60000,
        issue,
        row.tag,
      );
      throw Error(issue);
    } finally {
      busy.delete(id);
    }
  }
  async function sample(p) {
    const row = rowFor(digest(String(p.token).trim()));
    if (!row || !subject) throw Error("请先开启本机通知");
    if (Date.now() - row.sample < 60000 || busy.has(row.device))
      throw Error("请稍后再试，每分钟可试发一次");
    db.prepare("UPDATE phone_notices SET sample=? WHERE tag=?").run(
      Date.now(),
      row.tag,
    );
    return { accepted: await deliver(row, true) };
  }
  let working = false;
  async function tick() {
    if (working || !subject) return;
    working = true;
    try {
      const ids = db
        .prepare("SELECT device FROM phone_notices WHERE retry<=?")
        .all(Date.now());
      async function worker() {
        while (ids.length) {
          const row = rowFor(ids.shift().device);
          if (row) await deliver(row).catch(() => {});
        }
      }
      await Promise.all([worker(), worker(), worker()]);
    } finally {
      working = false;
    }
  }
  return { tick, settings, sample, forget: (token) => remove(digest(token)) };
}
