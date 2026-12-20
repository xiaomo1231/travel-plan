import gcoord from "gcoord";
import { day } from "./public/core.js";
import { clock, mins, leg } from "./public/legs.js";
import { coords } from "./public/map.js";
const number = (x) =>
  typeof x === "number" || (typeof x === "string" && x.trim())
    ? Number(x)
    : NaN;
const valid = (x) => (Array.isArray(x) ? "" : String(x || ""));
const toA = (p) =>
  gcoord
    .transform([...p].reverse(), "WGS84", "GCJ02")
    .map((n) => n.toFixed(6))
    .join(",");
const fromA = (s) =>
  gcoord.transform(s.split(",").map(Number), "GCJ02", "WGS84").reverse();
const array = (v) => (Array.isArray(v) ? v : []);
function checked(x) {
  if (!Number.isFinite(x.minutes) || x.minutes <= 0)
    throw Error("未返回可用耗时");
  x.path = x.path.filter((p) => p?.length === 2 && p.every(Number.isFinite));
  if (x.path.length > 1800)
    x.path = x.path.filter(
      (_, i) =>
        !(i % Math.ceil(x.path.length / 1800)) || i === x.path.length - 1,
    );
  if (!Number.isFinite(x.price) || x.price < 0) x.price = null;
  return x;
}
async function amap(key, path, params) {
  const res = await fetch(
    "https://restapi.amap.com/v3/" +
      path +
      "?" +
      new URLSearchParams({ ...params, key }),
    { signal: AbortSignal.timeout(12000), redirect: "error" },
  );
  if (!res.ok) throw Error("高德服务不可用");
  let data = await res.json();
  if (data.status !== "1")
    throw Error(
      "高德返回 " +
        String(data.infocode || "错误") +
        "，请检查 Web 服务密钥、权限和配额",
    );
  return data;
}
export async function places(t, q, city) {
  const key = t.amapKey || process.env.AMAP_KEY;
  if (!key) throw Error("请先配置高德 Web 服务密钥");
  const res = await amap(key, "place/text", {
    keywords: q,
    city,
    offset: 8,
    extensions: "base",
  });
  return {
    places: array(res.pois)
      .filter((x) => typeof x.location === "string")
      .map((x) => ({
        name: x.name,
        address: valid(x.address),
        loc: fromA(x.location),
      })),
  };
}
export function parseAmap(route, mode) {
  const isTransit = mode === "transit";
  const v = isTransit ? route?.transits?.[0] : route?.paths?.[0];
  if (!v) throw Error("未找到可用路线");
  let steps = [],
    path = [];
  function line(x) {
    if (typeof x === "string")
      path.push(
        ...x
          .split(";")
          .filter((s) => s.includes(","))
          .map(fromA),
      );
  }
  function street(s) {
    line(s.polyline);
    if (valid(s.instruction)) steps.push(valid(s.instruction));
  }
  if (isTransit) {
    for (const seg of array(v.segments)) {
      for (const s of array(seg.walking?.steps)) street(s);
      let bus = seg.bus?.buslines?.[0];
      if (bus) {
        steps.push(
          [
            bus.departure_stop?.name + " 上车",
            bus.name,
            bus.arrival_stop?.name + " 下车",
          ].join(" → "),
        );
        line(bus.polyline);
      }
      if (seg.railway?.name) steps.push(seg.railway.name);
    }
  } else array(v.steps).forEach(street);
  return checked({
    ...(isTransit
      ? {
          transfers: array(v.segments).length
            ? Math.max(
                0,
                array(v.segments).filter(
                  (s) => s.bus?.buslines?.length || s.railway?.name,
                ).length - 1,
              )
            : null,
        }
      : {}),
    meters: number(v.distance),
    minutes: Math.ceil(number(v.duration) / 60),
    price: number(isTransit ? v.cost : route.taxi_cost),
    currency: "CNY",
    source: "高德 Web 服务",
    steps,
    path,
  });
}
async function osrm(url, start, end, mode) {
  const path = [start, end].map((p) => [...p].reverse().join(",")).join(";");
  let r = await fetch(
    url.replace(/\/$/, "") +
      "/route/v1/driving/" +
      path +
      "?steps=true&geometries=geojson&overview=simplified",
    { signal: AbortSignal.timeout(13000), redirect: "error" },
  );
  if (!r.ok) throw Error("路网服务不可用");
  let v = (await r.json()).routes?.[0];
  if (!v) throw Error("未找到路网路径");
  return checked({
    meters: v.distance,
    minutes: Math.ceil(v.duration / 60),
    path: v.geometry.coordinates.map((p) => p.slice().reverse()),
    steps: v.legs.flatMap((l) =>
      l.steps.map(
        (s) =>
          (s.name || "未命名道路") + " · " + Math.round(s.distance) + " 米",
      ),
    ),
    source: "自托管 OSRM",
  });
}
export async function lookup(t, a, b, city) {
  const l = leg(t, a, b);
  if (!l.start || !l.end) throw Error("请先在两个地点详情内搜索或标点");
  const key = t.amapKey || process.env.AMAP_KEY;
  const cfg = { walk: process.env.OSRM_FOOT, taxi: process.env.OSRM_CAR };
  if (!key && !cfg.walk && !cfg.taxi)
    throw Error("需要高德 Web 服务密钥或自托管 OSRM。离线示例无需刷新。");
  const data = {},
    errors = [];
  for (let [mode, type] of Object.entries({
    walk: "walking",
    taxi: "driving",
    transit: "transit/integrated",
  })) {
    try {
      if (!key) {
        if (cfg[mode]) data[mode] = await osrm(cfg[mode], l.start, l.end, mode);
        continue;
      }
      const params = { origin: toA(l.start), destination: toA(l.end) };
      if (mode === "transit") {
        const depart = mins(a.time) + l.stay;
        Object.assign(params, {
          city: city || t.city,
          date: day(t, a.d + Math.floor(depart / 1440)),
          time: clock(depart).slice(-5),
        });
      }
      const res = await amap(key, "direction/" + type, params);
      data[mode] = parseAmap(res.route, mode);
      if (mode === "transit" && data.taxi && number(res.route.taxi_cost) > 0)
        data.taxi.price = number(res.route.taxi_cost);
    } catch (e) {
      errors.push(
        { walk: "步行", taxi: "驾车", transit: "公交" }[mode] +
          " · " +
          e.message,
      );
    }
  }
  if (!Object.keys(data).length) throw Error(errors.join("；"));
  return { data, errors, checked: new Date().toISOString() };
}
