# Screenshot shot list

The README references these files. Until they exist, those spots render as
broken images on GitHub — so either take them or delete the corresponding
block from `README.md` and `README.es.md`.

Everything here is a capture of the running addon. Nothing in this list can
be faked convincingly, and a viewer whose README shows no pixels is a hard
sell.

## How to shoot

- **Window:** ComfyUI maximised, panel docked, at a real working width
  (around 700 px of panel). Dark ComfyUI theme, which is what the addon was
  designed against.
- **Resolution:** capture at 2× if your display allows it, then downscale to
  **1600 px wide** for the wide shots and **900 px** for the detail shots.
  PNG, not JPEG — this is a pixel-accuracy tool and a compression artefact in
  the screenshot is an own goal.
- **Content:** use a generation you are happy to publish. Anything with a
  visible prompt in the metadata panel will be read by someone.
- **Cursor:** include it only where it explains something (the probe, a drag).

## The list

| File | What has to be in it | Why it earns its place |
|---|---|---|
| `img/hero.png` | Panel docked beside a real graph, an image loaded, buffer tabs visible | The first thing anyone sees. Sets scale and context. |
| `img/difference.png` | Difference mode with gain up, two near-identical generations, drift lit up | The shot that explains the tool. If only one gets taken, this one. |
| `img/wipe.png` | Wipe mid-drag, the divider on screen, both labels showing | Shows A/B is real and interactive. |
| `img/exr-layers.png` | Layer dropdown open on a multi-AOV render, list visible | Proves the EXR claim. Cryptomattes in the list are ideal. |
| `img/colour.png` | Options bar with the view selector, curve panel open with a bent curve | The colour work, in one frame. |
| `img/falsecolour.png` | False colour on, over an image with real range | Instantly legible to anyone from film. |
| `img/probe.png` | Probe readout over a gradient or a skin tone, numbers sharp | Shows it measures rather than suggests. |
| `img/timeline.png` | A video slot with the timeline row, in/out marked | Covers the video half of the tool. |
| `img/gallery.png` | Gallery open, several day groups, a favourite starred | Shows persistence and organisation. |
| `img/tour.png` | The guided tour open, spotlight on a control, card visible | Onboarding sells itself better than a paragraph about it. |
| `img/floating.png` | Panel floating over the graph, mid-resize from an edge | Answers "can I move it" before anyone asks. |

## Social preview

GitHub's repository social image is **1280×640**. A crop of
`difference.png` with the project name overlaid works: the drift pattern is
distinctive and reads at thumbnail size.

Set it under *Settings → General → Social preview*.

## Recording a GIF

One short loop pays for a paragraph of prose. The two worth recording:

1. **`V` on a node → the image appears in a buffer.** Four seconds. It is the
   core gesture and it looks like magic in motion.
2. **Scrubbing the timeline, then pausing into difference mode.** Shows the
   still and moving halves are the same tool.

Keep them under 4 MB or GitHub will be slow to load the page. `gifski` at
12 fps and 800 px wide lands about right.
