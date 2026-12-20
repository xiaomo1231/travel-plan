// Runs in the page. Read public text, native captions and playable pixels only.
export async function readDocument(kind) {
  const text = (s) =>
    Array.from(document.querySelectorAll(s))
      .filter((n) => n.getClientRects().length)
      .map((n) => n.innerText?.trim())
      .filter(Boolean);
  const body = (document.body?.innerText || "").slice(0, 90000);
  const title = (
    text("h1,#detail-title,.video-title")[0] ||
    document.title ||
    ""
  )
    .split(/_哔哩哔哩| - 抖音| - 小红书/)[0]
    .slice(0, 140);
  if (
    /验证码中间页|whaleguard|blockId:|请完成安全验证|访问过于频繁|请拖动滑块|安全校验|异常访问|您当前的网络存在异常|请按住滑块|验证码登录|扫码登录后|登录后查看全文|验证后继续|人机验证|登录后继续访问/i.test(
      body.slice(0, 4000) + title,
    )
  )
    return { reason: "平台要求登录或安全验证，读取已暂停" };
  if (
    /服务器出现问题|作品已删除|内容不存在|视频已下架|笔记暂时无法浏览|该内容暂时无法查看|直播已结束|当前直播已结束|稿件失效/.test(
      body.slice(0, 1800),
    )
  )
    return { reason: "平台暂时无法展示作品，或直播已结束" };
  if (kind !== "guide") {
    const cards =
      kind === "deal"
        ? text(
            '[class*="product" i], [class*="goods" i], [class*="coupon" i],[data-e2e*="product"]',
          )
        : null;
    return {
      title,
      body: cards
        ? [...new Set(cards.filter((s) => s.length <= 1200))].join("\n")
        : body,
    };
  }
  const video = [...document.querySelectorAll("video")]
    .filter((x) => x.getBoundingClientRect().width > 100)
    .sort((a, b) => b.clientWidth - a.clientWidth)[0];
  const meta = document.querySelector(
    'meta[name="description" i],meta[property="og:description"]',
  )?.content;
  const descriptions = [
    ...new Set(
      [
        ...text(
          '#v_desc,.video-desc-container,.desc-info-text,#detail-desc,.note-content .desc,[data-e2e="video-desc"],[data-e2e="detail-video-desc"]',
        ),
        meta,
      ].filter(
        (x) =>
          x &&
          x.length > 7 &&
          !/小红书是|记录美好生活，|全球领先|海量正版/.test(x),
      ),
    ),
  ];
  const chapters = text(
    '[class*="chapter-list"],[class*="chapter-item"],[class*="transcript-item"],[class*="subtitle-item"]',
  );
  const captions = [];
  if (video)
    for (const track of video.textTracks) {
      if (!track.cues || !["captions", "subtitles"].includes(track.kind))
        continue;
      for (const cue of track.cues)
        if (cue.text && captions.length < 800)
          captions.push(Math.floor(cue.startTime) + "s " + cue.text);
    }
  const frames = [];
  if (
    video?.readyState >= 2 &&
    isFinite(video.duration) &&
    video.duration > 0 &&
    video.videoWidth
  ) {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = video.videoWidth * scale;
    canvas.height = video.videoHeight * scale;
    const draw = () => {
      canvas
        .getContext("2d")
        .drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push({
        second: Math.round(video.currentTime),
        url: canvas.toDataURL("image/jpeg", 0.68),
      });
    };
    const original = video.currentTime,
      playing = !video.paused;
    try {
      draw();
      if (video.seekable.length && video.duration > 6) {
        video.pause();
        for (let i = 1; i <= 5; i++) {
          const pos = (video.duration * i) / 6;
          if (pos > video.seekable.end(video.seekable.length - 1)) break;
          const moved = new Promise((resolve) => {
            video.addEventListener("seeked", () => resolve(true), {
              once: true,
            });
            setTimeout(() => resolve(false), 1800);
          });
          video.currentTime = pos;
          if (!(await moved)) break;
          if (Math.abs(video.currentTime - pos) < 2 && video.readyState >= 2)
            draw();
        }
      }
    } catch {
    } finally {
      if (video.paused && frames.length) {
        try {
          video.currentTime = original;
          if (playing) video.play().catch(() => {});
        } catch {}
      }
    }
  }
  return {
    title,
    description: descriptions.join("\n").slice(0, 9000),
    chapters: [...new Set(chapters)].join("\n").slice(0, 6000),
    captions: captions.join("\n").slice(0, 22000),
    frames,
  };
}
export function guideFrom(data) {
  const parts = [
    ["正文与简介", data.description],
    ["章节", data.chapters],
    ["字幕", data.captions],
  ].filter(([, v]) => v?.trim());
  if (data.frames?.length) parts.push(["画面", data.frames.length + " 帧"]);
  return {
    scope: parts.map(([k]) => k).join("、"),
    text: parts.length
      ? [data.title, ...parts.map(([k, v]) => k + "\n" + v)].join("\n")
      : "",
  };
}
export function offersFrom(body, kind) {
  const lines = body
    .split(/\n+/)
    .map((x) => x.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const results = [];
  const seen = new Set();
  for (let i = 0; i < lines.length && results.length < 24; i++) {
    const line =
      lines[i] + (/(?:[¥￥]|CNY)$/.test(lines[i]) ? lines[i + 1] || "" : "");
    const snippet = lines
      .slice(Math.max(0, i - 5), i + 3)
      .join(" · ")
      .slice(-380);
    if (
      !/(酒店|客房|间房|晚|房型|大床|双床|机票|航班|舱|直飞|中转|折扣|团购|优惠|套餐|代金券|门票|抢购|预订|房费|含早|不含早|含税|入住|券后|元券|购买)/.test(
        snippet,
      )
    )
      continue;
    if (
      /身份证|手机号|乘机人|入住人|联系方式|订单编号|联系地址|旅客姓名|1[3-9]\d{9}/.test(
        snippet,
      )
    )
      continue;
    for (const m of line.matchAll(
      /(?:[¥￥]|CNY)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*元/g,
    )) {
      const price = Number((m[1] || m[2]).replaceAll(",", ""));
      if (
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 1000000 ||
        seen.has(price + snippet)
      )
        continue;
      seen.add(price + snippet);
      const label =
        kind === "deal"
          ? "直播优惠线索"
          : /券|抵扣|立减|满减|返现|补贴|原价|划线/.test(line)
            ? "优惠或原价"
            : /起|每晚|每人|单晚|人均|均价/.test(line)
              ? "起价或单价"
              : "页面金额";
      results.push({ price, label, snippet });
    }
  }
  return results.slice(0, 24);
}
export async function readClip({ start, seconds }) {
  const video = [...document.querySelectorAll("video")]
    .filter((v) => v.getBoundingClientRect().width > 100)
    .sort((a, b) => b.clientWidth - a.clientWidth)[0];
  if (
    !video?.captureStream ||
    video.mediaKeys ||
    !Number.isFinite(video.duration) ||
    !video.seekable.length ||
    start >= video.duration
  )
    return null;
  let stream, recorder;
  const playing = !video.paused,
    pos = video.currentTime;
  try {
    video.pause();
    if (video.seeking || Math.abs(video.currentTime - start) > 0.2) {
      const seek = new Promise((resolve) => {
        const startTime = performance.now();
        const check = () => {
          if (
            !video.seeking &&
            video.readyState >= 2 &&
            Math.abs(video.currentTime - start) < 1
          )
            return resolve(true);
          if (performance.now() - startTime > 6500) return resolve(false);
          setTimeout(check, 100);
        };
        video.currentTime = start;
        check();
      });
      if (!(await seek)) return null;
    }
    const ready = await Promise.race([
      video.play().then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 3000)),
    ]);
    if (!ready) return null;
    stream = video.captureStream();
    const tracks = stream.getAudioTracks();
    if (!tracks.length) return null;
    const chunks = [];
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: "audio/webm;codecs=opus",
      audioBitsPerSecond: 48000,
    });
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((resolve) => {
      recorder.onstop = () => resolve(true);
      recorder.onerror = () => resolve(false);
      setTimeout(() => resolve(false), (seconds + 4) * 1000);
    });
    const from = video.currentTime;
    recorder.start();
    await new Promise((resolve) => {
      video.addEventListener("ended", resolve, { once: true });
      setTimeout(resolve, seconds * 1000);
    });
    if (recorder.state !== "inactive") recorder.stop();
    if (!(await done) || video.currentTime - from < 1) return null;
    const blob = new Blob(chunks, { type: "audio/webm" });
    if (blob.size < 1200 || blob.size > 1800000) return null;
    const data = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    return { from: Math.round(from), to: Math.round(video.currentTime), data };
  } catch {
    return null;
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((t) => t.stop());
    try {
      video.currentTime = pos;
      if (!playing) video.pause();
    } catch {}
  }
}
