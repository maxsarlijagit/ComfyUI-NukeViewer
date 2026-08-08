/**
 * Frame access for video files and animated images.
 *
 * Loaded dynamically the first time a video slot is opened, and named .mjs
 * so ComfyUI's WEB_DIRECTORY glob — which auto-imports every .js under web/
 * as a frontend extension — leaves it alone. Same reason the vendored EXR
 * decoder uses that extension.
 *
 * The contract with the viewer is deliberately narrow: open a URL, ask for
 * frame N, get it painted into a canvas you own. Nothing here knows about
 * buffers, comparison or the UI, and nothing outside here touches a
 * <video> element or a decoder. That seam is what lets every existing
 * feature — difference, probe, channel isolation, export — keep working on
 * video without knowing it is video: they receive a canvas, same as EXR.
 *
 * Targets Chromium (ComfyUI Desktop is Electron), so requestVideoFrameCallback
 * and ImageDecoder are assumed available. Both still degrade rather than
 * throw, because the popout runs in whatever browser the user has.
 */

const VIDEO_EXT = /\.(mp4|webm|mkv|mov|m4v|avi)$/i;
const ANIM_EXT = /\.(gif|webp|apng|avif)$/i;

export const DEFAULT_FPS = 12;

/** "video" for a real container, "anim" for an animated still, null otherwise. */
export function kindOf(name) {
  const n = String(name || "").split("?")[0];
  if (VIDEO_EXT.test(n)) return "video";
  if (ANIM_EXT.test(n)) return "anim";
  return null;
}

function mimeOf(name) {
  const n = String(name || "").toLowerCase();
  if (n.includes(".gif")) return "image/gif";
  if (n.includes(".webp")) return "image/webp";
  if (n.includes(".avif")) return "image/avif";
  return "image/png";
}

function timeout(ms) {
  return new Promise((res) => setTimeout(() => res("timeout"), ms));
}

// =================================================================
// Video containers
// =================================================================
/**
 * HTML5 video reports duration but never frame rate, and every frame-level
 * operation needs it. Measuring beats guessing: play muted for a moment and
 * take the median gap between presented frames, which requestVideoFrameCallback
 * reports in media time. The median, not the mean, because the first callback
 * after play() is routinely late and would drag an average off.
 *
 * Falls back to the caller's hint when playback is blocked (autoplay policy)
 * or the API is missing. The viewer keeps fps editable for exactly this case.
 */
async function measureFps(el, hint) {
  const fallback = hint > 0 ? hint : DEFAULT_FPS;
  if (!el.requestVideoFrameCallback) return { fps: fallback, measured: false };

  const times = [];
  const collect = new Promise((res) => {
    const step = (_now, meta) => {
      times.push(meta.mediaTime);
      if (times.length >= 7) return res("done");
      el.requestVideoFrameCallback(step);
    };
    el.requestVideoFrameCallback(step);
  });

  try {
    el.muted = true;
    await el.play();
  } catch (e) {
    return { fps: fallback, measured: false };
  }
  await Promise.race([collect, timeout(900)]);
  el.pause();
  el.currentTime = 0;

  const deltas = [];
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    if (d > 0.001 && d < 1) deltas.push(d);
  }
  if (deltas.length < 3) return { fps: fallback, measured: false };
  deltas.sort((a, b) => a - b);
  const med = deltas[deltas.length >> 1];
  const fps = Math.round((1 / med) * 100) / 100;
  if (!(fps > 0.5 && fps < 480)) return { fps: fallback, measured: false };
  return { fps, measured: true };
}

export async function openVideo(url, hintFps) {
  const el = document.createElement("video");
  el.src = url;
  el.preload = "auto";
  el.muted = true;
  el.playsInline = true;
  el.loop = false;

  await new Promise((res, rej) => {
    el.addEventListener("loadedmetadata", res, { once: true });
    el.addEventListener("error", () => rej(new Error("no se pudo abrir")), { once: true });
  });

  const { fps, measured } = await measureFps(el, hintFps);
  const duration = Number.isFinite(el.duration) ? el.duration : 0;
  return {
    kind: "video",
    el,
    fps,
    fpsMeasured: measured,
    duration,
    count: Math.max(1, Math.round(duration * fps)),
    width: el.videoWidth,
    height: el.videoHeight,
  };
}

/**
 * Seeks to the middle of frame `i` rather than its edge. Container
 * timestamps rarely land exactly on frame boundaries, and asking for the
 * boundary is how you end up one frame off in either direction.
 */
function frameTime(src, i) {
  return Math.min(Math.max((i + 0.5) / src.fps, 0),
    Math.max(src.duration - 1e-3, 0));
}

async function seekVideo(src, i) {
  const el = src.el;
  const t = frameTime(src, i);
  if (Math.abs(el.currentTime - t) > 1e-4 || el.readyState < 2) {
    const seeked = new Promise((res) => {
      el.addEventListener("seeked", res, { once: true });
    });
    el.currentTime = t;
    await Promise.race([seeked, timeout(1500)]);
  }
  // Chromium presents the new frame one callback after `seeked`. Racing it
  // against a short timeout keeps a codec that never calls back from
  // hanging the whole viewer.
  if (el.requestVideoFrameCallback) {
    const shown = new Promise((res) => el.requestVideoFrameCallback((_n, m) => res(m)));
    const meta = await Promise.race([shown, timeout(160)]);
    if (meta && meta !== "timeout" && typeof meta.mediaTime === "number") {
      return Math.max(0, Math.round(meta.mediaTime * src.fps));
    }
  }
  return i;
}

// =================================================================
// Animated images (webp / gif / apng)
// =================================================================
/**
 * <video> cannot play an animated WebP or GIF — they are images that animate
 * themselves, with no frame control at all. ImageDecoder is the way to get
 * individual frames out of them, and it is the reason this file assumes
 * Chromium: nothing else ships it yet.
 */
export async function openAnim(url) {
  // Sentinel rather than a message: the viewer owns the wording, in both
  // languages, and this file has no access to the string table.
  if (typeof ImageDecoder === "undefined") throw new Error("NO_IMAGE_DECODER");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const dec = new ImageDecoder({ data: await res.arrayBuffer(), type: mimeOf(url) });
  await dec.completed;

  const track = dec.tracks.selectedTrack;
  const count = Math.max(1, track?.frameCount || 1);

  // Frame duration comes back in microseconds, and a still image reports
  // none at all — that is the signal to treat it as a one-frame clip.
  let fps = DEFAULT_FPS;
  let width = 0, height = 0;
  try {
    const { image } = await dec.decode({ frameIndex: 0 });
    width = image.displayWidth;
    height = image.displayHeight;
    if (image.duration > 0) fps = Math.round((1e6 / image.duration) * 100) / 100;
    image.close();
  } catch (e) { /* se resuelve con los defaults */ }

  return {
    kind: "anim",
    dec,
    fps,
    fpsMeasured: true,
    count,
    duration: count / fps,
    width,
    height,
  };
}

// =================================================================
// Público
// =================================================================
export async function openSource(url, hintFps) {
  const kind = kindOf(url);
  if (kind === "anim") return openAnim(url);
  return openVideo(url, hintFps);
}

/**
 * Paints frame `i` into `canvas`, resizing it to the source. Returns the
 * frame that was actually presented — for a container with B-frames or a
 * variable rate that can differ from what was asked, and the UI would
 * rather show the truth than a number it made up.
 */
export async function drawFrame(src, i, canvas) {
  const idx = Math.max(0, Math.min(i, src.count - 1));

  if (src.kind === "anim") {
    const { image } = await src.dec.decode({ frameIndex: idx });
    canvas.width = image.displayWidth;
    canvas.height = image.displayHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    image.close();
    return idx;
  }

  const actual = await seekVideo(src, idx);
  const el = src.el;
  if (!el.videoWidth) return idx;
  canvas.width = el.videoWidth;
  canvas.height = el.videoHeight;
  canvas.getContext("2d").drawImage(el, 0, 0);
  return actual;
}

export function closeSource(src) {
  if (!src) return;
  try {
    if (src.kind === "anim") src.dec?.close?.();
    else {
      src.el?.pause?.();
      src.el?.removeAttribute?.("src");
      src.el?.load?.();
    }
  } catch (e) { /* ya estaba cerrado */ }
}
