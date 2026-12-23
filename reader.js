// Runs in the page. Read public text, native captions and playable pixels only.
export async function readDocument(kind) {
  const merchant = typeof kind === "object" && kind?.merchant;
  if (merchant) kind = "price";
  const player = typeof kind === "object" ? kind.player : null;
  if (player) kind = "guide";
  const visible = (el) =>
    !!el.getClientRects().length &&
    getComputedStyle(el).visibility === "visible" &&
    (!el.checkVisibility || el.checkVisibility({ opacityProperty: true })) &&
    !el.closest('[aria-hidden="true"],[hidden],template');
  const articleNode = (el) =>
    visible(el) &&
    !el.closest(
      '[class*="recommend" i],[class*="comment" i],[class*="related-video" i],[class*="live-chat" i],[aria-hidden="true"]',
    ) &&
    getComputedStyle(el).visibility !== "hidden";
  const text = (s) =>
    Array.from(document.querySelectorAll(s))
      .filter((n) => (kind === "guide" ? articleNode(n) : visible(n)))
      .map((n) => n.innerText?.trim())
      .filter(Boolean);
  const body = (document.body?.innerText || "").slice(0, 90000);
  const title = (
    text("h1,#detail-title,.video-title")[0] ||
    document.title ||
    ""
  )
    .split(/_哔哩哔哩| - 抖音| - 小红书/)[0]
    .slice(0, 140);
  if (
    /请先登录后查看|请完成下方验证|请通过验证后继续|安全验证中|点击完成验证|扫码登录后继续|验证码中间页|whaleguard|blockId:|请完成安全验证|访问过于频繁|请拖动滑块|安全校验|异常访问|您当前的网络存在异常|请按住滑块|验证码登录|扫码登录后|登录后查看全文|验证后继续|人机验证|登录后继续访问/i.test(
      body.slice(0, 4000) + title,
    )
  )
    return { reason: "平台要求登录或安全验证，读取已暂停" };
  if (
    /服务器出现问题|作品已删除|内容不存在|视频已下架|笔记暂时无法浏览|该内容暂时无法查看|直播已结束|当前直播已结束|稿件失效/.test(
      body.slice(0, 1800),
    )
  )
    return { reason: "平台暂时无法展示作品，或直播已结束" };
  // Accept an explicitly labelled tax-inclusive total only when the same
  // amount, without a competing price, appears in this one visible rate.
  const totalIn = (raw, amount) => {
    const s = raw.replace(/[\s,]/g, "").replace(/￥/g, "¥");
    const matches = [...s.matchAll(/¥\d+(?:\.\d{1,2})?/g)];
    if (
      matches.length !== 1 ||
      matches[0][0] !== amount.replace(/[\s,]/g, "").replace("￥", "¥") ||
      /起价|元起|\d起|每人|每晚|单晚|均价|\/人|\/晚|券|返现|立减|优惠|折后|不含|另付|另计|未含|原价|需加|参考价/.test(
        s,
      )
    )
      return false;
    return /(?:含税总价|含税合计|总价含税|税后总价|全程含税)[：:]?¥/.test(s);
  };
  const criteria = () => {
    const labels = Array.from(
      document.querySelectorAll(
        'input[type="date"],input[placeholder*="入住"],input[placeholder*="离店"],[data-testid*="check-in" i],[data-testid*="check-out" i],[data-testid="stay-dates"],[class*="check-in" i],[class*="checkin" i],[class*="checkout" i],[class*="check-out" i],[class*="stay-date" i]',
      ),
    )
      .filter(
        (x) =>
          visible(x) &&
          !x.closest(
            "aside,[class*=recommend i],[class*=calendar i],[class*=comment i],[class*=review i],[class*=nearby i]",
          ),
      )
      .map((x) => x.value || x.innerText || "")
      .filter((x) => x.length < 70);
    const dates = [
      ...new Set(
        labels.flatMap((x) =>
          [...x.matchAll(/(20\d\d)[./年-](\d\d?)[./月-](\d\d?)(?:日)?/g)].map(
            (m) =>
              m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0"),
          ),
        ),
      ),
    ];
    const people = [
      ...new Set(
        [
          ...body
            .slice(0, 3000)
            .matchAll(
              /(\d+)\s*间(?:房)?\s*[,，· ]+\s*(\d+)\s*(?:位)?成人(?:\s*[,，· ]+\s*(\d+)\s*儿童)?/g,
            ),
        ].map(
          (m) =>
            m[1] + "间房 " + m[2] + "成人" + (m[3] ? " " + m[3] + "儿童" : ""),
        ),
      ),
    ];
    return [
      dates.length === 2 ? dates.join(" 至 ") : "",
      people.length === 1 ? people[0] : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  // Mobile OTA lists render their booking button and price as siblings.
  // Only use a single visible search summary. Never infer the year, party
  // or airport from the watch URL, passenger details or calendar.
  const flightHeader = () => {
    const rows = new Set();
    for (const el of document.querySelectorAll(
      '[data-testid="flight-search-summary"],.flight-search-summary,.flight-search-info,.search-condition,.search-form-summary,[data-e2e="flight-search-info"],[data-testid="flight-query"],[class*="flightSearchSummary" i],[class*="flight-search-bar" i]',
    )) {
      if (!articleNode(el) || !el.checkVisibility?.({ opacityProperty: true }))
        continue;
      const inputDates = [...el.querySelectorAll('input[type="date"]')]
        .filter(visible)
        .map((x) => x.value)
        .filter((x) => /^20\d\d-\d\d-\d\d$/.test(x));
      const s = [el.innerText.trim(), ...inputDates].join(" ").trim();
      if (!s) continue;
      if (
        s.length > 190 ||
        !/单程/.test(s) ||
        /往返|多程|儿童|婴儿|乘机人|订单|手机|身份证|1[3-9]\d{9}/.test(s)
      )
        return "";
      const airports = s.match(/\b[A-Z]{3}\b/g) || [],
        route = s.match(
          /\b([A-Z]{3})\b[)）]?\s*(?:→|->|-|至|到)\s*[\u3400-\u9fff]{0,18}\s*[(（]?\b([A-Z]{3})\b/,
        ),
        days = s.match(/20\d\d[年./-]\d\d?[月./-]\d\d?日?/g) || [],
        adults = s.match(/\d+\s*(?:位|名|个)?\s*成人/g) || [];
      if (
        !route ||
        airports.length !== 2 ||
        days.length !== 1 ||
        adults.length !== 1
      )
        return "";
      rows.add(["单程", route[1], "→", route[2], days[0], adults[0]].join(" "));
    }
    return rows.size === 1 ? [...rows][0] : "";
  };
  const header =
    kind === "price" &&
    /flight|airticket|jipiao/i.test(location.hostname + location.pathname)
      ? flightHeader()
      : "";
  const flightDetail = (info) => {
    if (
      !header ||
      /20\d\d[年./-]|单程|往返|多程|儿童|婴儿|\b[A-Z]{3}\s*(?:→|->|-|至|到)\s*[A-Z]{3}\b/.test(
        info,
      )
    )
      return info;
    return header + " · " + info;
  };
  // Only accept one live price inside a single identifiable flight.
  if (
    kind === "price" &&
    /(?:^|\.)(?:meituan|ctrip)\.com$/.test(location.hostname) &&
    /flight|airticket|jipiao/i.test(location.hostname + location.pathname) &&
    (location.hostname !== "flights.ctrip.com" ||
      !document.querySelector(".flight-box .flight-operate .price"))
  ) {
    const cards = [],
      seen = new Set();
    const nodes = document.querySelectorAll(
      '[class*="flight-item" i],[class*="flightItem" i],[class*="flight-card" i],[class*="flightCard" i],[data-testid*="flight" i],[data-test*="flight-card" i],[data-e2e*="flight-item" i],.flight-box',
    );
    for (const row of nodes) {
      const s = row.innerText?.replace(/\s+/g, " ").trim();
      if (
        !s ||
        s.length > 520 ||
        !articleNode(row) ||
        /售罄|停售|暂不可|取消航班|已取消|售完|票已购|订单|乘机人|联系方式|1[3-9]\d{9}/.test(
          s,
        )
      )
        continue;
      const flights = new Set(
        (s.match(/\b[A-Z\d]{2}\s?\d{3,4}[A-Z]?\b/g) || [])
          .filter((x) => /[A-Z]/.test(x))
          .map((x) => x.replace(/\s/g, "")),
      );
      if (flights.size !== 1 || (s.match(/\d{1,2}:\d\d/g) || []).length < 2)
        continue;
      const fares = new Set();
      for (const node of row.querySelectorAll(
        '[class*="price" i],[class*="fare" i],[data-testid*="price" i]',
      )) {
        if (
          !node.getClientRects().length ||
          node.closest(
            'del,s,strike,[class*="origin" i],[class*="discount" i],[class*="oldPrice" i]',
          ) ||
          getComputedStyle(node).textDecorationLine.includes("line-through")
        )
          continue;
        const m = node.innerText
          ?.replace(/\s+/g, "")
          .match(/^([¥￥]\d[\d,]*(?:\.\d{1,2})?)(?:起|\/人)?$/);
        if (m) fares.add(m[1]);
      }
      if (fares.size !== 1 || seen.has(s)) continue;
      seen.add(s);
      cards.push({
        airfare: true,
        taxTotal: totalIn(s, [...fares][0]),
        name: [...flights][0],
        amount: [...fares][0],
        detail: flightDetail(s.slice(0, 300)),
      });
      if (cards.length === 60) break;
    }
    if (nodes.length) return { title, cards, body: "" };
  }
  if (
    kind === "price" &&
    location.hostname === "flights.ctrip.com" &&
    location.pathname.startsWith("/online/list/")
  ) {
    const cards = [];
    const seen = new Set();
    for (const price of document.querySelectorAll(
      ".flight-box .flight-operate .price",
    )) {
      const card = price.closest(".flight-box");
      if (
        !price.getClientRects().length ||
        price.closest("s,del,strike") ||
        !card
      )
        continue;
      if (!articleNode(card) || !visible(price)) continue;
      const livePrices = [
        ...card.querySelectorAll(".flight-operate .price"),
      ].filter(
        (x) =>
          visible(x) &&
          !x.closest(
            's,del,strike,[class*="oldPrice" i],[class*="origin-price" i]',
          ) &&
          !getComputedStyle(x).textDecorationLine.includes("line-through"),
      );
      if (livePrices.length !== 1 || livePrices[0] !== price) continue;
      const info = card.innerText;
      const amount = price.innerText.replace(/\s+/g, "");
      if (
        !/^[￥¥][\d,]+(?:\.\d{1,2})?$/.test(amount) ||
        !/订票|预订|选购|选舱|订购/.test(info) ||
        /售罄|暂无余票|停售|已取消|已售完/.test(info)
      )
        continue;
      const numbers = info
        .match(/\b[A-Z0-9]{2}\s*\d{3,4}[A-Z]?\b/g)
        ?.filter((s) => /[A-Z]/.test(s));
      const times = info.match(/\b\d{1,2}:\d{2}\b/g);
      if (
        !numbers?.length ||
        !times ||
        times.length < 2 ||
        new Set(numbers.map((n) => n.replace(/\s/g, ""))).size !== 1 ||
        /乘机人|订单|身份证|手机号|1[3-9]\d{9}/.test(info) ||
        getComputedStyle(price).textDecorationLine.includes("line-through")
      )
        continue;
      const name = numbers[0].replace(/\s/g, "");
      const key = name + " " + times.join() + " " + amount;
      if (seen.has(key)) continue;
      seen.add(key);
      const detail = info
        .replace(/[\r\n]+/g, " · ")
        .replace(/\s+/g, " ")
        .replace(/ · 订票.*$/, "")
        .slice(0, 240);
      cards.push({
        airfare: true,
        name,
        amount,
        detail: flightDetail(detail),
        taxTotal: totalIn(info, amount),
      });
      if (cards.length >= 60) break;
    }
    return { title, body: "", cards };
  }
  if (
    kind === "price" &&
    location.hostname === "hotels.ctrip.com" &&
    /^\/hotels\/\d+\.html$/.test(location.pathname)
  ) {
    // Match one displayed rate to its own room. Never treat extras, nearby hotels
    // or the previous rate's crossed-out amount as the price of this room.
    const cards = [];
    const hotel = text("h1")[0]?.slice(0, 90);
    if (!hotel) return { title, body: "", cards };
    const dates = [...document.querySelectorAll("input")]
      .filter((el) => el.getClientRects().length)
      .map((el) => el.value.trim().match(/^(\d{1,2})月(\d{1,2})日/)?.[0])
      .filter(Boolean)
      .slice(0, 2);
    const explicit = criteria();
    const party = body.match(/(\d+)间[,，]\s*(\d+)成人[,，]\s*(\d+)儿童/);
    const stay = [
      dates.length === 2 ? dates.join(" 至 ") : "",
      party ? party[1] + "间房 " + party[2] + "成人 " + party[3] + "儿童" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    for (const el of document.querySelectorAll(
      '[class*="saleRoomItemBox-priceBox-displayPrice__"]',
    )) {
      const rate = el.closest('[class*="saleRoomItemBox__"]');
      const room = el.closest('[class*="commonRoomCard__"]');
      if (
        !rate ||
        !room ||
        !visible(el) ||
        rate.querySelector("button:disabled,[aria-disabled=true]") ||
        el.closest("s,del,strike")
      )
        continue;
      const name = room.innerText.trim().split("\n")[0].trim();
      const amount = el.innerText.replace(/\s+/g, "");
      const terms = rate.innerText.split(/\n+/).map((s) => s.trim());
      if (
        !name ||
        name.length > 55 ||
        !/^[¥￥][\d,]+(?:\.\d{1,2})?$/.test(amount) ||
        !terms.some((s) => /^(立即)?预[订定]$/.test(s)) ||
        getComputedStyle(el).textDecorationLine.includes("line-through") ||
        /无房|售罄|不可预订|已订满|停售/.test(rate.innerText)
      )
        continue;
      const detail = terms
        .filter(
          (s) =>
            s.length <= 38 &&
            !/[￥¥]/.test(s) &&
            /无早|含早|早餐|双早|单早|取消|退订|确认|在线付|到店付|酒店现付|前台付|会员|新客|首单|券后|领券|补差|仅剩\d+间/.test(
              s,
            ),
        )
        .join(" · ");
      const average = /(?:^|\s)均\s*[¥￥]/.test(el.parentElement.innerText);
      cards.push({
        hotel,
        name,
        amount,
        stay: explicit.includes(" 至 ") ? explicit : stay,
        taxTotal: totalIn(rate.innerText, amount),
        detail,
        average,
        dates,
        adults: party?.[2],
      });
      if (cards.length >= 48) break;
    }
    if (
      cards.length ||
      document.querySelector(
        '[class*="saleRoomItemBox-priceBox-displayPrice__"]',
      )
    )
      return { title: hotel, body: "", cards };
  }
  // Keep each visible rate in its own Meituan room. Never combine adjacent
  // cards or use a search-list "from" amount as a stay total.
  if (
    kind === "price" &&
    ((/(^|\.)(meituan|ctrip)\.com$/.test(location.hostname) &&
      /hotel|jiudian/i.test(location.hostname + location.pathname)) ||
      (merchant && /(^|\.)dianping\.com$/.test(location.hostname)))
  ) {
    const hotel =
      merchant ||
      text('h1,[class*="hotel-name" i],[class*="hotelName" i]').find(
        (x) =>
          x.length < 90 && /酒店|民宿|旅馆|公寓|客栈|宾馆|旅舍|度假村/.test(x),
      );
    const rows = [
      ...document.querySelectorAll(
        '[class*="room-item" i],[class*="roomItem" i],[class*="room_item" i],[data-e2e="room-card"],[class*="room-card" i],[class*="roomCard" i],[data-testid*="room-item"],[data-testid*="room-card"],[data-test*="room-card" i],[data-e2e*="room-item" i],[class*="room_type" i],[class*="room-type-card" i],.room-type,[data-testid="hotel-room"],[data-type="room-item"]',
      ),
    ].filter(visible);
    if (hotel && rows.length) {
      const cards = [],
        explicit = criteria();
      const rateSelector =
        '[data-testid="rate-plan"],[data-testid="room-rate"],[data-e2e="room-rate"],[class*="rate-plan-item" i],[class*="ratePlanItem" i],[class*="roomRateItem" i],[class*="room_rate" i],[data-e2e="rate-plan"],[class*="room-rate-item" i],[class*="sku-item" i],[data-testid="rate-item"],[data-rate-id],[class*="rate-item" i],[class*="rateItem" i]';
      const nameSelector =
        '[class*="room-name" i],[class*="roomName" i],[class*="room_name" i],[data-testid="room-name"],[class*="room-title" i],[class*="roomTitle" i]';
      const multiRate = rows.some((room) => room.querySelector(rateSelector));
      const rates = [];
      const parents = new Set();
      const rowSet = new Set(rows);
      for (const row of rows)
        for (let p = row.parentElement; p; p = p.parentElement)
          if (rowSet.has(p)) parents.add(p);
      for (const room of rows) {
        if (
          parents.has(room) ||
          room.closest('aside,[class*="recommend" i],[class*="nearby" i]')
        )
          continue;
        const groups = [...room.querySelectorAll(rateSelector)].filter(
          (el) => visible(el) && !el.querySelector(rateSelector),
        );
        if (!groups.length) {
          rates.push({ row: room });
          continue;
        }
        const titles = [
          ...new Set(
            [...room.querySelectorAll(nameSelector)]
              .filter((x) => visible(x) && !x.closest(rateSelector))
              .map((x) => x.innerText.trim()),
          ),
        ];
        if (
          titles.length !== 1 ||
          titles[0].length > 55 ||
          /[￥¥\n]|推荐|套餐券|小时房|钟点/.test(titles[0])
        )
          continue;
        for (const row of groups) rates.push({ row, parent: titles[0] });
      }
      for (const { row, parent } of rates) {
        const value = row.innerText;
        if (
          !value ||
          value.length > 700 ||
          !/预订|订房|在线订|立即订|抢订|预定/.test(value) ||
          /售罄|订满|满房|无房|停售|钟点|小时房|分时房|代金券|押金|加床费|已抢光|手机号|订单|身份证|1[3-9]\d{9}|套餐券|人均|已售完|不可订|不可预订/.test(
            value,
          )
        )
          continue;
        const localName = value
          .split(/\n/)
          .map((x) => x.trim())
          .find(
            (x) =>
              x.length < 60 &&
              /床房|套房|单间|标间|家庭房|亲子房|景房|房型|床位|榻榻米|大床|双床/.test(
                x,
              ) &&
              !/[¥￥]|订满|查看/.test(x),
          );
        if (parent && localName && parent !== localName) continue;
        const name = parent || localName;
        if (!name || row.querySelector("button:disabled,[aria-disabled=true]"))
          continue;
        const amounts = new Set();
        for (const node of row.querySelectorAll(
          '[class*="price" i], [data-testid*="price"], [data-e2e*="price"], [data-test*="price" i]',
        )) {
          if (
            !visible(node) ||
            node.closest(
              'del,s,strike,[class*="origin" i],[class*="discount" i],[class*="old-price" i]',
            ) ||
            getComputedStyle(node).textDecorationLine.includes("line-through")
          )
            continue;
          const match = node.innerText
            ?.replace(/\s+/g, "")
            .match(/^([¥￥]\d[\d,]*(?:\.\d{1,2})?)(?:起|\/晚)?$/);
          if (match) amounts.add(match[1]);
        }
        // The active offer must account for every visible amount other than struck rates.
        const struck = [
          ...row.querySelectorAll(
            's,del,strike,[class*="old-price" i],[class*="origin" i]',
          ),
        ].filter(
          (x) =>
            visible(x) &&
            !x.querySelector("s,del,strike") &&
            /[¥￥]/.test(x.innerText),
        );
        if (
          amounts.size !== 1 ||
          (value.match(/[¥￥]\s*\d/g) || []).length > 1 + struck.length
        )
          continue;
        const detail = value
          .split("\n")
          .map((x) => x.trim())
          .filter(
            (x) =>
              x.length < 35 &&
              !/[￥¥]/.test(x) &&
              /早餐|含早|双早|单早|无早|取消|确认|到店付|酒店现付|前台付|在线付|不可退|退订|限时|会员|新客|首单|券后|领券|补差/.test(
                x,
              ),
          )
          .join(" · ")
          .slice(0, 150);
        const dates = [
          ...new Set(
            [
              ...document.querySelectorAll(
                'input[type=date],[class*="checkin" i],[class*="check-out" i],[class*="checkout" i],[class*="stay-date" i]',
              ),
            ]
              .filter((x) => x.getClientRects().length)
              .flatMap((x) =>
                [
                  ...(x.value || x.innerText || "").matchAll(
                    /(?:20\d\d[./年-])?(\d\d?)[./月-](\d\d?)(?:日)?/g,
                  ),
                ].map((m) => Number(m[1]) + "月" + Number(m[2]) + "日"),
              ),
          ),
        ];
        cards.push({
          hotel,
          name,
          ...(dates.length === 2 ? { dates, stay: dates.join(" 至 ") } : {}),
          ...(explicit ? { stay: explicit } : {}),
          taxTotal: totalIn(value, [...amounts][0]),
          amount: [...amounts][0],
          from: /\d\s*起/.test(value),
          average: /均价|每晚|\/晚/.test(value),
          detail,
        });
        if (cards.length >= 48) break;
      }
      return { title: hotel, cards, body: "", multiRate };
    }
    if (merchant) return { title: merchant, cards: [], body: "" };
    if (rows.length || location.hostname === "hotels.ctrip.com")
      return { title, cards: [], body: "" };
  }
  if (kind === "price" && /^(www|hk)\.trip\.com$/.test(location.hostname)) {
    // Only individual product cards. Editorial charts, parking, guest reviews and strike-through prices are unrelated.
    const flight = location.pathname.startsWith("/flights/");
    const cards = [];
    const put = (name, amount, detail) => {
      if (name && amount && cards.length < 24)
        cards.push({
          name: name.trim().slice(0, 120),
          amount: amount.trim().slice(0, 32),
          detail: detail.replace(/\s+/g, " ").slice(0, 240),
          flight,
        });
    };
    if (flight) {
      for (const price of document.querySelectorAll(".flightcard_saleprice")) {
        const card = price.closest(".flightcard-link,.flightcard-app-link");
        if (!card?.getClientRects().length) continue;
        const info = card.innerText.split(price.innerText)[0];
        const airports = info.match(/\b[A-Z]{3}\b/g) || [];
        if (airports.length >= 2)
          put(
            airports[0] +
              " → " +
              airports[1] +
              (airports.length > 2 ? " 往返" : " 单程"),
            price.innerText,
            info,
          );
      }
    } else {
      for (const card of document.querySelectorAll(
        ".Template-Grid-Hotel-Cards-hotel-card-content",
      )) {
        if (!card.getClientRects().length) continue;
        const [name, address] = card.innerText.split("\n");
        put(
          name?.replace(/★/g, ""),
          card.querySelector(".Template-Grid-Hotel-Cards-hotel-price")
            ?.innerText,
          address || "",
        );
      }
      if (!cards.length) {
        const rows = body.split(/\n+/);
        for (let i = 1; i < rows.length; i++) {
          if (!/^每晚價格由/.test(rows[i])) continue;
          const before = rows.slice(Math.max(0, i - 24), i);
          const idx = before.findLastIndex((x) => x.startsWith("鄰近"));
          if (idx > 0) put(before[idx - 1], rows[i + 1], before[idx]);
        }
      }
    }
    return { title, body: "", cards };
  }
  if (kind !== "guide") {
    if (kind === "deal") {
      const deals = [];
      const seen = new Set();
      for (const el of document.querySelectorAll(
        '[class*="product" i],[class*="goods" i],[class*="coupon" i],[data-e2e*="product"],[data-e2e*="goods"],[data-testid*="product-card" i],[data-testid*="goods-card" i],[data-e2e="live-shopping-item"]',
      )) {
        if (
          !visible(el) ||
          el.closest(
            '[class*="comment" i],[class*="gift" i],[class*="chatroom" i],[class*="barrage" i]',
          )
        )
          continue;
        if (el.querySelector("button[disabled],[aria-disabled=true]")) continue;
        const value = el.innerText?.trim().replace(/\s+/g, " ");
        if (
          !value ||
          value.length > 380 ||
          seen.has(value) ||
          !/酒店|民宿|餐|门票|代金券|团购|景区|乐园|跟团|住宿|度假|温泉|双人|客房|美食/.test(
            value,
          )
        )
          continue;
        if (
          /已售罄|售完|已抢光|已下架|已结束|暂不可用|已失效|已过期|抖币|订单|手机号|身份证|1[3-9]\d{9}/.test(
            value,
          )
        )
          continue;
        if (
          !/购买|抢购|去抢|领券|去领|立即抢|去看看|券后|到手价|抢券|团购|抢先购/.test(
            value,
          )
        )
          continue;
        const money = [
          ...value.matchAll(
            /[¥￥]\s*\d[\d,]*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*元/g,
          ),
        ];
        if (
          !money.length ||
          money.length > 3 ||
          /定金|订金|押金|尾款|抖币|红包|面值|另付|最低价|最高减|[元\d]起\b|[元\d]起售|[元\d]起购|\d起|已失效|已过期|预付款|每满|满\s*\d+\s*减/.test(
            value,
          )
        )
          continue;
        // Only allow competing numbers when the card explicitly distinguishes
        // a single payable amount from the original price and savings.
        const classified = money.map((m) => ({
          amount: m[0],
          prefix: value
            .slice(0, m.index)
            .trim()
            .replace(/[：:]$/, "")
            .trim(),
        }));
        const payable = classified.filter((v) =>
          /(?:到手价|券后价?|直播价|实付价?|团购价|抢购价)$/.test(v.prefix),
        );
        const ancillary = classified.filter((v) =>
          /(?:原价|划线价|已省|立减|节省|优惠金额)$/.test(v.prefix),
        );
        if (
          ancillary.length === money.length ||
          (money.length > 1 &&
            (payable.length !== 1 || ancillary.length !== money.length - 1))
        )
          continue;
        if (
          money.length === 1 &&
          !payable.length &&
          /已省|优惠金额|立减|划线价|原价|满减|减免/.test(value)
        )
          continue;
        const amount = (payable[0] || classified[0]).amount;
        seen.add(value);
        deals.push({ deal: true, amount, detail: value });
        if (deals.length >= 24) break;
      }
      return { title, body: "", cards: deals };
    }
    return { title, body };
  }
  const video = player
    ? player.video
    : [...document.querySelectorAll("video")].find(
        (v) => articleNode(v) && v.clientWidth > 100,
      );
  const meta = document.querySelector(
    'meta[name="description" i],meta[property="og:description"]',
  )?.content;
  const descriptions = [
    ...new Set(
      [
        ...text(
          '#v_desc,.video-desc-container,.desc-info-text,#detail-desc,.note-content .desc,[data-e2e="video-desc"],[data-e2e="detail-video-desc"],[data-e2e="aweme-desc"],[data-testid="note-desc"],.video-desc .desc-info,.note-detail .note-text',
        ),
        meta?.replace(/[,，]?\s*视频播放量\s*\d+[\s\S]*$/, "").trim(),
      ].filter(
        (x) =>
          x &&
          x.length > 7 &&
          !/小红书是|记录美好生活，|全球领先|海量正版/.test(x),
      ),
    ),
  ];
  const chapters = new Set(),
    captions = new Set();
  // A native <track> is often disabled until its controls are opened. Ask
  // the player for cues without changing what a user sees or fetching a URL.
  const temporary = [];
  if (video && !video.mediaKeys) {
    for (const el of video.querySelectorAll(
      "track[kind=subtitles],track[kind=captions],track[kind=chapters]",
    )) {
      if (temporary.length >= 3) break;
      if (el.track.mode !== "disabled" || el.readyState === 3 || !el.src)
        continue;
      temporary.push(el);
      el.track.mode = "hidden";
    }
  }
  try {
    if (temporary.length) {
      const end = Date.now() + 2800;
      while (
        temporary.some((el) => el.readyState < 2 && !el.track.cues?.length) &&
        Date.now() < end
      )
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (video && !video.mediaKeys)
      for (const track of video.textTracks) {
        if (
          !track.cues ||
          !["captions", "subtitles", "chapters"].includes(track.kind)
        )
          continue;
        const target = track.kind === "chapters" ? chapters : captions;
        for (const cue of track.cues) {
          if (target.size >= 800) break;
          if (cue.text)
            target.add(
              Math.floor(cue.startTime) +
                "s " +
                cue.text.trim().replace(/\s+/g, " "),
            );
        }
      }
  } finally {
    for (const el of temporary)
      if (el.track.mode === "hidden") el.track.mode = "disabled";
  }
  const pois = new Set();
  for (const el of document.querySelectorAll(
    '[data-e2e="video-poi"],[data-e2e="poi-name"],[data-testid="note-poi"],#noteContainer .poi-name,.video-info-container .poi-name,.note-content .location-name,.video-desc-container a[href*="/poi/"]',
  )) {
    if (
      !articleNode(el) ||
      el.closest('aside,footer,[class*="shop-window" i],[class*="nearby" i]')
    )
      continue;
    const name = el.innerText
      ?.trim()
      .replace(/^(?:位置|地点|打卡地)[：:]\s*/, "");
    if (
      !name ||
      name.length < 2 ||
      name.length > 24 ||
      /[\r\n¥￥]|https?:|定位|推荐|团购|广告|领取|电话|手机号|1[3-9]\d{9}/.test(
        name,
      )
    )
      continue;
    pois.add("📍" + name + "：作品标注地点");
    if (pois.size >= 12) break;
  }
  // Some sites split the clock and caption into sibling blocks. Preserve only
  // visible clocks, never guess units from undocumented data-start attributes.
  const chapter =
    '[class*="chapter-item" i], [class*="chapterItem"], [data-e2e="chapter-item"]';
  const caption =
    '[class*="transcript-item" i], [class*="subtitle-item" i], .bpx-player-subtitle-panel-item, .bili-subtitle-x-subtitle-panel-item';
  function collect(selector, target, skip = "") {
    for (const el of document.querySelectorAll(selector)) {
      if (target.size >= 800) break;
      if (
        !articleNode(el) ||
        (skip && el.closest(skip)) ||
        el.querySelector(selector)
      )
        continue;
      const line = el.innerText?.trim().replace(/\s+/g, " ");
      if (!line || line.length > 260) continue;
      const parts = [...el.children]
        .filter(articleNode)
        .map((n) => n.innerText?.trim())
        .filter(Boolean);
      const clocks = parts.filter((x) =>
        /^\d{1,2}:[0-5]\d(?::[0-5]\d)?$/.test(x),
      );
      target.add(
        clocks.length === 1 && parts.length > 1
          ? [clocks[0], ...parts.filter((x) => x !== clocks[0])]
              .join(" ")
              .replace(/\s+/g, " ")
          : line,
      );
    }
  }
  collect(chapter, chapters);
  if (!chapters.size)
    for (const n of document.querySelectorAll('[class*="chapter-list" i]')) {
      if (
        !articleNode(n) ||
        n.querySelector(chapter) ||
        n.querySelector('[class*="comment" i],[class*="recommend" i]')
      )
        continue;
      for (const line of n.innerText.trim().split(/\n/).slice(0, 100))
        if (line.trim()) chapters.add(line.trim());
    }
  collect(caption, captions);
  collect(
    '[class*="transcript" i] [data-start], [class*="subtitle" i] [data-time], [data-e2e="video-subtitle"], .bpx-player-subtitle-panel-text, .bili-subtitle-x-subtitle-panel-text',
    captions,
    caption,
  );
  const frames = [];
  if (
    !video?.mediaKeys &&
    video?.readyState >= 2 &&
    isFinite(video.duration) &&
    video.duration > 0 &&
    video.videoWidth
  ) {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = video.videoWidth * scale;
    canvas.height = video.videoHeight * scale;
    const draw = () => {
      canvas
        .getContext("2d")
        .drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push({
        second: Math.round(video.currentTime),
        url: canvas.toDataURL("image/jpeg", 0.68),
      });
    };
    const original = video.currentTime,
      playing = !video.paused;
    try {
      draw();
      if (video.seekable.length && video.duration > 6) {
        video.pause();
        for (let i = 1; i <= 5; i++) {
          const pos = (video.duration * i) / 6;
          if (pos > video.seekable.end(video.seekable.length - 1)) break;
          const moved = new Promise((resolve) => {
            video.addEventListener("seeked", () => resolve(true), {
              once: true,
            });
            setTimeout(() => resolve(false), 1800);
          });
          video.currentTime = pos;
          if (!(await moved)) break;
          if (Math.abs(video.currentTime - pos) < 2 && video.readyState >= 2)
            draw();
        }
      }
    } catch {
    } finally {
      if (video.paused && frames.length) {
        try {
          video.currentTime = original;
          if (playing) video.play().catch(() => {});
        } catch {}
      }
    }
  }
  // Only rendered article images readable by the site's own canvas origin policy.
  // Never fetch an alternative URL, or touch recommendations, avatars and comments.
  if (
    !video &&
    /(?:^|\.)(?:xiaohongshu|rednote|douyin)\.com$/.test(location.hostname)
  ) {
    const seen = new Set();
    for (const img of document.querySelectorAll(
      '#noteContainer .swiper-slide img, .note-slider-img img, #noteContainer img.note-slider-img, [data-e2e="detail-image"] img, [data-e2e="note-detail"] .swiper-slide img',
    )) {
      if (frames.length >= 6) break;
      if (
        !img.complete ||
        !img.getClientRects().length ||
        img.naturalWidth < 320 ||
        img.naturalHeight < 240 ||
        !img.currentSrc ||
        seen.has(img.currentSrc) ||
        img.closest(
          '[class*="comment" i],[class*="avatar" i],[class*="recommend" i]',
        )
      )
        continue;
      seen.add(img.currentSrc);
      try {
        const canvas = document.createElement("canvas"),
          ratio = Math.min(
            1,
            1024 / Math.max(img.naturalWidth, img.naturalHeight),
          );
        canvas.width = Math.round(img.naturalWidth * ratio);
        canvas.height = Math.round(img.naturalHeight * ratio);
        canvas
          .getContext("2d")
          .drawImage(img, 0, 0, canvas.width, canvas.height);
        frames.push({
          picture: frames.length + 1,
          url: canvas.toDataURL("image/jpeg", 0.78),
        });
      } catch {}
    }
  }
  if (
    video &&
    player &&
    (!video.isConnected || video.currentSrc !== player.src)
  )
    return { reason: "页面正在跳转，请在作品加载后重新读取" };
  return {
    title,
    duration: Number.isFinite(video?.duration) ? Math.floor(video.duration) : 0,
    description: descriptions
      .filter(
        (d, i) =>
          !descriptions.some(
            (o, j) => j !== i && o.length > d.length && o.includes(d),
          ),
      )
      .join("\n")
      .slice(0, 9000),
    places: [...pois].join("\n"),
    chapters: [...chapters].join("\n").slice(0, 6000),
    captions: [...captions].join("\n").slice(0, 22000),
    frames,
  };
}
export function guideFrom(data) {
  const promo = [data.description, data.chapters, data.captions]
    .filter(Boolean)
    .join("\n")
    .match(
      /广告合作|推广合作|商业合作|品牌合作|赞助播出|佣金|购物车|下单链接|团购链接|专属优惠码|合作笔记|视频植入|付费推广|直播间下单/g,
    );
  const parts = [
    ...(promo
      ? [
          [
            "可能涉及推广",
            "原文含 " +
              [...new Set(promo)].join("、") +
              "，请交叉核对价格和评价。",
          ],
        ]
      : []),
    ["作品地点", data.places],
    ["正文与简介", data.description],
    ["章节", data.chapters],
    ["字幕", data.captions],
  ].filter(([, v]) => v?.trim());
  if (data.frames?.length)
    parts.push(
      data.frames[0].picture
        ? ["笔记配图", data.frames.length + " 张"]
        : ["画面", data.frames.length + " 帧"],
    );
  return {
    scope: parts.map(([k]) => k).join("、"),
    text: parts.length
      ? [data.title, ...parts.map(([k, v]) => k + "\n" + v)].join("\n")
      : "",
  };
}
export const moneyPattern = () =>
  /(HK\$|US\$|HKD|USD|RMB|CNY|[¥￥])\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*元/gi;
function amountOf(m) {
  const price = Number((m[2] || m[3]).replaceAll(",", ""));
  if (!(price > 0 && price <= 1000000)) return null;
  const currency = /^HK/i.test(m[1])
    ? "HKD"
    : /^US/i.test(m[1])
      ? "USD"
      : "CNY";
  return { price, currency };
}
export function offersFrom(body, kind, cards) {
  if (cards)
    return cards.flatMap((c) => {
      const match = moneyPattern().exec(c.amount);
      const money = match && amountOf(match);
      if (!money) return [];
      if (c.deal)
        return [{ ...money, label: "直播优惠线索", snippet: c.detail }];
      if (c.airfare)
        return [
          {
            ...money,
            flightNumber: c.name,
            label: c.taxTotal ? "含税总价" : "航班报价 · 税费待核对",
            snippet: c.detail,
          },
        ];
      if (c.hotel)
        return [
          {
            ...money,
            hotel: c.hotel,
            name: c.name,
            detail: c.detail,
            adults: c.adults,
            dates: c.dates,
            label: c.average
              ? "每晚均价"
              : c.from
                ? "房型起价"
                : c.taxTotal
                  ? "含税总价"
                  : "房型报价",
            snippet: [c.hotel, c.name, c.stay, c.detail]
              .filter(Boolean)
              .join(" · "),
          },
        ];
      return [
        {
          ...money,
          name: c.name,
          label: c.flight ? "航线参考价" : "每晚参考价",
          snippet: c.name + " · " + c.detail,
          reference: true,
        },
      ];
    });
  const lines = body
    .split(/\n+/)
    .map((x) => x.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const results = [];
  const seen = new Set();
  for (let i = 0; i < lines.length && results.length < 24; i++) {
    const line =
      lines[i] + (/(?:[¥￥]|CNY)$/.test(lines[i]) ? lines[i + 1] || "" : "");
    if (!moneyPattern().test(line)) continue;
    // Stop at a different offer so that its name or date cannot qualify this price.
    const prev = [];
    for (let j = i - 1; j >= 0 && j >= i - 7; j--) {
      if (moneyPattern().test(lines[j])) break;
      prev.unshift(lines[j].slice(0, 96));
    }
    const suffix = lines[i + 1] || "";
    const snippet = [
      ...prev,
      line,
      ...(/^(?:起|每晚|每人|含税|含稅|已售罄|售罄|无房|暂无余票)/.test(suffix)
        ? [suffix]
        : []),
    ]
      .join(" · ")
      .slice(-480);
    if (
      !/(酒店|民宿|客房|间房|晚|房型|大床|双床|机票|航班|舱|直飞|中转|折扣|满减券|团购|优惠|套餐|代金券|门票|抢购|预订|房费|含早|不含早|含税|入住|券后|元券|购买)/.test(
        snippet,
      )
    )
      continue;
    if (
      /身份证|手机号|乘机人|入住人|联系方式|订单编号|联系地址|旅客姓名|1[3-9]\d{9}|已售罄|无房|已订满|已售完|暂无余票|不可预订|售罄|停售/.test(
        snippet,
      )
    )
      continue;
    const context = [prev.at(-1)?.slice(-15) || "", line].join(" ");
    if (
      /押金|停车费|接送费|儿童早餐|早餐费|加床费|退改费|行李费|配送费|服务费另|每份|保洁费/.test(
        context,
      )
    )
      continue;
    const matches = [...line.matchAll(moneyPattern())];
    for (const m of matches) {
      const money = amountOf(m);
      if (!money) continue;
      const key = money.currency + money.price + snippet;
      if (seen.has(key)) continue;
      seen.add(key);
      const label =
        kind === "deal"
          ? "直播优惠线索"
          : /券|抵扣|立减|满减|返现|补贴|原价|划线|已省|节省/.test(context)
            ? "优惠或原价"
            : /起|每晚|每人|单晚|人均|均价|\/晚|\/人/.test(context) ||
                /^(起|每晚|每人)/.test(suffix)
              ? "起价或单价"
              : matches.length === 1 &&
                  /(含税总价|含税合计|总价含税|税后总价|全程含税)/.test(context)
                ? "含税总价"
                : "页面金额";
      results.push({ ...money, label, snippet });
    }
  }
  return results.slice(0, 24);
}
// The handle stays inside this page. A feed can mount several offscreen
// videos at once. Bind audio and image sampling to the same visible player.
export function activePlayer() {
  const ranked = [];
  for (const video of document.querySelectorAll("video")) {
    if (
      video.closest(
        '[aria-hidden=true],[hidden],aside,[class*="recommend" i],[class*="comment" i],[class*="related-video" i]',
      ) ||
      video.mediaKeys ||
      getComputedStyle(video).visibility !== "visible" ||
      (video.checkVisibility &&
        !video.checkVisibility({ opacityProperty: true }))
    )
      continue;
    const r = video.getBoundingClientRect();
    const width = Math.min(r.right, innerWidth) - Math.max(r.left, 0),
      height = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    if (width < 100 || height < 70) continue;
    ranked.push({
      video,
      area: width * height,
      playing: !video.paused && !video.ended,
    });
  }
  ranked.sort(
    (a, b) => Number(b.playing) - Number(a.playing) || b.area - a.area,
  );
  if (
    !ranked.length ||
    (ranked[1]?.playing === ranked[0].playing &&
      ranked[1].area > ranked[0].area * 0.85)
  )
    return { video: null };
  const { video } = ranked[0];
  return { video, src: video.currentSrc };
}
export async function readClip({ start, seconds, player }) {
  const video = player?.video;
  if (
    !video?.isConnected ||
    video.currentSrc !== player.src ||
    !video?.captureStream ||
    video.mediaKeys ||
    !Number.isFinite(video.duration) ||
    !video.seekable.length ||
    start >= video.duration
  )
    return null;
  let stream, recorder;
  const playing = !video.paused,
    pos = video.currentTime,
    rate = video.playbackRate,
    loop = video.loop;
  try {
    video.pause();
    video.playbackRate = 1;
    video.loop = false;
    if (video.seeking || Math.abs(video.currentTime - start) > 0.2) {
      const seek = new Promise((resolve) => {
        const startTime = performance.now();
        const check = () => {
          if (
            !video.seeking &&
            video.readyState >= 2 &&
            Math.abs(video.currentTime - start) < 1
          )
            return resolve(true);
          if (performance.now() - startTime > 6500) return resolve(false);
          setTimeout(check, 100);
        };
        video.currentTime = start;
        check();
      });
      if (!(await seek)) return null;
    }
    const ready = await Promise.race([
      video.play().then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 3000)),
    ]);
    if (!ready) return null;
    if (
      !video.isConnected ||
      video.currentSrc !== player.src ||
      video.mediaKeys ||
      Math.abs(video.currentTime - start) > 1.25
    )
      return null;
    stream = video.captureStream();
    const tracks = stream.getAudioTracks();
    if (!tracks.length) return null;
    const chunks = [];
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: "audio/webm;codecs=opus",
      audioBitsPerSecond: 48000,
    });
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((resolve) => {
      recorder.onstop = () => resolve(true);
      recorder.onerror = () => resolve(false);
      setTimeout(() => resolve(false), (seconds + 4) * 1000);
    });
    const from = video.currentTime;
    recorder.start();
    await new Promise((resolve) => {
      video.addEventListener("ended", resolve, { once: true });
      setTimeout(resolve, seconds * 1000);
    });
    if (recorder.state !== "inactive") recorder.stop();
    if (
      !(await done) ||
      video.currentTime - from < 1 ||
      !video.isConnected ||
      video.currentSrc !== player.src
    )
      return null;
    const to = video.currentTime;
    if (to - from > seconds + 1 || video.mediaKeys) return null;
    const blob = new Blob(chunks, { type: "audio/webm" });
    if (blob.size < 1200 || blob.size > 1800000) return null;
    const data = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    return { from: Math.round(from), to: Math.round(to), data };
  } catch {
    return null;
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((t) => t.stop());
    try {
      if (video.isConnected && video.currentSrc === player.src) {
        video.currentTime = pos;
        if (!playing) video.pause();
        else if (video.paused) video.play().catch(() => {});
      }
      video.playbackRate = rate;
      video.loop = loop;
    } catch {}
  }
}
