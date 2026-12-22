import { places, lookup, pointOk } from "./routes.js";
import { instant } from "./public/companion.js";
import { tripClock } from "./public/field.js";

export function decodeTransit(json) {
  const list = [];
  for (const route of json?.routes || []) {
    if (!/^\d+(\.\d+)?s$/.test(route.duration)) continue;
    const minutes = Math.ceil(parseFloat(route.duration) / 60);
    if (minutes < 1 || minutes > 1440) continue;
    const fare = route.travelAdvisory?.transitFare,
      price = Number(fare?.units || 0) + Number(fare?.nanos || 0) / 1e9;
    const steps = (route.legs || [])
      .flatMap((l) => l.steps || [])
      .map((x) => x.navigationInstruction?.instructions)
      .filter((x) => typeof x === "string")
      .slice(0, 32);
    const agencies = (route.legs || [])
      .flatMap((l) => l.steps || [])
      .flatMap((x) => x.transitDetails?.transitLine?.agencies || [])
      .filter((x) => typeof x.name === "string")
      .map((x) => ({
        name: x.name,
        uri: /^https?:\/\//i.test(x.uri) ? x.uri : undefined,
      }));
    list.push({
      agencies,
      mode: "transit",
      minutes,
      meters: route.distanceMeters,
      steps,
      source: "Google Maps",
      ...((fare?.units != null || fare?.nanos != null) &&
      Number.isFinite(price) &&
      price >= 0 &&
      /^[A-Z]{3}$/.test(fare.currencyCode)
        ? { currency: fare.currencyCode, price: Math.round(price * 100) / 100 }
        : {}),
    });
  }
  if (!list.length)
    throw Error("没有可用的公共交通行程，请核对地址、日期与当地班次");
  return list;
}
export async function transit({ from, to, at, arrive }, key) {
  if (!key) throw Error("部署机尚未配置 Google Routes");
  const waypoint = (value) => {
    if (typeof value === "string") return { address: value };
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      !value.every(Number.isFinite) ||
      Math.abs(value[0]) > 90 ||
      Math.abs(value[1]) > 180
    )
      throw Error("请核对地图标点");
    return {
      location: { latLng: { latitude: value[0], longitude: value[1] } },
    };
  };
  const origin = waypoint(from),
    destination = waypoint(to);
  const fields = [
    "duration",
    "distanceMeters",
    "legs.steps.navigationInstruction.instructions",
    "travelAdvisory.transitFare",
    "legs.steps.transitDetails.transitLine.agencies",
  ]
    .map((x) => "routes." + x)
    .join(",");
  let json;
  try {
    const res = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": fields,
        },
        body: JSON.stringify({
          origin,
          destination,
          travelMode: "TRANSIT",
          [arrive ? "arrivalTime" : "departureTime"]: new Date(
            at,
          ).toISOString(),
          languageCode: "zh-CN",
        }),
      },
    );
    if (!res.ok) throw Error();
    json = await res.json();
  } catch {
    throw Error("Google Maps 暂时未返回路线，请核对日期范围与服务配置");
  }
  return decodeTransit(json);
}
const text = (s, n = 120) =>
  typeof s === "string" ? s.trim().slice(0, n) : "";
export function transferService({ google, clock = Date.now } = {}) {
  const quotas = new Map();
  return async (t, me, p) => {
    const now = clock();
    for (const [k, v] of quotas) if (v.until <= now) quotas.delete(k);
    const id = t.code + ":" + me;
    const slot = quotas.get(id) || { until: now + 3600000, n: 0 };
    if (slot.n >= 20) throw Error("本小时个人路线查询已达 20 次，请稍后再试");
    slot.n++;
    quotas.set(id, slot);
    const city = text(p.city, 60);
    if (p.op === "resolve") {
      const from = text(p.from),
        to = text(p.to);
      if (!city || !from || !to || from === to)
        throw Error("请填写城市和两个不同的地点");
      const a = await places(t, from, city),
        b = await places(t, to, city);
      if (!a.places.length || !b.places.length)
        throw Error("没有查到两端地点，请输入更具体的地名");
      return { from: a.places, to: b.places };
    }
    const zone = text(p.zone, 60),
      ms = instant(text(p.wall, 16), zone),
      arrive = p.outbound === true;
    const buffer = arrive ? +p.buffer : 0;
    if (ms == null || !Number.isInteger(buffer) || buffer < 0 || buffer > 10080)
      throw Error("请核对当地时间、时区与预留时间");
    const at = ms - buffer * 60000;
    if (p.op === "google") {
      const from = text(p.from),
        to = text(p.to);
      if (!from || !to || to === from) throw Error("请输入两个不同的详细地址");
      return { options: await transit({ from, to, at, arrive }, google) };
    }
    if (
      p.op !== "amap" ||
      !city ||
      !pointOk(p.from) ||
      !pointOk(p.to) ||
      !(t.amapKey || process.env.AMAP_KEY)
    )
      throw Error("请先选择高德地点并核对城市");
    const estimate = arrive ? +p.estimate : 0;
    if (!Number.isInteger(estimate) || estimate < 0 || estimate > 10080)
      throw Error("请核对路程时间");
    const { date, time } = tripClock(
      { ...t, monitor: { zone } },
      at - estimate * 60000,
    );
    const data = await lookup(
      { city, start: date, end: date, size: 1, amapKey: t.amapKey, items: [] },
      { id: "a", d: 0, title: "起点", time, stay: 0, loc: p.from },
      { id: "b", d: 0, title: "终点", time, loc: p.to },
      city,
    );
    return {
      date,
      time,
      options: Object.entries(data.data).map(
        ([mode, { minutes, meters, steps, source, currency, price }]) => ({
          mode,
          minutes,
          meters,
          steps: steps.slice(0, 32),
          source,
          currency,
          price,
        }),
      ),
    };
  };
}
