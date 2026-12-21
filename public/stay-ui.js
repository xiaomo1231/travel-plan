import { day, days } from "./core.js";
import { coords } from "./map.js";
import { names, clock } from "./legs.js";
import { rankLodging } from "./rhythm.js";
import { lodgingInputs } from "./quotes.js";
import { priceStay, stayLine, activeStay } from "./stay.js";

export function stayUI({
  get,
  btn,
  icon,
  esc,
  money,
  grid,
  join,
  field,
  cap,
  modal,
  row,
  dialog,
  mutate,
  request,
  refresh,
}) {
  let batch, job, results;
  const label = (b) => b.name + (b.nearby ? "附近" : "");
  const fields = (x) =>
    grid(
      field(
        "minutes",
        "每天往返分钟",
        x?.minutes ?? "",
        "number",
        "min=0 max=1440 " + (x ? "required" : ""),
      ) +
        field(
          "commute",
          "每人每天往返费用",
          x?.commute ?? "",
          "number",
          "min=0 max=1000000 step=0.01 " + (x ? "required" : ""),
        ),
    );
  function manual() {
    return `<details><summary>已有通勤估算？手动填写</summary>${fields()}</details><small>暂时留空也能保存。稍后可标记住处，按每天首末站算路。</small>`;
  }
  function lodging() {
    const { t } = get();
    if (days(t) < 2)
      return "<p>当天往返，未计算住宿。酒店和航班仍可单独查价。</p>";
    const offers = rankLodging(t),
      paused = lodgingInputs(t)
        .map((x) => priceStay(t, x))
        .filter((x) => x.paused);
    const cheap = offers.slice().sort((a, b) => a.total - b.total)[0];
    const limit = t.rhythm?.roundTrip,
      scale = Math.max(1, ...offers.map((x) => x.total * 100));
    function line(x) {
      const chosen = t.stayId === x.id;
      const diff =
        cheap && x.total != null
          ? Math.round((x.total - cheap.total) * 100)
          : null;
      const time = cheap ? x.minutes - cheap.minutes : 0;
      return `<section class="stayOffer">
      <div><b>${chosen ? icon("bed-double") : ""}${esc(x.title)}</b><strong>${x.paused ? "暂不排名" : money(x.total * 100)}</strong></div>
      ${chosen ? "<small>小队计划住处 · 不代表已预订</small>" : ""}
      ${
        x.paused
          ? `<p class="warn">${esc(x.paused)}</p>`
          : `<div class="stayScale" aria-hidden="true"><i style="width:${(x.roomCents * 100) / scale}%"></i><i style="width:${(x.travelCents * 100) / scale}%"></i></div>
      <small>${x.rooms} 间或套 · 房费 ${money(x.roomCents)}　通勤 ${money(x.travelCents)}</small>
      <p class="${x.over ? "warn" : ""}">${x.computed ? "按行程 · 日均 " + x.minutes + " 分钟，最长 " + x.peak + " 分钟" : "手填 · 每天往返 " + x.minutes + " 分钟"}${x.over ? "，超出 " + x.over + " 分钟" : ""}</p>
      ${offers.length > 1 ? `<small>${!diff ? "全队总价最低" : "比最低价多 " + money(diff) + (time ? "，每天" + (time < 0 ? "少" : "多") + Math.abs(time) + " 分钟" : "，日均耗时相同")}</small>` : ""}`
      }
      ${x.watch ? `<p><small>${esc(x.source || "监控报价")}${x.quoteAt ? " · " + new Date(x.quoteAt).toLocaleString() + " · 每间全程 " + money(x.quoteTotal * 100) : ""} ${esc(x.detail)}</small></p>` : ""}
      ${x.note ? `<p>${esc(x.note)}</p>` : ""}
      ${row(
        (x.base
          ? btn(
              "staySee",
              "逐日通勤" +
                (x.report?.conflicts
                  ? " · " + x.report.conflicts + " 天需留意"
                  : ""),
              "route",
              "soft",
              x.id,
            )
          : cap(btn("staySetup", "按行程算路", "map-pin", "soft", x.id))) +
          cap(
            btn("stayEdit", "手填通勤", "", "link", x.id) +
              btn("stayRemove", "移除", "", "link", x.id),
          ),
      )}
    </section>`;
    }
    return `<div class="stayPage"><div class="workHeading"><h3>住哪儿更合适</h3>${cap(btn("lodging", "添加报价", "plus", "soft"))}</div>
     <p>${t.size} 人 · ${days(t) - 1} 晚 · 按全队房费与通勤费合计。${limit ? "优先往返不超过 " + limit + " 分钟的住处。" : ""}</p>
     ${offers.length ? `<div class="stayKey"><span>房费</span><span>往返交通</span>${cap(btn("traffic", "通勤要求", "sliders-horizontal", "link"))}</div>` : ""}
     ${join([...offers, ...paused], line) || "<p>先加一间酒店，或从核实过的监控报价里选。标点后可以看每天几点出门、玩到几点能回来。</p>"}
     </div>`;
  }
  function existing(t, id) {
    const x = lodgingInputs(t).find((r) => r.id === id);
    if (!x) throw Error("住宿已移除，请刷新");
    return priceStay(t, x);
  }
  function pick(t, x) {
    const w = t.watches?.find((w) => w.id === x.watch),
      q = w?.history?.[0];
    const pins = t.items.filter((v) => coords(v, t));
    const options =
      q?.loc && q.name === x.product && !x.stale
        ? [
            {
              loc: q.loc,
              name: q.name,
              nearby: !!w.page,
              address: w.page ? "人工关联的附近标点" : "监控报价标点",
            },
          ]
        : [];
    results = { t, id: x.id, options };
    modal(
      "标记住处",
      `<p>${esc(x.title)} · 选择酒店入口或附近地标。换位置会清空该处的旧算路，并取消原来的计划住处选择。</p>` +
        (options.length
          ? btn(
              "stayLocate",
              "用报价位置 · " + options[0].address,
              "map-pin",
              "wide",
              0,
            )
          : "") +
        (t.amap
          ? field("hotelQuery", "高德地点搜索", x.product || x.title) +
            btn("staySearch", "查找分店", "search", "soft") +
            '<div id="stayMatches" aria-live="polite"></div>'
          : "") +
        (pins.length
          ? `<h3>用已标记的附近地点</h3>${join(pins, (v) => btn("stayNear", v.title + "附近", "map-pin", "wide", v.id))}`
          : "") +
        `<details ${!t.amap && !pins.length ? "open" : ""}><summary>输入 WGS84 坐标</summary>${field("name", "分店名称", x.title) + grid(field("lat", "纬度", "", "number", "step=any min=-85 max=85") + field("lng", "经度", "", "number", "step=any min=-180 max=180")) + btn("stayCoord", "保存坐标", "check", "soft")}</details>` +
        "<small>请核对城市、分店和入口。位置和路线由小队共享。</small>",
    );
  }
  function detail(t, x, focus) {
    const selected = t.stayId === x.id;
    const { offline } = get(),
      edit = t.captain && !offline,
      remote = edit && (t.amap || t.osrm);
    if (!x.report) return;
    const all = x.report.daily.flatMap((v) => v.edges);
    const missing = all.filter((e) => e.pinned && !e.same && !e.checked);
    const segment = (
      e,
    ) => `<div class="stayLeg"><div><b>${esc(e.a.title)} → ${esc(e.b.title)}</b>
      <p>${esc(stayLine(e))}${e.minutes == null ? "" : e.fare == null ? " · 车费待查" : " · 全队 " + money(Math.round(e.fare * 100)) + (e.manual ? " 手填" : "")}</p>
      <small>${esc(e.source)}${e.checked ? " · " + new Date(e.checked).toLocaleString() : ""}${e.fixed ? " · 已指定" : ""}</small>
      ${e.mode === "transit" ? `<small> · 按 ${clock(e.start)} 查班次</small>` : ""}
      </div>${e.pinned && !e.same ? btn("stayStep", "查看路段", "chevron-right", "iconOnly", x.id + ":" + e.id) : ""}</div>`;
    modal(
      "逐日通勤",
      `<div class="staySheet"><h3>${esc(x.title)}</h3>
   <p>${esc(label(x.base))} ${selected ? " · 计划住处" : ""}</p>
   ${row((edit ? btn("stayChoose", selected ? "取消计划住处" : "设为计划住处", "bed-double", selected ? "soft" : "primary", x.id) + btn("staySetup", "改位置", "map-pin", "link", x.id) : "") + (selected ? btn("stayHome", "导航到住处", "navigation", "link") : ""))}
   <p>${x.report.missing ? "已知" : "全程"}通勤 ${x.report.minutes} 分钟 · ${x.report.unpriced || x.report.missing ? "已知车费" : "全队车费"} ${money(x.report.cents)}</p>
   <small>入住日只算回住处，离店日只算从住处出发。按同一住处、全员同行估算。若当天已排住处，请核对有无重复。</small>
   ${edit ? row((remote && missing.length ? btn("stayBatch", "联网查 " + Math.min(missing.length, 6) + " 段", "route", "soft", x.id) : "") + (x.base.use && x.pending ? "" : btn("stayUse", x.base.use ? "改回手填排名" : "按逐日结果排名", "check", "link", x.id))) : ""}
   ${x.paused ? `<p class="warn">${esc(x.paused)}，暂不参与排名。</p>` : x.computed ? "<small>按逐日测算参与排名。</small>" : "<small>仍按手填通勤参与排名。</small>"}
   ${remote ? "<p><small>每段会向已配置的路网服务发送起终点，最多查三种方式，可能消耗配额。重查会清除该段手填费用。</small></p>" : edit ? "<p>未配置路网服务，可先手填通勤参与排名。</p>" : ""}
   ${join(
     x.report.daily,
     (
       v,
     ) => `<section id="stayDay${v.d}"><div class="stayHead"><b>${day(t, v.d).slice(5).replace("-", "/")} · 第 ${v.d + 1} 天</b><span>${v.missing ? "已知 " : ""}${v.minutes} 分钟</span></div>
    ${join(v.edges, segment)}
    <small>加上当天站间交通，已知 ${v.combined} 分钟${v.unknown ? " · 另有 " + v.unknown + " 段待查" : ""}</small>
    ${join(v.warnings, (w) => `<p class="warn">${esc(w)}</p>`)}</section>`,
   )}
    </div>`,
    );
    if (focus != null)
      dialog
        .querySelector("#stayDay" + Number(focus))
        ?.scrollIntoView({ block: "nearest" });
  }
  function step(t, x, e) {
    const id = x.id + ":" + e.id;
    const edit = t.captain && !get().offline;
    modal(
      "通勤路段",
      `<h3>${esc(e.a.title)} → ${esc(e.b.title)}</h3>
   <p>${esc(stayLine(e))}</p>
   ${join(
     e.choices,
     (c) => `<div class="entry"><b>${names[c.mode]} · ${c.minutes} 分钟</b>
    <p>${e.manual && c.mode === e.mode ? "手填全队 " + money(e.fare * 100) : c.total == null ? "车费待查" : "全队 " + esc(c.currency) + " " + c.total}${c.mode === "taxi" ? " · " + c.count + " 辆车" : ""}</p>
    ${c.steps?.length ? `<details><summary>路线指引</summary>${join(c.steps, (v) => "<p>" + esc(v) + "</p>")}</details>` : ""}
    ${edit && e.checked && e.fixed !== c.mode ? btn("stayMode", "指定" + names[c.mode], "check", "link", id + ":" + c.mode) : ""}
    </div>`,
   )}
    ${edit && e.checked && e.fixed ? btn("stayMode", "恢复自动选路", "", "link", id) : ""}
    ${edit && e.checked && e.mode && e.mode !== "walk" ? grid(field("fare", "这段全队费用 · " + esc(t.currency), e.manual ? e.fare : "", "number", "step=0.01 min=0") + btn("stayFare", "保存费用", "check", "soft", id + ":" + e.mode)) + (e.manual ? btn("stayReset", "取消手填费用", "", "link", id) : "") : ""}
    ${edit && (t.amap || t.osrm) ? `<p>查询会把起终点交给路网服务。重查将清除本段手填费用。</p>${btn("stayOne", e.checked ? "重新算路" : "联网算路", "route", "soft", id)}` : ""}
    ${btn("stayReturn", "返回每日通勤", "arrow-left", "link", id)}`,
    );
  }
  async function query(t, x, edges) {
    if (batch) throw Error("请等当前算路完成");
    const root = (batch = { stop: false });
    modal(
      "复核酒店通勤",
      '<p id="stayStatus" role="status"></p>' +
        btn("stayCancel", "查完本段后停止", "", "soft"),
    );
    const status = dialog.querySelector("#stayStatus");
    const failed = [];
    let i = 0;
    try {
      for (const e of edges) {
        if (root.stop || !dialog.open || !status.isConnected || get().t !== t)
          break;
        status.textContent =
          ++i + " / " + edges.length + "　" + e.a.title + " → " + e.b.title;
        try {
          await request("stayRoute", {
            id: x.id,
            d: e.d,
            edge: e.id,
            key: e.key,
          });
        } catch (err) {
          failed.push("第 " + (e.d + 1) + " 天 · " + err.message);
          if (
            err instanceof TypeError ||
            /请刷新|密钥|配额|加入|已变动/.test(err.message)
          )
            break;
        }
      }
      if (get().t !== t || !status.isConnected || !dialog.open) return;
      await refresh(true);
      const now = get().t;
      if (
        !status.isConnected ||
        !dialog.open ||
        now?.me !== t.me ||
        now.code !== t.code
      )
        return;
      detail(now, existing(now, x.id), edges.length === 1 ? edges[0].d : null);
      dialog.querySelector("[role=alert]").textContent = failed.join("。");
    } finally {
      batch = null;
    }
  }
  async function run(a, key) {
    if (!a.startsWith("stay") || a === "stayHome") return false;
    const { t, d, offline } = get();
    if (a === "stayCancel") {
      if (batch) batch.stop = true;
      return true;
    }
    const [id, edge, mode] = key.split(":");
    if (["stayLocate", "staySearch", "stayNear", "stayCoord"].includes(a)) {
      if (!results || results.t !== t || offline) throw Error("请重新选择位置");
      const state = results;
      const form = dialog.querySelector("form");
      const p = Object.fromEntries(new FormData(form));
      if (a === "staySearch") {
        const root = dialog.querySelector("#stayMatches");
        const search = (job = {});
        root.textContent = "正在查找…";
        try {
          const v = await request("places", { q: p.hotelQuery, city: t.city });
          if (state !== results || job !== search || !root.isConnected)
            return true;
          const offset = results.options.length;
          results.options.push(...v.places);
          root.innerHTML =
            join(v.places, (s, i) =>
              btn(
                "stayLocate",
                s.name + " · " + s.address,
                "",
                "wide",
                i + offset,
              ),
            ) || "没找到，请换个关键词";
        } catch (err) {
          root.textContent = err.message;
        }
        return true;
      }
      const data =
        a === "stayNear"
          ? { near: key }
          : a === "stayCoord"
            ? {
                name: p.name,
                loc: [p.lat ? +p.lat : null, p.lng ? +p.lng : null],
              }
            : results.options[+key];
      await mutate("stayPin", { ...data, id: state.id });
      if (get().t?.me === t.me) detail(get().t, existing(get().t, state.id));
      return true;
    }
    const x = existing(t, id);
    const edges = x.report?.daily.flatMap((v) => v.edges) || [];
    const e = edges.find((v) => v.id === edge);
    if (a === "staySee" || a === "stayReturn" || a === "stayToday")
      detail(t, x, a === "stayToday" ? d : e?.d);
    else if (a === "stayStep") step(t, x, e);
    else if (a === "staySetup") pick(t, x);
    else if (a === "stayEdit")
      modal(
        "手填通勤",
        `<input type="hidden" name="id" value="${esc(id)}"><h3>${esc(x.title)}</h3>${fields(x.pending ? {} : t.lodging.find((y) => y.id === id))}<p>保存后按固定数值参与排名。已查的路段会保留。</p>`,
        "stayManual",
      );
    else if (a === "stayRemove")
      modal(
        "移除住宿方案",
        `<input type="hidden" name="id" value="${esc(id)}"><p>将一并移除「${esc(x.title)}」的通勤路线。不会取消订单或停止查价。</p>`,
        "dropOffer",
        "确认移除",
      );
    else if (a === "stayOne" || a === "stayBatch")
      await query(
        t,
        x,
        a === "stayOne"
          ? [e]
          : edges.filter((z) => z.pinned && !z.same && !z.checked).slice(0, 6),
      );
    else if (a === "stayChoose" || a === "stayUse")
      await mutate(a === "stayChoose" ? "stayPick" : "stayUse", {
        id,
        on: a === "stayChoose" ? t.stayId !== id : !x.base.use,
      });
    else if (["stayMode", "stayFare", "stayReset"].includes(a)) {
      const fare = dialog.querySelector("[name=fare]")?.value;
      await mutate("stayMode", {
        id,
        d: e.d,
        edge: e.id,
        key: e.key,
        mode: a === "stayReset" ? e.fixed : mode,
        fare: a === "stayFare" ? fare : undefined,
        reset: a === "stayReset",
      });
      if (get().t?.me === t.me) detail(get().t, existing(get().t, id), e.d);
    } else return false;
    return true;
  }
  return { lodging, manual, run };
}

export function stayStrip(t, d, btn) {
  const stay = activeStay(t, d);
  if (!stay) return "";
  const list = t.items.filter((x) => x.d === d);
  const out = stay.out && !list.some((x) => x.done);
  const e = out ? stay.out : stay.back;
  return (
    '<div class="stayStrip">' +
    btn(
      "stayToday",
      e ? stayLine(e) : "查看住处通勤",
      "bed-double",
      "link",
      stay.row.id,
    ) +
    btn("stayHome", "回住处", "navigation", "simple") +
    "</div>"
  );
}
