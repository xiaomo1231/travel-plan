// On-device montage, one decoded photo at a time. Nothing is uploaded.
export function clipFormat(Recorder = globalThis.MediaRecorder) {
  return ["video/webm;codecs=vp8", "video/mp4", "video/webm"].find((x) =>
    Recorder?.isTypeSupported?.(x),
  );
}
export function pickFrames(groups, limit = 12) {
  const each = groups.map((g) => [...g.photos].reverse());
  const picks = new Set();
  for (let i = 0; picks.size < limit && each.some((a) => a.length > i); i++) {
    for (const list of each)
      if (list[i] && picks.size < limit) picks.add(list[i].id);
  }
  return picks;
}
export function caption(ctx, value, max) {
  const chars = Array.from(String(value || ""));
  if (ctx.measureText(chars.join("")).width <= max) return chars.join("");
  while (chars.length && ctx.measureText(chars.join("") + "…").width > max)
    chars.pop();
  return chars.join("") + "…";
}
export function drawPostcard(c, t, f, i, count, photo, progress = 1) {
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, 720, 960);
  const label = (s, x, y, px, weight = 600, color = "#21292a", width = 624) => {
    ctx.fillStyle = color;
    ctx.font = weight + " " + px + "px sans-serif";
    ctx.fillText(caption(ctx, s, width), x, y);
  };
  label("出逃计划   /   旅途相册", 48, 70, 24, 600, "#ae3922");
  label(
    String(i + 1).padStart(2, "0") + "   /   " + String(count).padStart(2, "0"),
    555,
    70,
    23,
  );
  const x = 48,
    y = 108,
    w = 624,
    h = 600;
  ctx.fillStyle = "#eeeadd";
  ctx.fillRect(x, y, w, h);
  if (photo) {
    const ratio = Math.min(w / photo.width, h / photo.height);
    const width = photo.width * ratio,
      height = photo.height * ratio;
    ctx.drawImage(
      photo,
      x + (w - width) / 2,
      y + (h - height) / 2,
      width,
      height,
    );
  }
  label(f.date, 48, 773, 28, 500, "#246052");
  label(f.photo.title || f.stop || t.title, 48, 838, 38, 700);
  label(
    [t.title, f.stop && f.photo.title ? f.stop : ""]
      .filter(Boolean)
      .join("    /    "),
    48,
    894,
    24,
    500,
    "#636966",
  );
  ctx.fillStyle = "#ba3c24";
  ctx.fillRect(48, 925, (624 * (i + progress)) / count, 5);
}
// A photo is a VP8 keyframe in lossy WebP. Mux independent, fixed-duration
// frames so a throttled tab or slow network cannot change the movie length.
function uint(value, length = 1) {
  const bytes = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    bytes[i] = value % 256;
    value = Math.floor(value / 256);
  }
  return bytes;
}
function tag(id, ...parts) {
  const body = new Blob(parts);
  if (body.size >= 0x0fffffff) throw Error("短片过大，请减少照片");
  return new Blob([
    uint(id, Math.ceil(Math.log2(id + 1) / 8)),
    uint(0x10000000 + body.size, 4),
    body,
  ]);
}
function webm(frames, width, height) {
  const header = tag(
    0x1a45dfa3,
    tag(0x4286, uint(1)),
    tag(0x42f7, uint(1)),
    tag(0x42f2, uint(4)),
    tag(0x42f3, uint(8)),
    tag(0x4282, "webm"),
    tag(0x4287, uint(2)),
    tag(0x4285, uint(2)),
  );
  const length = new DataView(new ArrayBuffer(8));
  length.setFloat64(0, frames.length * 2000);
  const info = tag(
    0x1549a966,
    tag(0x2ad7b1, uint(1000000, 3)),
    tag(0x4d80, "Trip"),
    tag(0x5741, "Trip"),
    tag(0x4489, length),
  );
  const video = tag(
    0xe0,
    tag(0xb0, uint(width, 2)),
    tag(0xba, uint(height, 2)),
  );
  const tracks = tag(
    0x1654ae6b,
    tag(
      0xae,
      tag(0xd7, uint(1)),
      tag(0x73c5, uint(1)),
      tag(0x83, uint(1)),
      tag(0x86, "V_VP8"),
      tag(0x23e383, uint(2000000000, 4)),
      video,
    ),
  );
  const clusters = frames.map((frame, i) =>
    tag(
      0x1f43b675,
      tag(0xe7, uint(i * 2000, 4)),
      tag(
        0xa0,
        tag(0xa1, new Uint8Array([129, 0, 0, 0]), frame),
        tag(0x9b, uint(2000, 2)),
      ),
    ),
  );
  return new Blob([header, tag(0x18538067, info, tracks, ...clusters)], {
    type: "video/webm",
  });
}
async function stills(canvas, t, frames, load, status, signal) {
  const blocks = [];
  for (const [i, frame] of frames.entries()) {
    signal.throwIfAborted();
    status.textContent =
      "正在整理第 " + (i + 1) + " / " + frames.length + " 张";
    const photo = await createImageBitmap(await load(frame.photo.id));
    try {
      signal.throwIfAborted();
      drawPostcard(canvas, t, frame, i, frames.length, photo);
    } finally {
      photo.close();
    }
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.9),
    );
    if (blob?.type !== "image/webp") return null;
    const view = new DataView(await blob.arrayBuffer());
    let found = false;
    for (let j = 12; j + 8 <= view.byteLength;) {
      const n = view.getUint32(j + 4, true);
      if (j + n + 8 > view.byteLength) return null;
      if (
        view.getUint32(j) === 0x56503820 &&
        n >= 10 &&
        view.getUint32(j + 11) >>> 8 === 0x9d012a
      ) {
        blocks.push(blob.slice(j + 8, j + 8 + n));
        found = true;
        break;
      }
      j += 8 + n + (n % 2);
    }
    if (!found) return null;
  }
  return webm(blocks, canvas.width, canvas.height);
}
export async function montage(canvas, t, frames, load, status, signal) {
  const mimeType = clipFormat();
  if (!mimeType || !canvas.captureStream)
    throw Error("浏览器不支持本地录制，可下载照片或手记");
  if (!frames.length || frames.length > 24)
    throw Error("请选择 1 到 24 张照片");
  if (mimeType.includes("webm")) {
    const movie = await stills(canvas, t, frames, load, status, signal);
    signal.throwIfAborted();
    if (movie) return movie;
  }
  const stream = canvas.captureStream(15);
  let recorder;
  const parts = [];
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 2400000,
    });
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));
    let failed = false;
    recorder.onerror = () => {
      failed = true;
    };
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    for (const [i, frame] of frames.entries()) {
      signal.throwIfAborted();
      status.textContent =
        "正在制作第 " +
        (i + 1) +
        " / " +
        frames.length +
        " 张，请保持页面在前台";
      const photo = await createImageBitmap(await load(frame.photo.id));
      try {
        signal.throwIfAborted();
        drawPostcard(canvas, t, frame, i, frames.length, photo, 0);
        if (!i) recorder.start(1000);
        for (let step = 1; step <= 24; step++) {
          await new Promise((resolve) => setTimeout(resolve, 83));
          signal.throwIfAborted();
          if (failed || recorder.state !== "recording")
            throw Error("浏览器中断了录制，请减少照片后重试");
          drawPostcard(canvas, t, frame, i, frames.length, photo, step / 24);
          stream.getVideoTracks()[0]?.requestFrame?.();
        }
      } finally {
        photo.close();
      }
    }
    recorder.stop();
    await stopped;
    signal.throwIfAborted();
    if (failed || !parts.length) throw Error("未生成影片，请尝试其他浏览器");
    return new Blob(parts, { type: mimeType.split(";")[0] });
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    for (const track of stream.getTracks()) track.stop();
  }
}
