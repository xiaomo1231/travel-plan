import {
  reviewTrip,
  reportText,
  tracks,
  recurring,
  mergeNotes,
  inspirations,
} from "./retrospect.js";
import { clipFormat, pickFrames, montage } from "./postcard.js";
import { describe, rhythmFields, rhythm } from "./rhythm.js";

export function souvenirs({
  get,
  modal,
  btn,
  esc,
  area,
  field,
  select,
  grid,
  dialog,
  request,
  money,
  toast,
}) {
  const body = () => dialog.querySelector("form");
  const section = (title, inside) =>
    '<section class="keepsake"><h3>' +
    esc(title) +
    "</h3>" +
    inside +
    "</section>";
  const title = (a, b) =>
    '<div class="line"><span>' + esc(a) + "</span><b>" + esc(b) + "</b></div>";
  const small = (s) => '<p class="finePrint">' + esc(s) + "</p>";
  const check = (name, i, label, note = "", picked = false) =>
    '<label class="choice"><input type="checkbox" name="' +
    name +
    '" value="' +
    i +
    '" ' +
    (picked ? "checked" : "") +
    "><span>" +
    esc(label) +
    (note ? "<small>" + esc(note) + "</small>" : "") +
    "</span></label>";
  function download(file, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  function active(form, t) {
    return (
      form?.isConnected &&
      dialog.open &&
      get().t?.me === t.me &&
      get().t?.code === t.code
    );
  }
  function map(t, r) {
    const pts = tracks(t, r.stops);
    if (!pts.length) return "";
    const svg =
      pts
        .map((p, i) =>
          p.link
            ? '<path d="M' +
              pts[i - 1].x +
              " " +
              pts[i - 1].y +
              "L" +
              p.x +
              " " +
              p.y +
              '" stroke="#246052" stroke-width="2" stroke-dasharray="4 3"/>'
            : "",
        )
        .join("") +
      pts
        .map(
          (p) =>
            '<circle cx="' +
            p.x +
            '" cy="' +
            p.y +
            '" r="5" fill="#ba3c24" stroke="#fffefa" stroke-width="2"><title>' +
            esc(p.n + " · " + r.stops[p.n - 1].title) +
            "</title></circle>",
        )
        .join("");
    return (
      '<svg class="inkRoute" viewBox="0 0 320 134" role="img" aria-label="同一天连续打卡地点的相对位置">' +
      svg +
      [pts[0], pts.at(-1)]
        .map((p, i) => {
          const x = p.x < 160 ? p.x + 10 : p.x - 10;
          const label =
            (i ? "终 · " : "起 · ") +
            Array.from(r.stops[p.n - 1].title)
              .slice(0, 8)
              .join("");
          return (
            '<text x="' +
            x +
            '" y="' +
            (p.y + 4) +
            '" font-size="12" font-weight="600" text-anchor="' +
            (p.x < 160 ? "start" : "end") +
            '" fill="#194a42">' +
            esc(label) +
            "</text>"
          );
        })
        .filter(
          (_, i) =>
            !i ||
            Math.abs(pts[0].y - pts.at(-1).y) > 16 ||
            Math.abs(pts[0].x - pts.at(-1).x) > 254,
        )
        .join("") +
      "</svg>" +
      small("足迹示意 · " + pts.length + " 站有坐标，未记录实际定位。")
    );
  }
  function report(t) {
    const r = reviewTrip(t),
      mine = r.rows[t.me];
    modal(
      "旅行小结",
      '<div class="afterTrip"><header><small>' +
        esc(t.start + " — " + t.end) +
        "</small><h3>" +
        esc(t.title) +
        "</h3><p>小队打卡 " +
        r.stops.length +
        " 站 · " +
        t.photos.length +
        " 张照片 · " +
        r.personal.length +
        " 条我的手记</p></header>" +
        map(t, r) +
        section(
          "沿途足迹",
          r.groups
            .map(
              (g) =>
                '<div class="journalDay">' +
                title(g.date, g.cost ? money(g.cost) : "") +
                "<p>" +
                esc(g.stops.map((x) => x.title).join(" → ") || "尚无打卡") +
                "</p><small>" +
                g.photos.length +
                " 张照片 · " +
                g.notes.length +
                " 条手记</small></div>",
            )
            .join("") || small("打卡、记账或上传照片后，按天整理到这里。"),
        ) +
        (r.stops.length && !get().offline
          ? btn("tripFavorites", "还想再去的景点和餐厅", "heart", "wide")
          : "") +
        (r.picks.length
          ? section(
              "大家想去，也打了卡",
              r.picks
                .slice(0, 8)
                .map((x) =>
                  title(
                    (x.meal ? "用餐 · " : "") + x.title,
                    x.count + " 人想去",
                  ),
                )
                .join("") + small("仅按「想去」统计，去过之后的推荐另计。"),
            )
          : "") +
        section(
          "这趟花了多少",
          title("小队实际入账", money(r.total)) +
            r.types.map(([k, v]) => title(k, money(v))).join("") +
            (r.budget
              ? title(
                  r.total <= r.budget ? "预算剩余" : "超出预算",
                  money(Math.abs(r.budget - r.total)),
                )
              : "") +
            title("我垫付了", money(mine.paid)) +
            title("我分摊了", money(mine.owed)) +
            title(
              mine.net > 0
                ? "我还应收"
                : mine.net < 0
                  ? "我还应付"
                  : "已收付平衡",
              money(Math.abs(mine.net)),
            ) +
            small("含已确认的转账，不含未同步的离线记录。") +
            btn("ledgerReview", "核对小队账目", "receipt", "link"),
        ) +
        (r.personal.length
          ? section(
              "我写下的片刻",
              r.personal.map((x) => "<p>" + esc(x.text) + "</p>").join(""),
            )
          : "") +
        btn("downloadReview", "下载个人小结", "download", "wide") +
        (t.photos.length
          ? btn("clipMenu", "制作相册短片", "film", "wide")
          : "") +
        btn("notebookMenu", "给下次旅行留个偏好", "notebook-pen", "wide") +
        "</div>",
    );
  }
  function summary(t) {
    if (!t.photos.length && !t.items.some((s) => s.done) && !t.memories?.length)
      return btn("tripReview", "旅行小结", "footprints", "link");
    const n = t.items.filter((s) => s.done).length;
    return (
      '<div class="tripRibbon"><div><small>' +
      esc(t.start + "  /  " + t.end) +
      "</small><h3>这一路的足迹</h3><p>" +
      n +
      " 站打卡 · " +
      t.photos.length +
      " 张照片</p></div><div>" +
      btn("tripReview", "看小结", "footprints", "soft") +
      (t.photos.length ? btn("clipMenu", "做短片", "film", "link") : "") +
      "</div></div>"
    );
  }
  async function review(t, state) {
    if (get().offline) throw Error("请联网核对最新账目");
    const prev = dialog.open ? body() : null,
      signed = await request("reviewLedger", state || {});
    if (
      (prev && !active(prev, t)) ||
      get().t?.me !== t.me ||
      get().t?.code !== t.code
    )
      return;
    if (signed.rev !== t.rev)
      throw Error("小队有新记录，请关闭窗口刷新后再核对");
    const r = reviewTrip(t);
    const ok = signed.confirmed.some((c) => c.member === t.me);
    const held = t.advances?.some((x) => !x.closed);
    const pending =
      held || t.payments?.some((x) => x.status === "待收款人确认");
    modal(
      "账目核对",
      '<div class="afterTrip">' +
        section(
          signed.confirmed.length + " / " + t.members.length + " 人已核对",
          title("全队 " + t.bills.length + " 笔", money(r.total)) +
            t.members
              .map((m) => {
                const x = r.rows[m.id];
                return (
                  '<div class="journalDay">' +
                  title(
                    m.name,
                    signed.confirmed.some((c) => c.member === m.id)
                      ? "已确认"
                      : "待核对",
                  ) +
                  small(
                    "垫付 " +
                      money(x.paid) +
                      " · 分摊 " +
                      money(x.owed) +
                      " · " +
                      (x.net > 0 ? "应收 " : x.net < 0 ? "应付 " : "已结清 ") +
                      money(Math.abs(x.net)),
                  ) +
                  "</div>"
                );
              })
              .join(""),
        ) +
        small(
          "只确认当前账目，收款仍需另行登记。账单、转账或名单有变化时重新核对。",
        ) +
        (pending || !t.bills.length
          ? small(
              pending
                ? held
                  ? "还有押金或预付款未处理。"
                  : "还有转账待收款人确认。"
                : "请先在账本添加消费。",
            )
          : btn(
              "ledgerSign",
              ok ? "撤回我的确认" : "我已核对账目",
              "check",
              "primary",
            )) +
        btn("ledgerReview", "刷新进度", "refresh-cw", "link") +
        "</div>",
    );
    body().signState = { edition: signed.edition, confirmed: !ok };
  }
  async function favorites(t, change = {}) {
    const prev = body(),
      v = await request("highlights", change);
    if (!active(prev, t)) return;
    const group = (meal) => {
      const rows = v.rows.filter((x) => x.meal === meal);
      return rows.length
        ? section(
            meal ? "还想去吃" : "还想去玩",
            rows
              .map((x) =>
                check(
                  "returnTo",
                  x.key,
                  x.title,
                  "第 " +
                    (x.d + 1) +
                    " 天 · " +
                    (x.count ? x.count + " 人推荐" : "暂无推荐"),
                  x.mine,
                ),
              )
              .join(""),
          )
        : "";
    };
    modal(
      "小队推荐",
      '<div class="afterTrip">' +
        small(
          "给已打卡的地方投一票。队友只看到总数，小队人数少时可能猜到是谁。取消勾选并保存即可撤回。",
        ) +
        group(false) +
        group(true) +
        (v.rows.length ? "" : small("打卡景点或用餐站后就可以投票。")) +
        btn("notebookMenu", "挑选要留给下次的偏好", "notebook-pen", "link") +
        "</div>",
      v.rows.length ? "saveHighlights" : "",
      "保存推荐",
    );
    body().highlights = v.version;
  }
  async function notebook(t) {
    if (get().offline) throw Error("跨设备记忆需要联网，仍可使用本机偏好");
    const prev = dialog.open ? body() : null,
      book = await request("notebook");
    if (
      (prev && !active(prev, t)) ||
      get().t?.me !== t.me ||
      get().t?.code !== t.code
    )
      return;
    const highlights = await request("highlights");
    if (prev && !active(prev, t)) return;
    const chosen = highlights.rows
      .filter((x) => x.mine)
      .map((x) => ({ title: x.title, why: "我在旅行小结里推荐过" }));
    const hints = [
        ...chosen,
        ...inspirations({
          ...t,
          hearts: [
            ...(t.hearts || []),
            ...chosen.map((x) => ({ ...x, mine: true })),
          ],
        }).filter((x) => !chosen.some((y) => x.title === y.title)),
      ],
      pace = book.rhythm || t.profile?.rhythm || {};
    modal(
      "我的旅行记忆",
      '<div class="afterTrip">' +
        small(
          "只在本次旅行的个人身份下保存，同一身份的已配对设备可读。服务器管理员有数据库访问权。下次出行需自行选择并提交，不自动发给队友或 AI。",
        ) +
        (book.at
          ? small("上次保存于 " + new Date(book.at).toLocaleString())
          : small("可以从本次出行需求里挑选要保留的内容。")) +
        area(
          "wish",
          "下次还想要什么",
          book.wish || "",
          'maxlength="2500" rows="4" placeholder="例如 喜欢老街摄影，午饭后出发"',
        ) +
        (t.profile?.wish
          ? btn("copyWishes", "带入本次填写的兴趣与饮食需求", "plus", "link")
          : "") +
        (hints.length
          ? section(
              "从我的收藏和手记里选",
              hints.map((x, i) => check("hint", i, x.title, x.why)).join("") +
                small("只添加勾选的项目。重复内容自动合并。"),
            )
          : "") +
        "<details " +
        (describe(pace) ? "open" : "") +
        "><summary>作息和通勤偏好</summary>" +
        rhythmFields({ grid, field, select, area, btn }, pace) +
        "</details>" +
        (book.at
          ? btn("eraseBook", "删除这份旅行记忆", "trash-2", "link")
          : "") +
        "</div>",
      "saveBook",
      "确认保存",
    );
    body().memoryState = { version: book.version, hints };
  }
  async function browseNotes(t) {
    const form = body(),
      slot = form.querySelector(".priorBooks");
    const sources = get().trips.filter(
      (s, i, rows) =>
        rows.findIndex((v) => v.me === s.me && s.code === v.code) === i &&
        s.me &&
        s.token,
    );
    slot.textContent = "正在读取已连接身份的旅行记忆…";
    const books = [];
    for (const s of sources) {
      if (!active(form, t)) return;
      try {
        const b = await request("notebook", { code: s.code, token: s.token });
        books.push({ ...b, label: s.title || "未命名旅行" });
      } catch {
        books.push({ failed: true });
      }
    }
    if (!active(form, t)) return;
    const frequent = recurring(books),
      failed = books.filter((x) => x.failed).length;
    slot.innerHTML =
      (frequent.length
        ? section(
            "多次选择过的偏好",
            frequent
              .slice(0, 10)
              .map(([x, n], i) =>
                btn("useTheme", x + " · " + n + " 次", "", "link", i),
              )
              .join(""),
          )
        : "") +
      books
        .map((b, i) =>
          b.at
            ? section(
                b.label,
                "<p>" +
                  esc(b.wish) +
                  "</p>" +
                  small(describe(b.rhythm)) +
                  btn("useBook", "填入这份偏好", "arrow-down", "soft", i),
              )
            : "",
        )
        .join("") +
      (!books.some((x) => x.at)
        ? small(
            "暂无旅行记忆。先从「回忆 → 旅行小结」保存一份，换设备后需先连接原旅行身份。",
          )
        : "") +
      (failed ? small(failed + " 份读取失败，请核对网络和设备授权。") : "");
    form.books = books;
    form.frequent = frequent;
    lucide.createIcons();
  }
  function chooseClip(t) {
    const groups = reviewTrip(t).groups;
    const picks = pickFrames(groups);
    const frames = groups.flatMap((g) =>
      [...g.photos].reverse().map((photo) => {
        const matches = g.stops.filter((s) => photo.title?.includes(s.title));
        return {
          photo,
          date: g.date,
          stop:
            photo.stopTitle || (matches.length === 1 ? matches[0].title : ""),
        };
      }),
    );
    modal(
      "制作相册短片",
      '<div class="afterTrip">' +
        small(
          "按天选取照片，默认轮流选各天的前几张。每张约 2 秒，最多 24 张。只在这台设备上制作无声影片，不上传。请确认照片和文字可以使用。",
        ) +
        frames
          .map((f, i) =>
            check(
              "frame",
              i,
              f.photo.title || f.stop || "照片 " + (i + 1),
              f.date +
                " · " +
                (t.members.find((m) => m.id === f.photo.by)?.name || "队友"),
              picks.has(f.photo.id),
            ),
          )
          .join("") +
        (!clipFormat()
          ? small("当前环境不支持录制，可使用相册里的下载功能。")
          : "") +
        "</div>",
      clipFormat() ? "makeClip" : "",
      "生成短片",
    );
    body().frames = frames;
  }
  async function run(a, id) {
    const { t } = get();
    if (a === "tripFavorites") await favorites(t);
    else if (a === "tripReview") report(t);
    else if (a === "ledgerReview") await review(t);
    else if (a === "ledgerSign") await review(t, body().signState);
    else if (a === "notebookMenu") await notebook(t);
    else if (a === "priorBooks") await browseNotes(t);
    else if (a === "copyWishes")
      body().elements.wish.value = mergeNotes(body().elements.wish.value, [
        t.profile.wish,
      ]);
    else if (a === "useBook" || a === "useTheme") {
      const form = body(),
        wish = form.elements.wish;
      const b =
        a === "useBook" ? form.books[+id] : { wish: form.frequent[+id][0] };
      const merged = mergeNotes(wish.value, [b.wish]);
      if (
        b.rhythm &&
        Object.keys(b.rhythm).length &&
        confirm("同时填入保存的作息和通勤偏好？同名选项会覆盖当前填写的值。")
      ) {
        for (const [k, v] of Object.entries(b.rhythm))
          if (form.elements[k]) form.elements[k].value = v;
        form.elements.daily.closest("details").open = true;
      }
      wish.value = merged;
      wish.focus();
      form.querySelector("[role=alert]").textContent =
        "已填入，请确认内容和使用范围后再保存。";
    } else if (a === "eraseBook") {
      if (
        confirm(
          "从服务器删除这份旅行记忆？已填写的出行需求、其他旅行、本机偏好和备份不受影响。",
        )
      ) {
        const f = body();
        await request("eraseNotebook", { version: f.memoryState.version });
        if (active(f, t)) {
          dialog.close();
          toast("已删除这份旅行记忆");
        }
      }
    } else if (a === "downloadReview") {
      download(
        new Blob([reportText(t, reviewTrip(t), money)], {
          type: "text/plain;charset=utf-8",
        }),
        "我的旅行小结.txt",
      );
    } else if (a === "clipMenu") chooseClip(t);
    else if (a === "saveClip")
      download(
        body().clip,
        "出逃计划." + (body().clip.type === "video/mp4" ? "mp4" : "webm"),
      );
    else return false;
    return true;
  }
  async function submit(a, p, fd) {
    const { t } = get();
    const f = body();
    if (a === "saveHighlights") {
      await favorites(t, {
        version: f.highlights,
        picks: fd.getAll("returnTo"),
      });
      toast("推荐已更新");
    } else if (a === "saveBook") {
      const { version, hints } = f.memoryState;
      const wish = mergeNotes(
        p.wish,
        fd.getAll("hint").map((i) => hints[i].title),
      );
      await request("saveNotebook", { version, wish, rhythm: rhythm(p) });
      if (active(f, t)) {
        dialog.close();
        toast("已保存，下次在出行需求中选取");
      }
    } else if (a === "makeClip") {
      const frames = fd.getAll("frame").map((i) => f.frames[i]);
      if (!frames.length || frames.length > 24)
        throw Error("请选择 1 到 24 张照片");
      modal(
        "制作相册短片",
        '<canvas class="tripClip" width="720" height="960"></canvas><p role="status"></p>' +
          small("关闭窗口可取消制作"),
      );
      const form = body(),
        canvas = form.querySelector("canvas"),
        status = form.querySelector("[role=status]");
      const ctrl = new AbortController();
      dialog.addEventListener("close", () => ctrl.abort(), { once: true });
      try {
        const file = await montage(
          canvas,
          t,
          frames,
          (id) => request("image", { id }, true),
          status,
          ctrl.signal,
        );
        if (!active(form, t)) return true;
        form.clip = file;
        const player = document.createElement("video");
        player.className = "tripClip";
        player.controls = true;
        player.playsInline = true;
        const source = URL.createObjectURL(file);
        player.src = source;
        canvas.replaceWith(player);
        dialog.addEventListener(
          "close",
          () => {
            URL.revokeObjectURL(source);
            delete form.clip;
            player.removeAttribute("src");
            player.load();
          },
          { once: true },
        );
        status.textContent =
          "制作完成 · " + (file.size / 1048576).toFixed(1) + " MB";
        status.insertAdjacentHTML(
          "afterend",
          btn("saveClip", "下载短片", "download", "primary"),
        );
        lucide.createIcons();
      } catch (e) {
        if (active(form, t))
          status.textContent = e.message || "生成未完成，请重新选择照片";
      }
    } else return false;
    return true;
  }
  return { summary, run, submit };
}
