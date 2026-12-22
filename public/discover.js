const platforms = {
  酒店: ["携程", "美团", "大众点评"],
  攻略: ["小红书", "抖音", "B站", "大众点评"],
};
export function finder({
  get,
  btn,
  field,
  esc,
  row,
  choice,
  modal,
  act,
  read,
  request,
  controls,
  actions,
}) {
  let basket;
  function ensure(t, mode) {
    if (!t.captain) throw Error("请由队长查找平台链接");
    if (
      !basket ||
      basket.code !== t.code ||
      basket.me !== t.me ||
      basket.mode !== mode
    )
      basket = {
        code: t.code,
        me: t.me,
        mode,
        query: t.city,
        items: [],
        selected: new Set(),
      };
    return basket;
  }
  const form = () => document.querySelector("dialog[open] form");
  const manual = (source) => ["携程", "美团", "大众点评"].includes(source);
  function find(t, mode) {
    const b = ensure(t, mode),
      hotel = mode === "酒店",
      sites = platforms[mode];
    modal(
      hotel ? "查找酒店详情" : "找攻略和门店",
      (b.monitor
        ? row(btn("backToMonitor", "返回这段监控", "arrow-left", "link")) +
          "<small>" +
          esc(
            [
              b.monitor.values.dateIn,
              b.monitor.values.dateOut,
              b.monitor.values.adults + " 成人",
            ].join(" · "),
          ) +
          "</small>"
        : "") +
        field(
          "query",
          hotel ? "城市、酒店名和分店" : "城市和想玩的内容",
          b.query,
          "text",
          "required minlength=2 maxlength=100",
        ) +
        (b.items.length
          ? row(
              btn(
                "found",
                "已找到 " + b.items.length + " 条，继续挑选",
                "bookmark",
                "soft",
              ),
            )
          : "") +
        (t.browser
          ? `<h3>用平台浏览器找</h3><p>${hotel ? "请在平台窗口内搜索酒店名、选择城市和日期。" : "按关键词打开站内搜索。大众点评需在窗口内选城市和搜索。"} 已保存登录的平台会使用专用账号。</p>
      ${!hotel ? choice("keepNote", "小红书站内搜索时，在服务器内存暂存笔记访问参数 10 分钟") : ""}
      ${row(
        sites
          .filter(
            (s) => !manual(s) || (t.window && (!t.virtual || isSecureContext)),
          )
          .map((s) => btn("openSearch", s, "search", "soft", sites.indexOf(s)))
          .join(""),
      )}
      <details><summary>粘贴已有的${hotel ? "酒店列表" : "搜索结果或 B 站分集"}链接</summary>
      ${field("publicList", "公开 HTTPS 链接", "", "text", "maxlength=4096")}
      <small>只按链接读取当前页面的可见条目，移除跟踪与登录参数。请核对城市、分店和日期。${hotel ? "列表价不会计入预算。" : "读取分集时粘贴视频链接，只找同一作品下标明集数的链接。"}</small>
      ${btn("readList", "读取列表", "link", "soft")}</details>
      ${!t.window || (t.virtual && !isSecureContext) ? "<small>需要手动选择的站点请开启专用浏览窗口并使用 HTTPS，或用下方联网查找。</small>" : ""}`
          : row(btn("accounts", "浏览器接入说明", "monitor", "link"))) +
        `<h3>联网找公开链接</h3>${t.search ? `<div class="siteChoices">${sites.map((s, i) => choice("s" + i, s, i === 0)).join("")}</div><small>只把关键词和平台名交给 Tavily。每个平台一次搜索，每次最多选三个，消耗搜索额度。搜索结果可能过时，需再读详情。</small>` : "<p>队长配置 Tavily 搜索密钥后可以同时查几个平台。</p>" + btn("services", "接口设置", "settings", "link")}` +
        row(
          btn(
            hotel ? "webPrice" : "video",
            "已有分享链接，直接导入",
            "link",
            "link",
          ),
        ),
      t.search ? "findLinks" : "",
      "搜索公开链接",
    );
  }
  function present(t, response) {
    const b = ensure(t, response.mode);
    b.query = response.query;
    const groups = response.groups || [
      { source: response.source, items: response.items || [] },
    ];
    b.report = groups
      .map(
        (g) =>
          g.source +
          (g.failed
            ? " 搜索未完成"
            : g.items.length
              ? " " + g.items.length + " 条"
              : " 暂无可用链接"),
      )
      .join(" · ");
    const picked = new Set([...b.selected].map((i) => b.items[i]?.link));
    const fresh = groups.flatMap((group) => group.items);
    const sorted = new Map();
    // Move the latest search to the top without changing which links were picked.
    // Retain the original selection even at the list limit.
    for (const x of [...fresh, ...b.items]) {
      if (!sorted.has(x.link)) sorted.set(x.link, x);
    }
    const kept = [...sorted.values()]
      .filter((x) => picked.has(x.link))
      .slice(0, 60);
    const rest = [...sorted.values()]
      .filter((x) => !picked.has(x.link))
      .slice(0, 60 - kept.length);
    b.items = [...rest, ...kept];
    b.selected = new Set(kept.map((_, i) => rest.length + i));
    b.current = response.retry ? response : null;
    show(t);
  }
  function remember() {
    if (!basket || !form()?.querySelector(".foundPages")) return;
    basket.selected = new Set(
      Array.from(
        form().querySelectorAll(".foundPages input:checked"),
        (el) => +el.value,
      ),
    );
  }
  function show(t) {
    const b = ensure(t, basket.mode),
      hotel = b.mode === "酒店";
    const route = b.current ? controls(b.current) : "";
    modal(
      hotel ? "挑选同一家酒店" : "挑选攻略",
      `<p>${esc(b.report || "")}</p><small>${hotel ? "核对分店、房型、日期和人数。标题中的价格不会写进监控。" : "复制和分享仅保留公开链接。临时访问只用于本机选中作品的读取，失效后请粘贴原始分享链接。"} 列表只在本页保留，最多 60 条。</small>` +
        row(
          btn("findAgain", "再找一批", "search", "soft") +
            (b.items.length ? btn("clearFound", "清空列表", "", "link") : ""),
        ) +
        `<div class="foundPages">${b.items.map((x, i) => `<div><label><input type="checkbox" name="page${i}" value="${i}" ${b.selected.has(i) ? "checked" : ""}><span><small>${esc(x.source)}${x.noteKey ? " · 临时访问" : ""}${x.promo ? " · 可能含推广" : ""}</small>${esc(x.title)}</span></label><div><a href="${esc(x.link)}" rel="noreferrer" target="_blank">打开原文</a>${t.browser ? btn("oneFound", hotel ? "查这家" : "读这一条", "chevron-right", "link", i) : ""}</div></div>`).join("")}</div>` +
        route +
        (b.items.length
          ? `<div class="foundFoot">${t.browser ? btn("useFound", hotel ? "填入跨平台监控" : "批量读取所选", "check", "primary") : btn("services", "配置服务", "settings", "soft")}${btn("copyFound", "复制所选链接", "copy", "link")}<small aria-live="polite"></small></div>`
          : ""),
    );
    const node = form().querySelector(".foundPages");
    function count() {
      remember();
      const hint = form().querySelector(".foundFoot small");
      if (hint) hint.textContent = "已选 " + b.selected.size + " / 6";
    }
    node.onchange = count;
    count();
  }
  function pick() {
    remember();
    const entries = [...basket.selected].map((i) => basket.items[i]);
    if (!entries.length || entries.length > 6)
      throw Error("请选择 1 至 6 条详情链接");
    return entries;
  }
  async function fill(action, id, values) {
    const b = basket;
    if (b.current?.retry)
      await request("closePage", { retry: b.current.retry }).catch(() => {});
    b.current = null;
    await act(action, id);
    const keys = values.noteKeys;
    if (keys) {
      const hidden = document.createElement("input");
      hidden.name = "noteKeys";
      hidden.type = "hidden";
      hidden.value = keys;
      form().append(hidden);
    }
    for (const [k, v] of Object.entries(values)) {
      const el = form()?.elements.namedItem(k);
      if (el?.type === "checkbox") el.checked = Boolean(v);
      else if (el) el.value = v;
    }
    const alert = form()?.querySelector("[role=alert]");
    if (alert && b.items.length)
      alert.before(
        Object.assign(document.createElement("button"), {
          type: "button",
          className: "link",
          textContent: "返回平台结果",
          onclick: () => show(get().t),
        }),
      );
  }
  Object.assign(actions, {
    findHotelPages: (t) => {
      if (basket?.monitor) basket = null;
      find(t, "酒店");
    },
    findForMonitor: (t, d, id) => {
      const current = Object.fromEntries(new FormData(form()));
      for (const field of form().querySelectorAll(
        'input[type="checkbox"][name]',
      ))
        current[field.name] = field.checked;
      const row = t.lodging?.find((s) => s.id === id);
      if (basket?.monitor?.id !== id) basket = null;
      const b = ensure(t, "酒店");
      b.monitor = { id, values: current };
      b.query = [row?.block?.city || t.city, current.query]
        .filter(Boolean)
        .join(" ")
        .slice(0, 100);
      find(t, "酒店");
    },
    backToMonitor: () =>
      fill("monitorBatch", basket.monitor.id, basket.monitor.values),
    findGuidePages: (t) => find(t, "攻略"),
    findAgain: (t) => {
      remember();
      find(t, basket.mode);
    },
    clearFound: (t) => {
      basket.items = [];
      basket.selected.clear();
      find(t, basket.mode);
    },
    found: (t) => show(t),
    readList: async (t) => {
      const f = form().elements;
      const link = f.publicList.value.trim();
      if (!link) throw Error("请粘贴公开列表链接");
      const b = basket;
      b.query = f.query.value.trim() || (b.mode === "酒店" ? "酒店" : "攻略");
      await read(
        {
          kind: "discover",
          mode: b.mode,
          query: b.query,
          link,
          keepNote: !!f.keepNote?.checked,
          interactive: t.window && (!t.virtual || isSecureContext),
        },
        b.mode,
      );
    },
    openSearch: async (t, d, i) => {
      const q = form().elements.query;
      if (!q.reportValidity()) return;
      const b = basket;
      b.query = q.value.trim();
      await read(
        {
          kind: "discover",
          mode: b.mode,
          query: b.query,
          site: platforms[b.mode][+i],
          keepNote: !!form().elements.keepNote?.checked,
          interactive: true,
        },
        b.mode,
      );
    },
    oneFound: async (t, d, i) => {
      remember();
      const item = basket.items[i];
      if (item.hotel)
        return fill("testPlatform", "hotel", {
          hotel: item.hotel,
          ...(basket.monitor
            ? {
                dateIn: basket.monitor.values.dateIn,
                dateOut: basket.monitor.values.dateOut,
                adults: basket.monitor.values.adults,
              }
            : {}),
        });
      return fill(basket.mode === "酒店" ? "webPrice" : "video", "", {
        link: item.link,
        noteKeys: item.noteKey,
      });
    },
    copyFound: async () => {
      await navigator.clipboard.writeText(
        pick()
          .map((x) => x.link)
          .join("\n"),
      );
      form().querySelector(".foundFoot small").textContent = "已复制";
    },
    useFound: async () => {
      const hotel = basket.mode === "酒店";
      const links = pick()
        .map((x) => x.hotel || x.link)
        .join("\n");
      if (hotel && basket.monitor) {
        const { id, values } = basket.monitor;
        const combined = [
          ...new Set(
            (values.links + "\n" + links)
              .split(/\r?\n/)
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ];
        if (combined.length > 6)
          throw Error("加上已填链接超过六条，请减少选择");
        return fill("monitorBatch", id, {
          ...values,
          links: combined.join("\n"),
          query: values.query || basket.query,
        });
      }
      return fill(hotel ? "monitorBatch" : "batchForm", hotel ? "酒店" : "", {
        links,
        ...(hotel
          ? { query: basket.query }
          : {
              noteKeys: pick()
                .map((x) => x.noteKey)
                .filter(Boolean)
                .join(","),
            }),
      });
    },
  });
  return {
    present,
    async submit(t, p) {
      const b = basket,
        source = form();
      b.query = p.query.trim();
      const sites = platforms[b.mode].filter((s, i) => p["s" + i]);
      if (!sites.length || sites.length > 3)
        throw Error("请选择 1 到 3 个平台");
      const response = await request("findLinks", {
        mode: b.mode,
        sites,
        query: b.query,
      });
      if (source === form() && b === basket && get().t.code === b.code)
        present(t, response);
    },
  };
}
