function wait(target, event) {
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      target.removeEventListener(event, ok);
      target.removeEventListener("error", fail);
    };
    const ok = () => {
        finish();
        resolve();
      },
      fail = () => {
        finish();
        reject(Error("浏览器无法读取此文件，请换成 MP4、音频或字幕"));
      };
    const timer = setTimeout(fail, 15000);
    target.addEventListener(event, ok);
    target.addEventListener("error", fail);
  });
}
export function wavData(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2),
    v = new DataView(bytes.buffer);
  for (let [pos, value] of [
    [0, "RIFF"],
    [8, "WAVEfmt "],
    [36, "data"],
  ])
    bytes.set(new TextEncoder().encode(value), pos);
  for (const [p, n] of [
    [4, bytes.length - 8],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, bytes.length - 44],
  ])
    v.setUint32(p, n, true);
  for (const [p, n] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    v.setUint16(p, n, true);
  samples.forEach((x, i) =>
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(x, 1)) * 32767, true),
  );
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
}
export async function extract(file, mode, request, progress) {
  if (!file.size || file.size > 250 * 1024 * 1024)
    throw Error("请选择 250 MB 以内的文件");
  if (/\.(txt|srt|vtt)$/i.test(file.name)) {
    if (file.size > 250000) throw Error("请分段导入字幕");
    return {
      text: (await file.text())
        .replace(/<[^>]*>/g, "")
        .replace(/^\d+\s*$/gm, "")
        .trim(),
      frames: [],
    };
  }
  let frames = [],
    text = "";
  if (mode !== "只听讲解") {
    const video = document.createElement("video"),
      canvas = document.createElement("canvas");
    video.muted = true;
    video.preload = "auto";
    const url = URL.createObjectURL(file);
    try {
      let ready = wait(video, "loadedmetadata");
      video.src = url;
      await ready;
      if (!video.videoWidth || !Number.isFinite(video.duration))
        throw Error("无法读取画面，请改为只听讲解");
      const ratio = Math.min(
        1,
        720 / Math.max(video.videoWidth, video.videoHeight),
      );
      canvas.width = video.videoWidth * ratio;
      canvas.height = video.videoHeight * ratio;
      const count = Math.min(10, Math.max(1, Math.ceil(video.duration / 8)));
      for (let i = 0; i < count; i++) {
        let seek = wait(video, "seeked");
        video.currentTime = ((i + 0.5) * video.duration) / count;
        await seek;
        canvas
          .getContext("2d")
          .drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push({
          second: Math.round(video.currentTime),
          url: canvas.toDataURL("image/jpeg", 0.72),
        });
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (mode !== "只看画面") {
    progress("本机提取音轨…");
    const context = new AudioContext({ sampleRate: 16000 });
    try {
      let decoded;
      try {
        decoded = await context.decodeAudioData(await file.arrayBuffer());
      } catch {
        throw Error("音轨解码失败，可改为只看画面或导入字幕");
      }
      if (decoded.duration > 1200)
        throw Error("单次音轨最多 20 分钟，请分段导入");
      const channel = decoded.getChannelData(0);
      const block = 16000 * 110;
      for (let i = 0; i < channel.length; i += block) {
        progress(
          "转写第 " +
            (i / block + 1) +
            " / " +
            Math.ceil(channel.length / block) +
            " 段…",
        );
        const reply = await request("transcribe", {
          audio: wavData(channel.subarray(i, i + block)),
        });
        text += "\n[" + i / 16000 + " 秒起] " + reply.text;
      }
    } finally {
      await context.close();
    }
  }
  return { frames, text };
}
