// Stand-in for the handful of three.js symbols EXRLoader.mjs imports.
// NukeViewer only ever calls EXRLoader.parse(), never load(), so the base
// class needs nothing beyond a constructor. The constants are only ever
// compared against each other inside the loader; the values below are the
// real three.js ones so the vendored file stays byte-identical.
// See vendor/exr/README.md.

export { DataUtils } from "./DataUtils.mjs";

export const FloatType = 1015;
export const HalfFloatType = 1016;
export const LinearFilter = 1006;
export const RGBAFormat = 1023;
export const RedFormat = 1028;
export const RGFormat = 1030;
export const LinearSRGBColorSpace = "srgb-linear";

/** Minimal base class. EXRLoader calls super(manager) and nothing else. */
export class DataTextureLoader {
  constructor(manager) {
    this.manager = manager;
    this.path = "";
    this.requestHeader = {};
    this.withCredentials = false;
  }
}
