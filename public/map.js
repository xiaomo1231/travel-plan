import { scheduled, routeCity } from "./nights.js";
const points = {
  重庆北站北广场: [29.61484, 106.54744],
  重庆北站: [29.611, 106.546],
  解放碑步行街: [29.5602, 106.5731],
  较场口小吃街: [29.5567, 106.5708],
  洪崖洞: [29.5648, 106.574],
  千厮门大桥: [29.5687, 106.5752],
  李子坝观景台: [29.5561, 106.534],
  鹅岭二厂: [29.5528, 106.5336],
  鹅岭公园: [29.5518, 106.53],
  观音桥: [29.576, 106.53],
  磁器口古镇: [29.582, 106.447],
  沙坪坝三峡广场: [29.558, 106.457],
  重庆大学周边: [29.572, 106.462],
  白象街: [29.5594, 106.581],
  湖广会馆: [29.5605, 106.5836],
  黄桷坪涂鸦街: [29.499, 106.533],
  交通茶馆: [29.497, 106.535],
  八一好吃街: [29.5585, 106.572],
  十八梯: [29.555, 106.568],
  山城巷: [29.5546, 106.563],
  观音桥好吃街: [29.577, 106.53],
  九街: [29.588, 106.542],
};
export const coords = (x, t) =>
  x.loc ||
  (routeCity(t, x.d)?.includes("重庆") && Object.hasOwn(points, x.title)
    ? points[x.title]
    : null);
let map,
  observer,
  atlas,
  markers = [],
  layers,
  fit;
export function closeMap() {
  observer?.disconnect();
  map?.remove();
  map = null;
  markers = [];
  fit = null;
}
const labels = [
  ["渝中区", 29.553, 106.552],
  ["江北区", 29.591, 106.561],
  ["南岸区", 29.535, 106.586],
  ["渝北区", 29.644, 106.562],
  ["沙坪坝区", 29.556, 106.458],
  ["九龙坡区", 29.514, 106.508],
  ["嘉 陵 江", 29.562, 106.547],
  ["长 江", 29.549, 106.574],
  ["观音桥", 29.577, 106.53],
  ["红旗河沟", 29.589, 106.52],
  ["龙头寺", 29.604, 106.554],
  ["南滨路", 29.554, 106.589],
  ["寸滩", 29.614, 106.6],
  ["朝天门", 29.567, 106.584],
  ["江北嘴", 29.575, 106.578],
  ["大坪", 29.541, 106.518],
  ["弹子石", 29.579, 106.598],
  ["五里店", 29.587, 106.575],
  ["黄花园", 29.561, 106.56],
  ["南山", 29.546, 106.62],
  ["红土地", 29.589, 106.549],
  ["石桥铺", 29.536, 106.486],
];
function offlineLayer(data) {
  const Grid = L.GridLayer.extend({
    createTile({ x, y, z }) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 512;
      const ctx = tile.getContext("2d"),
        scale = 2 ** (z - 13);
      ctx.scale(2, 2);
      ctx.fillStyle = "#f1eee6";
      ctx.fillRect(0, 0, 256, 256);
      for (let a = Math.floor(x / scale); a < (x + 1) / scale; a++)
        for (let b = Math.floor(y / scale); b < (y + 1) / scale; b++) {
          const paths = data[a + "-" + b];
          if (!paths) continue;
          ctx.save();
          ctx.translate((a * scale - x) * 256, (b * scale - y) * 256);
          ctx.beginPath();
          ctx.rect(0, 0, 256 * scale, 256 * scale);
          ctx.clip();
          const colors = [
            "#e9e6dc",
            "#c0d9b5",
            "#9ecfe2",
            "#9ecfe2",
            "#fffefa",
            "#fffefa",
            "#fffefa",
          ];
          for (const [j, lines] of paths.entries()) {
            ctx.beginPath();
            for (const g of lines) {
              for (let i = 0; i < g.length; i += 2)
                ctx[i ? "lineTo" : "moveTo"](
                  (g[i] * scale) / 16,
                  (g[i + 1] * scale) / 16,
                );
            }
            if (j < 3) {
              ctx.fillStyle = colors[j];
              ctx.fill("evenodd");
            } else {
              ctx.strokeStyle = colors[j];
              ctx.lineWidth =
                [0, 0, 0, 2, 0.85, 2.2, 3.5][j] * Math.sqrt(scale);
              ctx.stroke();
              if (j === 6) {
                ctx.strokeStyle = "#f5d695";
                ctx.lineWidth *= 0.55;
                ctx.stroke();
              }
            }
          }
          ctx.restore();
        }
      return tile;
    },
  });
  return new Grid({
    attribution:
      '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
}
export function focusStop(id) {
  const marker = markers.find((m) => m.id === id);
  if (!map || !marker) return false;
  map.setView(marker.getLatLng(), Math.max(map.getZoom(), 15), {
    animate: false,
  });
  marker.openTooltip();
  return true;
}
export function overview() {
  fit?.();
}
export async function draw(
  container,
  t,
  list,
  onPick,
  onPlace,
  online = false,
  legs = [],
  currentDay = list[0]?.d ?? 0,
) {
  closeMap();
  const locations = list
    .map((x, i) => ({ x, i, pos: coords(x, t) }))
    .filter((m) => m.pos);
  for (const row of scheduled(t, currentDay)) {
    const home = row.base;
    if (home)
      locations.push({
        x: {
          id: "stayBase:" + row.id,
          title: "计划住处 · " + home.name + (home.nearby ? "附近" : ""),
        },
        i: -1,
        pos: home.loc,
      });
  }
  const local =
    !online &&
    t.city.includes("重庆") &&
    locations.every(
      ({ pos: [a, b] }) => a > 29.46 && a < 29.68 && b > 106.41 && b < 106.66,
    );
  map = L.map(container, {
    zoomControl: false,
    minZoom: local ? 11 : 2,
    maxZoom: local ? 17 : 19,
    zoomSnap: 0.25,
    attributionControl: true,
  });
  const current = map;
  map.attributionControl.setPrefix(false);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  if (local) {
    map.setMaxBounds([
      [29.449, 106.384],
      [29.69, 106.706],
    ]);
    atlas ??= fetch("/cq.json").then((r) => r.json());
    atlas
      .then((data) => {
        if (current === map) offlineLayer(data).addTo(map);
      })
      .catch(() => {
        atlas = null;
      });
    for (const [title, y, x] of labels)
      L.marker([y, x], {
        interactive: false,
        keyboard: false,
        zIndexOffset: -10000,
        icon: L.divIcon({
          className:
            "local-label " +
            (title.includes("江") && !title.includes("区") ? "river" : ""),
          html: title,
          iconSize: [80, 22],
        }),
      }).addTo(map);
  } else if (navigator.onLine) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
  }
  fit = () =>
    locations.length
      ? map.fitBounds(
          locations.map((m) => m.pos),
          {
            paddingTopLeft: [60, 96],
            paddingBottomRight: [
              60,
              Math.min(
                map.getSize().y * 0.42,
                matchMedia("(max-width:850px)").matches ? 245 : 182,
              ),
            ],
            maxZoom: 15,
            animate: false,
          },
        )
      : map.setView(local ? [29.57, 106.56] : [32, 90], local ? 13 : 3);
  fit();
  const path = list.map((x) => coords(x, t));
  for (let i = 1; i < path.length; i++)
    if (path[i] && path[i - 1]) {
      const real = legs[i - 1]?.choice?.path;
      const pair = real?.length > 1 ? real : path.slice(i - 1, i + 1);
      L.polyline(pair, { color: "white", weight: 6, interactive: false }).addTo(
        map,
      );
      L.polyline(pair, {
        color: "#cf492f",
        weight: 3,
        dashArray: real?.length > 1 ? undefined : "6 6",
        interactive: false,
      }).addTo(map);
    }
  markers = locations.map(({ x, i, pos }) => {
    let marker = L.marker(pos, {
      title: x.title,
      icon: L.divIcon({
        className:
          i === -1 ? "pin stayPin" : "pin" + (x.done ? " visited" : ""),
        iconSize: [30, 30],
        html: i === -1 ? "住" : String(i + 1),
      }),
    }).addTo(map);
    marker.id = x.id;
    const text = document.createElement("span");
    text.textContent = x.title;
    marker.bindTooltip(text, { direction: "top", offset: [0, -17] });
    marker.on("click", () => onPick(x.id));
    return marker;
  });
  function separatePins() {
    const placed = [];
    for (const marker of markers) {
      const el = marker.getElement();
      if (!el) continue;
      const p = map.latLngToContainerPoint(marker.getLatLng());
      let dx = 0;
      for (
        let i = 1;
        i < 20 &&
        placed.some((a) => Math.hypot(p.x + dx - a.x, p.y - a.y) < 31);
        i++
      ) {
        dx = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 30;
      }
      placed.push({ x: p.x + dx, y: p.y });
      el.style.marginLeft = dx - 15 + "px";
    }
  }
  map.on("zoomend moveend", separatePins);
  separatePins();
  map.on("click", (e) => onPlace([e.latlng.lat, e.latlng.lng]));
  observer = new ResizeObserver(() => {
    if (current === map) {
      map.invalidateSize();
      fit();
    }
  });
  observer.observe(container);
}
