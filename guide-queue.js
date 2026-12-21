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
export function guideQueue({ db, browse, read, extract, notify }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS guide_queue(code TEXT NOT NULL,id TEXT PRIMARY KEY,stamp TEXT NOT NULL,data TEXT NOT NULL);CREATE INDEX IF NOT EXISTS guide_queue_code ON guide_queue(code)",
  );
  const running = new Set();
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
    return list(code).map(({ text, spots, ...x }) => ({
      ...x,
      count: spots?.length || 0,
    }));
  }
  function begin(t, p) {
    const code = t.code;
    if (running.has(code)) throw Error("请等这一批读取完再添加");
    const saved = list(code);
    const incoming = linksFrom(p.links).filter(
      (x) => !saved.some((r) => r.link === x.link || r.original === x.link),
    );
    if (!incoming.length) throw Error("这些链接已经在待处理列表中");
    if (saved.length + incoming.length > 20)
      throw Error("请先处理已有草稿，最多保留 20 条");
    if (p.useAI && !t.key) throw Error("请先配置模型");
    const rows = incoming.map(({ source, link, url }) => {
      const row = {
        id: randomUUID(),
        state: "waiting",
        source,
        link,
        original: link,
        created: Date.now(),
        model: p.useAI ? t.model : "",
        pictures: !!(p.useAI && p.pictures),
      };
      write(code, row);
      return { row, url };
    });
    running.add(code);
    setImmediate(async () => {
      try {
        const halted = new Set();
        for (const { row, url } of rows) {
          if (!get(code, row.id)) continue;
          row.state = "reading";
          write(code, row);
          try {
            if (halted.has(row.source))
              throw Error("该平台前一条要求验证，本条已跳过");
            const v = await browse(code, { kind: "guide", link: url }, true);
            if (!get(code, row.id)) continue;
            if (v.busy) throw Error("专用浏览器忙，请关闭登录或查价窗口后重读");
            if (v.loginRequired) halted.add(row.source);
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
            const body = clean(v.text);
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
                row.warning = "模型设置有变，仅保留页面文案。";
              else
                try {
                  const frames = row.pictures
                    ? (v.frames || []).slice(0, 6)
                    : [];
                  const r = await extract(fresh, {
                    text: body.slice(0, 16000),
                    frames,
                  });
                  text = clean(r.text);
                  row.frames = frames.length;
                  row.summarized = true;
                  for (const m of text.matchAll(
                    /^地点[｜|]([^｜|\n]+)[｜|]([^\n]*)/gm,
                  ))
                    points.push(m[1].trim() + "｜" + m[2]);
                } catch {
                  row.warning = "模型未能提取，保留原文和可识别地点。";
                }
            }
            if (!text) throw Error("未取得可用图文，请单条处理或补充文案");
            row.text = text.slice(0, 5000);
            row.spots = [
              ...new Map(
                points.map((x) => [x.split("｜")[0].trim(), clean(x)]),
              ).values(),
            ].slice(0, 30);
            row.ad = /广告|带货|团购|推广|合作|返佣|优惠券/.test(body);
            row.state = "ready";
          } catch (e) {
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
  return { get, begin, summary, stamp, remove };
}
