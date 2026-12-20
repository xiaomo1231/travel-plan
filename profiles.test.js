import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profile, platformFor } from "./profiles.js";
import { logins, loginAction, isListing } from "./browser.js";

test("按旅行和平台隔离专用资料，撤销时只清理所选平台", async () => {
  process.env.BROWSER_PROFILE_DIR = mkdtempSync(join(tmpdir(), "trip-logins-"));
  const a = profile("team-a", "ctrip"),
    b = profile("team-b", "ctrip"),
    c = profile("team-a", "meituan");
  const dir = a.ensure();
  a.change({ saved: true, at: 10, background: true });
  assert.equal(a.status().saved, true);
  assert.equal(b.status().saved, false);
  assert.equal(c.status().saved, false);
  assert.equal(platformFor("抖音直播").id, "douyin");
  assert.equal(platformFor("旅行直播").id, "douyin");
  const keep = b.ensure();
  const list = logins("team-a");
  assert.equal(list[0].background, true);
  assert.doesNotMatch(
    JSON.stringify(list),
    /team-a|trip-logins|cookie|password|token/i,
  );
  await loginAction("team-a", { id: "ctrip", op: "forget" });
  assert.equal(existsSync(dir), false);
  assert.equal(existsSync(keep), true);
  await b.forget();
  assert.throws(() => profile("test", "../"));
});
test("已登录平台只读酒店或航班页面，排除订单与账户", () => {
  assert.equal(isListing("https://hotels.ctrip.com/hotels/123.html"), true);
  assert.equal(
    isListing("https://flights.ctrip.com/online/list/oneway-sha-ckg"),
    true,
  );
  assert.equal(
    isListing("https://i.meituan.com/awp/h5/hotel/search/search.html"),
    true,
  );
  for (const path of [
    "user",
    "hotel/order",
    "profile",
    "hotel?orderId=1",
    "hotel?token=private",
  ])
    assert.equal(isListing("https://www.meituan.com/" + path), false);
});
