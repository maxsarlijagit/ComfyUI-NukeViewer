// =================================================================
// NukeViewer — EXR support
//
// Three jobs:
//   1. Read the EXR header ourselves, to enumerate channels *before*
//      decoding. The vendored loader only exposes its header after a
//      successful parse, and an AOV file throws before getting there.
//   2. Group those channels into layers the way Nuke presents them.
//   3. Decode a chosen layer to float and turn it into pixels, applying
//      exposure and gamma at view time.
//
// The decoder itself lives in vendor/exr/ and is loaded lazily — nothing
// here is fetched until the first EXR is opened.
// =================================================================

const MAGIC = 20000630;          // 0x01312F76
const FLOAT_TYPE = 1015;         // three.js FloatType, see vendor/exr/three-shim.mjs

const PIXEL_TYPE_NAMES = ["uint", "half", "float"];

const COMPRESSION_NAMES = [
  "none", "RLE", "ZIPS", "ZIP", "PIZ", "PXR24", "B44", "B44A", "DWAA", "DWAB",
];

// -----------------------------------------------------------------
// Header
// -----------------------------------------------------------------

/** Reads a null-terminated string, advancing cursor.at. */
function readString(bytes, cursor) {
  let end = cursor.at;
  while (end < bytes.length && bytes[end] !== 0) end++;
  const s = String.fromCharCode(...bytes.subarray(cursor.at, end));
  cursor.at = end + 1;
  return s;
}

/**
 * Parses the EXR header without decoding any pixels.
 *
 * @param {ArrayBuffer} buffer
 * @returns {{width:number, height:number, channels:Array, compression:string,
 *            tiled:boolean, multipart:boolean, deep:boolean}}
 */
export function readHeader(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  if (view.getUint32(0, true) !== MAGIC) {
    throw new Error("No es un archivo EXR");
  }

  const version = view.getUint32(4, true);
  const flags = {
    tiled: !!(version & 0x200),
    deep: !!(version & 0x800),
    multipart: !!(version & 0x1000),
  };

  const cursor = { at: 8 };
  let channels = null;
  let dataWindow = null;
  let compression = null;

  // Attributes run until an empty name. For multipart files this reads the
  // first part only, which is what we display.
  for (;;) {
    if (cursor.at >= bytes.length) break;
    const name = readString(bytes, cursor);
    if (name === "") break;

    readString(bytes, cursor);                       // attribute type
    const size = view.getInt32(cursor.at, true);
    cursor.at += 4;
    const valueAt = cursor.at;
    cursor.at += size;

    if (name === "channels") {
      channels = readChannelList(view, bytes, valueAt, size);
    } else if (name === "dataWindow") {
      dataWindow = {
        xMin: view.getInt32(valueAt, true),
        yMin: view.getInt32(valueAt + 4, true),
        xMax: view.getInt32(valueAt + 8, true),
        yMax: view.getInt32(valueAt + 12, true),
      };
    } else if (name === "compression") {
      compression = bytes[valueAt];
    }
  }

  if (!channels || !dataWindow) {
    throw new Error("Header EXR incompleto");
  }

  return {
    width: dataWindow.xMax - dataWindow.xMin + 1,
    height: dataWindow.yMax - dataWindow.yMin + 1,
    channels,
    compression: COMPRESSION_NAMES[compression] ?? String(compression),
    ...flags,
  };
}

/** Reads a chlist attribute: name + pixelType + pLinear + pad + sampling. */
function readChannelList(view, bytes, at, size) {
  const cursor = { at };
  const end = at + size;
  const out = [];

  while (cursor.at < end) {
    const name = readString(bytes, cursor);
    if (name === "") break;
    const pixelType = view.getInt32(cursor.at, true);
    cursor.at += 16;                                  // type + pLinear + pad + xy sampling
    out.push({ name, pixelType, type: PIXEL_TYPE_NAMES[pixelType] ?? "?" });
  }
  return out;
}

// -----------------------------------------------------------------
// Layers
// -----------------------------------------------------------------

// Channel suffixes we know how to show as colour, in preference order.
const TRIPLETS = [
  ["R", "G", "B"], ["r", "g", "b"],
  ["X", "Y", "Z"], ["x", "y", "z"],
  ["U", "V", "W"],
  ["U", "V"],            // UV passes carry two channels, not three
];

/** Splits "diffuse.R" into ["diffuse", "R"]; "Z" into ["", "Z"]. */
function splitChannel(name) {
  const i = name.lastIndexOf(".");
  return i < 0 ? ["", name] : [name.slice(0, i), name.slice(i + 1)];
}

/**
 * Groups raw channel names into displayable layers, the way a compositor
 * expects to see them: an rgba layer, then one entry per AOV, then any
 * leftover single channels (depth, masks) on their own.
 *
 * @param {Array} channels from readHeader()
 * @returns {Array<{id:string, label:string, channels:string[], kind:string}>}
 */
export function groupLayers(channels) {
  const byLayer = new Map();

  for (const ch of channels) {
    const [layer, suffix] = splitChannel(ch.name);
    if (!byLayer.has(layer)) byLayer.set(layer, []);
    byLayer.get(layer).push({ full: ch.name, suffix });
  }

  const layers = [];

  for (const [layer, members] of byLayer) {
    const bySuffix = new Map(members.map((m) => [m.suffix, m.full]));
    const used = new Set();

    // Colour triplet (+ alpha) if the layer has one.
    for (const triplet of TRIPLETS) {
      if (triplet.every((s) => bySuffix.has(s))) {
        const picked = triplet.map((s) => bySuffix.get(s));
        triplet.forEach((s) => used.add(s));
        const alpha = bySuffix.get("A") ?? bySuffix.get("a");
        if (alpha) {
          picked.push(alpha);
          used.add(bySuffix.has("A") ? "A" : "a");
        }
        layers.push({
          id: layer || "rgba",
          label: layer || "rgba",
          channels: picked,
          kind: alpha ? "rgba" : "rgb",
        });
        break;
      }
    }

    // Anything left over becomes its own single-channel layer, so depth,
    // mattes and stray AOVs stay reachable instead of being dropped.
    for (const m of members) {
      if (used.has(m.suffix)) continue;
      layers.push({
        id: m.full,
        label: m.full,
        channels: [m.full],
        kind: "mono",
      });
    }
  }

  // rgba first, then named layers, then loose channels.
  layers.sort((a, b) => {
    const rank = (l) => (l.id === "rgba" ? 0 : l.kind === "mono" ? 2 : 1);
    return rank(a) - rank(b) || a.label.localeCompare(b.label);
  });

  return layers;
}

// -----------------------------------------------------------------
// Decode
// -----------------------------------------------------------------

let loaderPromise = null;

/** Loads the vendored decoder on first use only. */
function getLoader() {
  if (!loaderPromise) {
    loaderPromise = import("./vendor/exr/EXRLoader.mjs").then((m) => {
      const loader = new m.EXRLoader();
      loader.type = FLOAT_TYPE;
      return loader;
    });
  }
  return loaderPromise;
}

/**
 * Decodes one layer to float.
 *
 * @param {ArrayBuffer} buffer
 * @param {string[]} channelNames exact channel names from the header
 * @returns {Promise<{width:number, height:number, nch:number, data:Float32Array}>}
 */
export async function decodeLayer(buffer, channelNames) {
  const loader = await getLoader();
  loader.selectChannels = channelNames;
  try {
    const tex = loader.parse(buffer);
    return {
      width: tex.width,
      height: tex.height,
      nch: channelNames.length,
      data: tex.data,
    };
  } finally {
    loader.selectChannels = null;
  }
}

// -----------------------------------------------------------------
// Float -> pixels
// -----------------------------------------------------------------

// =================================================================
// Transformadas de display
// =================================================================
/**
 * The view transforms, and the honest disclaimer that belongs with them:
 * `srgb` and `rec709` are the real standard curves, exact. `filmic` and
 * `agx` are the widely used analytic approximations, not the reference
 * ACES ODT or Blender's OCIO config — close enough to judge an image by,
 * not close enough to match a studio pipeline pixel for pixel. The UI says
 * "aprox." for exactly that reason.
 *
 * Each one takes linear scene values and leaves display-encoded 0..1 in
 * the array it was handed. In place, on a shared scratch triple: this runs
 * once per pixel and allocating there would dominate the cost.
 */
export const DISPLAY_VIEWS = ["srgb", "rec709", "filmic", "agx", "raw"];

const _px = [0, 0, 0];

function clamp255(v) {
  const i = (v * 255) | 0;
  return i < 0 ? 0 : i > 255 ? 255 : i;
}

function srgbEncode(x) {
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function rec709Encode(x) {
  return x < 0.018 ? x * 4.5 : 1.099 * Math.pow(x, 0.45) - 0.099;
}

/** Narkowicz's fit to the ACES RRT+ODT, then an sRGB encode. */
function acesFilmic(x) {
  const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return srgbEncode(Math.max(0, Math.min(1, y)));
}

// AgX, in the compact form that circulates as "minimal AgX": into the AgX
// primaries, log2 over the working exposure range, a polynomial sigmoid,
// then back out. The two matrices are the published inset/outset pair.
const AGX_IN = [
  0.8424790622530940, 0.0423282422610123, 0.0423756549057051,
  0.0784335999999992, 0.8784686364697720, 0.0784336000000000,
  0.0792237451477643, 0.0791661274605434, 0.8791429737931040,
];
const AGX_OUT = [
  1.19687900512017, -0.0528968517574562, -0.0529716355144438,
  -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
  -0.0990297440797205, -0.0989611768448433, 1.15107367264116,
];
const AGX_MIN_EV = -12.47393;
const AGX_MAX_EV = 4.026069;

function mat3(m, v) {
  const x = v[0], y = v[1], z = v[2];
  v[0] = m[0] * x + m[1] * y + m[2] * z;
  v[1] = m[3] * x + m[4] * y + m[5] * z;
  v[2] = m[6] * x + m[7] * y + m[8] * z;
}

function agxSigmoid(x) {
  const x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
    - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

const DISPLAY = {
  srgb(v) {
    v[0] = srgbEncode(v[0]); v[1] = srgbEncode(v[1]); v[2] = srgbEncode(v[2]);
  },
  rec709(v) {
    v[0] = rec709Encode(v[0]); v[1] = rec709Encode(v[1]); v[2] = rec709Encode(v[2]);
  },
  filmic(v) {
    v[0] = acesFilmic(v[0]); v[1] = acesFilmic(v[1]); v[2] = acesFilmic(v[2]);
  },
  agx(v) {
    mat3(AGX_IN, v);
    const span = AGX_MAX_EV - AGX_MIN_EV;
    for (let i = 0; i < 3; i++) {
      // log2(0) is -Infinity; the floor of the range is the answer there.
      const l = v[i] > 0 ? Math.log2(v[i]) : AGX_MIN_EV;
      const n = (Math.max(AGX_MIN_EV, Math.min(AGX_MAX_EV, l)) - AGX_MIN_EV) / span;
      v[i] = agxSigmoid(n);
    }
    mat3(AGX_OUT, v);
    for (let i = 0; i < 3; i++) v[i] = Math.max(0, Math.min(1, v[i]));
  },
};

/** Over-range marker, under-range marker. Chosen to read on any content. */
const CLIP_OVER = [232, 60, 60];
const CLIP_UNDER = [60, 110, 232];

/**
 * False colour: luminance in stops, bucketed. The ramp is the point of the
 * mode, so it is fixed and documented in the help panel rather than being
 * configurable — a scale nobody can memorise measures nothing.
 */
const FALSE_RAMP = [
  [-7, [12, 12, 12]],        // por debajo de -7 EV: negro
  [-4, [40, 40, 120]],       // sombras profundas
  [-2, [40, 130, 180]],      // sombras
  [-1, [60, 170, 90]],       // gris medio bajo
  [-0.5, [140, 190, 60]],    // gris 18%
  [0.5, [230, 200, 60]],     // claros
  [1.5, [230, 140, 50]],     // altas luces
  [2.5, [225, 70, 60]],      // al borde
];
const FALSE_TOP = [255, 255, 255];

function falseColorOf(y) {
  if (!(y > 0)) return FALSE_RAMP[0][1];
  const ev = Math.log2(y);
  for (const [limit, colour] of FALSE_RAMP) if (ev < limit) return colour;
  return FALSE_TOP;
}

/**
 * Converts decoded float data to 8-bit RGBA for display.
 *
 * Exposure is in stops, applied in linear light; gamma is the display
 * transform applied after. This is the operation that only means anything
 * on real float data — on an 8-bit PNG the highlights are already gone.
 *
 * @param {object} img from decodeLayer()
 * @param {object} opts {exposure, gamma, view, sat, clip, isolate, checker}
 * @returns {ImageData}
 */
export function toImageData(img, opts = {}) {
  const { width: w, height: h, nch, data } = img;
  const exposure = opts.exposure ?? 0;
  const gamma = opts.gamma ?? 2.2;
  const view = opts.view ?? "srgb";       // ver DISPLAY_VIEWS
  const sat = opts.sat ?? 1;
  const clip = opts.clip ?? "off";        // off | clip | false
  // {r,g,b} of Uint8Array(256), or null. Applied last, to values that are
  // already display-referred, which is where a curve behaves the way anyone
  // who has used one expects: the middle of the graph is mid grey.
  const curve = opts.curve ?? null;
  const isolate = opts.isolate ?? null;   // 0..3 to show one channel as grey
  const checker = opts.checker ?? false;  // composite alpha over a checkerboard

  const gain = Math.pow(2, exposure);
  const invGamma = 1 / gamma;
  const out = new Uint8ClampedArray(w * h * 4);

  const hasAlpha = nch >= 4;
  const mono = nch === 1;
  const encode = DISPLAY[view] || DISPLAY.srgb;
  const rawView = view === "raw";
  const doSat = sat !== 1 && isolate === null && !mono;
  const zebra = clip === "clip";
  const falseColor = clip === "false" && isolate === null;

  for (let p = 0, i = 0, o = 0; p < w * h; p++, i += nch, o += 4) {
    let r, g, b;

    if (isolate !== null) {
      const v = isolate < nch ? data[i + isolate] : 0;
      r = g = b = v;
    } else if (mono) {
      r = g = b = data[i];
    } else if (nch === 2) {
      // Two-channel layers (UV, motion) — reading a third value here
      // would spill into the next pixel.
      r = data[i];
      g = data[i + 1];
      b = 0;
    } else {
      r = data[i];
      g = data[i + 1];
      b = data[i + 2];
    }

    // Everything up to the display transform happens in linear light,
    // which is the only place these operations mean anything.
    r *= gain; g *= gain; b *= gain;

    if (doSat) {
      // Rec.709 luma weights, applied to linear values — the same place
      // Nuke's Saturation node works.
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = y + (r - y) * sat;
      g = y + (g - y) * sat;
      b = y + (b - y) * sat;
    }

    // False colour and clipping read the scene values, before the display
    // transform flattens the range they are there to expose.
    if (falseColor) {
      const y = mono ? r : 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const c = falseColorOf(y);
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
      continue;
    }
    let over = false, under = false;
    if (zebra) {
      over = r > 1 || g > 1 || b > 1;
      under = r < 0 || g < 0 || b < 0;
    }

    // Negative values are legitimate in EXR; clamp for display rather than
    // letting Math.pow return NaN.
    if (rawView) {
      r = Math.pow(Math.max(0, r), invGamma);
      g = Math.pow(Math.max(0, g), invGamma);
      b = Math.pow(Math.max(0, b), invGamma);
    } else {
      _px[0] = Math.max(0, r); _px[1] = Math.max(0, g); _px[2] = Math.max(0, b);
      encode(_px);
      r = _px[0]; g = _px[1]; b = _px[2];
    }

    if (zebra && (over || under)) {
      // Diagonal stripes, so a marked area still reads as marked when the
      // whole frame is blown — a flat colour would just look like content.
      const px = p % w;
      const py = (p / w) | 0;
      if (((px + py) >> 2) & 1) {
        const c = over ? CLIP_OVER : CLIP_UNDER;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
        continue;
      }
    }

    if (checker && hasAlpha && isolate === null) {
      const a = Math.max(0, Math.min(1, data[i + 3]));
      const px = p % w;
      const py = (p / w) | 0;
      const sq = (((px >> 3) + (py >> 3)) & 1) ? 0.6 : 0.4;
      r = r * a + sq * (1 - a);
      g = g * a + sq * (1 - a);
      b = b * a + sq * (1 - a);
    }

    if (curve) {
      // The index is clamped here rather than earlier: r/g/b can arrive
      // outside 0..1 from a transform that does not clamp.
      out[o] = curve.r[clamp255(r)];
      out[o + 1] = curve.g[clamp255(g)];
      out[o + 2] = curve.b[clamp255(b)];
      out[o + 3] = 255;
      continue;
    }

    out[o] = r * 255;
    out[o + 1] = g * 255;
    out[o + 2] = b * 255;
    out[o + 3] = 255;
  }

  return new ImageData(out, w, h);
}

// =================================================================
// The same correction, on 8-bit data
// =================================================================
/**
 * Applies saturation, curves and the clipping overlays to pixels that are
 * already display-encoded — a PNG, or a frame lifted out of a video.
 *
 * It is the same maths as the float path and deliberately shares its ramp
 * and its marker colours, so a shot read as "two stops over" in EXR reads
 * the same way in the PNG next to it. What it cannot do is recover
 * anything: a highlight already flattened to 255 is gone, and the clipping
 * overlay here reports where that already happened rather than where it is
 * about to.
 *
 * Works in place on the RGBA bytes. Saturation goes through linear light,
 * via tables — a pow per channel per pixel would be felt at 4K.
 */
const SRGB2LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const x = i / 255;
  SRGB2LIN[i] = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}
// Reverse table at 12 bits: fine enough that an 8-bit round trip is exact.
const LIN2SRGB = new Uint8Array(4096);
for (let i = 0; i < 4096; i++) {
  LIN2SRGB[i] = Math.round(srgbEncode(i / 4095) * 255);
}

function encode8(v) {
  const i = (v * 4095) | 0;
  return LIN2SRGB[i < 0 ? 0 : i > 4095 ? 4095 : i];
}

export function post8(d, w, opts = {}) {
  const sat = opts.sat ?? 1;
  const clip = opts.clip ?? "off";
  const curve = opts.curve ?? null;
  const doSat = sat !== 1;
  const zebra = clip === "clip";
  const falseColor = clip === "false";
  if (!doSat && !zebra && !falseColor && !curve) return;

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    let r = d[i], g = d[i + 1], b = d[i + 2];

    if (falseColor) {
      const y = 0.2126 * SRGB2LIN[r] + 0.7152 * SRGB2LIN[g] + 0.0722 * SRGB2LIN[b];
      const c = falseColorOf(y);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      continue;
    }

    if (doSat) {
      let lr = SRGB2LIN[r], lg = SRGB2LIN[g], lb = SRGB2LIN[b];
      const y = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      lr = y + (lr - y) * sat;
      lg = y + (lg - y) * sat;
      lb = y + (lb - y) * sat;
      r = encode8(lr); g = encode8(lg); b = encode8(lb);
    }

    if (zebra) {
      // On 8-bit there is no "above 1.0" to warn about, so the honest
      // reading is where the file is already pinned to its limits.
      const over = r === 255 || g === 255 || b === 255;
      const under = r === 0 && g === 0 && b === 0;
      if (over || under) {
        const px = p % w;
        const py = (p / w) | 0;
        if (((px + py) >> 2) & 1) {
          const c = over ? CLIP_OVER : CLIP_UNDER;
          d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
          continue;
        }
      }
    }

    if (curve) { r = curve.r[r]; g = curve.g[g]; b = curve.b[b]; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}

/**
 * Reads the untouched float values at a pixel — what the probe should
 * report, rather than the tone-mapped 8-bit result.
 *
 * @returns {number[]|null} one value per channel, or null if out of bounds
 */
export function sampleFloat(img, x, y) {
  const { width: w, height: h, nch, data } = img;
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const at = (y * w + x) * nch;
  const out = [];
  for (let c = 0; c < nch; c++) out.push(data[at + c]);
  return out;
}
