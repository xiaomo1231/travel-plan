// Shared links may redirect. Only accept a public merchant or article as the final page.
export function dianpingPage(u) {
  if (u.hostname === "dpurl.cn" && /^\/[a-z0-9_-]{3,64}\/?$/i.test(u.pathname))
    return "short";
  if (!/^(?:(?:www|m|s)\.)?dianping\.com$/.test(u.hostname)) return "";
  if (/^\/(?:shop|shopshare|hotel)\/[a-z0-9_-]{3,64}\/?$/i.test(u.pathname))
    return "shop";
  if (/^\/(?:discovery|review|note)\/[a-z0-9_-]{3,64}\/?$/i.test(u.pathname))
    return "article";
  if (/^\/(?:t|share)\/[a-z0-9_-]{3,64}\/?$/i.test(u.pathname)) return "short";
  return "";
}

// Runs in the platform tab. Read rendered content only, excluding the discussion and related shops.
export function readDianping(type) {
  const body = (document.body?.innerText || "").slice(0, 40000);
  if (
    /验证码登录|请完成安全验证|请拖动滑块|登录后查看|扫码登录|访问过于频繁|人机验证|网络环境存在|验证后继续|安全校验|请按住滑块|异常访问|验证中心/.test(
      document.title + " " + body.slice(0, 2500),
    )
  )
    return { reason: "平台要求登录或验证" };
  if (
    /笔记已删除|内容不存在|商户已下线|页面不存在|内容暂不可见/.test(
      body.slice(0, 1500),
    )
  )
    return { reason: "大众点评暂时无法展示这条内容" };
  const visible = (s, root = document) =>
    Array.from(root.querySelectorAll(s)).filter(
      (x) =>
        x.getClientRects().length &&
        x.innerText?.trim() &&
        !x.closest(
          'aside,footer,[class*="comment" i],[class*="related" i],[class*="similar" i]',
        ),
    );
  const first = (s) => visible(s)[0]?.innerText.trim() || "";
  const head = body.split(
    /\n\s*(?:网友点评|用户评价|全部评价|热门评论|全部评论|附近推荐|相关推荐|猜你喜欢|更多笔记|看过的人还看)/,
  )[0];
  if (type === "article") {
    const title = (
      first("h1,.note-title,.article-title") ||
      document.title.split(/ - 大众点评/)[0]
    )
      .split("\n")[0]
      .slice(0, 120);
    const article = first(
      ".note-content,.article-content,.review-words,.note-detail-content,.review-content,article",
    );
    const pos = title ? head.lastIndexOf(title) : -1;
    const fallback = pos >= 0 ? head.slice(pos + title.length) : "";
    const text = (article || fallback)
      .split(
        /\n\s*(?:全部评论|相关推荐|附近推荐|精选评论|展开评论|打开APP查看)/,
      )[0]
      .trim();
    if (
      text.length < 12 ||
      /打开大众点评.*查看更多|下载APP查看全文/i.test(text.slice(0, 60))
    )
      return { reason: "暂时没有读到笔记正文，可粘贴可分享的文案继续整理" };
    return { title, article: text.slice(0, 9000) };
  }
  if (type !== "shop")
    return {
      reason: "短链接还没有进入商户或笔记详情，请在点评打开后分享详情页",
    };
  const title = (
    document.title.match(/[【〖]([^】〗]+)[】〗]/)?.[1] ||
    first("h1,.shop-name,.shopName,[class*=shopName]") ||
    document.title.split(/_电话|-大众点评/)[0]
  )
    .split("\n")[0]
    .trim()
    .slice(0, 90);
  if (
    !title ||
    /登录|大众点评|下载APP|出错|跳转|验证|页面|403|404|访问受限/.test(title)
  )
    return { reason: "未识别到大众点评商户名，请打开门店详情或粘贴分享文案" };
  const info = head
    .split(/\n\s*(?:推荐菜|商户优惠|团购套餐|房型列表|网友推荐|优惠促销)/)[0]
    .slice(0, 2000);
  const score =
    first(".score,.mid-score,.shop-score") ||
    info.match(/(?:^|\n|评分[：:\s]*)([0-5]\.\d)(?=分|\s|$)/)?.[1] ||
    "";
  const address =
    first(".address,.shop-address,[itemprop=streetAddress]") ||
    info.match(/地址[：:\s]+([^\n]{3,100})/)?.[1] ||
    "";
  const hours =
    first(".business-hours,.open-time,.business-time") ||
    info.match(/营业时间[：:\s]+([^\n]{3,100})/)?.[1] ||
    "";
  const dishes = visible(
    ".recommend-name,.dish-name,.recommend-dish a,.recommend-name-item",
  ).map((el) => el.innerText.trim());
  if (!dishes.length) {
    const list = head
      .split(/(?:^|\n)推荐菜\s*\n/)[1]
      ?.split(/\n(?:菜单|网友点评|环境|评价|问答|特色|更多推荐菜|打卡)/)[0];
    for (const item of (list || "").split("\n").slice(0, 30)) {
      if (
        /^[\u4e00-\u9fa5·]{2,10}$/.test(item.trim()) &&
        !/人推荐|推荐菜|网友推荐|查看更多|团购|广告|优惠|展开|打开/.test(item)
      )
        dishes.push(item.trim());
    }
  }
  const rooms = [];
  for (const row of visible(
    ".room-item,.room-card,.room-type,[class*=roomItem],[class*=roomCard],[class*=room-item]",
  )) {
    if (
      row.closest(
        'aside,[class*="recommend" i],[class*="similar" i],[class*="nearby" i]',
      ) ||
      row.querySelector("button:disabled,[aria-disabled=true]")
    )
      continue;
    const copy = row.innerText.trim();
    if (
      copy.length > 650 ||
      /售罄|无房|不可订|订满|已售完|人均|钟点|小时房|押金|套餐券/.test(copy)
    )
      continue;
    const name =
      firstRow(row, ".room-name,.room-title,[class*=roomName]") ||
      copy
        .split("\n")
        .find((x) =>
          /大床房|双床房|套房|亲子房|家庭房|标准间|单人间|双人间|整套/.test(x),
        );
    if (!name || name.length > 55 || !/预订|预定|订房|每晚|\/晚/.test(copy))
      continue;
    const amounts = visible(
      '[class*="price" i],[data-testid*="price" i],[data-e2e*="price" i]',
      row,
    )
      .filter(
        (el) =>
          !getComputedStyle(el).textDecorationLine.includes("line-through") &&
          !el.closest(
            'del,s,strike,[class*="original" i],[class*="old-price" i]',
          ),
      )
      .map((el) => el.innerText.replace(/\s/g, ""))
      .filter((v) => /^[¥￥]\d+(?:\.\d{1,2})?起?$/.test(v));
    if (new Set(amounts).size !== 1) continue;
    const detail = copy
      .split("\n")
      .filter(
        (v) =>
          v.length < 50 &&
          /早餐|含早|双早|单早|无早|取消|退订|可退|不可退|每晚|入住|离店|到店付|前台付|酒店现付|会员|券后|新客|首单|领券|补差/.test(
            v,
          ) &&
          !/[¥￥]/.test(v),
      )
      .join(" · ");
    if (
      !rooms.some(
        (r) =>
          r.name === name && r.amount === amounts[0] && r.detail === detail,
      )
    )
      rooms.push({
        hotel: title,
        name,
        amount: amounts[0],
        detail,
        stay: "日期、人数及含税总价待核对",
        from: amounts[0].endsWith("起"),
      });
    if (rooms.length === 20) break;
  }
  function firstRow(row, s) {
    return visible(s, row)[0]?.innerText.trim();
  }
  return {
    title,
    info,
    score,
    address: address.slice(0, 100),
    hours: hours.slice(0, 100),
    dishes: [...new Set(dishes)].slice(0, 8),
    rooms,
  };
}

export function dianpingGuide(data) {
  if (data.article)
    return {
      text: [data.title, data.article].join("\n"),
      scope: "点评笔记",
      frames: [],
    };
  const amount = data.info.match(
    /(?:人均[：:\s]*[¥￥]?\s*(\d{1,5})|[¥￥]\s*(\d{1,5})\s*\/人)/,
  );
  const perPerson = Number(amount?.[1] || amount?.[2]) || 0;
  const lodging =
    !!data.rooms.length || /酒店|民宿|公寓|旅舍|宾馆|客栈/.test(data.title);
  const fields = [
    /^[0-5]\.\d分?$/.test(data.score) && parseFloat(data.score) <= 5
      ? "评分 " + parseFloat(data.score)
      : "",
    perPerson && !lodging ? "人均 ¥" + perPerson : "",
    data.address && !/[*＊●]|打开|查看|登录/.test(data.address)
      ? data.address.replace(/^地址[：:\s]*/, "")
      : "",
    data.hours && !/打开|查看|登录/.test(data.hours) ? data.hours : "",
    data.dishes.length ? "推荐菜 " + data.dishes.join("、") : "",
    /暂停营业|歇业关闭|已停业|已歇业/.test(data.info)
      ? "可能已停业，出发前联系门店确认"
      : "",
  ].filter(Boolean);
  if (!fields.length && !data.rooms.length)
    return {
      reason: "只读到商户名称，未取得门店详情。可补充地址、人均或房型后保存。",
    };
  const summary = fields.join(" · ");
  return {
    scope: lodging ? "住宿商户" : "门店资料",
    frames: [],
    spot: {
      name: data.title,
      detail: summary,
      lodging,
      perPerson: lodging ? 0 : perPerson,
    },
    text: [
      data.title,
      ...fields,
      ...data.rooms.map((r) => r.name + " " + r.amount + " " + r.detail),
    ].join("\n"),
  };
}
