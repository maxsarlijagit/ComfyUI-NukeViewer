"""
NukeViewer - backend
Rutas HTTP para historial persistente y lectura de metadata embebida en PNG.
"""

import json
import os
import time
import traceback

from aiohttp import web

try:
    from server import PromptServer
except Exception:  # pragma: no cover
    PromptServer = None

try:
    import folder_paths
except Exception:  # pragma: no cover
    folder_paths = None


MAX_HISTORY = 2000

# Loaded from disk once, on first read, and treated as the source of truth
# from then on. Editing history.json by hand while ComfyUI is running will
# be overwritten by the next save.
_HISTORY_CACHE = None

# File listings. The bytes themselves are served by ComfyUI's own /view
# route, which has no extension allowlist, so we only enumerate here.
EXR_EXT = (".exr",)
MAX_EXR_LIST = 500

# Containers the browser can play, plus the animated stills ComfyUI writes
# (SaveAnimatedWEBP, SaveAnimatedPNG, VHS). A non-animated .webp or .gif
# lands here too and simply shows up as a one-frame clip.
VIDEO_EXT = (".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi",
             ".gif", ".webp", ".apng", ".avif")
MAX_VIDEO_LIST = 500

# Stills on disk, which is how anything ComfyUI *imported* rather than
# generated becomes reachable: the session history only knows about what it
# watched being made.
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp", ".bmp")
MAX_IMAGE_LIST = 800


# ---------------------------------------------------------------
# Where the store lives
# ---------------------------------------------------------------
def _user_dir():
    """Best available place to keep the history file.

    ComfyUI exposes its user directory differently across versions and
    launchers, so each candidate is tried in turn and the first writable
    one wins. The home-directory fallback exists so a read-only or
    relocated install still gets persistence instead of silently losing it.
    """
    candidates = []
    if folder_paths is not None:
        base = getattr(folder_paths, "base_path", None)
        if base:
            candidates.append(os.path.join(base, "user"))
        try:
            candidates.append(folder_paths.get_user_directory())
        except Exception:
            pass
    candidates.append(os.path.join(os.getcwd(), "user"))

    for c in candidates:
        if not c:
            continue
        try:
            d = os.path.join(c, "nukeviewer")
            os.makedirs(d, exist_ok=True)
            return d
        except Exception:
            continue
    d = os.path.join(os.path.expanduser("~"), ".nukeviewer")
    os.makedirs(d, exist_ok=True)
    return d


def _history_path():
    return os.path.join(_user_dir(), "history.json")


def _load_history():
    global _HISTORY_CACHE
    if _HISTORY_CACHE is not None:
        return _HISTORY_CACHE
    p = _history_path()
    if os.path.isfile(p):
        try:
            with open(p, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                _HISTORY_CACHE = data
                return _HISTORY_CACHE
        except Exception:
            print("[NukeViewer] history file is corrupt, starting empty")
    _HISTORY_CACHE = []
    return _HISTORY_CACHE


def _save_history(entries):
    global _HISTORY_CACHE
    _HISTORY_CACHE = entries[:MAX_HISTORY]
    try:
        with open(_history_path(), "w", encoding="utf-8") as f:
            json.dump(_HISTORY_CACHE, f, ensure_ascii=False)
    except Exception:
        print("[NukeViewer] could not write the history file")
        traceback.print_exc()


# ---------------------------------------------------------------
# Metadata de PNG
# ---------------------------------------------------------------
def _resolve_image_path(filename, subfolder, ftype):
    """Resolves a client-supplied filename to a path inside a ComfyUI dir.

    The filename arrives from the browser, so it is untrusted. Two guards
    apply: basename() drops any directory component, and the resolved path
    is checked to still sit under the base directory. Returns None rather
    than raising, so a bad request becomes a 404 instead of a stack trace.
    """
    if not filename:
        return None
    if folder_paths is None:
        return None

    try:
        base = folder_paths.get_directory_by_type(ftype or "output")
    except Exception:
        base = None
    if not base:
        return None

    # normalizar y bloquear traversal
    subfolder = (subfolder or "").replace("\\", "/").strip("/")
    filename = os.path.basename(filename)
    full = os.path.abspath(os.path.join(base, subfolder, filename))
    if not full.startswith(os.path.abspath(base)):
        return None
    return full if os.path.isfile(full) else None


def _summarize_prompt(prompt_obj):
    """Extrae los campos que importan de un prompt en formato API."""
    out = []
    if not isinstance(prompt_obj, dict):
        return out

    interesting = (
        "prompt", "text", "positive", "negative", "seed", "noise_seed",
        "steps", "cfg", "guidance", "denoise", "sampler_name", "scheduler",
        "ckpt_name", "unet_name", "lora_name", "model", "aspect_ratio",
        "width", "height", "upscale_method", "image",
    )

    for node_id, node in prompt_obj.items():
        if not isinstance(node, dict):
            continue
        cls = node.get("class_type", "?")
        inputs = node.get("inputs", {}) or {}
        fields = {}
        for k, v in inputs.items():
            if k in interesting and not isinstance(v, list):
                if isinstance(v, str) and len(v) > 900:
                    v = v[:900] + " ..."
                fields[k] = v
        if fields:
            out.append({
                "node_id": node_id,
                "class_type": cls,
                "fields": fields,
            })
    return out


def _read_png_metadata(path):
    try:
        from PIL import Image
    except Exception:
        return {"error": "Pillow no disponible"}

    try:
        with Image.open(path) as im:
            info = dict(getattr(im, "text", {}) or {})
            info.update({k: v for k, v in (im.info or {}).items()
                         if isinstance(v, str)})
            size = im.size
    except Exception as e:
        return {"error": f"no se pudo leer: {e}"}

    result = {
        "width": size[0],
        "height": size[1],
        "raw_keys": list(info.keys()),
    }

    prompt_raw = info.get("prompt")
    if prompt_raw:
        try:
            prompt_obj = json.loads(prompt_raw)
            result["summary"] = _summarize_prompt(prompt_obj)
        except Exception:
            result["summary"] = []

    # A1111 / otros
    if "parameters" in info:
        result["parameters"] = info["parameters"][:4000]

    result["has_workflow"] = "workflow" in info
    return result


# ---------------------------------------------------------------
# Listado de archivos
# ---------------------------------------------------------------
def _list_files(ftype, exts):
    """Enumerate files with the given extensions under a ComfyUI dir type."""
    if folder_paths is None:
        return []
    try:
        base = folder_paths.get_directory_by_type(ftype)
    except Exception:
        return []
    if not base or not os.path.isdir(base):
        return []

    base_abs = os.path.abspath(base)
    found = []
    for root, _dirs, files in os.walk(base_abs):
        rel = os.path.relpath(root, base_abs).replace("\\", "/")
        sub = "" if rel == "." else rel
        for name in files:
            if not name.lower().endswith(exts):
                continue
            try:
                st = os.stat(os.path.join(root, name))
            except OSError:
                continue
            found.append({
                "filename": name,
                "subfolder": sub,
                "type": ftype,
                "size": st.st_size,
                "ts": st.st_mtime,
                "abs": os.path.join(root, name),
            })
    found.sort(key=lambda e: e["ts"], reverse=True)
    return found


# ---------------------------------------------------------------
# Rutas
# ---------------------------------------------------------------
def register_routes():
    """Attaches the NukeViewer routes to ComfyUI's own aiohttp server.

    Called at import time. Bails out quietly when PromptServer is missing,
    which happens when this module is imported outside a running ComfyUI
    (tests, tooling) — there is nothing to attach to and that is fine.
    """
    if PromptServer is None or not hasattr(PromptServer, "instance"):
        print("[NukeViewer] PromptServer unavailable, routes skipped")
        return

    routes = PromptServer.instance.routes

    @routes.get("/nukeviewer/history")
    async def nv_get_history(request):
        return web.json_response({"entries": _load_history()})

    @routes.post("/nukeviewer/history")
    async def nv_post_history(request):
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "json invalido"}, status=400)

        new_entries = body.get("entries") or []
        if not isinstance(new_entries, list):
            return web.json_response(
                {"error": "entries debe ser lista"}, status=400
            )

        hist = list(_load_history())
        seen = {e.get("key") for e in hist if isinstance(e, dict)}
        added = 0
        for e in new_entries:
            if not isinstance(e, dict):
                continue
            key = e.get("key")
            if key and key in seen:
                continue
            e.setdefault("ts", time.time())
            hist.insert(0, e)
            if key:
                seen.add(key)
            added += 1

        _save_history(hist)
        return web.json_response({"ok": True, "added": added,
                                  "total": len(_HISTORY_CACHE)})

    @routes.delete("/nukeviewer/history")
    async def nv_clear_history(request):
        _save_history([])
        return web.json_response({"ok": True})

    @routes.get("/nukeviewer/meta")
    async def nv_meta(request):
        q = request.rel_url.query
        path = _resolve_image_path(
            q.get("filename"), q.get("subfolder"), q.get("type", "output")
        )
        if not path:
            return web.json_response(
                {"error": "archivo no encontrado"}, status=404
            )
        return web.json_response(_read_png_metadata(path))

    def _both_dirs(exts, limit):
        # ComfyUI can be started with --input-directory and
        # --output-directory pointing at the same folder, which would
        # otherwise list every file twice. Dedupe on the real path.
        entries = []
        seen = set()
        for e in _list_files("input", exts) + _list_files("output", exts):
            real = os.path.normcase(os.path.realpath(e.pop("abs")))
            if real in seen:
                continue
            seen.add(real)
            entries.append(e)

        entries.sort(key=lambda e: e["ts"], reverse=True)
        return entries[:limit]

    @routes.get("/nukeviewer/exr/list")
    async def nv_exr_list(request):
        return web.json_response({"entries": _both_dirs(EXR_EXT, MAX_EXR_LIST)})

    @routes.get("/nukeviewer/video/list")
    async def nv_video_list(request):
        return web.json_response(
            {"entries": _both_dirs(VIDEO_EXT, MAX_VIDEO_LIST)}
        )

    @routes.get("/nukeviewer/image/list")
    async def nv_image_list(request):
        return web.json_response(
            {"entries": _both_dirs(IMAGE_EXT, MAX_IMAGE_LIST)}
        )

    print("[NukeViewer] routes registered at /nukeviewer/*")
