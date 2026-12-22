import { randomUUID } from "node:crypto";
import { sourceLink } from "./browser.js";
import { listedStops } from "./public/imports.js";

function credit(s) {
  const target = sourceLink(s, "guide");
  const u = new URL(target.credit);
  const part = new URL(target.url).searchParams.get("p");
  if (target.source === "B站" && /^[1-9]\d{0,3}$/.test(part))
    u.searchParams.set("p", part);
  return u.href;
}
export function linksFrom(text) {
  const list = new Map();
  for (const raw of String(text || "")
    .slice(0, 24576)
    .match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/gi) || []) {
    const { source, url } = sourceLink(raw, "guide");
    const link = credit(url);
    if (!list.has(link)) list.set(link, { source, url, link });
  }
  if (!list.size || list.size > 6)
    throw Error("请一次粘贴 1 至 6 条不同平台作品或门店链接");
  return [...list.values()];
}
const clean = (s) =>
  String(s || "")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
// Keep the beginning (title, disclosure, description) and sample later
// chapters instead of silently dropping the second half of long transcripts.
export function guideMaterial(text, limit = 16000) {
  if (text.length <= limit) return text;
  const marker = "\n【中间内容已省略】\n",
    head = Math.floor(limit * 0.4);
  const width = Math.floor((limit - head - 3 * marker.length) / 3);
  const gap = (text.length - head - width * 3) / 3;
  return [
    text.slice(0, head),
    ...[1, 2, 3].map((n) => {
      const end = n === 3 ? text.length : Math.floor(head + (gap + width) * n);
      return text.slice(end - width, end);
    }),
  ].join(marker);
}
// Timestamps must occur on a source line, independently of model output.
export function spotEvidence(body, spots) {
  const lines = body
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  function cue(s) {
    const a = s.match(/^(\d{1,6})s\s+/);
    if (a) return a[1] + " 秒";
    const b = s.match(/^(\d{1,5}(?:\.\d+)?)[–-](\d{1,5}(?:\.\d+)?)\s*秒/);
    if (b) return b[1] + "–" + b[2] + " 秒";
    if (/^\d{1,2}:\d\d\s*(?:[-–—~至到]|开门|开馆|闭馆|营业|停止入)/.test(s))
      return "";
    const c = s.match(/^(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\s+/);
    return c?.[1] || "";
  }
  return spots.map((s) => {
    const name = s.split("｜")[0].trim();
    const found = name.length > 1 ? lines.filter((x) => x.includes(name)) : [];
    return {
      name,
      found: !!found.length,
      times: [...new Set(found.map(cue).filter(Boolean))].slice(0, 4),
    };
  });
}
// Never use the editable summary as proof that a place was in the source.
export function sharedOrigin(row, spots) {
  const cues = spots.flatMap(({ title }) => {
    const hit = row.support?.find((x) => x.name === title && x.found);
    return hit ? [{ title, times: hit.times || [] }] : [];
  });
  return {
    url: credit(row.link),
    title: clean(row.title).slice(0, 110) || row.source || "攻略",
    at: row.at,
    ad: !!row.ad,
    cues,
  };
}
// Link a single-page review to its original visible text without persisting
// the full page, playback frames or any account data alongside the trip.
export function readReceipts() {
  const cache = new Map();
  function remember(owner, v) {
    const id = randomUUID();
    const body = clean(v.text).slice(0, 45000);
    const expires = Date.now() + 1800000;
    while (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(id, {
      owner,
      expires,
      body,
      row: {
        title: clean(v.title),
        source: v.source,
        at: v.at || Date.now(),
        link: credit(v.credit),
        ad: /广告|带货|团购|推广|合作|返佣|优惠券/.test(body),
      },
    });
    const timer = setTimeout(() => cache.delete(id), 1800000);
    timer.unref();
    return id;
  }
  function origin(owner, id, spots) {
    const r = cache.get(id);
    if (!r || owner !== r.owner || r.expires <= Date.now())
      throw Error("原文核对已过期，请重新读取，或改存手动笔记");
    return sharedOrigin(
      {
        ...r.row,
        support: spotEvidence(
          r.body,
          spots.map((s) => s.title),
        ),
      },
      spots,
    );
  }
  return { remember, origin };
}

export function finishInbox(t, match, state) {
  const list = t.guideInbox || [];
  for (const item of list.filter(match))
    if (item.receipt) {
      (t.guideLog ??= []).unshift({
        receipt: item.receipt,
        source: item.source,
        state,
        at: Date.now(),
      });
      t.guideLog = t.guideLog.slice(0, 50);
    }
  t.guideInbox = list.filter((x) => !match(x));
}
export function guideProgress(t, receipt, queue) {
  const byStatus = new Map();
  const count = (state) => byStatus.set(state, (byStatus.get(state) || 0) + 1);
  for (const x of t.guideInbox || []) {
    if (x.receipt !== receipt) continue;
    const entry = queue.find((r) => r.original === x.url || r.link === x.url);
    count(
      {
        ready: "等待核对",
        reading: "正在读取",
        failed: "需队长处理",
        waiting: "已排队",
      }[entry?.state] || "等待队长确认读取",
    );
  }
  for (const x of t.guideLog || [])
    if (x.receipt === receipt && Date.now() - x.at < 7 * 86400000)
      count(x.state);
  return byStatus.size
    ? "本会话待处理及最近 7 天处理记录（最多保留全队最近 50 条）\n" +
        [...byStatus].map(([state, n]) => state + " " + n + " 条").join("，")
    : "本会话暂无待处理或近期处理记录。";
}
export function inboxGuides(t, entries, receipt, kind) {
  const inbox = (t.guideInbox ??= []);
  const fresh = entries.filter((x) => !inbox.some((y) => y.url === x.link));
  if (!fresh.length) throw Error("这些攻略已经在队长的待处理列表里。");
  if (inbox.length + fresh.length > 20)
    throw Error("请队长先处理待提取的攻略，收件箱最多放 20 条。");
  const rows = fresh.map((x) => ({
    id: randomUUID(),
    kind,
    receipt,
    source: x.source,
    url: x.link,
    at: Date.now(),
  }));
  inbox.unshift(...rows);
  return rows;
}

// Only retain the optional public-note access parameters in process memory.
// No credentials, account cookies or extra query fields enter the guide table.
export function noteAccess(entry) {
  if (entry.source !== "小红书") return null;
  const u = new URL(entry.url),
    target = new URL(entry.link);
  if (
    u.origin !== target.origin ||
    u.pathname !== target.pathname ||
    u.hostname === "xhslink.com"
  )
    return null;
  const token = u.searchParams.get("xsec_token");
  if (!token || token.length > 1024 || /[\r\n]/.test(token)) return null;
  target.searchParams.set("xsec_token", token);
  const source = u.searchParams.get("xsec_source");
  if (/^[\w-]{1,60}$/.test(source || ""))
    target.searchParams.set("xsec_source", source);
  return target.href;
}
// Short-lived search-note parameters never become part of a public URL,
// persisted job or cross-device session. Keep only notes selected for this flow.
export function searchNotes() {
  const active = new Map();
  function remember(owner, entry) {
    const url = noteAccess(entry);
    if (!url || !owner) return;
    const key = randomUUID();
    const until = Date.now() + 10 * 60000;
    if (active.size >= 300) active.delete(active.keys().next().value);
    active.set(key, { owner, url, link: entry.link, until });
    setTimeout(() => active.delete(key), 600000).unref();
    return key;
  }
  function use(owner, keys, url) {
    if (!owner || typeof keys !== "string" || !keys) return url;
    for (const k of keys.split(",").slice(0, 6)) {
      const row = active.get(k);
      if (
        row &&
        row.owner === owner &&
        row.until > Date.now() &&
        row.link === url
      )
        return row.url;
    }
    return url;
  }
  return { remember, use };
}
export function guideQueue({ db, browse, read, extract, listen, notify }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS guide_queue(code TEXT NOT NULL,id TEXT PRIMARY KEY,stamp TEXT NOT NULL,data TEXT NOT NULL);CREATE INDEX IF NOT EXISTS guide_queue_code ON guide_queue(code)",
  );
  const running = new Set(),
    access = new Map();
  const accessKey = (code, id) => code + "-" + id;
  function remember(code, rows, entries) {
    for (const row of rows) {
      const entry = entries.find((x) => x.link === row.url),
        url = entry && noteAccess(entry);
      if (!url) continue;
      const key = accessKey(code, row.id),
        expires = Date.now() + 30 * 60000;
      access.set(key, { url, expires });
      setTimeout(() => access.delete(key), 30 * 60000).unref();
    }
  }
  function sharedURL(code, row) {
    const v = access.get(accessKey(code, row.id));
    return v?.expires > Date.now() ? v.url : null;
  }
  function forget(code, id) {
    access.delete(accessKey(code, id));
  }
  const get = (code, id) =>
    JSON.parse(
      db
        .prepare("SELECT data FROM guide_queue WHERE code=? AND id=?")
        .get(code, id)?.data || "null",
    );
  function list(code) {
    return db
      .prepare("SELECT data FROM guide_queue WHERE code=? ORDER BY rowid DESC")
      .all(code)
      .map((x) => JSON.parse(x.data));
  }
  function stamp(code) {
    return db
      .prepare("SELECT stamp FROM guide_queue WHERE code=? ORDER BY rowid")
      .all(code)
      .map((x) => x.stamp)
      .join("");
  }
  function write(code, row) {
    row.updated = Date.now();
    db.prepare(
      "INSERT INTO guide_queue VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp,data=excluded.data",
    ).run(code, row.id, randomUUID(), JSON.stringify(row));
  }
  for (const { code, data } of db
    .prepare(
      "SELECT code,data FROM guide_queue WHERE json_extract(data,'$.state') IN ('waiting','reading')",
    )
    .all()) {
    write(code, {
      ...JSON.parse(data),
      state: "failed",
      reason: "部署机重启，未自动重读或调用模型。",
    });
  }
  function remove(code, id) {
    if (!get(code, id)) throw Error("条目已经移除");
    db.prepare("DELETE FROM guide_queue WHERE code=? AND id=?").run(code, id);
  }
  function summary(code) {
    return list(code).map(({ text, spots, transcript, support, ...x }) => ({
      ...x,
      count: spots?.length || 0,
    }));
  }
  function begin(t, p, resolveNote = (url) => url) {
    const code = t.code;
    if (running.has(code)) throw Error("请等这一批读取完再添加");
    const saved = list(code);
    const retry = new Map();
    const incoming = linksFrom(p.links).filter((x) => {
      const dupe = saved.filter(
        (r) => r.link === x.link || r.original === x.link,
      );
      if (!dupe.length) return true;
      if (
        dupe.length === 1 &&
        dupe[0].state === "failed" &&
        ![...retry.values()].includes(dupe[0].id)
      ) {
        retry.set(x.link, dupe[0].id);
        return true;
      }
      return false;
    });
    if (!incoming.length) throw Error("这些链接已经在待处理列表中");
    if (saved.length + incoming.length - retry.size > 20)
      throw Error("请先处理已有草稿，最多保留 20 条");
    if (p.useAI && !t.key) throw Error("请先配置模型");
    if (p.audio && (!listen || !(t.voiceKey || t.key)))
      throw Error("请先配置语音服务");
    const rows = incoming.map(({ source, link, url }) => {
      const row = {
        id: retry.get(link) || randomUUID(),
        state: "waiting",
        source,
        link,
        original: link,
        created: Date.now(),
        model: p.useAI ? t.model : "",
        pictures: !!(p.useAI && p.pictures),
        audio: !!p.audio && source !== "大众点评",
      };
      write(code, row);
      const inbox = p.useShared && t.guideInbox?.find((r) => r.url === link);
      const original = inbox && url === link && sharedURL(code, inbox);
      return { row, url: original || resolveNote(url) };
    });
    running.add(code);
    setImmediate(async () => {
      try {
        const halted = new Map();
        for (const { row, url } of rows) {
          if (!get(code, row.id)) continue;
          row.state = "reading";
          write(code, row);
          try {
            if (halted.has(row.source)) throw Error(halted.get(row.source));
            const retrieve = () =>
              browse(
                code,
                {
                  kind: "guide",
                  link: url,
                  ...(row.audio
                    ? { audio: true, spread: true, start: 0, seconds: 15 }
                    : {}),
                },
                true,
              );
            if (!get(code, row.id)) continue;
            let v = await retrieve();
            for (let attempt = 0; v.busy && attempt < 4; attempt++) {
              if (!get(code, row.id)) break;
              row.stage = "等待专用浏览器 · 第 " + (attempt + 1) + " 次";
              write(code, row);
              await new Promise((resolve) =>
                setTimeout(resolve, 5000 * (attempt + 1)),
              );
              if (!get(code, row.id)) break;
              v = await retrieve();
            }
            delete row.stage;
            if (!get(code, row.id)) continue;
            if (v.busy) throw Error("专用浏览器忙，请关闭登录或查价窗口后重读");
            if (v.issue)
              halted.set(
                row.source,
                "平台连接或访问受限，本条已跳过，请稍后再读",
              );
            if (v.loginRequired) {
              halted.set(row.source, "该平台前一条要求验证，本条已跳过");
              if (!v.reason) throw Error("该平台需登录或验证，请处理后重试");
            }
            if (v.reason) throw Error(v.reason);
            row.link = credit(v.credit || row.link);
            if (
              list(code).some(
                (x) =>
                  x.id !== row.id && x.state === "ready" && x.link === row.link,
              )
            )
              throw Error("该作品已在待核对列表，平台跳转后地址相同");
            row.title = clean(v.title).slice(0, 110);
            row.scope = v.scope || "页面资料";
            row.personal = !!v.personal;
            row.at = v.at || Date.now();
            const notices = [];
            const heard = [];
            if (row.audio) {
              const clips = (v.clips?.length ? v.clips : [v.clip])
                .filter(Boolean)
                .slice(0, 3);
              for (const [index, clip] of clips.entries()) {
                if (!get(code, row.id)) break;
                const fresh = read(code);
                if (
                  !fresh ||
                  fresh.voiceKey !== t.voiceKey ||
                  fresh.voiceModel !== t.voiceModel ||
                  (!t.voiceKey && fresh.key !== t.key)
                ) {
                  notices.push("转写设置已改变，已停止后续转写。");
                  break;
                }
                row.stage = "转写讲解 " + (index + 1) + " / " + clips.length;
                write(code, row);
                try {
                  const v = clean((await listen(fresh, clip)).text);
                  if (v)
                    heard.push(
                      clip.from + "–" + clip.to + " 秒　" + v.slice(0, 1600),
                    );
                } catch {
                  notices.push("转写中断，请核对语音服务与 WebM 支持。");
                  break;
                }
              }
              if (!get(code, row.id)) continue;
              delete row.stage;
              if (!heard.length) notices.push("未取得讲解，只参考可读的图文。");
              else {
                row.transcript = heard.join("\n");
                row.scope += "、转写 " + heard.length + " 段";
                if (heard.length < (v.expected || clips.length))
                  notices.push("仅部分时段转写成功。");
              }
            }
            const body = [
              row.transcript ? "讲解片段（非完整视频）\n" + row.transcript : "",
              clean(v.text),
            ]
              .filter(Boolean)
              .join("\n");
            const points = v.spot
              ? [v.spot.name + "｜" + v.spot.detail]
              : listedStops(body);
            let text = body;
            if (row.model) {
              const fresh = read(code);
              if (
                !fresh.key ||
                fresh.key !== t.key ||
                fresh.model !== row.model
              )
                notices.push("模型设置有变，仅保留可读内容。");
              else
                try {
                  const frames = row.pictures
                    ? (v.frames || []).slice(0, 6)
                    : [];
                  const r = await extract(fresh, {
                    text: guideMaterial(body),
                    frames,
                  });
                  text = clean(r.text);
                  if (!text) throw Error("empty");
                  row.frames = frames.length;
                  row.summarized = true;
                  if (body.length > 16000)
                    notices.push("文案较长，模型只读取分段摘录。");
                  for (const m of text.matchAll(
                    /^地点[｜|]([^｜|\n]+)[｜|]([^\n]*)/gm,
                  ))
                    points.push(m[1].trim() + "｜" + m[2]);
                } catch {
                  text = body;
                  notices.push("模型未能提取，保留原文和可识别地点。");
                }
            }
            if (!text) throw Error("未取得可用图文，请单条处理或补充文案");
            row.warning = notices.join(" ");
            row.text = text.slice(0, 5000);
            row.spots = [
              ...new Map(
                points.map((x) => [x.split("｜")[0].trim(), clean(x)]),
              ).values(),
            ].slice(0, 30);
            row.support = spotEvidence(body, row.spots);
            row.ad = /广告|带货|团购|推广|合作|返佣|优惠券/.test(body);
            row.state = "ready";
          } catch (e) {
            delete row.stage;
            row.state = "failed";
            row.reason = /登录|验证|窗口|页面|平台|专用浏览器|取得可用/.test(
              e.message,
            )
              ? clean(e.message).slice(0, 130)
              : "未读取到作品，可用单条模式核对链接或登录状态。";
          }
          if (get(code, row.id)) write(code, row);
        }
      } finally {
        running.delete(code);
        notify(read(code));
      }
    });
  }
  return { get, begin, summary, stamp, remove, remember, sharedURL, forget };
}
