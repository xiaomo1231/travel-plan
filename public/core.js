// Amounts are always integer minor units. A confirmed transfer reduces both balances.
export function billParts(b) {
  return {
    paid: b.paid || { [b.payer]: b.cents },
    owed:
      b.owed ||
      Object.fromEntries(
        b.who.map((id, i) => [
          id,
          Math.floor(b.cents / b.who.length) +
            (i < b.cents % b.who.length ? 1 : 0),
        ]),
      ),
  };
}
export function balances(members, bills, payments = []) {
  const rows = Object.fromEntries(
    members.map(({ id }) => [id, { paid: 0, owed: 0, sent: 0, received: 0 }]),
  );
  for (const b of bills) {
    const { paid, owed } = billParts(b);
    for (const [id, n] of Object.entries(paid)) rows[id].paid += n;
    for (const [id, n] of Object.entries(owed)) rows[id].owed += n;
  }
  for (const p of payments) {
    if (p.status !== "已收款") continue;
    rows[p.from].sent += p.amount;
    rows[p.to].received += p.amount;
  }
  for (const r of Object.values(rows))
    r.net = r.paid - r.owed + r.sent - r.received;
  return rows;
}
export function settle(members, bills, payments = [], hub = "") {
  const rows = balances(members, bills, payments);
  const net = Object.fromEntries(
    Object.entries(rows).map(([id, v]) => [id, v.net]),
  );
  if (hub && Object.hasOwn(net, hub))
    return Object.entries(net)
      .filter(([id, n]) => id !== hub && n)
      .sort((a, b) => a[1] - b[1])
      .map(([id, n]) => ({
        from: n < 0 ? id : hub,
        to: n < 0 ? hub : id,
        amount: Math.abs(n),
      }));
  const transfers = [];
  while (true) {
    const ids = Object.keys(net).sort((a, b) => net[a] - net[b]);
    const from = ids[0],
      to = ids.find((id) => net[id] === -net[from]) || ids.at(-1),
      amount = Math.min(-net[from], net[to]);
    if (!amount) break;
    transfers.push({ from, to, amount });
    net[from] += amount;
    net[to] -= amount;
  }
  return transfers;
}
export function day(t, i) {
  return new Date(Date.parse(t.start) + i * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function days(t) {
  return 1 + (Date.parse(t.end) - Date.parse(t.start)) / 86400000;
}
export function leave(p) {
  if (!p.meetTime) return "";
  const d = new Date(p.meetTime + "Z");
  d.setUTCMinutes(d.getUTCMinutes() - Number(p.buffer) - Number(p.travel));
  return isNaN(+d) ? "" : d.toISOString().slice(0, 16).replace("T", " ");
}
export function sample() {
  const start = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return {
    title: "重庆漫游记",
    city: "重庆",
    start,
    end: day({ start }, 3),
    size: 4,
    currency: "CNY",
    budget: 1800,
    origin: "成都东站",
    meet: "重庆北站北广场",
    style: "城市漫步、胶片摄影、晚起、老街、小吃",
    demo: true,
  };
}
export function routes(t) {
  const cq = t.city.includes("重庆");
  let sets = [
    [
      "山城初见",
      "重庆北站北广场|解放碑步行街|较场口小吃街|洪崖洞|千厮门大桥",
      "李子坝观景台|鹅岭二厂|鹅岭公园|观音桥",
      "磁器口古镇|沙坪坝三峡广场|重庆大学周边",
      "湖广会馆|白象街|重庆北站",
    ],
    [
      "胶片里的老街",
      "重庆北站北广场|山城巷|十八梯|白象街",
      "黄桷坪涂鸦街|交通茶馆|九龙美术馆",
      "鹅岭公园|佛图关公园|李子坝",
      "北仓文创街区|观音桥|重庆北站",
    ],
    [
      "悠闲吃喝",
      "重庆北站北广场|八一好吃街|戴家巷",
      "观音桥好吃街|北仓文创街区|九街",
      "磁器口古镇|三峡广场",
      "龙头寺公园|重庆北站",
    ],
  ];
  return sets.map(([name, ...list], k) => ({
    name: cq ? name : ["经典探索", "人文慢游", "在地美食"][k],
    items: Array.from({ length: days(t) }, (_, d) => {
      let stops =
        cq && list[d]
          ? list[d].split("|")
          : [
              t.city + " · 午餐",
              t.city + " · " + ["地标散步", "独立书店", "本地市场"][k],
              t.city + " · 自由活动",
            ];
      if (!d) {
        if (cq) stops.shift();
        stops.unshift(t.meet || t.city + " · 集合点待定");
      }
      return stops.map((title, i) => ({
        title,
        d,
        category:
          !i && !d
            ? "集合"
            : /街边小吃|小吃街|好吃街|午餐|茶馆/.test(title)
              ? "用餐"
              : /站$|机场$/.test(title)
                ? "交通"
                : "游玩",
        time: ["11:00", "13:00", "15:30", "18:00", "20:00"][i],
        note:
          !d && !i
            ? "全员集合，确认行李寄存"
            : !d && !k
              ? [
                  "",
                  "步行探索街区，留足拍照时间",
                  "找一家小店，试试酸辣粉",
                  "沿江看吊脚楼夜景，人多可改去江边",
                  "桥上远眺，留意现场通行提示",
                ][i]
              : "自由探索，出发前核对开放时间",
        cost: 0,
      }));
    }).flat(),
  }));
}
