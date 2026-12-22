// Deliberately project a small public subset, also used by the server.
// Photos, free-form memories, bookings and identities are never model inputs.
export function moments(t) {
  return t.items
    .filter((x) => x.done && !["住宿", "集合", "交通"].includes(x.category))
    .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time))
    .map((x) => ({ id: x.id, day: x.d + 1, title: x.title }));
}
export function recapInput(t, selected) {
  if (!Array.isArray(selected) || !selected.length || selected.length > 60)
    throw Error("请勾选 1 至 60 处已打卡的地点");
  const available = moments(t);
  const seen = new Set();
  return selected.map((s) => {
    const row = available.find((x) => x.id === s?.id);
    if (!row || seen.has(s.id) || row.title !== s.title || row.day !== s.day)
      throw Error("打卡地点有变动，请刷新后重新选择");
    seen.add(s.id);
    return { day: row.day, title: row.title };
  });
}
export function localRecap(t) {
  const list = t.items
    .filter((x) => x.done)
    .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
  if (!list.length) return "";
  const places = list.filter(
    (x) => !["住宿", "集合", "交通"].includes(x.category),
  );
  const first = places[0] || list[0],
    last = places.at(-1) || list.at(-1);
  const note =
    first === last
      ? "在" + first.title + "留下一枚足迹。"
      : "从" +
        first.title +
        "到" +
        last.title +
        "，我们一起走过了 " +
        list.length +
        " 站。";
  return (
    note +
    (t.photos?.length ? "相册里收下了 " + t.photos.length + " 张照片。" : "")
  );
}

// Standard store-only ZIP. JPEG is already compressed. Keep a small directory
// plus the photo blobs, reading only one photo into a byte buffer at a time.
const crcTable = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});
function crc(bytes) {
  let value = 0xffffffff;
  for (const b of bytes) value = (value >>> 8) ^ crcTable[(value ^ b) & 255];
  return ~value >>> 0;
}
function header(size, fields) {
  const a = new Uint8Array(size),
    v = new DataView(a.buffer);
  for (const [offset, num, width = 2] of fields)
    if (width === 4) v.setUint32(offset, num, true);
    else v.setUint16(offset, num, true);
  return a;
}
export async function albumZip(rows, load) {
  if (!rows.length || rows.length > 150)
    throw Error("请选择相册中的照片，最多 150 张");
  const entries = [],
    dir = [];
  let offset = 0,
    length = 0;
  for (const [i, x] of rows.entries()) {
    const part = x.d == null ? "其他" : "第" + (x.d + 1) + "天";
    const name = new TextEncoder().encode(
      part + "/" + String(i + 1).padStart(3, "0") + ".jpg",
    );
    const file = await load(x, i);
    if (!file?.size || file.type !== "image/jpeg")
      throw Error("照片读取失败，请重试");
    if (offset + file.size > 128 * 1024 * 1024)
      throw Error("相册超过 128 MB，请按天下载");
    const sum = crc(new Uint8Array(await file.arrayBuffer()));
    const meta = [
      [4, 20],
      [6, 2048],
      [12, 33],
      [14, sum, 4],
      [18, file.size, 4],
      [22, file.size, 4],
      [26, name.length],
    ];
    entries.push(header(30, [[0, 0x04034b50, 4], ...meta]), name, file);
    dir.push(
      header(46, [
        [0, 0x02014b50, 4],
        [4, 20],
        ...meta.map(([n, ...rest]) => [n + 2, ...rest]),
        [42, offset, 4],
      ]),
      name,
    );
    offset += 30 + name.length + file.size;
    length += 46 + name.length;
  }
  return new Blob(
    [
      ...entries,
      ...dir,
      header(22, [
        [0, 0x06054b50, 4],
        [8, rows.length],
        [10, rows.length],
        [12, length, 4],
        [16, offset, 4],
      ]),
    ],
    { type: "application/zip" },
  );
}

export function albumTools({
  get,
  esc,
  btn,
  area,
  modal,
  request,
  mutate,
  download,
}) {
  const stamp = (t) => t.recap?.id || "";
  const cover = (t) =>
    t.recap
      ? '<section class="recapCover"><small>出逃计划　/　旅途后记</small><p>' +
        esc(t.recap.text) +
        "</p></section>"
      : "";
  function edit(t, text) {
    modal(
      "小队后记",
      "<p>保存后全队可见，回放和手记也会收录。发布前请确认细节。</p>" +
        '<input type="hidden" name="edition" value="' +
        esc(stamp(t)) +
        '">' +
        area(
          "text",
          "想留在相册扉页的话",
          text,
          'required maxlength="1200" rows="7"',
        ) +
        (t.recap
          ? btn("clearRecap", "撤下后记", "trash-2", "link", stamp(t))
          : ""),
      "publishRecap",
      "发布到相册",
    );
  }
  let selection;
  const actions = {
    albumMenu(t) {
      modal("整理与下载", bar(t));
    },
    recap(t) {
      edit(t, t.recap?.text ?? localRecap(t));
    },
    writeRecap(t) {
      const items = moments(t);
      if (!items.length) throw Error("先为游玩、用餐或自由活动打卡");
      selection = { code: t.code, stamp: stamp(t), items };
      modal(
        "选几处想记住的地方",
        '<p>仅向已配置的模型发送勾选的地点名和第几天。请避开私人地点。照片、留言和账单留在小队。</p><div class="recapChoices">' +
          items
            .map(
              (x, i) =>
                '<label class="choice"><input type="checkbox" name="moment" value="' +
                i +
                '">第 ' +
                x.day +
                " 天　" +
                esc(x.title) +
                "</label>",
            )
            .join("") +
          "</div><small>最多 60 处。将调用一次模型，先预览，再决定是否发布。</small>",
        "draftRecap",
        "生成后记草稿",
      );
    },
    async clearRecap(t, d, id) {
      if (confirm("从全队相册和回放中撤下后记？已导出的文件不受影响。"))
        await mutate("publishRecap", { edition: id, clear: true });
    },
    albumFiles(t) {
      if (get().offline) throw Error("请联网后下载小队照片");
      const dates = [...new Set(t.photos.map((x) => x.d ?? -1))].sort(
        (a, b) => a - b,
      );
      modal(
        "打包小队照片",
        "<p>下载相册中已分享的压缩照片，按天放入 ZIP。相册较大时可分天下载。</p>" +
          btn(
            "zipPhotos",
            "全部 " + t.photos.length + " 张",
            "download",
            "primary",
            "all",
          ) +
          dates
            .map((d) =>
              btn(
                "zipPhotos",
                (d === -1 ? "其他照片" : "第 " + (d + 1) + " 天") +
                  " · " +
                  t.photos.filter((x) => (x.d ?? -1) === d).length +
                  " 张",
                "image",
                "wide",
                d,
              ),
            )
            .join(""),
      );
    },
    async zipPhotos(t, d, id) {
      const photos = t.photos
        .filter((x) => id === "all" || (x.d ?? -1) === Number(id))
        .reverse();
      modal(
        "准备照片",
        '<p class="zipStatus" role="status"></p><small>关闭此窗口会停止打包。</small>',
      );
      const status = document.querySelector("dialog .zipStatus");
      const active = () =>
        status.isConnected &&
        status.closest("dialog").open &&
        get().t?.code === t.code &&
        get().t.me === t.me;
      try {
        const file = await albumZip(photos, (x, i) => {
          if (!active()) throw Error("操作已取消");
          status.textContent = "正在读取 " + (i + 1) + " / " + photos.length;
          return request("image", { id: x.id }, true);
        });
        if (!active()) return;
        status.textContent =
          "已打包 " +
          photos.length +
          " 张 · " +
          (file.size / 1048576).toFixed(1) +
          " MB";
        const link = document.createElement("button");
        link.type = "button";
        link.className = "primary";
        link.textContent = "保存 ZIP";
        link.onclick = () =>
          download(
            file,
            "出逃计划-" +
              (id === "all"
                ? "全部照片"
                : id === "-1"
                  ? "其他照片"
                  : "第" + (+id + 1) + "天") +
              ".zip",
          );
        status.after(link);
      } catch (e) {
        if (active()) throw e;
      }
    },
  };
  async function draft(t, p) {
    const chosen = selection;
    if (chosen?.code !== t.code || chosen.stamp !== stamp(t))
      throw Error("相册有更新，请重新打开");
    const picks = p.moments.map((i) => chosen.items[Number(i)]);
    recapInput(t, picks);
    const node = document.querySelector("dialog .recapChoices");
    const result = await request("draftRecap", { picks });
    if (
      !node?.isConnected ||
      !node.closest("dialog").open ||
      get().t?.code !== chosen.code
    )
      return;
    edit(t, result.text);
  }
  function bar(t) {
    return (
      (t.captain
        ? "<h3>写给小队</h3>" +
          btn("recap", t.recap ? "编辑后记" : "写篇后记", "pen-line", "wide") +
          (t.ai && moments(t).length
            ? btn("writeRecap", "用打卡写初稿", "notebook-pen", "wide")
            : "")
        : "") +
      "<h3>留一份在本机</h3>" +
      btn("journal", "导出旅行手记", "book-open", "wide") +
      (t.photos.length
        ? btn("albumFiles", "下载小队照片", "archive", "wide")
        : "")
    );
  }
  return { cover, draft, actions };
}
