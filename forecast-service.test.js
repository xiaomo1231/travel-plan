import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { forecastService } from "./forecast-service.js";
import { timely } from "./public/weather.js";

const date = "2028-04-30",
  now = Date.parse(date + "T05:00Z");
const geo = { results: [{ name: "成都", latitude: 30.6, longitude: 104 }] };
const valid = {
  timezone: "Asia/Shanghai",
  daily: {
    time: [date],
    temperature_2m_max: [18],
    precipitation_probability_max: [0],
  },
};
test("同城预报合并请求，副本相互隔离，超过缓存窗口重新获取", async () => {
  const db = new DatabaseSync(":memory:");
  let at = now,
    n = 0;
  const service = forecastService({
    db,
    clock: () => at,
    request: async (url) => {
      n++;
      return Response.json(url.includes("geocoding") ? geo : valid);
    },
  });
  const [a, b] = await Promise.all([
    service.weather("成都"),
    service.weather("成都"),
  ]);
  a.forecast[0].rain = 70;
  assert.equal(b.forecast[0].rain, 0);
  assert.equal((await service.weather("成都")).forecast[0].rain, 0);
  assert.equal(n, 2);
  at += 300001;
  await service.weather("成都");
  assert.equal(n, 4);
  db.close();
});
test("天气遇到限流跨重启暂停，旧值不触发提醒，恢复时拒绝空白预报", async () => {
  const db = new DatabaseSync(":memory:");
  let at = now,
    n = 0,
    blank = true;
  const create = () =>
    forecastService({
      db,
      clock: () => at,
      request: async (url) => {
        if (++n === 1)
          return new Response("", {
            status: 429,
            headers: { "retry-after": "7200" },
          });
        return Response.json(
          url.includes("geocoding")
            ? geo
            : blank
              ? { daily: { time: [] } }
              : valid,
        );
      },
    });
  const a = await create().refresh({
    city: "重庆",
    date: now - 3600000,
    forecast: [{ date, rain: 90 }],
  });
  assert.equal(a.retryAt, now + 7200000);
  assert.equal(a.forecast[0].rain, 90);
  assert.equal(timely({ weather: a }, now, date), false);
  const svc = create();
  const b = await svc.refresh({ city: "成都", date: now - 7200000 });
  assert.equal(b.retryAt, a.retryAt);
  assert.equal(n, 1);
  at = b.retryAt;
  const c = await svc.refresh(b);
  assert.equal(c.error, true);
  at = c.retryAt;
  blank = false;
  const d = await svc.refresh(c);
  assert.equal(d.error, undefined);
  assert.equal(d.forecast[0].rain, 0);
  db.close();
});
test("只检查十四天内实际行程分配的城市，跳过尚在冷却的城市", () => {
  const db = new DatabaseSync(":memory:");
  const { due } = forecastService({ db, clock: () => now });
  const base = { city: "成都", date: 0 };
  const t = {
    start: "2028-05-13",
    end: "2028-05-14",
    weather: base,
    skies: [{ dates: ["2028-05-13"], report: { ...base, city: "重庆" } }],
  };
  assert.deepEqual(
    due(t).map((x) => x.city),
    ["重庆"],
  );
  t.skies[0].report.retryAt = now + 30000;
  assert.deepEqual(due(t), []);
  t.start = "2028-05-01";
  assert.deepEqual(due(t), [base]);
  db.close();
});
