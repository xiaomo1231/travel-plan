import { tripClock } from "./field.js";
const lifetime = 7 * 86400000;
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
// A separate, local store. Never stringifies a photo into the expense outbox.
async function store(owner, fn) {
  if (!window.indexedDB)
    throw Error("这个浏览器不支持本机票夹，请直接手动记账");
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("escape-receipts", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("slips", { keyPath: "id" });
    };
    req.onerror = () => reject(Error("无法打开本机票夹，请检查网站存储权限"));
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("slips", "readwrite"),
        table = tx.objectStore("slips");
      let result, issue;
      const all = table.getAll();
      all.onsuccess = () => {
        try {
          const now = Date.now();
          const list = all.result.filter((x) => {
            if (x.until <= now) {
              table.delete(x.id);
              return false;
            }
            return x.owner === owner;
          });
          result = fn(table, list);
        } catch (e) {
          issue = e;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(issue || Error("存储失败，请检查设备空间，保留原图"));
    });
  } finally {
    db.close();
  }
}
async function compress(file) {
  if (!file?.size || file.size > 24000000) throw Error("请选择 24 MB 内的图片");
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas"),
    ctx = c.getContext("2d");
  try {
    const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.84);
    if (!data.startsWith("data:image/jpeg;base64,") || data.length > 4500000)
      throw Error("图片太大，请先裁剪到账单区域");
    return data;
  } finally {
    img.close?.();
  }
}
export function slipBook({
  get,
  act,
  btn,
  row,
  field,
  modal,
  dialog,
  esc,
  request,
  estimate,
  queue,
}) {
  const owner = (t) => t.code + "-" + t.me;
  const item = (t, id) =>
    store(owner(t), (_, list) => {
      const v = list.find((s) => s.id === id);
      if (!v) throw Error("这张票已删除或过期，请返回票夹");
      return v;
    });
  const remove = (t, id) =>
    store(owner(t), (table, list) => {
      if (list.some((x) => x.id === id)) table.delete(id);
    });
  const date = () =>
    dialog.querySelector("[name=spentOn]")?.value || tripClock(get().t).date;
  async function list(t) {
    const entries = await store(owner(t), (_, xs) =>
      xs.map(({ img, ...x }) => x).sort((a, b) => b.until - a.until),
    );
    const held = new Set(queue(t).map((v) => v.key));
    modal(
      "本机票夹",
      `<p>离线也能存图。只有你主动选择识别，图片才会发给队长设置的视觉模型。请先遮住账号、订单号等隐私。</p>
   ${row(btn("keepSlip", "存付款截图", "camera", "primary") + btn("bill", "手动记账", "plus", "link"))}
   ${entries.map((x) => `<button type="button" class="pocketSlip" data-a="seeSlip" data-id="${x.id}"><span>${esc(x.label || "付款截图")}<small>${esc(x.spentOn)} · ${new Date(x.until - lifetime).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 存入</small></span><b>${held.has(x.id) ? "待同步" : "核对"}</b></button>`).join("") || "<p>这里还没有待核对的票据。</p>"}
   <small>每趟每人最多 12 张。入账同步成功后自动移除，未入账的图片保留 7 天，到期后下次打开时清理。清除网站数据会丢失，请保留原图。共用设备请及时删除。</small>`,
    );
  }
  async function form(t, x, draft) {
    if (queue(t).some((v) => v.key === x.id))
      throw Error("已有这张票的本机账单，请先核对同步");
    await act("bill");
    const el = dialog.querySelector("form");
    el.elements.title.value = draft?.title || x.label;
    el.elements.amount.value = draft?.amount || "";
    el.elements.entry.value = x.id;
    el.elements.spentOn.value = x.spentOn;
    el.dataset.slip = x.id;
    el.querySelector("[role=alert]").textContent =
      (draft ? "识别的付款人 " + (draft.payer || "未知") + "。" : "") +
      "请核对日期、实际付款人、币种和分摊成员。";
    el.querySelector("#billEstimate").insertAdjacentHTML(
      "afterend",
      `<details><summary>对照本机截图</summary><img class="slipPreview" alt="待核对的付款截图" src="${x.img}"></details>`,
    );
    estimate();
  }
  async function run(a, id) {
    if (
      ![
        "slipBook",
        "keepSlip",
        "seeSlip",
        "dropSlip",
        "scanSlip",
        "fillSlip",
      ].includes(a)
    )
      return false;
    const { t, offline } = get();
    if (a === "slipBook") await list(t);
    else if (a === "keepSlip")
      modal(
        "暂存付款截图",
        `<p>只存在这个浏览器，不会自动上传或入账。请先遮挡敏感信息。</p><label>拍照或选截图<input name="file" required type="file" accept="image/*"></label>${field("label", "备注（选填）", "", "text", "maxlength=55")}${field("spentOn", "消费日期", date(), "date", "required")}`,
        "keepSlip",
        "保存到本机",
      );
    else if (a === "dropSlip") {
      if (confirm("从本机删除这张截图？已暂存的账单不会删除。")) {
        await remove(t, id);
        await list(t);
      }
    } else {
      const el = dialog.querySelector("form"),
        x = await item(t, id);
      if (!el?.isConnected || !dialog.open || get().t.me !== t.me) return true;
      const pending = queue(t).some((v) => v.key === id);
      if (a === "seeSlip") {
        modal(
          "核对付款截图",
          `<p>${esc(x.spentOn)}　${esc(x.label)}</p>
        <img class="slipPreview" alt="本机付款截图" src="${x.img}">
        ${pending ? "<p>这张票的账单已暂存，请在待同步中核对。</p>" : offline ? "<p>目前离线，可对照截图填写，或联网后识别。</p>" : t.ai ? "<small>选择识别会将截图发给已配置的视觉模型，结果须本人确认。</small>" : "<small>尚未配置模型，可以对照截图填写。</small>"}
        ${row((pending ? btn("pending", "核对待同步", "list-checks", "soft") : (offline || !t.ai ? "" : btn("scanSlip", "发送并识别", "scan-line", "primary", id)) + btn("fillSlip", "对照填写", "plus", "soft", id)) + btn("slipBook", "返回票夹", "", "link") + btn("dropSlip", "删除", "trash-2", "link", id))}`,
        );
      } else if (a === "scanSlip") {
        if (pending || offline) throw Error("请先联网核对待同步账单");
        const button = el.querySelector('[data-a="scanSlip"]');
        if (!button || button.disabled) return true;
        button.disabled = true;
        el.querySelector("[role=alert]").textContent =
          "正在识别，原图仍在本机…";
        try {
          const draft = await request("receipt", { img: x.img });
          if (el.isConnected && dialog.open && get().t.me === t.me)
            await form(t, x, draft);
        } finally {
          button.disabled = false;
        }
      } else await form(t, x);
    }
    return true;
  }
  async function save(p) {
    const { t } = get(),
      x = {
        id: uid(),
        owner: owner(t),
        until: Date.now() + lifetime,
        label: p.label.trim(),
        spentOn: p.spentOn,
        img: await compress(p.file),
      };
    await store(x.owner, (table, xs) => {
      if (xs.length >= 12) throw Error("票夹已满，请先清理已核对的截图");
      if (xs.some((v) => v.img === x.img)) throw Error("票夹里已有这张截图");
      table.add(x);
    });
    if (dialog.open && get().t.me === t.me) await list(t);
  }
  async function incoming(file) {
    const { t } = get();
    const url = URL.createObjectURL(file);
    modal(
      "收到一张图片",
      `<p>保存到「${esc(t.title)}」的本机票夹？请核对旅行，截图会保存在当前浏览器。</p>
    <img class="slipPreview" src="${url}" alt="本次分享的截图">
    ${field("label", "备注（选填）", "", "text", "maxlength=55")}
    ${field("spentOn", "消费日期", tripClock(t).date, "date", "required")}
    <small>关闭即放弃，不会自动交给模型。若含敏感信息请先遮挡再分享。</small>`,
      "keepSlip",
      "存入本机票夹",
    );
    const form = dialog.querySelector("form");
    form.sharedReceipt = file;
    const release = () => {
      URL.revokeObjectURL(url);
    };
    const image = form.querySelector("img");
    image.onload = image.onerror = release;
    dialog.addEventListener(
      "close",
      () => {
        release();
        delete form.sharedReceipt;
        image.removeAttribute("src");
      },
      { once: true },
    );
  }
  return { run, save, remove, incoming };
}
