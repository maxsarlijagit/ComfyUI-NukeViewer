# Vendored EXR decoder

NukeViewer decodes OpenEXR files in the browser. Nothing here is installed —
the files ship with the plugin so that copying the folder into `custom_nodes/`
is still the whole installation.

## Why `.mjs` and not `.js`

`__init__.py` sets `WEB_DIRECTORY = "./web"`, and ComfyUI auto-imports **every**
`.js` file under that directory as a frontend extension
(`glob('**/*.js')` in `server.py`). These files are ~180 KB and are only needed
once an EXR is actually opened, so naming them `.mjs` keeps them out of that
glob while `web.static` still serves them. `nukeviewer.js` imports them
dynamically on first use.

Do not rename them back to `.js`.

## Contents

| File | Origin | Modified |
|---|---|---|
| `EXRLoader.mjs` | three.js `examples/jsm/loaders/EXRLoader.js` | imports + channel-selection patch |
| `fflate.module.mjs` | three.js `examples/jsm/libs/fflate.module.js` | none — verbatim |
| `DataUtils.mjs` | three.js `src/extras/DataUtils.js` | imports only (lines 1–2) |
| `three-shim.mjs` | written for this project | — |
| `basics.mjs` | written for this project | — |

Fetched 2026-08-06 from `https://raw.githubusercontent.com/mrdoob/three.js/dev/`.

The two shims exist so the vendored files need no other part of three.js.
`three-shim.mjs` supplies the seven constants and the `DataTextureLoader` base
class `EXRLoader` extends; `basics.mjs` supplies `clamp` and `warn`. NukeViewer
only calls `EXRLoader.parse()`, never `load()`, so the base class is a stub.

In `DataUtils.mjs` and `fflate.module.mjs`, only `import` lines were rewritten,
keeping the original line count so line numbers still match upstream:

```
DataUtils   body md5  4216f9159a0bfe0547cb4cec50ca7d05   (upstream, lines 3+)
fflate      full md5  e94fe8d89ec6d27dc53d47a66b004f8b   (upstream, verbatim)
EXRLoader   body md5  5e762785baf316a2f0065ac58cc6824c   (upstream, pre-patch)
```

## The `selectChannels` patch to `EXRLoader.mjs`

Upstream builds `EXRDecoder.decodeChannels` only from bare `R`/`G`/`B`/`A`/`Y`
channel names. A multi-layer AOV file — where every channel is prefixed
(`diffuse.R`, `normal.X`, `Z`, `CryptoObject00.R`) — matches none of them and
throws `unsupported data channels` before producing anything at all. Even for
files that do open, every non-RGBA channel is discarded.

Every *consumer* of `decodeChannels` already resolves channels by name
(`EXRLoader.mjs` lines 2448, 2499, 2555, 2736, 3147 in upstream numbering), so
only its construction needed opening up. Setting `loader.selectChannels` to an
array of channel names now maps them onto output slots in order.

**No codec is touched.** The patch does not go near the PIZ wavelet, Huffman,
DWA/DCT or ZIP paths — only the channel bookkeeping around them.

Four edits, all marked `NukeViewer patch` in the source:

| Where | Change |
|---|---|
| `setupDecoder` signature | added a trailing `selectChannels` parameter |
| start of channel validation | when `selectChannels` is set, take a valid no-op branch instead of the R/G/B/A detection |
| after the yCbCr override | build `decodeChannels` from `selectChannels`, set `outputChannels`, clear `fillAlpha`/`yCbCr`/`shouldExpand` |
| `parse()` call site | pass `this.selectChannels` through |

Nothing was re-indented, so a diff against upstream shows only these blocks.

Behaviour without `selectChannels` is unchanged: the branch is skipped entirely
and upstream's detection runs as before.

## Licenses

**three.js** (`EXRLoader`, `DataUtils`) — MIT, © 2010–present three.js authors.

**fflate** — MIT, © 2020 Arjun Barrett. Its notice is preserved at the top of
`fflate.module.mjs`.

`EXRLoader` additionally derives from two BSD 3-Clause works, whose notices are
preserved verbatim inside the file:

- **TinyEXR** — © 2014–2017 Syoyo Fujita.
- **OpenEXR** — © 2002 Industrial Light & Magic, a division of Lucas Digital Ltd. LLC.

All four licenses are compatible with this project's MIT license. When
publishing, reproduce the notices above — MIT and BSD 3-Clause both require the
copyright notice to travel with redistributed source.

## Updating

Re-download the three files, then reapply the import rewrite. `EXRLoader.mjs`
lines 1–12 become imports from `./three-shim.mjs` and `./fflate.module.mjs`;
`DataUtils.mjs` lines 1–2 become imports from `./basics.mjs`. If upstream adds a
three.js import, add it to `three-shim.mjs` rather than editing the loader body.
