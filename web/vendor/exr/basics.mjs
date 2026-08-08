// Minimal stand-ins for the two three.js helpers DataUtils.mjs imports.
// Both are one-liners in three.js; reproduced here so the vendored file needs
// no other part of the library. See vendor/exr/README.md.

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function warn(...args) {
  console.warn(...args);
}
