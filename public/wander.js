import { coords } from "./map.js";
import { day } from "./core.js";
import { clock, dist, mins, names } from "./legs.js";
import { onDay } from "./field.js";
import {
  lockedStop,
  project,
  swapKey,
  recoverTime,
  timeLimit,
} from "./outing.js";

const stamp = (at) =>
  new Date(at).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export function wander({
  get,
  request,
  btn,
  esc,
  modal,
  row,
  field,
  area,
  join,
  dialog,
  mutate,
}) {
  let search, preview;
  const tag = (t, d) => JSON.stringify([t.code, t.me, day(t, d)]);
  function nearby(t, d, id) {
    const x = onDay(t, d),
      stop = x.route.items.find((s) => s.id === id) || x.next;
    const pins = x.route.items.filter((s) => coords(s, t));
    const center = pins.find((s) => s === stop) || pins[0];
    const canLocate = window.isSecureContext && navigator.geolocation;
    const reason = lockedStop(t, stop);
    if (!center && !canLocate) {
      modal(
        "查找附近",
        "<p>当天还没有标点。请让队长先给站点标点，或通过 HTTPS 打开网页后使用一次定位。</p>",
      );
      return;
    }
    search = { tag: tag(t, d), stop, reason, key: swapKey(t, d), places: [] };
    modal(
      "查找附近",
      `<div class="wander">
      <div class="browseOrigin"><label>从哪里找<select name="pin">
      ${join(pins, (p) => `<option value="${esc(p.id)}" ${p === center ? "selected" : ""}>${p.time} ${esc(p.title)}</option>`)}
      ${canLocate ? '<option value="gps">我的位置 · 定位一次</option>' : ""}</select></label>
      <label>范围<select name="radius"><option value="500">500 米</option><option value="1000" selected>1 公里</option><option value="2000">2 公里</option><option value="3000">3 公里</option></select></label></div>
      <div class="browseTerms">${join(["餐厅", "小吃", "咖啡", "夜宵", "行李寄存", "美术馆", "洗手间"], (s) => btn("poiTerm", s, "", "simple", s))}</div>
      <div class="browseFind">${field("q", "店名、菜名或想去的地方", "餐厅", "search", "required maxlength=40")}${btn("poiFind", "查附近", "search", "primary")}</div>
      <small class="locationNote"></small>
      ${stop ? `<p class="browseContext">${reason ? esc(reason) : "可试算替换 " + stop.time + " " + esc(stop.title) + "，队长采纳前保留原安排。"}</p>` : ""}
      <div id="poiList" aria-live="polite"></div></div>`,
    );
    const form = dialog.querySelector("form");
    const update = () => {
      const gps = form.elements.pin.value === "gps";
      form.querySelector(".locationNote").textContent = gps
        ? "点查附近会把一次手机定位与关键词发给旅行服务器和高德。旅行服务不保存定位，不发给队友。"
        : "查询会把所选站点坐标与关键词交给高德，不使用手机定位。";
      search.places = [];
      form.querySelector("#poiList").replaceChildren();
    };
    form.addEventListener("input", update);
    form.elements.q.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        form.querySelector("[data-a=poiFind]").click();
      }
    };
    update();
  }
  function current(t, d) {
    if (search?.tag !== tag(t, d) || search.key !== swapKey(t, d))
      throw Error("当天路线已变，请重新查找附近");
    return search;
  }
  function showList(t, state, root) {
    const { places, at, origin, keyword } = state;
    const min = +t.criteria?.foodScore || 0;
    const food = (x) =>
      /餐厅|小吃|火锅|美食|甜品|餐饮|咖啡|菜品|面馆|饭店|夜宵|早餐|中餐|西餐|料理/.test(
        keyword + x.type,
      );
    const low = (x) => min && food(x) && x.rating != null && x.rating < min;
    const below = places.filter(low);
    const group = places.filter((x) => !low(x));
    const result = (x) => `<section class="poiRow">
      <div class="poiHead"><b>${esc(x.title)}</b><span>${dist(x.meters)}</span></div>
      <div class="poiFacts">${esc([x.type, x.rating ? x.rating + " 分" : min && food(x) ? "评分待查" : "", x.cost ? "参考人均 ¥" + x.cost : ""].filter(Boolean).join(" · "))}</div>
      <p>${esc(x.address || "地址待查")}</p>
      ${x.hours ? `<p>今日参考时段　${esc(x.hours)}</p>` : "<small>今日营业时间待查</small>"}
      ${x.week || x.tag ? `<details><summary>营业说明与特色</summary><p>${esc(x.week)}</p><p>${esc(x.tag)}</p></details>` : ""}
      ${row(
        btn("poiMap", "地图", "navigation", "link", x.ref) +
          (!state.reason
            ? btn("poiTrial", "算算换到这里", "route", "soft", x.ref)
            : ""),
      )}
      <div id="trial-${x.ref}" aria-live="polite"></div>
      </section>`;
    root.innerHTML = `<small>高德 · ${stamp(at)} · 距${esc(origin)}的直线距离。价格、营业和寄存条件请向店家核实。</small>
      ${group.length ? join(group, result) : "<p>没有找到合适的结果，试试扩大范围或换个关键词。</p>"}
      ${below.length ? (t.criteria.exception ? `<details><summary>评分低于 ${min} 的备选 · ${below.length} 家</summary>${join(below, result)}</details>` : `<small>已略过 ${below.length} 家评分低于 ${min} 的餐馆。</small>`) : ""}`;
    lucide.createIcons();
  }
  async function find(t, d) {
    const state = current(t, d),
      form = dialog.querySelector("form"),
      root = form.querySelector("#poiList");
    const button = form.querySelector("[data-a=poiFind]");
    if (button.disabled || !form.reportValidity()) return;
    const pin = form.elements.pin.value,
      gps = pin === "gps",
      q = form.elements.q.value.trim();
    const origin = gps
      ? "定位点"
      : form.elements.pin.selectedOptions[0].textContent;
    const radius = +form.elements.radius.value;
    const controls = Array.from(
      form.querySelectorAll(".wander input,.wander select,.wander button"),
    );
    const valid = () =>
      root.isConnected &&
      dialog.open &&
      search === state &&
      tag(get().t, get().d) === state.tag;
    controls.forEach((b) => (b.disabled = true));
    state.places = [];
    try {
      let start;
      if (gps) {
        root.textContent = "正在获取一次定位…";
        const pos = await new Promise((ok, no) =>
          navigator.geolocation.getCurrentPosition(
            ok,
            () =>
              no(
                Error(
                  "定位失败。可选一个行程站点作为起点，或检查浏览器定位权限。",
                ),
              ),
            { timeout: 12000, maximumAge: 0, enableHighAccuracy: true },
          ),
        );
        if (pos.coords.accuracy > Math.min(500, radius / 2))
          throw Error("定位误差过大，请改选站点或到开阔处再试");
        start = [pos.coords.latitude, pos.coords.longitude].map(
          (n) => +n.toFixed(5),
        );
      }
      if (!valid() || document.hidden) {
        root.textContent = "页面已切换，请重新查询。";
        return;
      }
      root.textContent = "正在找附近的" + q + "…";
      const data = await request("around", {
        pin,
        gps,
        start,
        id: state.stop?.id,
        q,
        radius,
        consent: true,
      });
      if (!valid()) return;
      Object.assign(state, data, { origin, keyword: q });
      showList(t, state, root);
    } catch (e) {
      root.textContent = e.message;
    } finally {
      controls.forEach((b) => (b.disabled = false));
    }
  }
  function compare(t, r) {
    const line = (v) =>
      [
        v.minutes == null ? "时间待查" : v.minutes + " 分钟",
        v.total == null
          ? "车费待查"
          : v.total
            ? t.currency + " " + v.total
            : "免费",
      ].join(" · ");
    return `<div class="trialDetails"><strong>${esc(r.label)}</strong>
      <p>原安排　${esc(line(r.before))}<br>换这里　${esc(line(r.after))}</p>
      ${join(r.after.segments, (l) => `<p>${esc(l.from)} → ${esc(l.to)}<br><b>${l.mode ? l.mode + " " + l.minutes + " 分钟" : "路程待查"}</b></p>`)}
      ${join(r.warnings, (w) => `<p class="warn">${esc(w)}</p>`)}
      <small>按所选停留和原定开始时间比较相邻路段，车费按全队估算。未含餐费和排队时间。</small></div>`;
  }
  async function trial(t, d, x, state) {
    const root = dialog.querySelector("#trial-" + x.ref);
    const button = root.parentElement.querySelector("[data-a=poiTrial]");
    button.disabled = true;
    root.textContent = "在核对前后两段路…";
    try {
      x.report ??= await request("trySwap", { ref: x.ref, id: state.stop.id });
      if (!root.isConnected || !dialog.open || current(get().t, d) !== state)
        return;
      root.innerHTML =
        compare(t, x.report) +
        btn("poiSuggest", "提交替代建议", "git-branch", "soft", x.ref);
      lucide.createIcons();
      root.scrollIntoView({ block: "nearest" });
    } catch (e) {
      root.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  }
  function suggest(t, x, state) {
    modal(
      "提交替代建议",
      `<h3>${state.stop.time}　${esc(state.stop.title)} → ${esc(x.title)}</h3>
      <p>${esc(x.address)}　${x.cost ? "参考人均 ¥" + x.cost : "价格待查"}</p>
      ${compare(t, x.report)}
      <input type="hidden" name="ref" value="${x.ref}">
      ${area("why", "告诉队友为什么想换", "", "required maxlength=460")}
      <label class="choice"><input type="checkbox" name="anon">匿名展示</label>
      <small>队友可见门店、标点、估算路程与理由。不会分享你的定位。队长采纳后才会改动主线。</small>`,
      "suggestPlace",
      "发给小队",
    );
  }

  function schedule(t, d) {
    const x = onDay(t, d);
    if (!x.next) throw Error("今天没有待出发的地点");
    const leave = x.today
      ? x.local.time
      : clock(Math.max(0, x.leave)).slice(-5);
    preview = { tag: tag(t, d), x, mode: x.ride?.mode, key: swapKey(t, d) };
    modal(
      "现在出发，来得及吗",
      `<div class="timelineTry">
      <p>${esc(x.inbound?.a.title || (x.fromHotel ? "计划住处" : "出发位置待定"))} → <b>${esc(x.next.title)}</b></p>
      <div class="browseFind">${field("depart", "当地出发时间", leave, "time", "required")}${btn("delayTry", "晚 15 分钟", "", "soft", "15")}${btn("delayTry", "还原", "", "link", "0")}</div>
      <div class="trialModes">${join(x.inbound?.options || [], (c) => btn("tryMode", names[c.mode] + " " + c.minutes + " 分钟", "", "simple", c.mode))}</div>
      <div class="grid">${field("approach", "首段含缓冲 / 分", "", "number", 'inputmode="numeric" min=0 max=1440 placeholder="沿用路程"') + field("waitHere", "本站额外排队 / 分", x.queueReport?.wait || 0, "number", "inputmode=numeric min=0 max=720")}</div>
      ${x.queueReport ? `<div class="reportWait"><span>队友${Date.now() - x.queueReport.at < 60000 ? "刚刚" : Math.floor((Date.now() - x.queueReport.at) / 60000) + " 分钟前"}报告，预计排队 ${x.queueReport.wait} 分钟</span>${btn("useQueue", "按报告填", "clock", "link")}${btn("clearQueue", "不计排队", "", "link")}</div>` : ""}
      <small>若已在目的地，首段填 0。临时填的首段时间只用于这次试算。${x.leave < 0 ? "原定前一天出发，这里试算当天出发。" : ""}</small>
      <details class="trialDeadline"><summary>还要赶车或赴约？加一个到达时限</summary>
        <label>要赶到哪里<select name="limitStop"><option value="">不加时限</option>${join(
          x.route.items.filter((s) => !s.done),
          (s) =>
            `<option value="${esc(s.id)}">${s.time}　${esc(s.title)}</option>`,
        )}</select></label>
        ${field("limitTime", "当天最迟到达时间", "", "time")}
        <small>请算上检票或入场预留。此处不会新建预约。</small>
      </details>
      <div id="simulation" aria-live="polite"></div>
      <small>只在这台设备试算，不会改小队行程。使用已保存的路程和停留时间。请核对实时班次、路况和排队。</small>
      ${row((get().offline ? "" : btn("changePlan", "调整安排", "git-branch", "soft", x.next.id)) + btn("pocket", "看预约", "tickets", "link"))}</div>`,
    );
    const input = dialog.querySelector("[name=depart]");
    preview.reset = leave;
    input.form.oninput = () => {
      preview.solution = undefined;
      simulate(get().t, d);
    };
    simulate(t, d);
  }
  function simulate(t, d) {
    if (preview?.tag !== tag(t, d) || swapKey(t, d) !== preview.key)
      throw Error("当天行程已变，请重新试算");
    const { x, mode } = preview,
      form = dialog.querySelector("form"),
      root = form.querySelector("#simulation");
    const approach =
      form.elements.approach.value === ""
        ? null
        : +form.elements.approach.value;
    const wait = +form.elements.waitHere.value;
    if (
      !form.elements.approach.validity.valid ||
      !form.elements.waitHere.validity.valid
    ) {
      root.textContent =
        "首段请填 0 到 1440 的整分钟，排队请填 0 到 720 的整分钟。";
      return;
    }
    for (const b of form.querySelectorAll("[data-a=tryMode]"))
      b.setAttribute(
        "aria-pressed",
        String(approach == null && b.dataset.id === mode),
      );
    const value = form.elements.depart.value;
    if (!value) {
      root.textContent = "请选择当天出发时间";
      return;
    }
    const temp = x.route.items.find(
      (s) => s.id === form.elements.limitStop.value,
    );
    const by = form.elements.limitTime.value;
    if (temp && !by) {
      root.textContent = "请选择最迟到达时间，或改选不加时限。";
      return;
    }
    const open = temp
      ? [
          ...x.open,
          {
            title: "临时时限",
            time: by,
            stop: temp.id,
            stopTitle: temp.title,
            buffer: 0,
          },
        ]
      : x.open;
    const input = {
      ...x,
      open,
      approach,
      wait,
      buffer: t.traffic?.buffer ?? 8,
    };
    const original = project(input, mins(value), mode);
    const ideas = recoverTime(input, mins(value), mode, original);
    const solution = ideas[preview.solution];
    const rows = solution?.rows || original;
    const { tight, incomplete } = timeLimit(rows);
    const limit =
      tight && !tight.stuck
        ? `<p class="trialBound">最晚 <b>${clock(tight.latest)}</b> ${approach === 0 ? "开始" : "出发"}，才能在 ${clock(tight.due)} 前到${esc(tight.stop)}${incomplete ? "。另有预约路段待查" : ""}</p>`
        : "";
    const alternatives = ideas.length
      ? `<section class="travelFix">
      <strong>${solution ? "正在试算调整后的时间" : "这些调整有望赶上已关联的安排"}</strong>
      ${join(ideas, (v, i) => {
        const c = v.change;
        const changes = [
          ...(c
            ? [
                "首段改" +
                  names[c.mode] +
                  " " +
                  c.minutes +
                  " 分钟 · " +
                  (c.total == null
                    ? "车费待查"
                    : c.total
                      ? "全队约 " + c.currency + " " + c.total
                      : "免费"),
              ]
            : []),
          ...v.cuts.map(
            (r) =>
              r.s.title +
              "停留 " +
              (r.stay - r.cut) +
              " 分钟，少玩 " +
              r.cut +
              " 分钟",
          ),
        ];
        return `<button type="button" data-a="repairTry" data-id="${i}" aria-pressed="${v === solution}"><span>${changes.map(esc).join("<br>")}</span><b>${v === solution ? "还原" : "试算"}</b></button>`;
      })}
      <small>保留休息和交通缓冲，仍需核对现场情况。</small>
    </section>`
      : "";
    const pick =
      solution?.change ||
      (approach == null && x.inbound?.options.find((c) => c.mode === mode));
    const slot = rows.find((r) => r.missed.length),
      late = rows.find((r) => r.late);
    const loose = x.open.filter(
      (r) => !rows.some((a) => a.s.id === r.stop && a.s.title === r.stopTitle),
    );
    const warning = slot
      ? slot.missed[0].title +
        " 可能赶不上，需在 " +
        clock(slot.missed[0].due) +
        " 前到"
      : late
        ? late.s.title +
          (late.uncertain ? " 至少晚 " : " 预计晚 ") +
          late.late +
          " 分钟"
        : rows.some((r) => r.uncertain)
          ? "还有路程待查，暂时无法确定到达时间"
          : "已知路程未挤占后续安排";
    root.innerHTML = `<h3 class="${late || slot ? "warn" : ""}">${esc(warning)}</h3>${limit}${tight?.stuck ? `<p class="warn">${esc(tight.stuck)} 的开始时间受限，单靠提前出发也赶不上。</p>` : ""}${alternatives}
      ${pick ? `<small>${pick.total == null ? "车费待查" : pick.total ? "全队约 " + esc(pick.currency) + " " + pick.total : "免费"}${pick.mode === "taxi" ? "，已含候车预留" : ""} · ${esc(pick.source)}</small>` : ""}
      ${join(loose, (r) => `<p class="warn">另核对 ${esc(r.title)} · ${clock(mins(r.time) - r.buffer)} 前到场</p>`)}
      ${join(
        rows,
        (
          r,
        ) => `<div class="tryRow"><time>${r.uncertain ? "待查" : r.label}</time><div><b>${esc(r.s.title)}</b>${r.late ? `<strong class="warn">　${r.uncertain ? "至少" : ""}晚 ${r.late} 分钟</strong>` : ""}
        <small>计划 ${r.s.time} · ${r.ride == null ? "缺少路程" : (r.mode === "manual" ? "自填" : names[r.mode]) + " " + r.ride + " 分钟，另留 " + r.buffer + " 分钟"}</small>
        ${r.cut ? `<small class="trimmed">本次试算停留 ${r.stay - r.cut} 分钟</small>` : ""}
        ${join(r.deadlines, (v) => `<p class="${r.missed.includes(v) ? "warn" : ""}">${esc(v.title)} · ${clock(v.due)} 前到</p>`)}</div></div>`,
      )}`;
  }
  let walk,
    keep = false,
    screen,
    version = 0;
  const walkVisible = () => dialog.open && !!dialog.querySelector(".walkSheet");
  function lockLabel() {
    const button = dialog.querySelector('[data-a="keepScreen"]');
    if (!button) return;
    button.textContent = keep
      ? screen
        ? "已常亮 · 关闭"
        : "正在请求常亮"
      : "保持亮屏";
    button.setAttribute("aria-pressed", String(keep));
  }
  function release() {
    ++version;
    const old = screen;
    screen = null;
    old?.release().catch(() => {});
  }
  function stopKeeping() {
    keep = false;
    release();
    lockLabel();
  }
  async function stayOn() {
    if (!keep || !walkVisible() || document.hidden || screen) return;
    const started = ++version;
    lockLabel();
    try {
      const active = await navigator.wakeLock.request("screen");
      if (started !== version || document.hidden || !walkVisible() || !keep) {
        await active.release();
        return;
      }
      screen = active;
      active.addEventListener(
        "release",
        () => {
          if (screen !== active) return;
          screen = null;
          if (!document.hidden) keep = false;
          lockLabel();
        },
        { once: true },
      );
      lockLabel();
    } catch {
      if (started !== version) return;
      stopKeeping();
      const note = dialog.querySelector(".walkHint");
      if (note) note.textContent = "系统没有允许常亮，仍可手动翻步。";
    }
  }
  dialog.addEventListener("close", () => {
    if (!walkVisible()) stopKeeping();
  });
  new MutationObserver(() => {
    if (keep && !walkVisible()) stopKeeping();
  }).observe(dialog, { childList: true });
  document.addEventListener("visibilitychange", () => {
    if (keep) {
      if (document.hidden) release();
      else void stayOn();
    }
  });
  window.addEventListener("pagehide", stopKeeping);
  function touchSteps(node, n, last) {
    let origin;
    node.addEventListener(
      "touchstart",
      (e) => {
        origin =
          e.touches.length === 1 && !e.target.closest("button,a")
            ? e.touches[0]
            : null;
      },
      { passive: true },
    );
    node.addEventListener("touchcancel", () => {
      origin = null;
    });
    node.addEventListener(
      "touchend",
      (e) => {
        if (!origin || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - origin.clientX,
          dy = e.changedTouches[0].clientY - origin.clientY;
        origin = null;
        if (
          Math.abs(dx) < 65 ||
          Math.abs(dx) < 2 * Math.abs(dy) ||
          (dx < 0 && last) ||
          (dx > 0 && !n)
        )
          return;
        node
          .querySelector(dx < 0 ? "[data-a=walkNext]" : "[data-a=walkPrev]")
          ?.click();
      },
      { passive: true },
    );
  }
  function follow(t, d, action) {
    const { inbound, ride, fromHotel, next } = onDay(t, d),
      leg = ride || fromHotel;
    if (!next || !leg?.steps?.length)
      throw Error("路线已变化，请重新查看这段路");
    const hash = Array.from(
      JSON.stringify([next.id, inbound?.key, leg.mode, leg.steps]),
    ).reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619), 2166136261);
    const key = "walk-" + t.code + "-" + t.me;
    let n = 0;
    if (action === "followSteps") {
      try {
        const memo = JSON.parse(localStorage.getItem(key));
        if (memo?.hash === hash && Number.isInteger(memo.n)) n = memo.n;
      } catch {}
    } else {
      if (walk?.hash !== hash) throw Error("路线已换，请从下一站重新打开");
      n =
        action === "walkStart" ? 0 : walk.n + (action === "walkNext" ? 1 : -1);
    }
    n = Math.max(0, Math.min(leg.steps.length - 1, n));
    walk = { hash, n };
    try {
      localStorage.setItem(key, JSON.stringify(walk));
    } catch {}
    const last = n === leg.steps.length - 1;
    modal(
      "去" + esc(next.title),
      `<div class="walkSheet">
      <small>${esc(inbound?.a.title || "住处")} 出发 · ${names[leg.mode]}约 ${leg.minutes} 分钟</small>
      <div class="line"><b>第 ${n + 1} / ${leg.steps.length} 步</b><progress value="${n + 1}" max="${leg.steps.length}"></progress></div>
      <p class="direction" aria-live="polite" tabindex="-1">${esc(leg.steps[n])}</p>
      ${!last ? `<p class="nextTurn">接下来　${esc(leg.steps[n + 1])}</p>` : ""}
      <div class="walkExtras">${navigator.wakeLock ? btn("keepScreen", "保持亮屏", "", "link") : ""}${n > 1 ? btn("walkStart", "回到第一步", "rotate-ccw", "link") : ""}</div>
      <div class="walkMove">${n ? btn("walkPrev", "上一步", "chevron-left", "simple") : ""}
      ${last ? btn("stop", "到站指引", "map-pin", "primary", next.id) : btn("walkNext", "下一步", "chevron-right", "primary")}</div>
      ${row(btn("map", "打开地图", "navigation", "soft", next.id) + (inbound ? btn("leg", "全部交通", "route", "link", inbound.a.id) : ""))}
      <small class="walkHint">${get().offline ? "离线 · " : ""}${esc(leg.source || "已保存路线")}。左右滑动或点按翻步，不跟踪位置。进度只记在本机，不会替全队打卡。</small>
    </div>`,
    );
    lockLabel();
    touchSteps(dialog.querySelector(".walkSheet"), n, last);
    if (action !== "followSteps")
      dialog.querySelector(".direction").focus({ preventScroll: true });
  }
  async function run(a, id) {
    if (a === "keepScreen") {
      if (keep) stopKeeping();
      else if (walkVisible()) {
        keep = true;
        await stayOn();
      }
      return true;
    }
    const { t, d, offline } = get();
    if (["followSteps", "walkStart", "walkNext", "walkPrev"].includes(a)) {
      follow(t, d, a);
      return true;
    }
    if (a === "scheduleTry") {
      schedule(t, d);
      return true;
    }
    if (a === "repairTry") {
      preview.solution = preview.solution === +id ? undefined : +id;
      simulate(t, d);
      dialog
        .querySelector('[data-a="repairTry"][data-id="' + id + '"]')
        ?.focus({ preventScroll: true });
      return true;
    }
    if (a === "clearQueue" || a === "useQueue") {
      const report = onDay(t, d).queueReport;
      if (
        a === "useQueue" &&
        (!report || report.at !== preview.x.queueReport.at)
      )
        throw Error("报告已更新或过期，请重新打开试算");
      const input = dialog.querySelector("[name=waitHere]");
      input.value = a === "clearQueue" ? 0 : report.wait;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    if (a === "tryMode" || a === "delayTry") {
      preview.solution = undefined;
      const input = dialog.querySelector("[name=depart]");
      if (a === "tryMode") {
        preview.mode = id;
        input.form.elements.approach.value = "";
      } else if (id === "0") {
        input.value = preview.reset;
        input.form.elements.waitHere.value = 0;
        input.form.elements.limitStop.value = "";
        input.form.elements.limitTime.value = "";
        input.form.elements.approach.value = "";
        preview.mode = preview.x.ride?.mode;
      } else
        input.value = clock(
          Math.min(1439, mins(input.value || preview.reset) + 15),
        );
      simulate(t, d);
      return true;
    }
    if (!a?.startsWith("poi")) return false;
    if (
      ![
        "poiSearch",
        "poiFind",
        "poiMap",
        "poiTerm",
        "poiTrial",
        "poiSuggest",
      ].includes(a)
    )
      return false;
    if (offline && a !== "poiMap")
      throw Error("联网后可以查附近，离线时可按距离查看已标点的站点");
    if (a === "poiSearch") {
      nearby(t, d, id);
      return true;
    }
    if (a === "poiFind") {
      await find(t, d);
      return true;
    }
    if (a === "poiTerm") {
      const input = dialog.querySelector("[name=q]");
      input.value = id;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      return true;
    }
    const state = current(t, d);
    const x = state.places.find((v) => v.ref === id);
    if (!x) throw Error("请重新搜索");
    if (a === "poiMap") {
      const url =
        "https://uri.amap.com/marker?" +
        new URLSearchParams({
          position: [...x.loc].reverse().join(",") + "," + x.title,
          coordinate: "wgs84",
        });
      window.open(url, "_blank", "noopener,noreferrer");
    }
    if (a === "poiTrial") await trial(t, d, x, state);
    if (a === "poiSuggest") suggest(t, x, state);
    return true;
  }
  async function submit(a, p) {
    if (a !== "suggestPlace") return false;
    const { t, d } = get(),
      state = current(t, d);
    await mutate("idea", { ...p, id: state.stop.id });
    return true;
  }
  return { run, submit, compare };
}
