import { day } from "./core.js";
import { tripClock } from "./field.js";
import { trackWindow, liveTracks } from "./pulse.js";

export function pulseUI({
  get,
  btn,
  modal,
  row,
  grid,
  field,
  esc,
  mutate,
  openDay,
  act,
  refresh,
}) {
  const names = { air: "航班", rail: "列车", spot: "景点" };
  const link = (x) =>
    `<a target="_blank" rel="noreferrer" href="${esc(x.url)}">${esc(x.platform || x.source)} ↗</a>`;
  function show(id) {
    const { t, offline } = get(),
      now = Date.now();
    const live = liveTracks(t, now),
      tracks = [...(t.tracks || [])].sort(
        (a, b) =>
          Number(b.id === id) - Number(a.id === id) ||
          a.date.localeCompare(b.date),
      );
    const stamp = (ms) => {
      const { date, time } = tripClock(t, ms);
      return date.slice(5) + " " + time;
    };
    const admin = t.captain && !offline;
    const cards = tracks
      .map((w) => {
        const state = trackWindow(t, w, now),
          current = live.includes(w);
        const running = w.lease && w.lastTry + 120000 > now;
        const inactive =
          state ||
          (!w.active
            ? "已暂停"
            : w.error
              ? "更新失败"
              : running
                ? "正在查询"
                : w.checked
                  ? "上次结果已失效"
                  : "等待首次查询");
        const r = w.result;
        const status = current
          ? r.alert
            ? "需核对"
            : w.changed
              ? "有变化"
              : "最近一次查询"
          : inactive;
        const next =
          w.active && !state
            ? running
              ? "正在刷新"
              : w.next > now
                ? "下次 " + stamp(w.next)
                : "后台排队中"
            : "";
        const refs = current
          ? r.refs || (r.url ? [r] : [])
          : w.kind === "rail"
            ? [
                {
                  url: "https://kyfw.12306.cn/otn/leftTicket/init",
                  source: "去 12306 核对",
                },
              ]
            : [];
        return `<section class="pulseRow"><header><small>${w.date} · ${names[w.kind]}</small><strong class="${current && r.alert ? "warn" : ""}">${status}</strong></header>
 <h3>${esc(w.title)}</h3>${w.zone ? `<small>出发地时区 · ${esc(w.zone)}</small>` : ""}
 ${current ? `<p class="${r.alert ? "warn" : ""}">${esc(r.detail)}</p><small>${esc(r.source)} · ${stamp(w.checked)} 更新</small>` : ""}
 ${w.error && !state ? `<p>${esc(w.error)}</p>` : w.deferred && w.active && !state ? "<p>同一服务要求延后，将按下方时间复查。</p>" : ""}
 ${next ? `<small>${offline ? "离线副本" : next}</small>` : ""}
 ${
   w.kind === "air" && state !== "已过期"
     ? `
 ${w.nearArrival || w.extraUsed ? `<small>临近到港加查 · ${w.extraUsed || 0}/6 次${w.extraUsed >= 6 ? "，已恢复每小时查询" : !w.nearArrival ? "，已关闭" : w.extraDue ? "，已安排" : ""}</small>` : ""}
 ${admin && (w.extraUsed || 0) < 6 ? btn("pulseNear", w.nearArrival ? "关闭到港加查" : "临近到港多查几次", "plane", "link", w.id) : ""}`
     : ""
 }
 ${refs.length ? `<p>${refs.map(link).join("　")}</p>` : ""}
 ${current && w.stop && r.alert ? btn("pulseChange", "看替代方案", "route", "soft", w.id) : ""}
 ${w.history.length ? `<details><summary>查看记录 · ${w.history.length}</summary>${w.history.map((h) => `<p>${stamp(h.at)}　${esc(h.detail)}</p>`).join("")}</details>` : ""}
 ${admin ? row((state === "已过期" || state === "地点已调整或打卡" ? "" : btn("pulseToggle", w.active ? "暂停" : "恢复", w.active ? "pause" : "play", "link", w.id)) + btn("pulseRemove", "移除", "trash-2", "link", w.id)) : ""}</section>`;
      })
      .join("");
    const controls = admin
      ? row(
          Object.entries(names)
            .map(([k, label]) => btn("pulseAdd", label, "plus", "soft", k))
            .join(""),
        )
      : "";
    modal(
      "出行动态",
      controls +
        (offline
          ? "<p>当前为离线副本，联网后请刷新。</p>"
          : btn("pulseRefresh", "刷新后台结果", "refresh-cw", "link")) +
        (cards ||
          "<p>还没添加动态。队长可在这里跟踪航班、列车余票和景点公告。</p>") +
        "<small>更新时间按 " +
        esc(tripClock(t).zone) +
        " 显示。查询结果供全队参考，请以官方通知为准。不会自动改行程或购票。</small>",
    );
  }
  function add(kind, stopId, flight) {
    const { t, d } = get();
    const date = day(t, d),
      rail = kind === "rail";
    const stops = t.items
      .filter((x) => !x.done && x.category === "游玩")
      .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
    const info = {
      air: "按出发地当地日期填写。出发前一天至次日，每小时向 Aviationstack 查询一次航班号和机场。离港和到港时间各按当地显示。",
      rail: "出发前 14 天至当天，每 3 小时尝试读取铁路 12306 公开查询页。填写具体站名，不加「站」。需要验证时暂停。",
      spot: "从游玩前 3 天起每 6 小时查一次。仅将城市、日期和所选公开景点名发给 Tavily。结果是检索线索，不能代替实时客流。",
    };
    const unavailable = !t.pulseServices?.[kind]
      ? {
          air: "请在服务端配置 AVIATIONSTACK_KEY 后重启。",
          rail: "请先启用部署机的专用浏览器。",
          spot: "请队长先配置 Tavily 搜索服务。",
        }[kind]
      : kind === "spot" && !stops.length
        ? "先在行程里添加游玩地点。"
        : "";
    const intro = "<p>" + info[kind] + "</p>";
    if (unavailable)
      return modal(
        "添加" + names[kind] + "动态",
        intro +
          "<p>" +
          unavailable +
          "</p>" +
          btn("pulse", "返回动态", "arrow-left", "link"),
      );
    const fields =
      kind === "spot"
        ? `<label>要关注的景点<select name="stop">${stops.map((x) => `<option value="${esc(x.id)}" ${(stopId ? x.id === stopId : x.d === d && stops.find((y) => y.d === d) === x) ? "selected" : ""}>第 ${x.d + 1} 天 · ${esc(x.title)}</option>`).join("")}</select></label>`
        : field("date", "出发日期", flight?.date || date, "date", "required") +
          (rail
            ? ""
            : field(
                "zone",
                "起飞机场时区",
                tripClock(t).zone,
                "text",
                "required maxlength=60",
              )) +
          field(
            "number",
            rail ? "车次" : "航班号",
            flight?.number || "",
            "text",
            rail
              ? 'required placeholder="G1234"'
              : 'required placeholder="MU1234"',
          ) +
          grid(
            field(
              "from",
              rail ? "上车站" : "出发机场",
              flight?.from || "",
              "text",
              rail
                ? 'required placeholder="重庆北"'
                : 'required placeholder="CKG"',
            ) +
              field(
                "to",
                rail ? "下车站" : "到达机场",
                flight?.to || "",
                "text",
                rail
                  ? 'required placeholder="成都东"'
                  : 'required placeholder="PVG"',
              ),
          ) +
          (rail
            ? '<label>余票席别<select name="seat"><option value="ZE">二等座</option><option value="ZY">一等座</option><option value="SWZ">商务座</option><option value="YW">硬卧</option><option value="RW">软卧</option><option value="YZ">硬座</option><option value="WZ">无座</option></select></label>'
            : "");
    modal(
      "添加" + names[kind] + "动态",
      intro +
        '<input type="hidden" name="kind" value="' +
        kind +
        '">' +
        (flight
          ? "<p>已从查价条件填入。请核对具体机场代码与起飞地时区，城市代码可能涵盖多个机场。</p>"
          : "") +
        fields +
        (kind === "air"
          ? '<label>临近到港时<select name="nearArrival"><option value="no">保持每小时一次</option><option value="yes">约每 15 分钟，最多加查 6 次</option></select></label><small>加查可能额外计费。获得预计到港时间后，在到港前一小时至到港后半小时内跟踪。</small>'
          : "") +
        "<small>动态对全队可见，订阅后也可能发往已绑定的群聊。数据服务可能按次计费。</small>",
      "editTrack",
      "开启跟踪",
    );
  }
  return async (a, id) => {
    switch (a) {
      case "pulse":
        show(id);
        break;
      case "pulseSpot": {
        const w = get().t.tracks?.find(
          (x) =>
            x.stop === id && trackWindow(get().t, x) !== "地点已调整或打卡",
        );
        if (w) show(w.id);
        else if (get().t.captain) add("spot", id);
        else show();
        break;
      }
      case "pulseWatch": {
        const t = get().t,
          w = t.watches?.find((x) => x.id === id);
        if (!w || w.hotel || !t.captain) throw Error("请重新打开机票监控");
        const number = w.match.replace(/\s/g, "").toUpperCase();
        const found = t.tracks?.find(
          (x) =>
            x.kind === "air" &&
            x.date === w.date &&
            x.number === number &&
            x.from === w.from &&
            x.to === w.to,
        );
        if (found) show(found.id);
        else add("air", null, { ...w, number });
        break;
      }
      case "pulseAdd":
        add(id);
        break;
      case "pulseRefresh":
        await refresh(true);
        show();
        break;
      case "pulseNear": {
        const w = get().t.tracks?.find((x) => x.id === id && x.kind === "air");
        if (!w || !get().t.captain) return show();
        if (
          w.nearArrival ||
          confirm(
            "在到港前一小时至到港后半小时内，约每 15 分钟查一次。还可加查 " +
              (6 - (w.extraUsed || 0)) +
              " 次，数据服务可能额外计费。开启吗？",
          )
        )
          await mutate("editTrack", {
            id,
            op: "nearArrival",
            enabled: !w.nearArrival,
          });
        break;
      }
      case "pulseToggle":
        await mutate("editTrack", { id, op: "toggle" });
        break;
      case "pulseRemove":
        if (confirm("移除这项动态和查询记录？"))
          await mutate("editTrack", { id, op: "remove" });
        break;
      case "pulseChange": {
        const { t } = get(),
          w = liveTracks(t).find((x) => x.id === id),
          stop = t.items.find((x) => x.id === w?.stop);
        if (!stop) return show(id);
        openDay(stop.d, true);
        await act("changePlan", stop.id);
        break;
      }
      default:
        return false;
    }
    return true;
  };
}
