import { groupBase, routeCity } from "./nights.js";
import { quoteState, quotePanel, movement } from "./quotes.js";
import { describe, rhythmFields } from "./rhythm.js";
import { imports } from "./imports.js";
import { plan, leg, clock, names, dist, detours } from "./legs.js";
import { coords } from "./map.js";
import { day } from "./core.js";
import { baggage, bagResult } from "./bags.js";
import { extract } from "./video.js";
const pay = (c) =>
  c.total == null
    ? "价格待查"
    : c.total === 0
      ? "免费"
      : "约 " + (c.currency === "CNY" ? "¥" : c.currency + " ") + c.total;
const time = (x) =>
  new Date(x).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const guide = `<details open class="how"><summary>北广场出站后，箱子放哪儿？</summary>
<p><b>先问酒店。</b>如果今晚住解放碑、之后不回北站，先确认预订是否生效、几点能入住、能否提前存箱、费用和最晚取件时间。能寄就先去酒店，省得晚上折返。</p>
<p><b>准备打车。</b>铁路出站先确认人在北广场，跟随“网约车”指示找候车区。重庆日报报道出站口到乘车点约 80 米，候车区设有寄存柜。到柜前先看剩余大柜、计费和取件限制，再按柜机指引存入。</p>
<p><b>准备坐地铁。</b>跟随轨道交通指示进入重庆北站北广场站。寄递柜在付费区内，过安检、进闸后问站务员“智能寄递柜在哪”。选择寄存，按提示扫码实名、选柜、放箱关门，确认订单生效。公开说明最大格口可放 28 寸箱，实际尺寸和空位以现场为准。</p>
<p><b>离开前。</b>每人拍柜号、所在楼层和附近标志，自己保管取件码。核对最晚可取时间，确认能否从回程方向进闸。柜满可先咨询酒店，或到较场口站询问空柜。别把取件期限当成车站末班时间。</p>
<a href="https://www.cqnews.net/app/content_1564888638058926080.html" target="_blank" rel="noreferrer">重庆日报 · 2026.10.28</a><a href="https://admin.cq.gov.cn/ywdt/bmts/202604/t20260427_15636748.html" target="_blank" rel="noreferrer">重庆市政府 · 2026.04.27</a></details>`;
export function extras({
  get,
  btn,
  field,
  area,
  select,
  grid,
  row,
  cap,
  esc,
  modal,
  join,
  hidden,
  request,
  mutate,
  act,
  choice,
}) {
  let pois = [],
    poiId,
    bagForm;
  const number = (k, l, v, min = 0, max = 180) =>
    field(k, l, v, "number", `required min="${min}" max="${max}"`);
  function status(w) {
    const next = !w.active
      ? "已暂停"
      : w.loginRequired || w.waitingForLogin
        ? "同平台等待登录验证"
        : w.hold
          ? esc(w.hold.reason) +
            " · " +
            time(Math.max(w.next || 0, w.hold.until)) +
            " 后重试"
          : w.next > Date.now()
            ? (w.failures ? "重试 " : "下次 ") + time(w.next)
            : "等待后台复查";
    const notes = [
      next,
      quoteState(w),
      w.lastSuccess ? "最近读到报价 " + time(w.lastSuccess) : "",
      w.failures ? "连续失败 " + w.failures + " 次" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      `<div class="watchStatus"><small>${notes}</small>${cap(btn("editWatch", "调整", "", "link", w.id))}</div>` +
      (w.attempts?.length
        ? `<details><summary>复查日志 · 最近 ${w.attempts.length} 次</summary>${join(w.attempts, (x) => `<p>${time(x.at)} · ${x.manual ? "手动" : x.reused ? "后台复用同次页面" : "后台"} · ${esc(x.state)}${x.count ? " " + x.count + " 条" : ""}<br><small>耗时 ${(x.elapsed / 1000).toFixed(1)} 秒</small></p>`)}</details>`
        : "") +
      (w.observations?.length
        ? `<details><summary>${esc(w.observations[0].label)} · ${w.observations[0].price} ${esc(w.currency)}${w.change ? " · 有降价" : ""}</summary><small>仅队长可见，页面金额与已核实总价分开记录。</small>${join(w.observations, (x) => `<p>${time(x.at)}　${x.price}　${esc(x.label)}</p>`)}</details>`
        : "")
    );
  }
  const subtitle = (l) =>
    l.choice
      ? names[l.choice.mode] +
        " " +
        l.choice.minutes +
        " 分钟 · " +
        pay(l.choice) +
        (l.late
          ? " · 晚 " + l.late + " 分钟"
          : l.choice.factor > 1.8
            ? " · 绕行"
            : "")
      : "查看交通选项";
  function navigation(l, c) {
    if (!l.start || !l.end) return "";
    const amap = new URLSearchParams({
      from: [...l.start].reverse().join(",") + "," + l.a.title,
      to: [...l.end].reverse().join(",") + "," + l.b.title,
      mode: { taxi: "car", walk: "walk", transit: "bus" }[c.mode],
      coordinate: "wgs84",
    });
    const google = new URLSearchParams({
      api: "1",
      origin: l.start.join(","),
      destination: l.end.join(","),
      travelmode: { walk: "walking", taxi: "driving", transit: "transit" }[
        c.mode
      ],
    });
    return `<div class="row"><a href="https://uri.amap.com/navigation?${esc(amap)}" rel="noreferrer" target="_blank">高德查看全程</a><a href="https://www.google.com/maps/dir/?${esc(google)}" rel="noreferrer" target="_blank">Google 路线</a></div>`;
  }
  const actions = {
    journey: (t, d) => {
      const { legs, minutes, unknown, totals, items, warnings } = plan(t, d);
      const grouped = Object.entries(totals)
        .map(([k, v]) => k + " " + Number(v.toFixed(2)))
        .join(" / ");
      const later = legs.filter((l) => l.late > 0);
      const options = ["walk", "taxi", "direct"]
        .map((mode) => {
          const v = detours(t, d, mode)[0];
          return v
            ? `<p>${names[mode] || "直线初筛"} · 经「${esc(v.b.title)}」比跳过此站多 ${dist(v.extra)}。</p>`
            : "";
        })
        .join("");
      modal(
        "当天交通",
        `<h3>已知路程 ${minutes} 分钟</h3>${describe(t.rhythm) ? `<small>${esc(describe(t.rhythm))}</small>` : ""}${join(warnings, (w) => `<p class="warn">${esc(w)}</p>`)}${join(
          legs.filter((l) => l.saved),
          (l) =>
            `<p>去${esc(l.b.title)}优先${names[l.choice.mode]}，省 ${l.saved} 分钟。全队费用从 ${esc(pay(l.originalChoice))} 变为 ${esc(pay(l.choice))}。</p>`,
        )}<p>全队已知交通费 ${esc(grouped || "0")}，${unknown} 段缺路线或费用。未计景点、住宿和寄存费。</p>${join(legs, (l) => btn("leg", l.a.title + " → " + l.b.title + " · " + subtitle(l), "chevron-right", "wide", l.a.id))}<p>${later.length ? "照此节奏，最晚会落后 " + Math.max(...later.map((l) => l.late)) + " 分钟。请缩短停留、换交通或调整下站时间。" : "已算出的路段没有排期冲突。"}</p>
<h3>哪一站最绕？</h3>${options || "<p>至少需要三个已定位的地点。</p>"}<small>按相邻三站比较。直线只用于初筛，山路和过江以路网为准。</small>${row(cap(btn("traffic", "调整交通偏好", "sliders-horizontal", "soft") + btn("bagsForm", "寄存与入住", "luggage")) + btn("shareDay", "复制行程", "copy"))}
${row(cap(btn("pinpoint", "批量定位", "map-pin", "soft")) + btn("shift", "晚点出发", "clock", "soft") + btn("mix", "拼备选", "layers", "link"))}${cap(btn("batch", "联网计算当天已标点路段", "route", "wide"))}<p>${esc(items.length)} 站 · 联网计算可能消耗接口配额，每次最多 10 段。</p>`,
      );
    },
    traffic: (t) => {
      const v = t.traffic || {};
      modal(
        "通勤与旅行节奏",
        "<p>全队共用。留空表示不限。先看每天愿意花多久在路上，再按需要细调。</p>" +
          rhythmFields({ grid, field, select, area, btn }, t.rhythm) +
          "<details><summary>步行、打车与时间预留</summary>" +
          grid(
            number("seats", "每车可坐人数", v.seats ?? 4, 1, 9) +
              number("pickup", "等车与上下车 / 分", v.pickup ?? 10) +
              number("buffer", "每段机动时间 / 分", v.buffer ?? 8) +
              number("walk", "偏好步行上限 / 分", v.walk ?? 20),
          ) +
          "</details><small>每日交通只算已排进时间轴的路段。酒店往返上限用于住宿比价。手动选定的交通会保留，个人作息和补充要求也会用于生成路线。</small>",
        "traffic",
      );
    },
    leg: (t, d, id) => {
      const l = plan(t, d).legs.find((v) => v.a.id === id);
      if (!l) return;
      modal(
        "怎么去下一站",
        `<h3>${esc(l.a.title)} → ${esc(l.b.title)}</h3><p>${l.a.time} 到达，计划停留 ${l.stay} 分钟，下站 ${l.b.time}。另留 ${l.pref.buffer} 分钟机动${l.rest ? "和 " + l.rest + " 分钟休息" : ""}。${l.direct != null ? "两点直线 " + dist(l.direct) + "。" : ""}</p>
${
  join(
    l.options,
    (
      c,
    ) => `<div class="option"><div class="line"><b>${names[c.mode]} · ${c.minutes} 分钟</b><b>${pay(c)}</b></div>
<p>${c.meters ? dist(c.meters) + " · " : ""}${c.mode === "taxi" ? c.count + " 辆车，含等车 " + l.pref.pickup + " 分钟" : c.mode === "transit" && c.price != null ? "每人 " + c.price + " 元 × " + c.count + " 人" : "全队"}${c.transfers != null ? " · 换乘 " + c.transfers + " 次" : ""}${c.factor >= 1.8 ? " · 是直线的 " + c.factor.toFixed(1) + " 倍" : ""}</p>
<p class="${c.slack < 0 ? "warn" : ""}">最晚 ${clock(c.latest)} 出发 · ${c.slack < 0 ? "还差 " + -c.slack : "余量 " + c.slack} 分钟</p>
<details ${c === l.choice ? "open" : ""}><summary>${esc(c.source)} · 步骤</summary><ol>${join(c.steps, (s) => `<li>${esc(s)}</li>`) || "<li>仅有时距，请用地图核对。</li>"}</ol></details>${navigation(l, c)}
${c === l.choice ? (l.fixed ? "<small>已手动指定</small>" + cap(btn("chooseauto", "恢复自动推荐", "", "link", id)) : "<small>已用于行程</small>") : cap(btn("choose" + c.mode, "改用" + names[c.mode], "check", "soft", id))}</div>`,
  ) || "<p>暂无路网结果。可先为两站标点，配置路线接口再查询。</p>"
}
${l.checked ? "<p>最近查询 " + time(l.checked) + "</p>" : ""}${esc(l.errors.join("；"))}
<p>路线快照不含实时拥堵。重庆巡游车按里程估算，不含低速等候、停车和动态加价。推荐综合时长、步行偏好、每人费用和迟到风险。</p>
${row(btn("map", "打开终点导航", "navigation", "soft", l.b.id) + cap(btn("traffic", "交通偏好", "sliders-horizontal")))}
${cap(hidden(id) + field("city", "高德市内交通所在城市", routeCity(t, d), "text", "required"))}`,
        t.captain ? "route" : "",
        "联网重算本段",
      );
    },
    batch: async (t, d) => {
      if (!t.amap && !t.osrm) return actions.services(t);
      if (!routeCity(t, d))
        throw Error("当天涉及多个住宿城市，请逐段核对所在城市并单独算路");
      const list = plan(t, d)
        .legs.filter((l) => l.start && l.end)
        .sort((a, b) => (a.checked || "").localeCompare(b.checked || ""))
        .slice(0, 10);
      if (!list.length) throw Error("请先给至少两个相邻地点标点");
      if (
        !confirm(
          "计算 " +
            list.length +
            " 段路线，将发送地点坐标和时间，可能消耗配额。",
        )
      )
        return;
      let failures = [];
      modal("计算中", '<p id="progress"></p>');
      const node = document.getElementById("progress");
      for (
        let i = 0;
        i < list.length &&
        node.isConnected &&
        document.querySelector("dialog").open;
        i++
      ) {
        node.textContent =
          "正在查询第 " + (i + 1) + " / " + list.length + " 段";
        try {
          const next = await request("route", {
            id: list[i].a.id,
            city: routeCity(t, d),
            rev: t.rev,
          });
          if (t !== get().t) break;
          Object.assign(t, next);
        } catch (e) {
          failures.push(list[i].a.title + " · " + e.message);
        }
      }
      if (t === get().t) await get().refresh(true);
      if (node.isConnected && document.querySelector("dialog").open)
        modal(
          "计算结果",
          `<p>${esc(failures.join("\n") || "路线已更新。")}</p>` +
            btn("journey", "查看当天交通", "route", "soft"),
        );
    },
    findPoi: (t, d, id) => {
      poiId = id;
      const x = t.items.find((x) => x.id === id);
      modal(
        "搜索地点",
        field("q", "将关键词发送给高德", x.title) +
          field("city", "城市", routeCity(t, d)),
        "places",
        "查询候选位置",
      );
    },
    pickPoi: async (t, d, id) =>
      mutate("pin", { id: poiId, loc: pois[+id].loc }),
    services: (t) =>
      modal(
        "交通、报价与语音",
        `<p>仅队长可配置。密钥保存在本机，留空保留原值。服务端环境变量可作为备用配置。</p>${join(
          [
            ["amapKey", "高德 Web 服务", t.amap],
            ["priceKey", "SerpApi 酒店与机票", t.prices],
            ["voiceKey", "语音转写", t.voice],
          ],
          ([k, n, v]) =>
            field(k, n + (v ? " · 已配置" : ""), "", "password") +
            choice("clear" + k, "清除保存的密钥"),
        )}${field("voiceModel", "转写模型", t.voiceModel || "whisper-1")}<p>未设置语音密钥时使用聊天接口和聊天密钥。仅在手动提取时调用。</p>`,
        "services",
      ),
    editWatch: (t, d, id) => {
      const w = t.watches.find((x) => x.id === id);
      modal(
        "调整监控",
        hidden(id) +
          `<p>${esc(w.query || w.from + " → " + w.to)} · ${esc(w.date)}</p>` +
          (w.reference
            ? ""
            : field(
                "target",
                "目标金额 · " + esc(w.currency || t.currency),
                w.target,
                "number",
                'required min="0.01" step="0.01"',
              )) +
          select(
            "hours",
            "复查间隔（小时）",
            ["3", "6", "12", "24"],
            String(w.hours),
          ) +
          (w.reference || w.coupon
            ? ""
            : field(
                "drop",
                "同名报价降幅达到多少时提醒（%，0 关闭）",
                w.drop || 0,
                "number",
                "min=0 max=100 step=1 required",
              ) +
              "<small>比较相邻两次记录，网页金额须经人工核对且说明相同。条件仍需下单前确认。</small>") +
          "<p>从上次复查开始计算。修改不会恢复已暂停的任务，调整间隔会结束短时盯券。</p>",
        "adjustWatch",
        "保存监控",
      );
    },
    watches: (t) =>
      modal(
        "酒店与机票",
        `${cap(
          row(
            btn("webPrice", "浏览器查价", "search", "primary") +
              btn(
                "monitorBatch",
                "跨平台盯酒店",
                "bed-double",
                "soft",
                "酒店",
              ) +
              btn("monitorBatch", "盯单程机票", "plane", "soft", "机票") +
              btn("deals", "抖音直播优惠", "video", "soft") +
              btn("accounts", "平台登录", "key-round", "link"),
          ) +
            `<details class="dispatchHelp"><summary>用 SerpApi 监控酒店或机票</summary><p>按 ${esc(t.currency)} 查询，定时刷新会消耗接口额度。浏览器查价可单独使用。</p>${row(btn("hotelWatch", "监控酒店", "bed", "soft") + btn("flightWatch", "监控单程票", "plane", "soft") + btn("services", "接口设置", "settings", "link"))}</details>`,
        )}
${quotePanel(t, esc, time)}${t.watches?.length ? `<div class="line"><h3>正在监控 ${t.watches.filter((w) => w.active).length} 项</h3>${btn("inbox", "旅行提醒", "bell", "link")}</div><small>部署机在线时定时复查，时间按当前设备显示。价格仅供参考，不会自动预订。</small>` : ""}
${
  join(
    [...(t.watches || [])].sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Number(!!b.loginRequired) - Number(!!a.loginRequired),
    ),
    (w) =>
      w.reference
        ? `<section class="option"><b>${esc(w.query)} · 参考价</b><p>Trip.com · ${w.active ? "每 " + w.hours + " 小时" : "已暂停"} · 跟踪到 ${esc(w.date)}</p><small>推荐卡最低金额，适用日期可能不同，不计入行程总价。</small>
    ${status(w)}${w.error ? `<p class="warn">${esc(w.error)}</p>` : ""}
    ${w.samples?.length ? `<h3>${esc(w.currency)} ${w.samples[0].price}</h3><details><summary>参考记录 · ${w.samples.length}</summary>${join(w.samples, (q) => `<p>${time(q.at)}　${esc(w.currency)} ${q.price}</p>`)}</details>` : "<p>等待首次复查</p>"}
    ${cap(row(btn("checkPrice", "复查网页", "refresh-cw", "link", w.id) + (w.candidates?.length ? btn("reviewPage", "查看推荐", "", "link", w.id) : "") + btn("pauseWatch", w.active ? "暂停" : "恢复", "", "link", w.id) + btn("removeWatch", "删除", "", "link", w.id)))}</section>`
        : `<section class="option"><b>${esc(w.hotel || w.coupon ? w.query : w.from + " → " + w.to)} · ${esc(w.date)}${w.hotel ? " 至 " + esc(w.end) : ""}</b><p>${w.coupon ? "直播优惠" : w.adults + " 成人"} · 目标 ${w.target} · ${w.active ? "每 " + w.hours + " 小时" : "已暂停"} ${w.match ? " · 指定 " + esc(w.match) : ""}${w.terms?.length ? " · " + esc(w.terms.join("、")) : ""}</p>
${status(w)}${cap(w.active && w.platform === "抖音直播" && w.page === "deal" ? (w.liveWindow?.until > Date.now() ? `<p>正在短时盯券 · 至 ${time(w.liveWindow.until)}，最多再查 ${w.liveWindow.left} 次</p>` + btn("stopLive", "恢复普通间隔", "pause", "soft", w.id) : btn("startLive", "盯这场直播 1 小时", "video", "soft", w.id)) : "")}${w.lead && !w.lead.seen && (!w.lead.expires || w.lead.expires > Date.now()) ? `<p class="warn">${esc(w.lead.label)} ${esc(w.currency)} ${w.lead.price} 在目标以内，未核实总价</p>` : ""}${w.observing ? "<small>仅跟踪页面，尚无核实总价。</small>" : ""}${web.watch(w)}
${w.alert && !quoteState(w) ? '<b class="warn">达到目标价 · ' + w.alert.price + " · " + time(w.alert.at) + "</b>" : ""}
${w.history[0] ? `<h3>${w.history[0].price} · ${esc(w.history[0].name)}</h3><p>${esc(w.history[0].detail)} · ${time(w.history[0].at)} ${movement(w) ? "同名报价变化 " + movement(w).change.toFixed(2) + "（" + movement(w).percent + "%）" : w.history.length > 1 ? "上次产品或条件不同" : ""}</p>` : ""}
${cap(!w.hotel && !w.coupon && t.pulseServices?.air && /^[a-z0-9]{2}\s*\d{1,4}$/i.test(w.match) ? btn("pulseWatch", "关注这班飞机的起降", "plane", "soft", w.id) : "")}
${cap(w.hotel && w.date >= t.start && w.end <= t.end && !quoteState(w) ? btn("linkLodging", "合并房费与通勤", "bed", "soft", w.id) : "")}${w.error ? '<p class="warn">' + esc(w.error) + "</p>" : ""}
<details><summary>报价记录 · ${w.history.length}</summary>${join(w.history, (q) => `<p>${time(q.at)}　${q.price}　${esc(q.name)} ${/^https:\/\/(www\.)?google\.com\//.test(q.link) ? `<a target="_blank" rel="noreferrer" href="${esc(q.link)}">复核</a>` : ""}</p>`)}</details>
${cap(row(btn("checkPrice", w.page ? "复查网页" : "查现价", "refresh-cw", "link", w.id) + btn("pauseWatch", w.active ? "暂停" : "恢复", "", "link", w.id) + (w.alert || w.notice || w.change || (w.lead && !w.lead.seen) ? btn("readWatch", "已读", "", "link", w.id) : "") + btn("removeWatch", "删除", "", "link", w.id)))}</section>`,
  ) ||
  "<p>还没设置监控。酒店按一间房整个入住期的报价比较；机票按指定人数的单程查询返回价比较。未指定名称时最低价可能来自不同产品。</p>"
}`,
      ),
    video: (t) =>
      modal(
        "链接与视频攻略",
        web.guide(t) +
          "<details " +
          (!t.captain ? "open" : "") +
          '><summary>或从本机导入视频、音频、字幕</summary><input type="file" name="file" accept="video/*,audio/*,.srt,.vtt,.txt">' +
          select("mode", "提取方式", [
            "只听讲解",
            "只看画面",
            "讲解和画面",
            "仅整理字幕",
          ]) +
          field("source", "原视频地址或作者，方便复核") +
          "<p>本地选择有权使用的视频、音频或字幕。音轨每 110 秒发送到转写服务，画面最多抽 10 帧发给视觉聊天模型。字幕直接读取，选仅整理字幕可完全离线解析。检查费用与隐私后再提交。</p></details>",
        "video",
        "提取并预览",
      ),
    bagsForm: (t, d) => {
      const stay = groupBase(t, d);
      const prev = t.bagAdvice?.[d]?.input;
      const planned = stay
        ? [
            [
              "stay-" + stay.id,
              "计划住处 · " +
                stay.title +
                (stay.base.nearby ? "（附近地标）" : ""),
            ],
          ]
        : [];
      const hotels = (t.watches || [])
        .filter((w) => w.hotel && w.date === day(t, d) && w.history[0]?.loc)
        .map((w) => [
          w.id,
          w.history[0].name +
            " · " +
            w.history[0].price +
            " " +
            t.currency +
            " · " +
            w.date +
            " 至 " +
            w.end,
        ]);
      const anchors = t.items
        .filter((x) => coords(x, t))
        .map((x) => [x.id, x.title + " 附近（以地标估算）"]);
      const opts = [...planned, ...hotels, ...anchors];
      if (plan(t, d).items.length < 2)
        throw Error("请先安排当天的集合点和下一站");
      if (!opts.length)
        throw Error("先标记酒店或附近地点，或添加酒店查价任务。");
      modal(
        "先去酒店，还是存车站？",
        `<p>比较当天首站集合、第二站游玩和最后一站回酒店。只列当天入住且有坐标的酒店报价。先核对订单、地址与前台答复，默认的时间均为演示假设。</p><label>酒店报价或附近地标<select name="hotel">${join(opts, ([id, title], i) => `<option value="${id}" ${(prev && opts.some(([key]) => key === prev.hotel) ? prev.hotel === id : !planned.length && !hotels.length && i === 1) ? "selected" : ""}>${esc(title)}</option>`)}</select></label>${field("hotelName", "用地标估算时，可填写实际酒店名", prev?.hotelName)}${hotels.length || stay?.watch ? cap(choice("fresh", "接口酒店先查最新价（付费，网页报价请手动复核）")) : ""}<details><summary>手动核对房价（仅地标方案）</summary>${grid(field("manualPrice", "一间全程实价", prev?.manualPrice || "", "number", 'min="0.01" step="0.01"') + field("manualTarget", "可接受上限", prev?.manualTarget || "", "number", 'min="0.01" step="0.01"'))}</details>${select("early", "前台能否提前寄存", ["尚未确认", "已确认能寄存", "不接受提前寄存"], prev?.early || (stay?.block?.bags === "可寄存" ? "已确认能寄存" : stay?.block?.bags === "不可寄存" ? "不接受提前寄存" : "尚未确认"))}${grid(field("checkin", "最早办理入住", prev?.checkin || stay?.block?.inAt || "14:00", "time", "required") + field("deadline", "取件截止（自行核实）", prev?.deadline || "21:00", "time", "required"))}${number("meetMinutes", "集合与出站所需分钟", prev?.meetMinutes || 15, 1, 240)}${cap(t.amap || t.osrm ? choice("precise", "为缺失路段查询路网（最多 5 段，消耗接口额度）") : "")}${cap((t.ai ? choice("useAI", "请 AI 复核可行路线（只发送时长与费用等数据）", true) : "") + "<small>计算后小队会看到首站建议。确认加入行程后才会增减站点。</small>")}`,
        "compareBags",
        "生成行李建议",
      );
    },
    meetHotel: () =>
      modal(
        "改在酒店集合",
        "<p>将首站和小队集合点改为 " +
          esc(baggage(get().t, bagForm).hotel.title) +
          " 大堂。请确保全员知道地点，并分别更新出门时间。此操作会跳过原车站集合。</p>" +
          field(
            "arrival",
            "大家几点到酒店",
            bagForm.checkin,
            "time",
            "required",
          ),
        "hotelMeet",
        "确认更改集合点",
      ),
    bagHotel: () => mutate("bags", { ...bagForm, mode: "hotel" }),
    bagStation: () => mutate("bags", { ...bagForm, mode: "station" }),
  };
  const web = imports(
    {
      get,
      act,
      btn,
      field,
      area,
      grid,
      row,
      cap,
      esc,
      modal,
      join,
      request,
      mutate,
      choice,
      select,
    },
    actions,
  );
  for (const mode of [...Object.keys(names), "auto"])
    actions["choose" + mode] = async (t, d, id) =>
      mutate("chooseLeg", { mode, id });
  for (const kind of ["hotel", "flight"])
    actions[kind + "Watch"] = (t) => {
      if (!t.prices) return actions.services(t);
      const hotel = kind === "hotel";
      modal(
        hotel ? "监控酒店" : "监控单程机票",
        `<input type="hidden" name="kind" value="${hotel ? "酒店" : "机票"}">${hotel ? field("query", "酒店名称与城市，或区域", t.city, "text", "required") : grid(field("from", "出发机场三字码", "", "text", "required") + field("to", "到达机场三字码", "", "text", "required"))}
${field("match", hotel ? "限定酒店名称包含（可选）" : "限定航班号包含（可选）")}
${grid(field("dateIn", hotel ? "入住" : "出发", t.start, "date", "required") + (hotel ? field("dateOut", "退房", t.end, "date", "required") : ""))}
${grid(number("adults", hotel ? "每间成人数" : "成人数", hotel ? 2 : Math.min(9, t.size), 1, 9) + number("target", "目标总价 · " + esc(t.currency), "", 1, 10000000))}${select("hours", "每隔多少小时检查", ["12", "24", "6", "3"])}<p>立即查询一次并持续至出发或入住日。酒店只比较一间房全程报价，不代表多人都有房。</p>`,
        "newWatch",
        "确认并查询",
      );
    };
  for (const a of [
    "checkPrice",
    "removeWatch",
    "readWatch",
    "pauseWatch",
    "startLive",
    "stopLive",
  ])
    actions[a] = async (t, d, id) => {
      if (a === "removeWatch" && !confirm("删除这条监控和历史记录？")) return;
      if (
        a === "startLive" &&
        !confirm(
          "接下来一小时每隔约 15 分钟查一次公开商品卡，最多 4 次。会占用部署机浏览器，遇到验证、限流或下播即停止短时复查。之后恢复普通间隔。不会下单。",
        )
      )
        return;
      await mutate(a, { id });
      actions.watches(get().t);
    };
  return {
    async run(a, id) {
      if (!Object.hasOwn(actions, a)) return false;
      const { t, d } = get();
      await actions[a](t, d, id);
      return true;
    },
    summary(t, d) {
      const v = plan(t, d);
      if (!v.legs.length) return "";
      const total = Object.entries(v.totals)
        .map(([k, v]) => (k === "CNY" ? "¥" : k + " ") + Number(v.toFixed(1)))
        .join(" / ");
      return `<div class="triptools">${btn("journey", "交通约 " + v.minutes + " 分钟" + (total ? " · " + total : "") + (v.unknown ? " · 待补全" : ""), "route", "link")}${btn("bagsForm", "行李方案", "luggage", "link")}</div>${v.warnings.length ? btn("journey", v.warnings[0] + (v.warnings.length > 1 ? " · 另有 " + (v.warnings.length - 1) + " 项" : ""), "alert-circle", "priceAlert") : v.legs.some((l) => l.saved) ? btn("journey", "按通勤偏好省下 " + v.legs.reduce((n, l) => n + (l.saved || 0), 0) + " 分钟", "clock", "link") : ""}`;
    },
    strip(l) {
      if (!l) return "";
      return btn(
        "leg",
        subtitle(l),
        l.choice?.mode === "walk"
          ? "footprints"
          : l.choice?.mode === "taxi"
            ? "car"
            : "tram-front",
        "legRow" + (l.late ? " warn" : ""),
        l.a.id,
      );
    },
    detail(t, x, d) {
      const result = bagResult(t, x);
      return (
        (result
          ? `<p>${esc(result.why)}</p><small>${esc(result.source)}</small>${x.note && x.note !== "全员集合，确认行李寄存" ? `<p>${esc(x.note)}</p>` : ""}`
          : "") +
        (x.guide
          ? `<h3>到达后</h3><p class="arrivalGuide">${esc(x.guide)}</p>`
          : "") +
        (x.citations?.length
          ? `<details><summary>规划时的依据 · ${x.citations.length} 条</summary><small>引用由模型选择，营业和预约请以出发当天为准。</small>${join(x.citations, (s) => `<p><a target="_blank" rel="noreferrer" href="${esc(s.url)}">${esc(s.platform)} · ${esc(s.title)}</a>${s.times?.length ? "原文时间标记 " + esc(s.times.join("、")) : ""} ${s.ad ? "可能含推广" : ""} ${s.at ? esc(new Date(s.at).toLocaleDateString()) : ""}</p>`)}</details>`
          : "") +
        (x.guideSources?.length
          ? `<details><summary>换站时的同名攻略 · ${x.guideSources.length} 条</summary><small>请核对分店和当天开放时间。</small>${join(x.guideSources, (s) => `<p><a target="_blank" rel="noreferrer" href="${esc(s.url)}">${esc(s.platform)} · ${esc(s.title)}</a> ${esc(s.times?.join("、") || "")} ${s.ad ? "可能含推广" : ""}</p>`)}</details>`
          : "") +
        (x.title.includes("重庆北站北广场") ? guide : "") +
        row(
          (plan(t, d).items[0]?.id === x.id
            ? btn("bagsForm", "调整行李安排", "luggage", "soft")
            : "") +
            (plan(t, d).legs.some((l) => l.a.id === x.id)
              ? btn("leg", "去下一站", "route", "link", x.id)
              : "") +
            cap(btn("findPoi", "搜索定位", "search", "link", x.id)),
        )
      );
    },
    async submit(a, p, form) {
      const { t, d } = get();
      if (await web.submit(a, p)) return true;
      if (a === "hotelMeet") {
        await mutate("hotelMeet", { ...bagForm, arrival: p.arrival });
        return true;
      }
      if (a === "compareBags") {
        if (
          t.bagAdvice?.[d] &&
          t.bagAdvice[d].input.hotel !== p.hotel &&
          p.early === "已确认能寄存" &&
          !confirm("已向新酒店确认可以提前寄存吗？")
        )
          return true;
        bagForm = { ...p, d };
        const watchId =
          t.lodging?.find((x) => "stay-" + x.id === p.hotel)?.watch || p.hotel;
        if (p.fresh && t.watches?.some((w) => w.id === watchId && !w.page)) {
          await mutate("checkPrice", { id: watchId });
        }
        const reviewed = get().t;
        const actual = reviewed.watches?.find((w) => w.id === watchId)
          ?.history[0];
        if (actual) bagForm.reviewed = actual.at;
        let v = baggage(reviewed, bagForm);
        if (p.precise && v.rough) {
          await mutate("bagRoutes", bagForm);
          v = baggage(get().t, bagForm);
        }
        if (t.captain) await mutate("bagAdvice", bagForm);
        const advice = t.captain ? bagResult(get().t, v.first) : null;
        const route = (legs, fee) =>
          `<p>${legs.map((x) => x.desc).join(" → ")}<br>${fee == null ? "有未报价路段" : esc(t.currency) + " " + fee + " 全队交通费"}</p>`;
        modal(
          esc(advice?.title || v.recommend),
          `<b>${esc(v.hotel.title)}</b>
${v.quote ? `<p>${time(v.quote.at)} 查询 · ${esc(t.currency)} ${v.quote.price} / 1 间全程，房型、库存、税费和订单请复核。</p>` : v.manual ? "<p>手动核对的一间全程报价 " + esc(t.currency) + " " + v.manual + "，按附近地标估算。</p>" : "<p>按附近标点估算，未匹配酒店实价。</p>"}
${advice ? `<p>${esc(advice.why)}</p><small>${esc(advice.source)}</small>` : ""}
<h3>先去酒店 · ${v.fast} 分钟</h3>
<p>${clock(v.leave)} 离开集合点，${clock(v.hotelAt)} 到店。${v.wait ? "提前寄存不可用或未确认，等 " + v.wait + " 分钟。" : ""}${v.use}预留 ${v.service} 分钟，${clock(v.after)} 去 ${esc(v.second.title)}，预计 ${clock(v.hotelEnd)} 回酒店。${v.late ? "下一站迟到 " + v.late + " 分钟。" : ""}</p>${route(v.a, v.hotelCost)}
${cap(!v.late && !v.above && !v.uncertain && v.hotelEnd < 1440 ? btn("bagHotel", "把到店安排加入行程", "plus", "soft") : "")}
<h3>存车站 · ${v.station} 分钟</h3><p>寄存预留 15 分钟，直接去第二站。${v.stationLate ? "下一站迟到 " + v.stationLate + " 分钟。" : ""}最后从 ${esc(v.last.title)} 返回，预计 ${clock(v.getAt)} 到站，留 10 分钟取件，预计 ${clock(v.stationEnd)} 到酒店。${v.getAt + 10 > v.deadline ? "来不及取件。" : ""}</p>${route(v.b, v.stationCost)}
${cap(!v.above && !v.uncertain && !v.stationLate && v.getAt + 10 <= v.deadline && v.stationEnd < 1440 ? btn("bagStation", "加入寄存与回站取件", "plus", "soft") : "")}
<p>每段预留 ${v.gap} 分钟机动。只比较不同路段与办理时间，未计共同游玩段、寄存费及中途延误。加入前请确认前台答复、预订和柜机时间，原计划可从历史恢复。</p>${cap(d === 0 && !v.above && !v.uncertain ? btn("meetHotel", "各自出发，直接到酒店集合", "users", "wide") : "")}`,
        );
        return true;
      }
      if (a === "places") {
        pois = (await request(a, p)).places;
        modal(
          "确认地图位置",
          join(pois, (x, i) =>
            btn("pickPoi", x.name + " · " + x.address, "map-pin", "wide", i),
          ) || "<p>没有匹配结果，请手动标记。</p>",
        );
        return true;
      }
      if (a === "video") {
        if (!p.file?.size) throw Error("请粘贴链接或选择本地文件");
        const update = (s) =>
          (form.querySelector("[role=alert]").textContent = s);
        if (p.mode === "仅整理字幕" && !/\.(srt|vtt|txt)$/i.test(p.file.name))
          throw Error("请上传字幕文件");
        const data = await extract(p.file, p.mode, request, update);
        let content = data.text;
        if (p.mode !== "仅整理字幕") {
          update("正在分析攻略…");
          try {
            content = (await request("extractGuide", data)).text;
          } catch (e) {
            if (!content) throw e;
            content = "摘要失败，以下为原始转写或字幕。\n" + content;
          }
        }
        const lines = content.split("\n");
        const spots = lines
          .filter((x) => /^地点[｜|]/.test(x))
          .map((x) => x.slice(3))
          .join("\n");
        const summary = [
          p.source || p.file.name,
          ...lines.filter((x) => !/^地点[｜|]/.test(x)),
        ].join("\n");
        modal(
          "核对攻略",
          area(
            "text",
            "确认后分享给小队，最多 6000 字" +
              (summary.length > 6000 ? "（过长已截取）" : ""),
            summary.slice(0, 6000),
            'required maxlength="6000"',
          ) +
            area("spots", "候选地点 · 每行填 名称｜时码与玩法，可删改", spots) +
            "<p>摘要可能误识别店名和价格。保存至路线工坊后可供后续规划引用。</p>",
          "note",
          "保存攻略",
        );
        return true;
      }
      if (
        ["route", "newWatch", "traffic", "services", "adjustWatch"].includes(a)
      ) {
        await mutate(a, p);
        if (a === "route") actions.leg(get().t, d, p.id);
        if (a === "newWatch" || a === "adjustWatch") actions.watches(get().t);
        if (a === "traffic" && plan(get().t, d).legs.length)
          actions.journey(get().t, d);
        return true;
      }
      return false;
    },
  };
}
