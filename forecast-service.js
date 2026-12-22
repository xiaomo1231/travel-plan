import { hourlyGrid, forecastFor } from "./public/weather.js";
import { tripClock } from "./public/field.js";
import { day, days } from "./public/core.js";
import { serviceError } from "./availability.js";

const minute = 60000;
export function forecastService({ db, clock = Date.now, request = fetch }) {
  const tasks = new Map(),
    recent = new Map();
  db.exec(
    "CREATE TABLE IF NOT EXISTS forecast_hold(id INTEGER PRIMARY KEY,until INTEGER NOT NULL)",
  );
  const load = db.prepare("SELECT until FROM forecast_hold WHERE id=1");
  const extend = db.prepare(
    "INSERT INTO forecast_hold VALUES (1,?) ON CONFLICT(id) DO UPDATE SET until=MAX(until,excluded.until)",
  );
  const until = () => load.get()?.until || 0;
  async function data(url) {
    if (clock() < until()) throw Error("天气服务正在等待恢复，请稍后再查");
    const r = await request(url, {
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
    if (!r.ok) {
      const issue = serviceError(r.status, r.headers.get("retry-after"));
      if (issue && ["limit", "outage"].includes(issue.issue))
        extend.run(clock() + Math.max(5 * minute, issue.retry));
      throw Error("天气服务暂不可用，请稍后再查");
    }
    return r.json();
  }
  async function retrieve(city) {
    const geo = await data(
      "https://geocoding-api.open-meteo.com/v1/search?language=zh&count=1&name=" +
        encodeURIComponent(city),
    );
    const place = geo.results?.[0];
    if (
      !place?.name ||
      !Number.isFinite(place.latitude) ||
      !Number.isFinite(place.longitude)
    )
      throw Error("找不到城市，试试英文名");
    const {
      daily,
      hourly,
      timezone: zone,
    } = await data(
      "https://api.open-meteo.com/v1/forecast?latitude=" +
        place.latitude +
        "&longitude=" +
        place.longitude +
        "&hourly=precipitation_probability&daily=precipitation_probability_max,temperature_2m_max&timezone=auto&forecast_days=14",
    );
    if (
      !Array.isArray(daily?.time) ||
      !daily.time.length ||
      !zone ||
      daily.time.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d)) ||
      !daily.time.some(
        (_, i) =>
          Number.isFinite(daily.temperature_2m_max?.[i]) ||
          Number.isFinite(daily.precipitation_probability_max?.[i]),
      )
    )
      throw Error("天气数据不完整，请稍后再试");
    const forecast = daily.time.map((date, i) => {
      const rain = daily.precipitation_probability_max?.[i],
        high = daily.temperature_2m_max?.[i];
      return {
        date,
        rain: Number.isFinite(rain) && rain >= 0 && rain <= 100 ? rain : null,
        high: Number.isFinite(high) ? high : null,
      };
    });
    return {
      city,
      zone,
      place: [place.name, place.country].filter(Boolean).join(" "),
      hourly: hourlyGrid(hourly),
      date: clock(),
      forecast,
    };
  }
  async function weather(city) {
    for (const [key, row] of recent)
      if (row.date + 5 * minute <= clock()) recent.delete(key);
    if (recent.has(city)) return structuredClone(recent.get(city));
    if (!tasks.has(city))
      tasks.set(
        city,
        retrieve(city)
          .then((row) => {
            if (recent.size >= 64) recent.delete(recent.keys().next().value);
            recent.set(city, row);
            return row;
          })
          .finally(() => tasks.delete(city)),
      );
    return structuredClone(await tasks.get(city));
  }

  // Only poll the cities actually assigned to a date within the forecast.
  function due(t) {
    const start = tripClock(t, clock()).index,
      found = new Set();
    for (let d = Math.max(start, 0); d < Math.min(days(t), start + 14); d++) {
      const report = forecastFor(t, day(t, d));
      if (report && (report.retryAt || report.date + 60 * minute) <= clock())
        found.add(report);
    }
    return [...found];
  }
  async function refresh(old) {
    try {
      return await weather(old.city);
    } catch {
      const failures = (old.failures || 0) + 1;
      const retryAt = Math.max(
        until(),
        clock() + 15 * minute * Math.min(4, 2 ** (failures - 1)),
      );
      return { ...old, failures, error: true, retryAt };
    }
  }
  return { weather, due, refresh };
}
