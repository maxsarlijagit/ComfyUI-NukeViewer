"""
ComfyUI-NukeViewer 0.2.0-beta

Nuke-style viewer: buffers, auto-preview, pins, channels, EXR with AOVs,
and a persistent gallery.

This extension deliberately registers no nodes. Everything it does lives in
the frontend, reached by keyboard or by the node context menu, so nothing
shows up in the Add Node menu.
"""

# Single source of truth for the release version. The console banner in
# web/nukeviewer.js repeats it verbatim; keep both in step. LS_KEY there is
# a storage key, not a version string — never bump it alongside this.
__version__ = "0.2.0-beta"

# Intentionally empty: see the module docstring. ComfyUI requires both
# names to exist, but a UI-only extension has nothing to put in them.
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

# ComfyUI serves this directory and auto-imports *every* .js file under it
# as a frontend extension. That is why the bundled EXR decoder in
# web/vendor/exr/ uses the .mjs extension: it stays served but out of the
# auto-import glob, so 180 KB is only parsed once an EXR is opened.
WEB_DIRECTORY = "./web"

# The backend is optional. It adds persistent history, PNG metadata and the
# EXR file listing; without it the viewer still works. Swallowing the error
# keeps a backend bug from taking ComfyUI down with it — but it also means
# failures are quiet, so check the startup log before blaming the frontend.
try:
    from .nv_server import register_routes
    register_routes()
except Exception as e:  # no romper ComfyUI si algo falla
    print(f"[NukeViewer] backend no disponible: {e}")

__all__ = [
    "__version__",
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
]
