import { randomUUID } from "node:crypto";
import { listTarget } from "./discovery.js";
import { dianpingPage } from "./dianping.js";
import { pageIdentity, sourceLink } from "./browser.js";
import { platformFor } from "./profiles.js";
import { gate, statusText } from "./availability.js";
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
    if (!entry && x.inPlanAt) {
      count("已收录到候选资料");
      continue;
    }
    count(
      {
        ready: "等待核对",
        reading: "正在读取",
        failed: "需队长处理",
        waiting: "已排队",
        deferred: "稍后自动重试",
        verification: "等待队长验证",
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
// Browser research uses a separate, explicit query. Never send the model
// prompt, private profiles, arrival addresses or payment data to a website.
export function browserTasks(p, t = {}, temp = new Map()) {
  if (p.depth !== "深度") return [];
  const sites = [
    ["siteRed", "小红书"],
    ["siteDy", "抖音"],
    ["siteBili", "B站"],
  ].filter(([key]) => p[key] === true || p[key] === "on");
  const query = String(p.platformTopic || "")
    .trim()
    .replace(/[ 　]+/g, " ");
  const store = String(p.researchStore || "").trim();
  const isList =
    /^https:\/\/(?:www|m)\.dianping\.com\/(?:search|shoplist|hotel\/list)\//i.test(
      store,
    );
  if (
    (sites.length || isList) &&
    (query.length < 2 ||
      query.length > 60 ||
      /[\r\n]|https?:|www\.|[0-9]{7}|@|住址|身份证|手机号|订单号/i.test(query))
  )
    throw Error(
      "请填 2 至 60 字的公开搜索词，例如「重庆 胶片 游玩」，不要填写个人信息",
    );
  const tasks = sites.map(([, source]) => ({
    source,
    query,
    keepNote: source === "小红书" && [true, "on"].includes(p.useNoteParam),
  }));
  if (isList) {
    const target = listTarget("攻略", store, query);
    if (
      target.source !== "大众点评" ||
      /[0-9]{9}|手机号|住址|身份证|订单号/.test(
        decodeURIComponent(new URL(target.url).pathname),
      )
    )
      throw Error("请粘贴不含个人信息的点评公开搜索页");
    tasks.push({ source: "大众点评", query, list: target.url });
  } else if (store) {
    const entries = linksFrom(p.researchStore);
    if (
      entries.length !== 1 ||
      entries[0].source !== "大众点评" ||
      !/^\/(?:shop|shopshare|hotel)\//i.test(new URL(entries[0].link).pathname)
    )
      throw Error("请贴一条大众点评门店详情链接");
    tasks.push({ source: "大众点评", link: entries[0].link });
  }
  // Only public URLs and opaque inbox IDs go into the resumable job. Note
  // parameters live exclusively in a short-lived Map for this job.
  const selected = new Map();
  const on = (v) => v === true || v === "on";
  const take = (entry, inboxId) => {
    if (tasks.some((x) => x.link === entry.link)) return;
    if (!selected.has(entry.link))
      selected.set(entry.link, {
        source: entry.source,
        link: entry.link,
        direct: true,
      });
    const task = selected.get(entry.link);
    if (inboxId) task.inboxId = inboxId;
    if (entry.source === "小红书" && on(p.useNoteParam)) {
      task.keepNote = true;
      const url = noteAccess(entry);
      if (url) temp.set(task.link, url);
    }
    if (on(p.planAudio) && entry.source !== "大众点评") {
      task.audio = true;
      task.revision = t.guideRevision || "";
    }
  };
  const pasted = String(p.platformLinks || "").trim();
  if (pasted.length > 8192) throw Error("指定链接过长，请只保留分享链接");
  if (pasted) for (const entry of linksFrom(pasted)) take(entry);
  for (const key of Object.keys(p).filter(
    (k) => k.startsWith("guidePick_") && on(p[k]),
  )) {
    const row = t.guideInbox?.find((x) => "guidePick_" + x.id === key);
    if (!row) throw Error("选中的攻略已从收件箱移除，请刷新后再选");
    const [entry] = linksFrom(row.url);
    if (entry.link !== row.url || entry.source !== row.source)
      throw Error("收件箱链接有变化，请重新选择");
    take(entry, row.id);
  }
  if (selected.size > 3) throw Error("指定链接和收件箱合计最多选 3 篇");
  if (on(p.planAudio) && ![...selected.values()].some((x) => x.audio))
    throw Error("转写只用于你指定的作品，请粘贴或选择一条视频链接");
  return [...selected.values(), ...tasks];
}
function planningExcerpt(value) {
  return String(value || "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "")
    .replace(/(?:1[3-9]\d{9}|\d{12,})/g, "")
    .split(/\r?\n/)
    .filter(
      (x) =>
        !/私信|微信号|加微|手机号|订单号|身份证|xsec_token|授权码/i.test(x),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
export function guideQueue({
  db,
  browse,
  read,
  extract,
  listen,
  notify,
  clock = Date.now,
  enabled = true,
}) {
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
      const entryData = { url, expires };
      access.set(key, entryData);
      setTimeout(() => {
        if (access.get(key) === entryData) access.delete(key);
      }, 30 * 60000).unref();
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
    const saved = JSON.parse(data);
    if (saved.recover && !saved.metered && saved.attempts < 3) {
      write(code, {
        ...saved,
        state: "deferred",
        next: clock() + 60000,
        stage: "",
        reason: "部署机重启，等待重新读取",
      });
      continue;
    }
    write(code, {
      ...saved,
      state: "failed",
      reason: "部署机重启，未自动重读或调用模型。",
    });
  }
  function remove(code, id) {
    if (!get(code, id)) throw Error("条目已经移除");
    forget(code, id);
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
        recover: !!p.recover,
        settings: t.guideRevision || "",
        attempts: 0,
        created: clock(),
        model: p.useAI ? t.model : "",
        pictures: !!(p.useAI && p.pictures),
        audio: !!p.audio && source !== "大众点评",
        continuous: !!p.audio && !!p.continuous && source !== "大众点评",
      };
      const inbox = p.useShared && t.guideInbox?.find((r) => r.url === link);
      const original = inbox && url === link && sharedURL(code, inbox);
      const resolved = original || resolveNote(url);
      if (row.recover && noteAccess({ source, link, url: resolved })) {
        row.temporary = true;
        remember(
          code,
          [{ id: row.id, url: link }],
          [{ source, link, url: resolved }],
        );
      }
      return { row, url: resolved };
    });
    for (const { row } of rows) write(code, row);
    dispatch(t, rows);
  }
  function dispatch(t, rows) {
    const code = t.code;
    running.add(code);
    setImmediate(
      () =>
        void processBatch().catch(() =>
          console.warn("批量读取中断，请检查数据目录和剩余空间"),
        ),
    );
    async function processBatch() {
      try {
        const halted = new Map();
        for (const { row, url } of rows) {
          const current = get(code, row.id);
          if (
            !current ||
            current.state !== row.state ||
            current.created !== row.created
          )
            continue;
          delete row.reason;
          delete row.next;
          delete row.stage;
          row.state = "reading";
          write(code, row);
          try {
            const source = row.source;
            const prior = halted.get(source) || hold(code, source);
            if (prior) {
              postpone(row, prior);
              write(code, row);
              continue;
            }
            if (row.temporary && !sharedURL(code, row)) {
              row.state = "failed";
              row.reason = "访问参数已过期，请重新粘贴完整分享链接。";
              write(code, row);
              continue;
            }
            if (
              (row.audio || row.model) &&
              (read(code)?.guideRevision || "") !== row.settings
            ) {
              row.state = "failed";
              row.reason = "模型或转写设置已变，请确认后重新读取。";
              write(code, row);
              continue;
            }
            row.attempts++;
            write(code, row);
            const retrieve = () =>
              browse(
                code,
                {
                  kind: "guide",
                  link: url,
                  ...(row.audio
                    ? {
                        audio: true,
                        spread: true,
                        continuous: row.continuous,
                        start: 0,
                        seconds: 15,
                        cancelled: () => !get(code, row.id),
                      }
                    : {}),
                },
                true,
              );
            if (!get(code, row.id)) continue;
            let v;
            try {
              v = await retrieve();
            } catch (e) {
              if (
                !/TimeoutError|AbortError/.test(e.name) &&
                !/net::|ECONN|页面连接未完成|Target page.*closed/i.test(
                  e.message,
                )
              )
                throw e;
              v = { issue: "network" };
            }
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
            if (v.busy || v.issue || v.loginRequired) {
              const problem = record(code, row, v);
              if (!v.busy) halted.set(source, problem);
              postpone(row, problem);
              write(code, row);
              continue;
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
            if (row.model || row.audio) {
              if ((read(code)?.guideRevision || "") !== row.settings)
                throw Error("服务设置已改变");
              row.metered = true;
              write(code, row);
            }
            const notices = [];
            const heard = [],
              captured = [];
            if (row.audio) {
              if (row.continuous && v.duration > 180)
                notices.push("视频超过 3 分钟，仅尝试转写前 180 秒。");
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
                  if (v) {
                    captured.push(clip);
                    heard.push(
                      clip.from + "–" + clip.to + " 秒　" + v.slice(0, 1600),
                    );
                  }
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
                if (row.continuous) {
                  const actual = captured;
                  row.intervals = actual.map(({ from, to }) => ({ from, to }));
                  row.scope +=
                    "（" +
                    actual.map((c) => c.from + "–" + c.to + " 秒").join("、") +
                    "）";
                  if (
                    actual.some(
                      (c, i) => c.from > (actual[i - 1]?.to || 0) + 1,
                    ) ||
                    actual.at(-1).to < Math.min(v.duration || 0, 180) - 1
                  )
                    notices.push("录制有缺口，请按标注时段核对。");
                }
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
          if (get(code, row.id)) {
            write(code, row);
            forget(code, row.id);
          }
        }
      } finally {
        running.delete(code);
        const fresh = read(code);
        if (fresh) notify?.(fresh);
      }
    }
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS guide_holds(code TEXT,source TEXT,until INTEGER,issue TEXT,PRIMARY KEY(code,source))",
  );
  function cooldown(code, source, now = clock()) {
    return db
      .prepare(
        "SELECT until,issue FROM guide_holds WHERE code=? AND source=? AND until>?",
      )
      .get(code, platformFor(source)?.name || source, now);
  }
  function hold(code, source) {
    const now = clock(),
      local = cooldown(code, source, now),
      trip = read(code) || {};
    const shared = [source, ...(source === "抖音" ? ["抖音直播"] : [])]
      .map((platform) => gate(trip, { platform }, now))
      .filter(Boolean)
      .sort((a, b) => b.until - a.until)[0];
    const v = !shared || local?.until > shared.until ? local : shared;
    if (v)
      return {
        next: v.until,
        reason:
          statusText(v) +
          (v.issue === "access" ? "，请核对授权后重试" : "，本平台稍后再读"),
        retryable: v.issue !== "access",
      };
  }
  function record(code, row, v) {
    if (v.loginRequired)
      return { verify: true, reason: "需要本人登录或安全验证" };
    if (v.busy)
      return {
        next: clock() + 120000,
        retryable: true,
        reason: "专用浏览器忙，请关闭登录或查价窗口",
      };
    const issue = ["limit", "access", "outage", "network"].includes(v.issue)
      ? v.issue
      : "network";
    const base =
      issue === "limit" ? 1800000 : issue === "access" ? 3600000 : 300000;
    const retry = Number(v.retryAfterMs ?? v.retry);
    const next =
      clock() +
      Math.min(
        7 * 86400000,
        Math.max(
          base * 2 ** Math.min(2, row.attempts - 1),
          Number.isFinite(retry) ? retry : 0,
        ),
      );
    db.prepare(
      "INSERT INTO guide_holds VALUES(?,?,?,?) ON CONFLICT(code,source) DO UPDATE SET until=max(until,excluded.until),issue=excluded.issue",
    ).run(code, row.source, next, issue);
    return {
      next,
      reason: statusText({ issue }),
      retryable: issue !== "access",
    };
  }
  async function readForPlan(code, task, check, temporary) {
    const { source, query, keepNote } = task;
    let link = task.link,
      original;
    const visit = async (params) => {
      check();
      const delayed = hold(code, source);
      if (delayed) return { skip: delayed.reason };
      let data;
      try {
        data = await browse(code, params, true);
      } catch {
        return { skip: "网页读取中断，请稍后重试" };
      }
      if (data.issue || data.busy || data.loginRequired)
        return { skip: record(code, { source, attempts: 1 }, data).reason };
      check();
      if (data.reason || data.source !== source)
        return { skip: "没有读到可核对的页面" };
      return data;
    };
    if (!enabled) return { skip: "专用浏览器未启用" };
    const selected = () =>
      !task.inboxId ||
      read(code)?.guideInbox?.some(
        (x) => x.id === task.inboxId && x.url === task.link,
      );
    const unavailable = { skip: "已从攻略收件箱移除" };
    if (!selected()) return unavailable;
    if (task.direct && keepNote && source === "小红书") {
      const note =
        temporary || (task.inboxId && sharedURL(code, { id: task.inboxId }));
      if (note) original = noteAccess({ source, link, url: note });
    }
    if (!link) {
      const temp = new Map();
      const search = await visit({
        kind: "discover",
        site: source,
        link: task.list,
        mode: "攻略",
        query,
        keepNote,
        onNote: (x) => {
          const url = noteAccess(x);
          if (url) temp.set(x.link, url);
        },
      });
      if (search.skip) return search;
      // Require an actual term in the result. A search page can contain
      // unrelated trending recommendations, especially after a redirect.
      const terms = query
        .toLowerCase()
        .split(/[\s,，、]+/)
        .filter((x) => x.length >= 2);
      if (
        !task.list &&
        terms.length === 1 &&
        terms[0].length > 4 &&
        /^[\p{Script=Han}]+$/u.test(terms[0])
      )
        terms.push(terms[0].slice(0, 2));
      const weight = (x) =>
        terms.reduce(
          (n, k) => n + Number(x.title.toLowerCase().includes(k)),
          0,
        );
      const item = (search.items || [])
        .filter(
          (x) =>
            x.source === source &&
            !x.promo &&
            weight(x) > 0 &&
            (!task.list || dianpingPage(new URL(x.link)) === "shop"),
        )
        .sort((a, b) => weight(b) - weight(a))[0];
      if (!item)
        return {
          skip: task.list
            ? "点评列表里没有名称匹配的非推广门店，请指定分店"
            : "没有找到标题相关且未标推广的作品",
        };
      if (
        task.list &&
        search.items.some(
          (x) =>
            x.link !== item.link &&
            !x.promo &&
            x.source === source &&
            dianpingPage(new URL(x.link)) === "shop" &&
            weight(x) === weight(item),
        )
      )
        return { skip: "有多家点评门店同样匹配，请指定分店链接" };
      link = item.link;
      original = temp.get(link);
    }
    const safe = credit(link);
    if (sourceLink(safe, "guide").source !== source)
      return { skip: "作品来源不匹配" };
    const voiceOK = () => {
      const t = read(code);
      return (
        task.direct &&
        task.audio &&
        source !== "大众点评" &&
        listen &&
        t &&
        (t.voiceKey || t.key) &&
        (t.guideRevision || "") === task.revision
      );
    };
    const audio = !!voiceOK();
    const page = await visit({
      kind: "guide",
      link: original || safe,
      ...(audio ? { audio: true, start: 0, seconds: 45 } : {}),
    });
    if (!selected()) return unavailable;
    if (page.skip) return page;
    const landed = page.credit && credit(page.credit);
    if (landed !== safe) {
      // An /explore link can resolve to /discovery/item on mobile. Accept
      // only a matching stable platform ID, including Bilibili's part number.
      const before = pageIdentity(sourceLink(safe, "guide"));
      const after = landed && pageIdentity(sourceLink(landed, "guide"));
      const short =
        task.direct &&
        (["xhslink.com", "v.douyin.com", "b23.tv"].includes(
          new URL(safe).hostname,
        ) ||
          dianpingPage(new URL(safe)) === "short");
      if (
        !after?.id ||
        after.source !== source ||
        (!short &&
          (!before?.id || after.id !== before.id || after.part !== before.part))
      )
        return { skip: "页面跳转，未采用其他作品" };
    }
    const text = planningExcerpt(page.text);
    const title = planningExcerpt(page.title).slice(0, 100);
    const ad =
      /可能涉及推广|付费推广|品牌合作|赞助播出|团购链接|返佣|广告合作|专属优惠码|购物车下单|直播间下单/;
    if (ad.test(text + " " + title)) return { skip: "含推广线索，未自动采用" };
    const hasText =
      text.replace(title, "").trim().length >= 10 &&
      /(正文|简介|字幕|章节|作品地点|门店|点评|地址|商户)/.test(
        page.scope || "",
      );
    const labels = hasText
      ? String(page.scope)
          .split("、")
          .filter((x) => x && !/(画面|配图)/.test(x))
      : [];
    let heard = "",
      notice = "";
    if (task.audio) {
      const clip = page.clip;
      if (!voiceOK() || !audio) notice = "语音服务未配置或设置已改变";
      else if (
        !clip ||
        !Number.isInteger(clip.from) ||
        !Number.isInteger(clip.to) ||
        clip.from !== 0 ||
        clip.to <= 0 ||
        clip.to > 46
      )
        notice = "没有取得开头的可用音轨";
      else {
        check();
        let raw;
        try {
          raw = (await listen(read(code), clip))?.text;
        } catch {
          notice = "转写中断，请核对语音服务";
        }
        check();
        if (!selected()) return unavailable;
        if (!voiceOK()) notice = "语音服务设置已改变，已丢弃转写";
        else if (raw) heard = planningExcerpt(raw);
        if (ad.test(heard)) return { skip: "讲解含推广线索，未自动采用" };
        if (heard.length >= 8)
          labels.push("口播 0–" + clip.to + " 秒，片段转写");
        else {
          heard = "";
          notice ||= "未取得足够讲解";
        }
      }
    }
    if (!hasText && !heard)
      return {
        skip:
          (notice ? notice + "，" : "") +
          "缺少可用正文或字幕，请从攻略页单独导入",
      };
    const scope = labels.join("、");
    return {
      entry: {
        url: landed,
        title,
        text:
          "平台摘录（" +
          scope +
          "） " +
          [
            heard && "讲解片段 " + heard.slice(0, hasText ? 205 : 345),
            hasText && text.slice(0, heard ? 135 : 355),
          ]
            .filter(Boolean)
            .join(" · "),
        date: new Date(clock()).toISOString(),
      },
      scope,
      notice,
    };
  }
  function postpone(row, problem) {
    row.state = "failed";
    row.reason = problem.reason;
    if (
      !row.recover ||
      row.metered ||
      row.attempts >= 3 ||
      clock() - row.created > 24 * 3600000
    )
      return;
    if (problem.verify) {
      row.state = "verification";
      return;
    }
    if (!problem.retryable || problem.next > row.created + 24 * 3600000) return;
    row.state = "deferred";
    row.next = problem.next;
  }
  function release(code, platform) {
    if (!enabled) return;
    for (const entry of db
      .prepare("SELECT source FROM guide_holds WHERE code=? AND issue='access'")
      .all(code))
      if (platformFor(entry.source)?.id === platform)
        db.prepare(
          "DELETE FROM guide_holds WHERE code=? AND source=? AND issue='access'",
        ).run(code, entry.source);
    for (const row of list(code)) {
      if (
        row.state !== "verification" ||
        platformFor(row.source)?.id !== platform
      )
        continue;
      row.state = "deferred";
      row.reason = "已确认登录，等待浏览器空闲";
      row.next = clock();
      write(code, row);
    }
  }
  function pause(code, id) {
    const row = get(code, id);
    if (!row || !["deferred", "verification"].includes(row.state))
      throw Error("任务状态已改变，请刷新");
    row.state = "failed";
    row.reason = "已停止自动重试";
    delete row.next;
    forget(code, id);
    write(code, row);
  }
  function tick() {
    if (!enabled || !browse || !read) return;
    for (const { code } of db
      .prepare(
        "SELECT DISTINCT code FROM guide_queue WHERE json_extract(data,'$.state') IN ('deferred','verification')",
      )
      .all()) {
      if (running.has(code) || running.size >= 2) continue;
      const t = read(code);
      if (!t) continue;
      const rows = [];
      for (const row of list(code).reverse()) {
        if (!["deferred", "verification"].includes(row.state)) continue;
        if (
          clock() - row.created > 24 * 3600000 ||
          (row.temporary && !sharedURL(code, row))
        ) {
          row.state = "failed";
          row.reason = row.temporary
            ? "访问参数已过期，请重新提交完整链接"
            : "超过一天，请确认是否仍需读取";
          delete row.next;
          write(code, row);
          forget(code, row.id);
          continue;
        }
        if (row.state !== "deferred" || row.next > clock()) continue;
        const blocked = hold(code, row.source);
        if (blocked) {
          postpone(row, blocked);
          write(code, row);
          continue;
        }
        rows.push({ row, url: sharedURL(code, row) || row.original });
        if (rows.length === 6) break;
      }
      if (rows.length) dispatch(t, rows);
    }
  }
  return {
    get,
    begin,
    summary,
    stamp,
    remove,
    remember,
    sharedURL,
    forget,
    tick,
    cooldown,
    readForPlan,
    release,
    pause,
  };
}
