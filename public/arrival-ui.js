import { meetFor, tripClock } from "./field.js";
import { arrivalAt, connectionText } from "./arrival.js";
import { dist } from "./legs.js";

export function arrivalFields(t, p, { field, grid, choice, esc, btn }) {
  const zone = tripClock(t).zone,
    meet = meetFor(t, 0);
  const input = (key, title, val = "") =>
    `<label>${title}<input autocomplete="off" data-end="${key}" value="${esc(val)}"></label>`;
  return `<input type="hidden" name="arrivalKey" value="${esc(meet.key)}"><input type="hidden" name="arrivalZone" value="${esc(zone)}">
 ${field("transfer", "抵达到集合处需要几分钟（含取行李和等车）", p.transfer ?? "", "number", 'min="0" max="1440"')}
 ${
   t.tracks?.some((w) => w.kind === "air" && w.active) || p.arrivalTrack
     ? '<label>按航班动态更新到场预计<select name="arrivalTrack"><option value="">仅用手填时间</option>' +
       (t.tracks || [])
         .filter((w) => w.kind === "air" && w.active)
         .map(
           (w) =>
             '<option value="' +
             esc(w.id) +
             '" ' +
             (p.arrivalTrack === w.id ? "selected" : "") +
             ">" +
             esc(w.date + " " + w.title) +
             "</option>",
         )
         .join("") +
       "</select></label><small>选择本人搭乘的航班，保留手填时间备用。只更新到场估算，不会推迟出门提醒。未勾选分享时不会计入小队汇总。</small>"
     : ""
 }
 <small id="arrivalPreview" role="status"></small>
 ${choice("shareArrival", "向小队、已绑定聊天和规划助手分享首日到场时间汇总", p.shareArrival && p.arrivalKey === meet.key && p.arrivalZone === zone)}
 <small>仅显示人数与最晚到场时间，不附姓名或出发地址。只有一人分享时可能被认出。</small>
 ${
   t.amap || t.googleRoutes
     ? `<details id="myRoute"><summary>查出发路程或最后一段接驳</summary>
 <p>地址仅用于本次查询，会发送给所选地图服务。这里填写的地址不会存入个人需求。</p>
 <label>要查哪一段<select data-end="leg"><option value="in">抵达后 → 集合处</option><option value="out">出发地 → 车站或机场</option></select></label>
 ${input("city", "所在城市", t.city)}${grid(input("from", "从哪里出发") + input("to", "到哪里", meet.place))}
 <small>抵达后按 ${esc(zone)} 计算。出发段请先填写下方的发车时间、路程估计与预留时间。</small>
 ${t.amap ? btn("resolveTransfer", "用高德选地点", "map-pin", "soft") : ""}
 ${t.googleRoutes ? btn("googleTransfer", "Google Maps 公交查询", "tram-front", "link") : ""}
 <div id="routeOutput" aria-live="polite"></div></details>`
     : ""
 }`;
}

export function setupArrival(t, form, { request, esc, btn, grid }) {
  const route = form.querySelector("#myRoute"),
    out = form.querySelector("#routeOutput");
  const f = form.elements;
  const get = (k) => route.querySelector('[data-end="' + k + '"]');
  let seq = 0;
  function update(e) {
    const eta = arrivalAt(t, {
      arrival: f.arrival.value,
      transfer: f.transfer.value,
    });
    form.querySelector("#arrivalPreview").textContent = f.arrivalTrack?.value
      ? connectionText(t, {
          arrival: f.arrival.value,
          transfer: f.transfer.value,
          arrivalTrack: f.arrivalTrack.value,
        })
      : eta
        ? "预计 " +
          eta.date +
          " " +
          eta.time +
          " 到集合处（" +
          f.arrivalZone.value +
          "）"
        : "抵达时间按 " + f.arrivalZone.value + " 填写，接驳时间可稍后补充。";
    if (!out || !e) return;
    if (e.target === get("leg")) {
      const outbound = e.target.value === "out";
      get("to").value = outbound ? "" : meetFor(t, 0).place;
      get("from").value = "";
      get("city").value = outbound ? "" : t.city;
    }
    if (
      e.target.dataset.end ||
      ["arrival", "zone", "meetTime", "travel", "buffer"].includes(
        e.target.name,
      )
    ) {
      seq++;
      out.replaceChildren();
    }
  }
  form.addEventListener("input", update);
  update();
  if (!route) return;
  route.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    e.stopPropagation();
    const action = b.dataset.a,
      outbound = get("leg").value === "out";
    if (action === "applyTransfer") {
      const target = outbound ? f.travel : f.transfer;
      target.value = b.dataset.id;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      route.open = false;
      target.focus();
      return;
    }
    const token = ++seq;
    const params = {
      city: get("city").value,
      from: get("from").value,
      to: get("to").value,
      zone: outbound ? f.zone.value : f.arrivalZone.value,
      wall: outbound ? f.meetTime.value : f.arrival.value,
      buffer: f.buffer.value,
      estimate: f.travel.value,
      outbound,
    };
    if (action === "amapTransfer") {
      params.from =
        out.locations.from[out.querySelector("#fromPick").value].loc;
      params.to = out.locations.to[out.querySelector("#toPick").value].loc;
    }
    params.op =
      action === "resolveTransfer"
        ? "resolve"
        : action === "googleTransfer"
          ? "google"
          : "amap";
    out.textContent = "查询中…";
    try {
      if (!params.wall)
        throw Error(
          outbound
            ? "先填发车时间和出发地时区，再查路线。"
            : "先填写预计抵达时间，再查路线。",
        );
      const res = await request("personalRoute", params);
      if (!out.isConnected || seq !== token) return;
      if (params.op === "resolve") {
        out.locations = res;
        const pick = (k, l) =>
          `<label>${l}<select id="${k}Pick">${res[k].map((x, i) => `<option value="${i}">${esc(x.name + " · " + x.address)}</option>`).join("")}</select></label>`;
        out.innerHTML =
          pick("from", "出发点") +
          pick("to", "到达点") +
          btn("amapTransfer", "查步行、公交和驾车", "route", "soft");
        return;
      }
      const heading = res.date
        ? "高德 · 按 " +
          res.date +
          " " +
          res.time +
          " 出发估算。调整后请复查班次。"
        : "Google Maps";
      out.innerHTML =
        "<strong>" +
        esc(heading) +
        "</strong>" +
        res.options
          .map(
            (
              x,
            ) => `<section class="pulseRow"><b>${{ walk: "步行", taxi: "驾车", transit: "公交" }[x.mode]} · ${x.minutes} 分钟</b>
 <p>${x.meters ? dist(x.meters) + " · " : ""}${x.mode === "walk" ? "免费" : x.price == null ? "票价待查" : esc(x.currency) + " " + x.price}</p>
 ${x.steps.length ? `<details><summary>逐步指引</summary><ol>${x.steps.map((s) => "<li>" + esc(s) + "</li>").join("")}</ol></details>` : ""}
 ${(x.agencies || []).map((a) => (a.uri ? `<a href="${esc(a.uri)}" target="_blank" rel="noreferrer">${esc(a.name)}</a>` : esc(a.name))).join(" · ")}
 ${params.op === "amap" ? btn("applyTransfer", "填入路程时间", "", "link", x.minutes) : ""}</section>`,
          )
          .join("") +
        "<small>请自行留出候车、取行李及步行找出口的时间。跨城请分段查询。</small>";
    } catch (err) {
      if (token === seq) out.textContent = err.message;
    }
  });
}
