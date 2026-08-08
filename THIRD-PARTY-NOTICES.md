# Third-party notices

`LICENSE` is kept as the bare MIT text with nothing appended, because
GitHub's licence detection is exact-match: a single extra paragraph there
turns the repository's licence into "NOASSERTION" and the badge disappears.
The pointer to the bundled code lives here instead.

ComfyUI-NukeViewer is MIT licensed (see `LICENSE`). It redistributes the
third-party source below under `web/vendor/exr/`. All four licenses are
compatible with MIT and require their notices to travel with the source, which
is what this file is for. Technical details of what was vendored and what was
patched live in [`web/vendor/exr/README.md`](web/vendor/exr/README.md).

| File | Upstream project | License |
|---|---|---|
| `web/vendor/exr/EXRLoader.mjs` | [three.js](https://github.com/mrdoob/three.js) | MIT |
| `web/vendor/exr/DataUtils.mjs` | three.js | MIT |
| `web/vendor/exr/fflate.module.mjs` | [fflate](https://github.com/101arrowz/fflate) | MIT |
| Parts of `EXRLoader.mjs` derived from TinyEXR | [TinyEXR](https://github.com/syoyo/tinyexr) | BSD 3-Clause |
| Parts of `EXRLoader.mjs` derived from OpenEXR | [OpenEXR](https://github.com/AcademySoftwareFoundation/openexr) | BSD 3-Clause |

The two BSD 3-Clause notices — Syoyo Fujita's and Industrial Light & Magic's —
are preserved verbatim at the top of `EXRLoader.mjs`, exactly as upstream
three.js ships them. They are not duplicated here so that there is one
authoritative copy travelling with the code.

---

## three.js — MIT

```
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

---

## fflate — MIT

```
MIT License

Copyright (c) 2023 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

fflate's own header notice is also preserved at the top of
`web/vendor/exr/fflate.module.mjs`.
