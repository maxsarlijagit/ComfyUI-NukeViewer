import { app } from "../../scripts/app.js";
import * as NVEXR from "./nv_exr.mjs";

/* =================================================================
 * NukeViewer 0.2.1-beta for ComfyUI
 * -----------------------------------------------------------------
 * GLOBAL (always active)
 *   `          open / close
 *   V          connect the viewer to the selected node
 *   Shift+V    disconnect every injected auto-preview
 *
 * ONLY WITH THE VIEWER OPEN
 *   0 or M     MAIN — most recent generation
 *   1-9        buffer (binds the selected node, if there is one)
 *   P          pin
 *   W          wipe (toggle)   ·  Shift+W  momentary
 *   X          difference mode (A minus B)
 *   [ ]        difference gain / blend opacity
 *   O          cycle blend: over · add · multiply · screen
 *   Z 1:1 zoom · F fit · Y guides · H mirror · U curves
 *   Tab        swap A/B   ·  Shift+B  lock the B side
 *   R Shift+G B A   channel   ·   C  colour
 *   <- ->      previous / next frame   ·  Shift  jumps ten
 *   Space K    play / pause   ·  Home End  ends of the range
 *   Shift+I O  set the in / out point
 *   I info · E export · N to graph · G gallery · D mode · ? help · Esc
 * ================================================================= */

// Single source for the release version: the console banner and the brand
// bar both read it, and __init__.py carries the same string.
const NV_VERSION = "0.2.1-beta";

// Authorship, shown in the brand bar at the bottom of the panel.
const NV_AUTHOR = "Max Sarlija";
const NV_EMAIL = "hello@maxsarlija.com";
const NV_REPO = "https://github.com/maxsarlijagit/ComfyUI-NukeViewer";
// Extra contact rows, rendered in order. Each is {label, href}; an entry
// with no href renders as plain text.
const NV_LINKS = [{ label: "GitHub ↗", href: NV_REPO }];

const NUM_BUFFERS = 9;

// Storage keys, not version strings. Renaming either one silently wipes
// that state for every existing user: loadLocal() reads the new key, finds
// nothing, and falls back to defaults without a word. If the stored shape
// has to change, migrate inside loadLocal() instead of renaming.
const LS_KEY = "nukeviewer.v4";
const LS_FAV = "nukeviewer.fav.v1";

const MEM_HISTORY = 400;

// Slot numbering: 0 is MAIN, 1..NUM_BUFFERS are the buffers, and anything
// at or above PIN_SLOT_BASE is a pin. Keeping pins in the same numeric
// space lets selectSlot, resolveSlot and the tab strip treat every kind of
// slot uniformly.
const PIN_SLOT_BASE = 100;

const BLENDS = ["over", "difference", "add", "multiply", "screen"];

// What the gallery lists. The button cycles through them in this order and
// shows the current one, so the label is the state.
const GAL_SOURCES = ["hist", "img", "exr", "vid"];
const GAL_LABEL = { hist: "HIST", img: "IMG", exr: "EXR", vid: "VID" };

// The tilde is not decoration: filmic and agx are analytic approximations
// of transforms whose reference implementations are a LUT and an OCIO
// config. Saying so in the label is cheaper than an argument later.
const VIEW_LABEL = {
  srgb: "sRGB", rec709: "Rec.709", filmic: "Filmic ~", agx: "AgX ~", raw: "raw γ",
};
const CLIP_MODES = ["off", "clip", "false"];

/**
 * The guided tour, as content rather than code.
 *
 * Both languages live here side by side instead of in the STRINGS table:
 * these are paragraphs, not labels, and thirteen steps would add fifty-two
 * keys to a table meant for short UI text. The rule the table exists to
 * enforce — never a hardcoded string in one language — still holds, since
 * every step carries both.
 *
 *   target  key in the ui object to spotlight; a step whose target is not
 *           on screen is skipped rather than pointing at nothing
 *   opens   panel to open for the duration of the step, restored on exit
 */
const TOUR = [
  {
    target: "tabs",
    es: ["Buffers", "Nueve buffers numerados más MAIN. Seleccioná un nodo en el grafo y apretá 1–9 para asignarlo; después cambiás de buffer con esas mismas teclas. Los buffers guardan IDs de nodo, no imágenes, así que se refrescan solos cuando volvés a correr el grafo."],
    en: ["Buffers", "Nine numbered buffers plus MAIN. Select a node in the graph and press 1–9 to bind it, then switch between them with the same keys. Buffers hold node IDs rather than images, so a re-run refreshes all of them at once."],
  },
  {
    target: "btnConnect",
    es: ["Conectar (V)", "Con un nodo seleccionado, V le engancha un PreviewImage a su salida IMAGE y lo manda a un buffer libre. Sirve para ver resultados intermedios que nunca tuvieron preview. Shift+V desconecta todos los que hayas inyectado."],
    en: ["Connect (V)", "With a node selected, V wires a PreviewImage to its IMAGE output and assigns it to a free buffer — the way to see intermediate results that never had a preview. Shift+V disconnects every one you injected."],
  },
  {
    target: "btnWipe",
    es: ["Comparar", "W corta con un wipe entre el buffer actual y el anterior; click derecho sobre el botón cambia el eje. X es modo diferencia: lo que no cambió queda negro. O cicla los blends y [ ] amplifica la diferencia hasta ×20."],
    en: ["Compare", "W wipes between the current buffer and the previous one; right-click the button to flip the axis. X is difference mode: whatever didn't change goes black. O cycles blends, and [ ] amplifies the difference up to ×20."],
  },
  {
    target: "btnLockB",
    es: ["Lado B fijo", "Por defecto el lado B es el slot del que venís, así que cambia solo al navegar. Shift+B lo clava en un slot y lo deja ahí como referencia. Tab intercambia A y B."],
    en: ["Locked B side", "By default the B side is the slot you came from, so it changes as you navigate. Shift+B pins one slot there as a fixed reference. Tab swaps A and B."],
  },
  {
    target: "viewSel",
    es: ["Vista y saturación", "La transformada de display convierte el float lineal en algo mirable: sRGB, Rec.709, Filmic o AgX. Sólo se habilita sobre EXR, porque en 8 bits no queda rango que transformar. La saturación, en cambio, anda en todo."],
    en: ["View and saturation", "The display transform turns linear float into something you can look at: sRGB, Rec.709, Filmic or AgX. It only enables on EXR, because 8-bit has no range left to transform. Saturation works everywhere."],
  },
  {
    target: "btnCurves",
    opens: "curves",
    es: ["Curvas (U)", "RGB maestro más una curva por canal. Click agrega un punto, arrastrar lo mueve, click derecho lo borra. Interpolación monótona, así que no se pasa de largo entre puntos cercanos. Funciona sobre EXR, PNG y cuadros de video."],
    en: ["Curves (U)", "A master RGB curve plus one per channel. Click adds a point, drag moves it, right-click deletes it. Monotone interpolation, so it never overshoots between close points. Works on EXR, PNG and video frames alike."],
  },
  {
    target: "btnClip",
    es: ["Recorte y falso color", "Shift+C cicla entre apagado, rayas de recorte y falso color. Sobre EXR el recorte marca lo que pasa de 1.0 — dato que existe de verdad. Sobre 8 bits marca lo que ya está pegado a 255. La escala del falso color está en la ayuda."],
    en: ["Clipping and false colour", "Shift+C cycles off, clipping stripes and false colour. On EXR, clipping marks what goes above 1.0 — data that genuinely exists. On 8-bit it marks what is already pinned at 255. The false-colour scale is in the help panel."],
  },
  {
    target: "tlWrap",
    es: ["Timeline", "Cualquier slot con más de un cuadro la muestra: batch de imágenes, mp4 o WebP animado, el transporte es el mismo. Espacio reproduce, las flechas van cuadro a cuadro, Shift+I y Shift+O marcan el rango. Pausá para comparar y medir."],
    en: ["Timeline", "Any slot with more than one frame shows it: an image batch, an mp4, an animated WebP — same transport. Space plays, the arrows step frame by frame, Shift+I and Shift+O set the range. Pause to compare and measure."],
  },
  {
    target: "side",
    es: ["Galería", "El botón de fuente cicla historial, imágenes en disco, EXR y video. Las tarjetas cuyo archivo ya no existe se ocultan solas sin borrar el historial. Podés soltar archivos sobre el panel para importarlos a input/."],
    en: ["Gallery", "The source button cycles history, images on disk, EXR and video. Cards whose file no longer exists hide themselves without touching the history. You can drop files onto the panel to import them into input/."],
  },
  {
    target: "btnGraph",
    es: ["Al grafo (N)", "Mete lo que estás viendo en el workflow abierto como un nodo LoadImage funcional, ya seleccionado. Sobre un video pausado sube el cuadro congelado. Con el botón de export, ⤓, guardás la comparación como PNG."],
    en: ["To the graph (N)", "Drops what you're looking at into the open workflow as a working LoadImage node, already selected. On a paused video it uploads the frozen frame. The export button, ⤓, saves the comparison as a PNG."],
  },
  {
    target: "btnMode",
    es: ["Disposición", "D cicla acoplado, flotante y pantalla completa; doble click en la barra hace lo mismo. Acoplado es un dock real: el canvas del grafo cede el ancho en vez de quedar tapado. Flotante se redimensiona desde cualquier borde."],
    en: ["Layout", "D cycles docked, floating and fullscreen; double-clicking the toolbar does the same. Docked is a real dock: the graph canvas gives up the width instead of being covered. Floating resizes from any edge."],
  },
  {
    target: "btnUi",
    es: ["Tamaño de interfaz", "Click agranda texto e iconos, click derecho los achica. Escala sólo el panel: la imagen queda intacta, porque escalarla junto con la interfaz convertiría en mentira cada medición de píxel."],
    en: ["Interface size", "Click makes text and icons bigger, right-click makes them smaller. It scales the panel only: the image is left alone, because scaling it along with the chrome would make every pixel measurement a lie."],
  },
  {
    target: "btnHelp",
    es: ["Listo", "El signo de pregunta abre la lista completa de atajos, incluida la escala del falso color. El código y las novedades están en GitHub — el link está abajo, en la barra de firma."],
    en: ["That's it", "The question mark opens the full shortcut list, including the false-colour scale. The code and what's new live on GitHub — the link is in the signature bar at the bottom."],
  },
];

// =================================================================
// i18n
// =================================================================
const STRINGS = {
  es: {
    selectNode: "Seleccioná un nodo primero",
    noImageOut: "Ese nodo no tiene salida IMAGE",
    noPreview: "No se pudo crear PreviewImage",
    noQueue: "No se pudo encolar",
    viewerTo: (n) => `Viewer → ${n}`,
    toBuffer: (n) => `${n} → buffer`,
    disconnected: (n) => `${n} viewer(s) desconectado(s)`,
    noneConnected: "No había viewers conectados",
    nothingToPin: "Nada para pinear",
    pinned: "Pineado — no se actualiza al re-ejecutar",
    pinnedAs: "Fijado como pin",
    pinDeleted: "pin borrado",
    cantRead: "No se puede leer la imagen",
    nothingExport: "Nada para exportar",
    cantLoad: "No se pudo cargar",
    cantLoadB: "No se pudo cargar B",
    exported: "Exportado",
    oneToOne: "1:1 — píxel real",
    popoutBrowser: "Desktop no permite ventanas aparte — abriendo en el navegador",
    popoutCopied: "Desktop bloqueó la ventana — dirección copiada al portapapeles",
    gain: (g) => `Ganancia ×${g}`,
    opacity: (p) => `Opacidad ${p}%`,
    mainEmpty: "MAIN — sin generaciones aún",
    bufEmpty: (i) => `buffer ${i} vacío — seleccioná un nodo y apretá ${i}`,
    noImage: (n) => `${n} — sin imagen`,
    confirmClear: "¿Vaciar todo el historial?",
    all: (n) => `todos (${n})`,
    today: "HOY",
    yesterday: "AYER",
    sendToBuffer: (i) => `Mandar a buffer ${i}`,
    unfav: "Quitar de favoritos",
    fav: "Marcar favorito",
    metaNoFile: "sin archivo asociado",
    metaReading: "leyendo…",
    metaNone: "no disponible",
    metaNoWorkflow: "Sin workflow embebido.",
    // exr
    exrNoLayers: "El EXR no tiene capas legibles",
    exrLoading: (n) => `${n} — decodificando…`,
    exrError: (n, m) => `${n} — no se pudo abrir: ${m}`,
    exposure: (v) => `Exposición ${v} stops`,
    gammaView: (g) => `Gamma ${g}`,
    tExrSrc: "Listar EXR de input/ y output/",
    tLayer: "Capa / AOV",
    tExposure: "Exposición en stops (, .) — click para resetear",
    exrNoFiles: "Sin archivos .exr en input/ ni output/",
    // botones
    bConnect: "Conectar", bWipe: "Wipe", bDiff: "Diff", bFit: "Fit",
    tConnect: "Conectar viewer al nodo seleccionado (V)",
    tWipe: "Wipe A/B (W)", tDiff: "Modo diferencia (X)", tBlend: "Blend mode (O)",
    tPin: "Pin (P)", tInfo: "Metadata (I)", tExp: "Exportar A/B (E)",
    tGal: "Galería (G)", t11: "Zoom 1:1 (Z)", tFit: "Fit (F)",
    tHelp: "Atajos (?)", tMode: "Dock · Flotante · Fullscreen (D)",
    tPop: "Ventana aparte — en Desktop abre el navegador", tClose: "Cerrar",
    tFav: "Solo favoritos", tClear: "Vaciar historial",
    tColor: "Color (C)", tChan: (c) => `Canal ${c}`,
    tPinTab: "Pin — click derecho para borrar",
    tMain: "MAIN — último generado",
    tBufEmpty: (i) => `buffer ${i} vacío`,
    tLang: "English",
    ctxConnect: "Conectar viewer (auto-preview)",
    // video y timeline
    tPlay: "Reproducir · pausa (Espacio o K)",
    tLoop: "Repetir",
    tMute: "Audio",
    tFps: "Cuadros por segundo",
    tIn: "Marcar entrada (Shift+I)",
    tOut: "Marcar salida (Shift+O)",
    tTrack: "Click o arrastrá para ir a un cuadro · click derecho: rango completo",
    tSrc: "Fuente: historial · imágenes en disco · EXR · video",
    tBroken: "Ocultar tarjetas rotas · click derecho: volver a chequear",
    brokenHidden: "Se ocultan las imágenes que ya no están en disco",
    brokenShown: "Se muestran también las rotas",
    brokenRecheck: "Rechequeando archivos",
    brokenCount: (n) => `${n} oculta(s) por archivo faltante`,
    dropped: (n) => `${n} archivo(s) importado(s) a input/nukeviewer/`,
    dropNone: "Ningún archivo compatible en lo que soltaste",
    vidLoading: "Abriendo video…",
    vidError: (m) => `No se pudo abrir el video: ${m}`,
    vidPlaying: "Reproduciendo — pausá para comparar y medir",
    vidNoDecoder: "Este navegador no puede decodificar WebP/GIF animado",
    vidNoFiles: "Sin archivos de video en input/ ni output/",
    fpsGuess: (n) => `fps estimado en ${n} — editable en la timeline`,
    rangeFull: "Rango completo",
    frameOff: "El contenedor entregó otro cuadro — este es el real",
    // color
    tView: "Transformada de display — sólo sobre float",
    tViewFloatOnly: "Sólo sobre EXR: en 8 bits no hay rango que transformar",
    tCurves: "Curvas de color (U)",
    tCurveCh: "Canal que edita la curva",
    tCurveReset: "Reiniciar esta curva · click derecho: todas",
    bReset: "Reset",
    curveHint: "Click para agregar un punto · arrastrá para moverlo · " +
      "click derecho sobre un punto para borrarlo. Los extremos sólo suben y bajan.",
    tSat: "Saturación, aplicada en luz lineal",
    tClip: "Recorte y falso color (Shift+C)",
    viewSet: (n) => `Vista: ${n}`,
    clipOff: "Recorte: apagado",
    clipZebra: "Recorte: rojo sobre 1.0, azul bajo 0.0",
    clipFalse: "Falso color — la escala está en la ayuda (?)",
    gammaRawOnly: "La gamma sólo aplica con la vista raw",
    // to the graph
    tGraph: "Llevar al grafo como LoadImage (N)",
    graphSent: (n) => `LoadImage agregado: ${n}`,
    graphNoExr: "LoadImage no lee EXR — exportá un PNG primero (E)",
    graphNoNode: "No se pudo crear el nodo LoadImage",
    graphUpFail: "No se pudo copiar el archivo a input/",
    brandRole: "desarrollo y diseño de NukeViewer",
    // herramientas de compositor
    tLockB: "Fijar este slot como lado B (Shift+B)",
    tSwap: "Intercambiar A y B (Tab)",
    tZoom: "Zoom — click cicla 25/50/100/200/400 · click derecho: fit",
    tGuides: "Guías: tercios · zonas seguras · grilla (Y)",
    tFlip: "Espejar horizontal (H) · click derecho: vertical",
    tUiScale: "Texto e iconos más grandes · click derecho: más chicos",
    bTour: "Guía",
    tTour: "Recorrido guiado por el panel",
    bTourPrev: "◀ Atrás",
    bTourNext: "Siguiente ▶",
    bTourPause: "❚❚ Pausa",
    bTourPlay: "▶ Seguir",
    tTourPrev: "Paso anterior (←)",
    tTourNext: "Paso siguiente (→ o click en cualquier lado)",
    tTourPause: "Pausar o seguir el avance automático (Espacio)",
    tTourEnd: "Cerrar la guía (Esc)",
    tourHint: "← → navegan · Espacio pausa · Esc sale",
    tourLast: "Terminar ✓",
    tWipeVert: "Click derecho: wipe vertical / horizontal",
    lockBOn: (n) => `Lado B fijo en ${n}`,
    lockBOff: "Lado B vuelve a seguir la navegación",
    swapped: "A ⇄ B",
    noB: "No hay un lado B distinto para intercambiar",
    guidesSet: (n) => `Guías: ${n}`,
    guidesOff: "sin guías",
    guidesThirds: "tercios",
    guidesSafe: "zonas seguras",
    guidesGrid: "grilla",
    flipOn: "Espejado horizontal",
    flipOff: "Espejado horizontal apagado",
    flopOn: "Espejado vertical",
    flopOff: "Espejado vertical apagado",
    wipeVert: "Wipe vertical",
    wipeHoriz: "Wipe horizontal",
    uiScaleSet: (n) => `Interfaz al ${n}%`,
    copied: "Vista copiada al portapapeles",
    copyFail: "No se pudo copiar al portapapeles",
    // ayuda
    helpTitle: "NukeViewer — atajos",
    helpFoot: "Click derecho en un nodo → NukeViewer ▸ para conectar sin teclado. " +
      "Click derecho en una miniatura para mandarla a un buffer.",
    help: [
      ["GLOBAL — funcionan siempre", [
        ["`", "Abrir / cerrar el viewer"],
        ["V", "Conectar viewer al nodo seleccionado"],
        ["Shift + V", "Desconectar todos los auto-preview"],
      ]],
      ["BUFFERS", [
        ["0  ·  M", "MAIN — último generado, automático"],
        ["1 – 9", "Buffer. Asigna si hay un nodo seleccionado"],
        ["P", "Pin — congela la vista, no se actualiza"],
        ["← →", "Scrub de batch"],
      ]],
      ["COMPARACIÓN", [
        ["W", "Wipe A/B — toggle"],
        ["Shift + W", "Wipe momentáneo"],
        ["Click der. en Wipe", "Wipe vertical u horizontal"],
        ["Shift + B", "Fijar el lado B — deja de seguir la navegación"],
        ["Tab", "Intercambiar A y B"],
        ["X", "Modo diferencia (A menos B)"],
        ["O", "Ciclar blend: over · add · multiply · screen"],
        ["[  ]", "Ganancia de diferencia / opacidad"],
        ["E", "Exportar comparación como PNG"],
      ]],
      ["VISTA", [
        ["Z", "Zoom 1:1 — píxel real"],
        ["F", "Fit a pantalla"],
        ["Y", "Guías: tercios → zonas seguras → grilla"],
        ["H · Shift+H", "Espejar horizontal / vertical"],
        ["A (barra)", "Texto e iconos más grandes · click derecho: más chicos"],
        ["Rueda", "Zoom"],
        ["Arrastrar", "Pan"],
        ["R · Shift+G · B · A", "Aislar canal"],
        ["C", "Volver a color"],
      ]],
      ["EXR", [
        [",  .", "Exposición ∓0.5 stops"],
        ["Shift + ,  .", "Gamma de vista"],
        ["EXR", "Botón de galería: lista los .exr de input/ y output/"],
        ["Capa", "Selector de AOV en la barra, cuando el slot es un EXR"],
        ["Sonda", "Sobre un EXR muestra el float real, negativos incluidos"],
      ]],
      ["COLOR", [
        ["U", "Panel de curvas — RGB maestro y por canal"],
        ["Sat", "Saturación en luz lineal · anda en EXR, PNG y video"],
        ["Shift + C", "Recorte → falso color → apagado"],
        ["Recorte", "Rojo: sobre 1.0 (o pegado a 255) · Azul: bajo 0.0"],
        ["Vista", "sRGB · Rec.709 · Filmic · AgX · raw — sólo sobre EXR"],
      ]],
      ["FALSO COLOR — escala en stops", [
        ["negro", "bajo −7 EV"],
        ["azul", "−7 a −4 EV — sombras profundas"],
        ["celeste", "−4 a −2 EV — sombras"],
        ["verde", "−2 a −1 EV"],
        ["lima", "−1 a −0.5 EV"],
        ["amarillo", "−0.5 a +0.5 EV — gris medio"],
        ["naranja", "+0.5 a +1.5 EV — altas luces"],
        ["rojo", "+1.5 a +2.5 EV — al borde"],
        ["blanco", "sobre +2.5 EV — fuera de rango"],
      ]],
      ["VIDEO Y SECUENCIAS", [
        ["Espacio · K", "Reproducir / pausa. Espacio sólo con el mouse sobre el viewer"],
        ["← →", "Cuadro anterior / siguiente"],
        ["Shift + ← →", "Saltar 10 cuadros"],
        ["Inicio · Fin", "Primer / último cuadro del rango"],
        ["Shift + I  ·  O", "Marcar entrada / salida del rango"],
        ["Pausa", "Diferencia, sonda, canales y export sólo con el video pausado"],
      ]],
      ["PANELES", [
        ["G", "Galería"],
        ["N", "Llevar al grafo como LoadImage"],
        ["I", "Metadata del PNG"],
        ["D", "Ciclar dock → flotante → fullscreen"],
        ["Barra", "En flotante, arrastrala para mover el panel"],
        ["?", "Esta ayuda"],
        ["Esc", "Cerrar"],
      ]],
    ],
  },

  en: {
    selectNode: "Select a node first",
    noImageOut: "That node has no IMAGE output",
    noPreview: "Could not create PreviewImage",
    noQueue: "Could not queue the prompt",
    viewerTo: (n) => `Viewer → ${n}`,
    toBuffer: (n) => `${n} → buffer`,
    disconnected: (n) => `${n} viewer(s) disconnected`,
    noneConnected: "No viewers were connected",
    nothingToPin: "Nothing to pin",
    pinned: "Pinned — will not update on re-run",
    pinnedAs: "Pinned",
    pinDeleted: "pin deleted",
    cantRead: "Cannot read the image",
    nothingExport: "Nothing to export",
    cantLoad: "Could not load",
    cantLoadB: "Could not load B",
    exported: "Exported",
    oneToOne: "1:1 — actual pixels",
    popoutBrowser: "Desktop cannot open separate windows — opening in your browser",
    popoutCopied: "Desktop blocked the window — address copied to the clipboard",
    gain: (g) => `Gain ×${g}`,
    opacity: (p) => `Opacity ${p}%`,
    mainEmpty: "MAIN — nothing generated yet",
    bufEmpty: (i) => `buffer ${i} empty — select a node and press ${i}`,
    noImage: (n) => `${n} — no image`,
    confirmClear: "Clear the entire history?",
    all: (n) => `all (${n})`,
    today: "TODAY",
    yesterday: "YESTERDAY",
    sendToBuffer: (i) => `Send to buffer ${i}`,
    unfav: "Remove from favorites",
    fav: "Mark as favorite",
    metaNoFile: "no file associated",
    metaReading: "reading…",
    metaNone: "not available",
    metaNoWorkflow: "No embedded workflow.",
    exrNoLayers: "The EXR has no readable layers",
    exrLoading: (n) => `${n} — decoding…`,
    exrError: (n, m) => `${n} — could not open: ${m}`,
    exposure: (v) => `Exposure ${v} stops`,
    gammaView: (g) => `Gamma ${g}`,
    tExrSrc: "List EXR files from input/ and output/",
    tLayer: "Layer / AOV",
    tExposure: "Exposure in stops (, .) — click to reset",
    exrNoFiles: "No .exr files in input/ or output/",
    bConnect: "Connect", bWipe: "Wipe", bDiff: "Diff", bFit: "Fit",
    tConnect: "Connect viewer to selected node (V)",
    tWipe: "Wipe A/B (W)", tDiff: "Difference mode (X)", tBlend: "Blend mode (O)",
    tPin: "Pin (P)", tInfo: "Metadata (I)", tExp: "Export A/B (E)",
    tGal: "Gallery (G)", t11: "Zoom 1:1 (Z)", tFit: "Fit (F)",
    tHelp: "Shortcuts (?)", tMode: "Dock · Floating · Fullscreen (D)",
    tPop: "Separate window — opens the browser on Desktop", tClose: "Close",
    tFav: "Favorites only", tClear: "Clear history",
    tColor: "Color (C)", tChan: (c) => `${c} channel`,
    tPinTab: "Pin — right click to delete",
    tMain: "MAIN — latest generated",
    tBufEmpty: (i) => `buffer ${i} empty`,
    tLang: "Español",
    ctxConnect: "Connect viewer (auto-preview)",
    // video and timeline
    tPlay: "Play · pause (Space or K)",
    tLoop: "Loop",
    tMute: "Audio",
    tFps: "Frames per second",
    tIn: "Set in point (Shift+I)",
    tOut: "Set out point (Shift+O)",
    tTrack: "Click or drag to seek · right-click for the full range",
    tSrc: "Source: history · images on disk · EXR · video",
    tBroken: "Hide broken cards · right-click: check again",
    brokenHidden: "Hiding images that are no longer on disk",
    brokenShown: "Showing broken ones too",
    brokenRecheck: "Re-checking files",
    brokenCount: (n) => `${n} hidden — file missing`,
    dropped: (n) => `${n} file(s) imported into input/nukeviewer/`,
    dropNone: "Nothing compatible in what you dropped",
    vidLoading: "Opening video…",
    vidError: (m) => `Could not open the video: ${m}`,
    vidPlaying: "Playing — pause to compare and measure",
    vidNoDecoder: "This browser cannot decode animated WebP/GIF",
    vidNoFiles: "No video files in input/ or output/",
    fpsGuess: (n) => `fps measured at ${n} — editable in the timeline`,
    rangeFull: "Full range",
    frameOff: "The container returned a different frame — this is the real one",
    // colour
    tView: "Display transform — float only",
    tViewFloatOnly: "EXR only: 8-bit has no range left to transform",
    tCurves: "Colour curves (U)",
    tCurveCh: "Channel the curve edits",
    tCurveReset: "Reset this curve · right-click: all of them",
    bReset: "Reset",
    curveHint: "Click to add a point · drag to move it · right-click a point " +
      "to delete it. The end points only move up and down.",
    tSat: "Saturation, applied in linear light",
    tClip: "Clipping and false colour (Shift+C)",
    viewSet: (n) => `View: ${n}`,
    clipOff: "Clipping: off",
    clipFalse: "False colour — the scale is in the help panel (?)",
    clipZebra: "Clipping: red above 1.0, blue below 0.0",
    gammaRawOnly: "Gamma only applies to the raw view",
    // to the graph
    tGraph: "Send to the graph as LoadImage (N)",
    graphSent: (n) => `LoadImage added: ${n}`,
    graphNoExr: "LoadImage cannot read EXR — export a PNG first (E)",
    graphNoNode: "Could not create the LoadImage node",
    graphUpFail: "Could not copy the file into input/",
    brandRole: "developer and designer of NukeViewer",
    // compositor tools
    tLockB: "Lock this slot as the B side (Shift+B)",
    tSwap: "Swap A and B (Tab)",
    tZoom: "Zoom — click cycles 25/50/100/200/400 · right-click: fit",
    tGuides: "Guides: thirds · safe areas · grid (Y)",
    tFlip: "Mirror horizontally (H) · right-click: vertically",
    tUiScale: "Bigger text and icons · right-click: smaller",
    bTour: "Guide",
    tTour: "Guided tour of the panel",
    bTourPrev: "◀ Back",
    bTourNext: "Next ▶",
    bTourPause: "❚❚ Pause",
    bTourPlay: "▶ Resume",
    tTourPrev: "Previous step (←)",
    tTourNext: "Next step (→, or click anywhere)",
    tTourPause: "Pause or resume the auto-advance (Space)",
    tTourEnd: "Close the guide (Esc)",
    tourHint: "← → navigate · Space pauses · Esc exits",
    tourLast: "Finish ✓",
    tWipeVert: "Right-click: vertical / horizontal wipe",
    lockBOn: (n) => `B side locked to ${n}`,
    lockBOff: "B side follows navigation again",
    swapped: "A ⇄ B",
    noB: "There is no different B side to swap with",
    guidesSet: (n) => `Guides: ${n}`,
    guidesOff: "off",
    guidesThirds: "thirds",
    guidesSafe: "safe areas",
    guidesGrid: "grid",
    flipOn: "Mirrored horizontally",
    flipOff: "Horizontal mirror off",
    flopOn: "Mirrored vertically",
    flopOff: "Vertical mirror off",
    wipeVert: "Vertical wipe",
    wipeHoriz: "Horizontal wipe",
    uiScaleSet: (n) => `Interface at ${n}%`,
    copied: "View copied to the clipboard",
    copyFail: "Could not copy to the clipboard",
    helpTitle: "NukeViewer — shortcuts",
    helpFoot: "Right click a node → NukeViewer ▸ to connect without the keyboard. " +
      "Right click a thumbnail to send it to a buffer.",
    help: [
      ["GLOBAL — always active", [
        ["`", "Open / close the viewer"],
        ["V", "Connect viewer to selected node"],
        ["Shift + V", "Disconnect all auto-previews"],
      ]],
      ["BUFFERS", [
        ["0  ·  M", "MAIN — latest generated, automatic"],
        ["1 – 9", "Buffer. Assigns if a node is selected"],
        ["P", "Pin — freezes the view, never updates"],
        ["← →", "Scrub through a batch"],
      ]],
      ["COMPARISON", [
        ["W", "Wipe A/B — toggle"],
        ["Shift + W", "Momentary wipe"],
        ["Right-click Wipe", "Vertical or horizontal wipe"],
        ["Shift + B", "Lock the B side — stops following navigation"],
        ["Tab", "Swap A and B"],
        ["X", "Difference mode (A minus B)"],
        ["O", "Cycle blend: over · add · multiply · screen"],
        ["[  ]", "Difference gain / opacity"],
        ["E", "Export comparison as PNG"],
      ]],
      ["VIEW", [
        ["Z", "Zoom 1:1 — actual pixels"],
        ["F", "Fit to screen"],
        ["Y", "Guides: thirds → safe areas → grid"],
        ["H · Shift+H", "Mirror horizontally / vertically"],
        ["A (toolbar)", "Bigger text and icons · right-click: smaller"],
        ["Wheel", "Zoom"],
        ["Drag", "Pan"],
        ["R · Shift+G · B · A", "Isolate channel"],
        ["C", "Back to color"],
      ]],
      ["EXR", [
        [",  .", "Exposure ∓0.5 stops"],
        ["Shift + ,  .", "View gamma"],
        ["EXR", "Gallery button: lists .exr files from input/ and output/"],
        ["Layer", "AOV picker in the bar, when the slot holds an EXR"],
        ["Probe", "Over an EXR it reports real float, negatives included"],
      ]],
      ["COLOUR", [
        ["U", "Curve panel — master RGB and per channel"],
        ["Sat", "Saturation in linear light · works on EXR, PNG and video"],
        ["Shift + C", "Clipping → false colour → off"],
        ["Clipping", "Red: above 1.0 (or pinned at 255) · Blue: below 0.0"],
        ["View", "sRGB · Rec.709 · Filmic · AgX · raw — EXR only"],
      ]],
      ["FALSE COLOUR — the scale, in stops", [
        ["black", "below −7 EV"],
        ["blue", "−7 to −4 EV — deep shadow"],
        ["cyan", "−4 to −2 EV — shadow"],
        ["green", "−2 to −1 EV"],
        ["lime", "−1 to −0.5 EV"],
        ["yellow", "−0.5 to +0.5 EV — mid grey"],
        ["orange", "+0.5 to +1.5 EV — highlights"],
        ["red", "+1.5 to +2.5 EV — on the edge"],
        ["white", "above +2.5 EV — out of range"],
      ]],
      ["VIDEO AND SEQUENCES", [
        ["Space · K", "Play / pause. Space only while the pointer is over the viewer"],
        ["← →", "Previous / next frame"],
        ["Shift + ← →", "Jump 10 frames"],
        ["Home · End", "First / last frame of the range"],
        ["Shift + I  ·  O", "Set the in / out point"],
        ["Paused", "Difference, probe, channels and export need the video paused"],
      ]],
      ["PANELS", [
        ["G", "Gallery"],
        ["N", "Send to the graph as LoadImage"],
        ["I", "PNG metadata"],
        ["D", "Cycle dock → floating → fullscreen"],
        ["Toolbar", "In floating mode, drag it to move the panel"],
        ["?", "This help"],
        ["Esc", "Close"],
      ]],
    ],
  },
};

const LS_LANG = "nukeviewer.lang";

function detectLang() {
  try {
    const saved = localStorage.getItem(LS_LANG);
    if (saved === "es" || saved === "en") return saved;
  } catch (e) {}
  const nav = (navigator.language || "en").toLowerCase();
  return nav.startsWith("es") ? "es" : "en";
}

let LANG = detectLang();

/** Looks a string up. If the entry is a function, applies it to the args. */
function T(key, ...args) {
  const dict = STRINGS[LANG] || STRINGS.en;
  const v = dict[key] !== undefined ? dict[key] : STRINGS.en[key];
  return typeof v === "function" ? v(...args) : v;
}

function setLang(l) {
  LANG = l === "es" ? "es" : "en";
  try { localStorage.setItem(LS_LANG, LANG); } catch (e) {}
  relabelUI();
  if (state.visible) { renderGallery(); requestRender(); }
}

function toggleLang() { setLang(LANG === "es" ? "en" : "es"); }


/**
 * All viewer state. `current` and `previous` are the heart of it: every
 * comparison (wipe, difference, blend) is current-against-previous, and
 * `previous` is set implicitly by selectSlot whenever you change slots.
 * `previous` is implicit unless `lockB` overrides it — see bSlot().
 */
const state = {
  // Index = slot number, value = node ID. Storing IDs rather than images
  // is what makes buffers refresh by themselves on a re-run.
  buffers: new Array(NUM_BUFFERS + 1).fill(null),
  pins: [],
  history: [],
  favs: {},                 // key -> true
  current: 0,
  previous: 0,
  galleryView: null,
  filterNode: "",
  favOnly: false,
  visible: false,
  mode: "docked",           // docked | floating | fullscreen | popout
  galleryOpen: true,
  infoOpen: false,
  helpOpen: false,
  dockWidth: 560,
  // Floating window geometry, in viewport pixels. Clamped on every apply so
  // a panel parked off-screen on a big monitor comes back on a small one.
  float: { x: 90, y: 70, w: 940, h: 640 },
  // comparacion
  wipe: false,              // toggle persistente
  wipeMomentary: false,
  wipeX: 0.5,
  wipeVert: false,          // el wipe corta horizontal o vertical
  // The B side is normally whatever slot you came from. Locking it makes
  // one slot the reference and leaves it there while you move around —
  // which is the difference between glancing and actually matching.
  lockB: null,              // null = el slot anterior
  flipX: false,
  flipY: false,
  guides: "off",            // off | thirds | safe | grid
  uiScale: 1,               // escala de texto e iconos del panel
  seenTour: false,          // la guia se abre sola una sola vez
  blend: "over",            // over | difference | add | multiply | screen
  gain: 1,                  // ganancia diff / opacidad blend
  channel: "rgb",
  // THE playhead, shared by every frame source: an IMAGE batch, a video
  // container, an animated WebP. Deliberately global rather than per-slot,
  // so switching buffers keeps you on the same frame — which is the whole
  // point when the two buffers are two renders of the same shot. Each
  // source clamps it to its own length.
  batchIndex: 0,
  // video / timeline
  fps: 12,                  // fallback until a source reports its own
  playing: false,
  loop: true,
  muted: true,
  inPoint: 0,
  outPoint: -1,             // -1 = hasta el final
  videoFiles: [],
  imageFiles: [],
  gallerySrc: "hist",       // hist | img | exr | vid
  // Broken cards are hidden by default. A file the history remembers but
  // disk no longer has is not something to render as a grey box — but the
  // entry stays in the history, because the file may come back.
  hideBroken: true,
  hover: false,             // puntero sobre el viewer — habilita Espacio
  // view — survives a buffer change
  zoom: 1,
  panX: 0,
  panY: 0,
  viewInit: false,
  autoPreviews: {},
  // exr
  exrFiles: [],
  exposure: 0,              // stops, solo aplica a float
  gammaView: 2.2,           // sólo se usa con view: "raw"
  exrChecker: true,         // componer alpha sobre damero
  // Colour correction. Saturation, curves and clipping work on any
  // source; the display transform only means anything on float.
  view: "srgb",             // srgb | rec709 | filmic | agx | raw
  sat: 1,
  clip: "off",              // off | clip | false
  // Curves, as control points in 0..1 display space. Two points is the
  // identity; the editor never lets the list get shorter than that.
  curves: {
    rgb: [[0, 0], [1, 1]],
    r: [[0, 0], [1, 1]],
    g: [[0, 0], [1, 1]],
    b: [[0, 0], [1, 1]],
  },
  curveCh: "rgb",           // canal que edita el panel
  curvesOpen: false,
};

/** key -> {buffer, header, layers, layerId, img, canvas, error} */
const exrCache = new Map();
const MAX_EXR_CACHE = 4;
const MAX_EXR_BYTES = 600 * 1024 * 1024;

let ui = {};
let mainUI = null;
let popoutWin = null;
let pinSeq = 0;
let pendingSave = [];
let saveTimer = null;

// =================================================================
// API helpers
// =================================================================
/**
 * Resolves a path against ComfyUI's API base, which is not always the
 * server root — behind a reverse proxy it can be anything.
 *
 * Every backend call goes through here, including our own /nukeviewer/*
 * ones. That is safe because ComfyUI mirrors every registered route under
 * an /api prefix as well (server.py, "Prefix every route with /api"), and
 * register_routes() runs at import time, before that mirroring happens —
 * so both /nukeviewer/x and /api/nukeviewer/x answer.
 */
function apiURL(p) {
  try { if (app.api?.apiURL) return app.api.apiURL(p); } catch (e) {}
  return p.startsWith("/") ? `/api${p}` : `/api/${p}`;
}

function imageURL(img) {
  const q = new URLSearchParams({
    filename: img.filename ?? "",
    subfolder: img.subfolder ?? "",
    type: img.type ?? "output",
  });
  return apiURL(`/view?${q}`);
}

function getNodeTitle(id) {
  const n = app.graph?.getNodeById(id);
  return n ? (n.title || n.type || `#${id}`) : `#${id}`;
}

function getSelectedNode() {
  const sel = app.canvas?.selected_nodes;
  if (!sel) return null;
  const ids = Object.keys(sel);
  return ids.length === 1 ? sel[ids[0]] : null;
}

function nodeImages(id) {
  const n = app.graph?.getNodeById(id);
  return n?.imgs?.length ? n.imgs : null;
}

// =================================================================
// Persistence
// =================================================================
function saveLocal() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      buffers: state.buffers,
      mode: state.mode === "popout" ? "docked" : state.mode,
      galleryOpen: state.galleryOpen,
      infoOpen: state.infoOpen,
      dockWidth: state.dockWidth,
      float: state.float,
      blend: state.blend,
      gain: state.gain,
      exposure: state.exposure,
      gammaView: state.gammaView,
      exrChecker: state.exrChecker,
      // Kept in step with gallerySrc so an older build reading this key
      // still lands on a sane source instead of an empty gallery.
      exrSource: state.gallerySrc === "exr",
      gallerySrc: state.gallerySrc,
      hideBroken: state.hideBroken,
      fps: state.fps,
      loop: state.loop,
      muted: state.muted,
      view: state.view,
      sat: state.sat,
      wipeVert: state.wipeVert,
      guides: state.guides,
      uiScale: state.uiScale,
      curves: state.curves,
      curvesOpen: state.curvesOpen,
      seenTour: state.seenTour,
    }));
    localStorage.setItem(LS_FAV, JSON.stringify(state.favs));
  } catch (e) {}
}

function loadLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
    if (Array.isArray(d.buffers)) state.buffers = d.buffers;
    if (MODE_CYCLE.includes(d.mode)) state.mode = d.mode;
    if (typeof d.galleryOpen === "boolean") state.galleryOpen = d.galleryOpen;
    if (typeof d.infoOpen === "boolean") state.infoOpen = d.infoOpen;
    if (typeof d.dockWidth === "number") state.dockWidth = d.dockWidth;
    if (d.float && typeof d.float === "object") {
      for (const k of ["x", "y", "w", "h"]) {
        if (typeof d.float[k] === "number") state.float[k] = d.float[k];
      }
    }
    if (BLENDS.includes(d.blend)) state.blend = d.blend;
    if (typeof d.gain === "number") state.gain = d.gain;
    if (typeof d.exposure === "number") state.exposure = d.exposure;
    if (typeof d.gammaView === "number" && d.gammaView > 0) {
      state.gammaView = d.gammaView;
    }
    if (typeof d.exrChecker === "boolean") state.exrChecker = d.exrChecker;
    // Migration, not a rename: builds before the video source only stored
    // the boolean, so it decides the source when gallerySrc is absent.
    if (GAL_SOURCES.includes(d.gallerySrc)) state.gallerySrc = d.gallerySrc;
    else if (typeof d.exrSource === "boolean") {
      state.gallerySrc = d.exrSource ? "exr" : "hist";
    }
    if (typeof d.hideBroken === "boolean") state.hideBroken = d.hideBroken;
    if (typeof d.fps === "number" && d.fps > 0) state.fps = d.fps;
    if (typeof d.loop === "boolean") state.loop = d.loop;
    if (typeof d.muted === "boolean") state.muted = d.muted;
    if (NVEXR.DISPLAY_VIEWS.includes(d.view)) state.view = d.view;
    if (typeof d.sat === "number" && d.sat >= 0) state.sat = d.sat;
    if (typeof d.wipeVert === "boolean") state.wipeVert = d.wipeVert;
    if (GUIDE_MODES.includes(d.guides)) state.guides = d.guides;
    if (UI_SCALES.includes(d.uiScale)) state.uiScale = d.uiScale;
    if (typeof d.curvesOpen === "boolean") state.curvesOpen = d.curvesOpen;
    if (typeof d.seenTour === "boolean") state.seenTour = d.seenTour;
    // Validated point by point: a malformed curve would otherwise reach the
    // interpolator and come back as NaN across the whole lookup.
    if (d.curves && typeof d.curves === "object") {
      for (const ch of ["rgb", "r", "g", "b"]) {
        const pts = d.curves[ch];
        if (!Array.isArray(pts) || pts.length < 2) continue;
        const ok = pts.every((p) => Array.isArray(p) && p.length === 2
          && Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (ok) state.curves[ch] = pts.map((p) => [p[0], p[1]]);
      }
    }
    // clip is deliberately not persisted: it is a diagnostic overlay, and
    // finding it still on days later reads as a broken viewer.
  } catch (e) {}
  try {
    state.favs = JSON.parse(localStorage.getItem(LS_FAV) || "{}") || {};
  } catch (e) { state.favs = {}; }
}

async function loadHistoryFromDisk() {
  try {
    const r = await fetch(apiURL("/nukeviewer/history"));
    if (!r.ok) return;
    const d = await r.json();
    if (Array.isArray(d.entries)) {
      state.history = d.entries.slice(0, MEM_HISTORY);
    bumpHistory();
      renderGallery();
    }
  } catch (e) {}
}

function queueDiskSave(entry) {
  pendingSave.push(entry);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const batch = pendingSave.splice(0);
    if (!batch.length) return;
    try {
      await fetch(apiURL("/nukeviewer/history"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: batch }),
      });
    } catch (e) {}
  }, 900);
}

async function clearHistory() {
  state.history = [];
  state.galleryView = null;
  bumpHistory();
  renderGallery();
  requestRender();
  try { await fetch(apiURL("/nukeviewer/history"), { method: "DELETE" }); } catch (e) {}
}

// =================================================================
// History
// =================================================================
function pushHistory(nodeId, images) {
  for (const img of images) {
    if (!img?.filename) continue;
    const entry = {
      key: `${img.type || "output"}|${img.subfolder || ""}|${img.filename}`,
      url: imageURL(img),
      nodeId: String(nodeId),
      nodeTitle: getNodeTitle(nodeId),
      filename: img.filename,
      subfolder: img.subfolder || "",
      type: img.type || "output",
      // Core video nodes report through the same "images" list as stills —
      // the filename is the only thing that tells them apart.
      isVideo: isPlayable(img.filename) || undefined,
      ts: Date.now(),
    };
    if (state.history[0]?.key === entry.key) continue;
    state.history.unshift(entry);
    queueDiskSave(entry);
  }
  if (state.history.length > MEM_HISTORY) state.history.length = MEM_HISTORY;
  bumpHistory();
  renderGallery();
  if (state.visible && state.current === 0 && !state.galleryView) requestRender();
}

/**
 * Subscribes to ComfyUI's execution events. This is what makes MAIN work:
 * every node that emits images lands in the history, whether or not it is
 * bound to a buffer, so slot 0 always holds the most recent output.
 */
function hookAPI() {
  const api = app.api;
  if (!api?.addEventListener) return;
  api.addEventListener("executed", (ev) => {
    const d = ev.detail;
    const out = d?.output;
    // "images" covers stills and every core video node, which reports
    // through ui.PreviewVideo; "gifs" is what VideoHelperSuite emits.
    const items = [
      ...(Array.isArray(out?.images) ? out.images : []),
      ...(Array.isArray(out?.gifs) ? out.gifs : []),
    ];
    if (items.length) pushHistory(d.display_node ?? d.node, items);
  });
  api.addEventListener("execution_success", () => {
    if (state.visible) setTimeout(requestRender, 80);
  });
}

// =================================================================
// EXR
// =================================================================
function exrKey(e) {
  return `exr|${e.type}|${e.subfolder}|${e.filename}`;
}

/** Fetches the list of .exr files sitting in ComfyUI's input/ and output/. */
async function loadExrFiles() {
  try {
    const r = await fetch(apiURL("/nukeviewer/exr/list"));
    if (!r.ok) return;
    const d = await r.json();
    if (!Array.isArray(d.entries)) return;
    state.exrFiles = d.entries.map((e) => ({
      ...e,
      key: exrKey(e),
      url: imageURL(e),
      isExr: true,
      nodeTitle: e.subfolder || e.type,
      ts: (e.ts || 0) * 1000,
    }));
    if (state.gallerySrc === "exr") renderGallery();
  } catch (e) { /* sin backend, la fuente EXR queda vacia */ }
}

/**
 * Stills on disk. This is how anything ComfyUI *imported* becomes visible
 * here at all: the session history only records what it watched being
 * generated, so a file dropped into input/ was previously unreachable.
 */
async function loadImageFiles() {
  try {
    const r = await fetch(apiURL("/nukeviewer/image/list"));
    if (!r.ok) return;
    const d = await r.json();
    if (!Array.isArray(d.entries)) return;
    state.imageFiles = d.entries.map((e) => ({
      ...e,
      key: `file|${e.type}|${e.subfolder}|${e.filename}`,
      url: imageURL(e),
      nodeTitle: e.subfolder || e.type,
      ts: (e.ts || 0) * 1000,
    }));
    if (state.gallerySrc === "img") renderGallery();
  } catch (e) { /* sin backend, la fuente de archivos queda vacia */ }
}

/** Same idea for playable files: enumerate input/ and output/. */
async function loadVideoFiles() {
  try {
    const r = await fetch(apiURL("/nukeviewer/video/list"));
    if (!r.ok) return;
    const d = await r.json();
    if (!Array.isArray(d.entries)) return;
    state.videoFiles = d.entries.map((e) => ({
      ...e,
      key: `vid|${e.type}|${e.subfolder}|${e.filename}`,
      url: imageURL(e),
      isVideo: true,
      nodeTitle: e.subfolder || e.type,
      ts: (e.ts || 0) * 1000,
    }));
    if (state.gallerySrc === "vid") renderGallery();
  } catch (e) { /* sin backend, la fuente de video queda vacia */ }
}

/**
 * Drops cached EXRs until the retained buffers fit the memory budget.
 * A single AOV render is easily 150 MB, so counting records is not
 * enough. Pinned files are kept: they get re-resolved on every tab
 * render and dropping one would re-download it on the next frame.
 */
function evictExr(protectKey) {
  const keep = new Set(state.pins.filter((p) => p.exrEntry)
    .map((p) => p.exrEntry.key));
  keep.add(protectKey);

  const total = () => {
    let n = 0;
    for (const r of exrCache.values()) n += r.buffer?.byteLength || 0;
    return n;
  };

  for (const k of [...exrCache.keys()]) {
    if (exrCache.size <= 1) break;
    if (total() <= MAX_EXR_BYTES && exrCache.size <= MAX_EXR_CACHE) break;
    if (keep.has(k)) continue;
    exrCache.delete(k);
  }
}

/**
 * Downloads and decodes an EXR, caching the raw buffer so switching
 * layers does not re-fetch. Returns the record; callers re-render when
 * rec.img appears.
 */
function getExr(entry) {
  let rec = exrCache.get(entry.key);
  if (rec) return rec;

  rec = { key: entry.key, entry, loading: true, error: null,
          buffer: null, header: null, layers: [], layerId: null,
          layer: null, img: null, canvas: null };
  exrCache.set(entry.key, rec);

  (async () => {
    try {
      const r = await fetch(entry.url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      rec.buffer = await r.arrayBuffer();
      evictExr(entry.key);
      rec.header = NVEXR.readHeader(rec.buffer);
      rec.layers = NVEXR.groupLayers(rec.header.channels);
      if (!rec.layers.length) throw new Error(T("exrNoLayers"));
      rec.layerId = rec.layers[0].id;
      await decodeExrLayer(rec);
    } catch (e) {
      rec.error = e?.message || String(e);
    } finally {
      rec.loading = false;
      requestRender();
      relabelChannels();
    }
  })();

  return rec;
}

async function decodeExrLayer(rec) {
  const layer = rec.layers.find((l) => l.id === rec.layerId) || rec.layers[0];
  rec.layer = layer;
  rec.img = await NVEXR.decodeLayer(rec.buffer, layer.channels);
  paintExr(rec);
}

/** Re-tonemaps the decoded float data with the current exposure/gamma. */
function paintExr(rec) {
  if (!rec.img) return;
  const { width, height, nch } = rec.img;
  if (!rec.canvas) rec.canvas = document.createElement("canvas");
  rec.canvas.width = width;
  rec.canvas.height = height;

  const map = { r: 0, g: 1, b: 2, a: 3 };
  const isolate = state.channel === "rgb" ? null : (map[state.channel] ?? null);

  const data = NVEXR.toImageData(rec.img, {
    exposure: state.exposure,
    gamma: state.gammaView,
    view: state.view,
    sat: state.sat,
    clip: state.clip,
    curve: curveTables,
    isolate,
    checker: state.exrChecker && isolate === null && nch >= 4
      && state.clip === "off",
  });
  rec.canvas.getContext("2d").putImageData(data, 0, 0);
}

/** The EXR record backing a slot, or null. */
function slotExr(s) {
  return s?.exrEntry ? exrCache.get(s.exrEntry.key) || null : null;
}

function currentExr() {
  return slotExr(resolveSlot(state.current));
}

/** Repaints every cached EXR after a view-transform change. */
function repaintExr() {
  for (const rec of exrCache.values()) paintExr(rec);
  requestRender();
}

function adjustExposure(d) {
  state.exposure = Math.max(-16, Math.min(16, +(state.exposure + d).toFixed(2)));
  saveLocal();
  repaintExr();
  toast(T("exposure", state.exposure > 0 ? `+${state.exposure}` : state.exposure));
}

function adjustGammaView(d) {
  state.gammaView = Math.max(0.2, Math.min(6, +(state.gammaView + d).toFixed(2)));
  saveLocal();
  repaintExr();
  // The value is still stored — switching to the raw view shows it — but
  // saying nothing while the image does not move reads as a broken key.
  if (state.view !== "raw") return toast(T("gammaRawOnly"));
  toast(T("gammaView", state.gammaView));
}

/** Off → clipping stripes → false colour. Never persisted: it is a probe. */
function cycleClip() {
  const i = CLIP_MODES.indexOf(state.clip);
  state.clip = CLIP_MODES[(i + 1) % CLIP_MODES.length];
  syncColorUI();
  repaintExr();
  requestRender();
  toast(T(state.clip === "off" ? "clipOff"
    : state.clip === "clip" ? "clipZebra" : "clipFalse"));
}

/** Pushes the colour state into every control that shows it. */
function syncColorUI() {
  const isFloat = !!slotExr(resolveSlot(state.current));
  for (const u of [mainUI, ui]) {
    if (!u?.viewSel) continue;
    u.viewSel.value = state.view;
    // The display transform is the one operation that means nothing on
    // 8-bit data, so it greys out instead of hiding: a control you cannot
    // find is not the same as a control that tells you why it is off.
    u.viewSel.disabled = !isFloat;
    u.viewSel.title = isFloat ? T("tView") : T("tViewFloatOnly");
    if (u.doc.activeElement !== u.satIn) u.satIn.value = String(state.sat);
    u.btnClip.textContent = state.clip === "false" ? "FC" : "CLIP";
    u.btnClip.classList.toggle("on", state.clip !== "off");
    u.btnCurves.classList.toggle("on", state.curvesOpen || curvesActive());
    for (const [ch, b] of Object.entries(u.curveChBtns || {})) {
      b.classList.toggle("on", ch === state.curveCh);
    }
  }
}

function resetExposure() {
  state.exposure = 0;
  state.gammaView = 2.2;
  saveLocal();
  repaintExr();
}

function setExrLayer(id) {
  const rec = currentExr();
  if (!rec || rec.layerId === id) return;
  rec.layerId = id;
  decodeExrLayer(rec)
    .then(() => { requestRender(); relabelChannels(); })
    .catch((e) => { rec.error = e?.message || String(e); requestRender(); });
}

// =================================================================
// Auto-preview
// =================================================================
function findImageOutputSlot(node) {
  if (!node?.outputs) return -1;
  for (let i = 0; i < node.outputs.length; i++)
    if (node.outputs[i]?.type === "IMAGE") return i;
  return -1;
}

/**
 * The `V` key. Gives a node a viewable output by wiring a PreviewImage to
 * its IMAGE slot, parking it in a free buffer, and queueing the prompt —
 * which is how intermediate nodes that ship no preview become visible.
 *
 * The injected node is remembered in state.autoPreviews so pressing `V`
 * twice on the same node reuses it instead of littering the graph. It does
 * stay in the saved workflow, though; Shift+V clears them all.
 *
 * A node with no IMAGE output but with images already attached (a
 * SaveImage that has run) is sent straight to a buffer instead.
 */
function connectViewer(node, run = true) {
  if (!node) return toast(T("selectNode"));
  const slot = findImageOutputSlot(node);

  if (slot < 0) {
    // A node that already produced something viewable — a batch of images
    // or a video file — needs no injected preview: bind the buffer to it
    // directly. SaveVideo has no IMAGE output at all and would otherwise
    // be unreachable from the keyboard.
    if (nodeImages(node.id) || nodeVideoOutput(node.id)) {
      assignFirstFreeBuffer(node.id);
      return toast(T("toBuffer", getNodeTitle(node.id)));
    }
    return toast(T("noImageOut"));
  }

  let prevId = state.autoPreviews[node.id];
  let prev = prevId ? app.graph.getNodeById(prevId) : null;

  if (!prev) {
    prev = LiteGraph.createNode("PreviewImage");
    if (!prev) return toast(T("noPreview"));
    prev.title = `▶ ${node.title || node.type}`;
    prev.pos = [node.pos[0] + (node.size?.[0] ?? 200) + 40, node.pos[1]];
    prev.size = [210, 250];
    prev.properties = prev.properties || {};
    prev.properties.nukeviewer_auto = String(node.id);
    prev.color = "#2a2118";
    prev.bgcolor = "#3a2f20";
    app.graph.add(prev);
    state.autoPreviews[node.id] = prev.id;
  }

  node.connect(slot, prev, 0);
  app.graph.setDirtyCanvas(true, true);
  assignFirstFreeBuffer(prev.id);
  toast(T("viewerTo", node.title || node.type));
  if (run) { try { app.queuePrompt(0, 1); } catch (e) { toast(T("noQueue")); } }
}

/**
 * Finds a home for a node ID: reuses its existing buffer, else the first
 * empty one, else clobbers buffer 1. Overwriting is deliberate — with all
 * nine full, refusing to show the thing the user just asked for would be
 * worse than losing the oldest binding.
 */
function assignFirstFreeBuffer(nodeId) {
  for (let i = 1; i <= NUM_BUFFERS; i++)
    if (state.buffers[i] === nodeId) { selectSlot(i); return i; }
  for (let i = 1; i <= NUM_BUFFERS; i++)
    if (!state.buffers[i]) { state.buffers[i] = nodeId; saveLocal(); selectSlot(i); return i; }
  state.buffers[1] = nodeId; saveLocal(); selectSlot(1); return 1;
}

function disconnectAllViewers() {
  let n = 0;
  for (const [, prevId] of Object.entries(state.autoPreviews)) {
    const prev = app.graph.getNodeById(prevId);
    if (prev) { app.graph.remove(prev); n++; }
    for (let i = 1; i <= NUM_BUFFERS; i++)
      if (state.buffers[i] === prevId) state.buffers[i] = null;
  }
  state.autoPreviews = {};
  saveLocal();
  app.graph.setDirtyCanvas(true, true);
  requestRender();
  toast(n ? T("disconnected", n) : T("noneConnected"));
}

// =================================================================
// Pins
// =================================================================
function pinCurrent() {
  const s = resolveSlot(state.current);
  if (!s.src && !s.exrEntry && !s.videoEntry) return toast(T("nothingToPin"));
  const id = PIN_SLOT_BASE + ++pinSeq;
  // An EXR or video pin holds the file reference, not a URL: it is
  // re-decoded on demand so layer, exposure and frame stay live.
  state.pins.unshift(s.exrEntry
    ? { id, label: s.label, exrEntry: s.exrEntry }
    : s.videoEntry
      ? { id, label: s.label, videoEntry: s.videoEntry }
      : { id, label: s.label, src: s.src });
  if (state.pins.length > 6) state.pins.length = 6;
  selectSlot(id);
  toast(T("pinned"));
}

function removePin(id) {
  state.pins = state.pins.filter((p) => p.id !== id);
  if (state.current === id) selectSlot(0);
  else requestRender();
}

// =================================================================
// Video
// =================================================================
/**
 * One record per opened file. `canvas` holds exactly one frame — the one
 * the playhead is on — and is what the rest of the viewer draws from, the
 * same way an EXR record's canvas is. Keeping a single frame instead of a
 * decoded cache is deliberate: memory stays bounded no matter how long the
 * clip is, and a seek costs what a seek costs.
 *
 * key -> {key, url, kind, src, count, fps, frame, want, canvas, loading, error}
 */
const videoCache = new Map();
const MAX_VIDEO_CACHE = 4;

/** Lazily loaded on the first video, and only then. See web/nv_video.mjs. */
let NVVID = null;
let nvvidLoading = null;
function loadVideoModule() {
  if (NVVID) return Promise.resolve(NVVID);
  if (!nvvidLoading) {
    nvvidLoading = import("./nv_video.mjs").then((m) => (NVVID = m));
  }
  return nvvidLoading;
}

/** True when a filename is something this module can step through. */
function isPlayable(name) {
  return /\.(mp4|webm|mkv|mov|m4v|avi|gif|webp|apng|avif)$/i
    .test(String(name || "").split("?")[0]);
}

function evictVideo(protectKey) {
  const keep = new Set(state.pins.filter((p) => p.videoEntry)
    .map((p) => p.videoEntry.key));
  keep.add(protectKey);
  for (const k of [...videoCache.keys()]) {
    if (videoCache.size <= MAX_VIDEO_CACHE) break;
    if (keep.has(k)) continue;
    const rec = videoCache.get(k);
    NVVID?.closeSource(rec.src);
    videoCache.delete(k);
  }
}

/**
 * Opens a video entry, or returns the record already open for it. Mirrors
 * getExr: the record comes back immediately, possibly still loading, and
 * the caller re-renders when the frame appears.
 */
function getVideo(entry, open = true) {
  let rec = videoCache.get(entry.key);
  if (rec) { if (open) wantFrame(rec, state.batchIndex); return rec; }
  // resolveSlot() runs for every tab on every render. Opening a container
  // costs a fetch and a decode, so a slot that is not on screen resolves to
  // its name and nothing more until it actually gets shown.
  if (!open) return null;

  rec = {
    key: entry.key, entry, url: entry.url, kind: null, src: null,
    count: 1, fps: state.fps, frame: -1, want: -1, busy: false,
    canvas: document.createElement("canvas"),
    loading: true, error: null,
  };
  videoCache.set(entry.key, rec);

  (async () => {
    try {
      const mod = await loadVideoModule();
      rec.kind = mod.kindOf(entry.filename || entry.url) || "video";
      rec.src = await mod.openSource(entry.url, state.fps);
      rec.kind = rec.src.kind;
      rec.count = rec.src.count;
      rec.fps = rec.src.fps;
      evictVideo(entry.key);
      // The rate was inferred, not read from the file. Say so once, since
      // every frame number on screen depends on it being right.
      if (rec.src.kind === "video" && rec.src.fpsMeasured) {
        toast(T("fpsGuess", rec.fps));
      }
    } catch (e) {
      const msg = e?.message || String(e);
      rec.error = msg === "NO_IMAGE_DECODER" ? T("vidNoDecoder") : msg;
    } finally {
      rec.loading = false;
      if (!rec.error) wantFrame(rec, state.batchIndex);
      requestRender();
      renderTimeline();
    }
  })();

  return rec;
}

/**
 * Asks a record for a frame. Decoding is serialised per record — a scrub
 * fires dozens of these and only the newest target matters, so a request
 * that arrives mid-decode just updates the target and lets the running
 * loop pick it up.
 */
function wantFrame(rec, i) {
  if (rec.loading || rec.error || !rec.src) return;
  const idx = Math.max(0, Math.min(i, rec.count - 1));
  rec.want = idx;
  if (rec.busy || rec.frame === idx) return;

  rec.busy = true;
  (async () => {
    try {
      while (rec.frame !== rec.want) {
        const target = rec.want;
        const actual = await NVVID.drawFrame(rec.src, target, rec.canvas);
        rec.frame = target;
        rec.actual = actual;
      }
    } catch (e) {
      rec.error = e?.message || String(e);
    } finally {
      rec.busy = false;
      requestRender();
      renderTimeline();
    }
  })();
}

function slotVideo(s) {
  return s?.videoEntry ? videoCache.get(s.videoEntry.key) || null : null;
}

function currentVideo() {
  return slotVideo(resolveSlot(state.current));
}

/** Label for a video slot, covering the unopened, loading and failed states. */
function videoSlotLabel(entry, rec) {
  if (!rec) return entry.filename;
  if (rec.loading) return `${entry.filename} · ${T("vidLoading")}`;
  if (rec.error) return T("vidError", rec.error);
  const dim = rec.src?.width ? ` · ${rec.src.width}×${rec.src.height}` : "";
  return `${entry.filename}${dim} · ${rec.count}f @ ${rec.fps}fps`;
}

/**
 * Video outputs of a node, read from ComfyUI's own execution results rather
 * than from node.imgs. Core video nodes report through ui.PreviewVideo,
 * which lands as {images:[...], animated:[true]}, and VHS reports as
 * {gifs:[...]} — neither of which puts anything in node.imgs. Reading the
 * output dict directly covers both and does not depend on frontend
 * internals that keep moving.
 */
function nodeVideoOutput(nodeId) {
  const out = app.nodeOutputs?.[nodeId] || app.nodeOutputs?.[String(nodeId)];
  if (!out) return null;
  const items = (Array.isArray(out.gifs) && out.gifs.length) ? out.gifs
    : (Array.isArray(out.images) ? out.images : []);
  const first = items.find((it) => isPlayable(it?.filename));
  if (!first) return null;
  return {
    key: `vid|${first.type || "output"}|${first.subfolder || ""}|${first.filename}`,
    url: imageURL(first),
    filename: first.filename,
    subfolder: first.subfolder || "",
    type: first.type || "output",
    isVideo: true,
  };
}

// =================================================================
// Slot resolution
// =================================================================
/** Label for an EXR slot, covering the loading and failure states. */
function exrSlotLabel(entry, rec) {
  if (!rec || rec.loading) return T("exrLoading", entry.filename);
  if (rec.error) return T("exrError", entry.filename, rec.error);
  const h = rec.header;
  const layer = rec.layer ? ` · ${rec.layer.label}` : "";
  return `${entry.filename}${layer} · ${h.width}×${h.height} ${h.compression}`;
}

/**
 * Turns a slot number into something drawable. This is the single point
 * where the four kinds of slot are reconciled, in priority order:
 *
 *   pin (>= PIN_SLOT_BASE)  frozen: a stored URL, or an EXR file reference
 *   galleryView             a gallery card the user clicked, overriding
 *   slot 0                  MAIN, the newest history entry
 *   1..NUM_BUFFERS          a node ID, re-read live from the graph
 *
 * The returned object carries `src` for image-backed slots, `exrEntry` for
 * EXR ones and `videoEntry` for anything playable; callers branch on which
 * is present. A slot with none of them is empty, and `label` then explains
 * why.
 */
function resolveSlot(slot) {
  // Only the two slots a comparison can involve get their video opened;
  // see getVideo().
  const active = slot === state.current || slot === bSlot();
  if (slot >= PIN_SLOT_BASE) {
    const p = state.pins.find((x) => x.id === slot);
    if (!p) return { src: null, label: T("pinDeleted") };
    if (p.exrEntry) {
      const rec = getExr(p.exrEntry);
      return {
        exrEntry: p.exrEntry,
        src: null,
        label: `📌 ${exrSlotLabel(p.exrEntry, rec)}`,
      };
    }
    if (p.videoEntry) {
      const rec = getVideo(p.videoEntry, active);
      return {
        videoEntry: p.videoEntry,
        src: null,
        batch: rec?.count || 1,
        label: `📌 ${videoSlotLabel(p.videoEntry, rec)}`,
      };
    }
    return { src: p.src, label: `📌 ${p.label}` };
  }
  if (state.galleryView && slot === state.current) {
    const e = state.galleryView;
    if (e.isExr) {
      const rec = getExr(e);
      return { exrEntry: e, src: null, label: exrSlotLabel(e, rec) };
    }
    if (e.isVideo) {
      const rec = getVideo(e, true);
      return {
        videoEntry: e, src: null, batch: rec?.count || 1, meta: e,
        label: videoSlotLabel(e, rec),
      };
    }
    return { src: e.url, label: `${e.nodeTitle} · ${e.filename}`, meta: e };
  }
  if (slot === 0) {
    const e = filteredHistory()[0];
    if (!e) return { src: null, label: T("mainEmpty") };
    if (e.isVideo) {
      const rec = getVideo(e, active);
      return {
        videoEntry: e, src: null, batch: rec?.count || 1, meta: e,
        label: `MAIN · ${videoSlotLabel(e, rec)}`,
      };
    }
    return { src: e.url, label: `MAIN · ${e.nodeTitle} · ${e.filename}`, meta: e };
  }
  const nodeId = state.buffers[slot];
  if (!nodeId)
    return { src: null, label: T("bufEmpty", slot) };
  // A node that produced a video has nothing in node.imgs, so this has to
  // come first: otherwise the slot reports "sin imagen" for a node that
  // rendered perfectly well.
  const vid = nodeVideoOutput(nodeId);
  if (vid) {
    const rec = getVideo(vid, active);
    return {
      videoEntry: vid, src: null, batch: rec?.count || 1, meta: vid,
      label: `${getNodeTitle(nodeId)} · #${nodeId} · ${videoSlotLabel(vid, rec)}`,
    };
  }
  const imgs = nodeImages(nodeId);
  if (!imgs) return { src: null, label: T("noImage", getNodeTitle(nodeId)) };
  const idx = Math.min(state.batchIndex, imgs.length - 1);
  const sfx = imgs.length > 1 ? `  [${idx + 1}/${imgs.length}]` : "";
  return {
    src: imgs[idx].src,
    label: `${getNodeTitle(nodeId)} · #${nodeId}${sfx}`,
    batch: imgs.length,
    meta: metaFromURL(imgs[idx].src),
  };
}

function metaFromURL(src) {
  try {
    const u = new URL(src, window.location.origin);
    const filename = u.searchParams.get("filename");
    if (!filename) return null;
    return {
      filename,
      subfolder: u.searchParams.get("subfolder") || "",
      type: u.searchParams.get("type") || "output",
    };
  } catch (e) { return null; }
}

/**
 * Bumped by everything that changes what filteredHistory() would return.
 * That function is called from resolveSlot, which runs for every tab on
 * every render and for every frame of playback — filtering four hundred
 * entries that many times a second is work nobody asked for, so the result
 * is cached against this counter rather than recomputed.
 */
let histGen = 0;
let histCache = null;
let histCacheKey = "";

function bumpHistory() { histGen++; }

function filteredHistory() {
  const key = `${histGen}|${state.favOnly}|${state.filterNode}|${state.hideBroken}`;
  if (histCache && histCacheKey === key) return histCache;

  let h = state.history;
  if (state.favOnly) h = h.filter((e) => state.favs[e.key]);
  if (state.filterNode) h = h.filter((e) => e.nodeTitle === state.filterNode);
  // Broken entries drop out here too, not just in the gallery: MAIN reads
  // the first item of this list, and without the filter a newest file that
  // no longer exists would leave MAIN permanently broken.
  if (state.hideBroken && brokenKeys.size) {
    h = h.filter((e) => !brokenKeys.has(e.key));
  }

  histCacheKey = key;
  histCache = h;
  return h;
}

/** What the gallery is currently listing: generations, EXR or video files. */
function gallerySource() {
  if (state.gallerySrc === "exr") return state.exrFiles;
  if (state.gallerySrc === "vid") return state.videoFiles;
  if (state.gallerySrc === "img") return state.imageFiles;
  return state.history;
}

/**
 * Keys whose thumbnail failed to load — the file moved, or was cleaned up
 * behind ComfyUI's back. Rebuilt from scratch each session on purpose: a
 * missing file can come back, and a permanent blacklist would hide it.
 */
const brokenKeys = new Set();

function galleryEntries() {
  let h = state.gallerySrc === "hist" ? filteredHistory() : gallerySource();
  if (state.gallerySrc !== "hist") {
    if (state.favOnly) h = h.filter((e) => state.favs[e.key]);
    if (state.filterNode) h = h.filter((e) => e.nodeTitle === state.filterNode);
  }
  if (state.hideBroken && brokenKeys.size) {
    h = h.filter((e) => !brokenKeys.has(e.key));
  }
  return h;
}

// =================================================================
// CSS
// =================================================================
const CSS = `
#nv-root{position:fixed;z-index:3000;background:#191919;display:none;
  font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;color:#ddd;
  box-shadow:-2px 0 20px #0009;overflow:hidden}
#nv-root.nv-docked{top:0;right:0;bottom:0}
/* Mounted inside ComfyUI's own right-hand grid slot: the panel is a layout
   participant, so it must flow rather than float above everything. The host
   is made a flex row so the panel stretches to full height without relying
   on a percentage resolving against a grid item. */
#comfyui-body-right.nv-host,.comfyui-body-right.nv-host{display:flex}
#nv-root.nv-dockslot{position:relative;inset:auto;flex:0 0 auto;
  align-self:stretch;min-height:0;border-left:1px solid #2f2f2f;box-shadow:none}
#nv-root.nv-float{border:1px solid #3a3a3a;border-radius:6px;
  box-shadow:0 14px 48px #000c}
#nv-root.nv-float #nv-bar{cursor:move}
#nv-root.nv-full{inset:0}
#nv-root.nv-popout{position:absolute;inset:0;width:100%;height:100%}
#nv-grip{position:absolute;left:0;top:0;bottom:0;width:6px;cursor:ew-resize;
  z-index:12;display:none;background:#e8a13a00;transition:background .12s}
#nv-grip:hover{background:#e8a13a55}
/* Resize handles for the floating window: four edges and four corners, as
   their own elements rather than a cursor rule on the root. The stage sets
   its own cursor, so a hit-test on the root would show the wrong one right
   where the user needs it most. */
.nv-rz{position:absolute;z-index:18;display:none}
.nv-rz-n{top:0;left:9px;right:9px;height:5px;cursor:ns-resize}
.nv-rz-s{bottom:0;left:9px;right:9px;height:5px;cursor:ns-resize}
.nv-rz-w{left:0;top:9px;bottom:9px;width:5px;cursor:ew-resize}
.nv-rz-e{right:0;top:9px;bottom:9px;width:5px;cursor:ew-resize}
.nv-rz-nw{top:0;left:0;width:11px;height:11px;cursor:nwse-resize}
.nv-rz-ne{top:0;right:0;width:11px;height:11px;cursor:nesw-resize}
.nv-rz-sw{bottom:0;left:0;width:11px;height:11px;cursor:nesw-resize}
#nv-fgrip{position:absolute;right:0;bottom:0;width:16px;height:16px;
  cursor:nwse-resize;z-index:19;display:none;background:linear-gradient(135deg,
  transparent 46%,#5a5a5a 46%,#5a5a5a 56%,transparent 56%,transparent 68%,
  #5a5a5a 68%,#5a5a5a 78%,transparent 78%)}
#nv-fgrip:hover{background:linear-gradient(135deg,
  transparent 46%,#e8a13a 46%,#e8a13a 56%,transparent 56%,transparent 68%,
  #e8a13a 68%,#e8a13a 78%,transparent 78%)}
#nv-wrap{position:absolute;inset:0;display:flex;flex-direction:column}
/* The toolbar scrolls sideways instead of clipping. With this many tools a
   narrow float used to hide the right-hand end — including the button that
   docks it again, which is a trap, not a layout quirk. The window controls
   are stuck to that end so they are always on screen. */
#nv-bar{display:flex;align-items:center;gap:5px;padding:6px 9px;background:#111;
  border-bottom:1px solid #2a2a2a;flex:0 0 auto;z-index:10;
  overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
#nv-bar::-webkit-scrollbar{height:0}
#nv-wingrp{position:sticky;right:-9px;display:flex;align-items:center;gap:5px;
  flex:0 0 auto;margin-left:auto;padding-left:8px;background:#111;
  box-shadow:-10px 0 9px -6px #111}
#nv-tabs{display:flex;gap:3px;flex:0 0 auto}
.nv-tab{position:relative;min-width:19px;height:20px;padding:0 5px;border-radius:3px;
  display:flex;align-items:center;justify-content:center;font-size:11px;cursor:pointer;
  background:#242424;color:#555;border:1px solid #2f2f2f;user-select:none}
.nv-tab.filled{background:#343434;color:#bbb}
.nv-tab.active{background:#e8a13a;color:#111;border-color:#e8a13a}
.nv-tab.pin{background:#2b2135;color:#b98fd6;border-color:#3c2f4a}
.nv-tab.pin.active{background:#b98fd6;color:#1a1020;border-color:#b98fd6}
.nv-tip{position:absolute;top:26px;left:0;z-index:40;background:#0c0c0c;
  border:1px solid #333;border-radius:4px;padding:5px;display:none;
  box-shadow:0 4px 14px #000a;pointer-events:none}
.nv-tab:hover .nv-tip{display:block}
.nv-tip img{display:block;width:150px;height:100px;object-fit:cover;background:#000;
  border-radius:2px}
.nv-tip div{font-size:10px;color:#999;margin-top:4px;max-width:150px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#nv-label{margin-left:6px;opacity:.75;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;flex:1 1 auto;min-width:40px}
.nv-btn{padding:3px 7px;border-radius:3px;background:#242424;border:1px solid #303030;
  color:#aaa;cursor:pointer;font-size:11px;user-select:none;white-space:nowrap;flex:0 0 auto}
.nv-btn:hover{background:#2f2f2f;color:#eee}
.nv-btn.on{background:#e8a13a;color:#111;border-color:#e8a13a}
.nv-btn.acc{background:#2f4a2f;border-color:#3d5f3d;color:#9fd39f}
.nv-btn.acc:hover{background:#3d5f3d;color:#dfffdf}
.nv-btn.diff.on{background:#8f4ad6;border-color:#8f4ad6;color:#fff}
#nv-chan{display:flex;gap:2px;flex:0 0 auto}
#nv-layer{background:#1c1c1c;color:#b98fd6;border:1px solid #3c2f4a;border-radius:3px;
  font:11px ui-monospace,monospace;padding:2px 4px;max-width:130px;flex:0 0 auto}
#nv-view{background:#1c1c1c;color:#7fc4e8;border:1px solid #2b3d4a;border-radius:3px;
  font:11px ui-monospace,monospace;padding:2px 4px;flex:0 0 auto}
#nv-sat{width:46px;background:#1c1c1c;color:#7fc4e8;border:1px solid #2b3d4a;
  border-radius:3px;font:11px ui-monospace,monospace;padding:2px 3px;flex:0 0 auto}
.nv-ch{width:19px;height:20px;border-radius:3px;display:flex;align-items:center;
  justify-content:center;font-size:10px;cursor:pointer;background:#1e1e1e;
  border:1px solid #2c2c2c;color:#666;user-select:none}
.nv-ch.on{background:#e8a13a;color:#111;border-color:#e8a13a}
#nv-body{flex:1 1 auto;display:flex;min-height:0}
#nv-stage{flex:1 1 auto;position:relative;overflow:hidden;background:#1a1a1a;
  display:flex;align-items:center;justify-content:center;min-width:0;cursor:crosshair}
#nv-stage img,#nv-stage canvas,#nv-stage video.nv-vidlayer{position:absolute;
  max-width:none;transform-origin:center center;pointer-events:none;
  image-rendering:auto}
#nv-stage.px img,#nv-stage.px canvas{image-rendering:pixelated}
/* Options bar: how the image is shown, and what to do with it. A second
   row rather than more buttons in the first — the top bar answers "what am
   I looking at", this one answers "how". */
#nv-opt{flex:0 0 auto;display:flex;align-items:center;gap:5px;padding:5px 9px;
  background:#131313;border-top:1px solid #232323;z-index:9;
  overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
#nv-opt::-webkit-scrollbar{height:0}
.nv-sep{flex:0 0 auto;width:1px;height:16px;background:#2c2c2c;margin:0 3px}
/* Curve editor. Its own row, folded away until asked for. */
#nv-curvewrap{flex:0 0 auto;display:none;gap:10px;padding:8px 9px;
  background:#0f0f0f;border-top:1px solid #232323}
#nv-curvewrap.open{display:flex}
#nv-curve{width:240px;height:240px;flex:0 0 auto;background:#141414;
  border:1px solid #2a2a2a;border-radius:4px;cursor:crosshair}
#nv-curveside{display:flex;flex-direction:column;gap:5px;align-items:flex-start;
  min-width:0}
#nv-curveside .nv-btn.ch-r.on{background:#c94a4a;border-color:#c94a4a;color:#fff}
#nv-curveside .nv-btn.ch-g.on{background:#4aa85a;border-color:#4aa85a;color:#fff}
#nv-curveside .nv-btn.ch-b.on{background:#4a7fd6;border-color:#4a7fd6;color:#fff}
.nv-curvehint{font-size:10px;color:#555;line-height:1.5;max-width:190px;
  margin-top:4px}
/* Timeline, as a row of its own now that there is a bar to sit above. */
#nv-time{flex:0 0 auto;height:32px;display:none;align-items:center;gap:7px;
  padding:0 9px;background:#0e0e0e;border-top:1px solid #232323;
  user-select:none}
#nv-time .nv-btn{height:19px;padding:0 6px;line-height:17px}
#nv-tcount{font-size:10.5px;color:#999;flex:0 0 auto;min-width:74px;
  text-align:center;font-variant-numeric:tabular-nums}
#nv-tfps{width:52px;background:#1c1c1c;color:#e8a13a;border:1px solid #2c2c2c;
  border-radius:3px;font:11px ui-monospace,monospace;padding:1px 3px;flex:0 0 auto}
#nv-ttrack{position:relative;flex:1 1 auto;height:16px;cursor:pointer;min-width:40px}
#nv-ttrack::before{content:"";position:absolute;left:0;right:0;top:7px;height:2px;
  background:#2e2e2e;border-radius:1px}
#nv-trange{position:absolute;top:6px;height:4px;background:#4a3a22;border-radius:2px}
#nv-thead{position:absolute;top:1px;width:2px;height:14px;background:#e8a13a;
  margin-left:-1px;box-shadow:0 0 4px #e8a13a99}
#nv-imgB,#nv-cv{display:none}
#nv-wipeline{position:absolute;top:0;bottom:0;width:1px;background:#fff;opacity:.85;
  display:none;pointer-events:none;z-index:5}
#nv-wipeline.vert{left:0;right:0;top:auto;bottom:auto;width:auto;height:1px}
/* Guides. Drawn with gradients so there is no second canvas to keep in
   sync with the view transform. */
#nv-guides{position:absolute;pointer-events:none;z-index:6;display:none}
#nv-guides.nv-g-thirds{background:
  linear-gradient(to right,#0000 calc(33.333% - 1px),#ffffff66 calc(33.333% - 1px),
    #ffffff66 33.333%,#0000 33.333%,#0000 calc(66.666% - 1px),
    #ffffff66 calc(66.666% - 1px),#ffffff66 66.666%,#0000 66.666%),
  linear-gradient(to bottom,#0000 calc(33.333% - 1px),#ffffff66 calc(33.333% - 1px),
    #ffffff66 33.333%,#0000 33.333%,#0000 calc(66.666% - 1px),
    #ffffff66 calc(66.666% - 1px),#ffffff66 66.666%,#0000 66.666%)}
#nv-guides.nv-g-safe::before,#nv-guides.nv-g-safe::after{content:"";position:absolute;
  border:1px solid #e8a13a99}
#nv-guides.nv-g-safe::before{inset:5%}
#nv-guides.nv-g-safe::after{inset:10%;border-color:#e8a13a55;border-style:dashed}
#nv-guides.nv-g-grid{background-image:
  linear-gradient(to right,#ffffff33 1px,#0000 1px),
  linear-gradient(to bottom,#ffffff33 1px,#0000 1px);
  background-size:10% 10%}
#nv-empty{position:absolute;opacity:.35;font-size:12px;text-align:center;
  padding:0 24px;pointer-events:none}
#nv-probe{position:absolute;left:8px;bottom:8px;background:#000c;border:1px solid #2c2c2c;
  border-radius:4px;padding:5px 8px;font-size:10.5px;line-height:1.6;color:#aaa;
  display:none;pointer-events:none;z-index:14}
#nv-probe .sw{display:inline-block;width:9px;height:9px;border:1px solid #444;
  margin-right:5px;vertical-align:-1px}
#nv-probe b{color:#5a5a5a;font-weight:400}
#nv-probe span{color:#ddd}
#nv-gain{position:absolute;right:8px;bottom:8px;background:#000c;border:1px solid #2c2c2c;
  border-radius:4px;padding:4px 8px;font-size:10.5px;color:#b98fd6;display:none;z-index:14}
#nv-side{flex:0 0 176px;background:#141414;border-left:1px solid #262626;
  display:flex;flex-direction:column;min-height:0}
#nv-side.hidden{display:none}
#nv-filter{padding:6px;border-bottom:1px solid #222;flex:0 0 auto;display:flex;gap:4px}
#nv-filter select{flex:1 1 auto;background:#1c1c1c;color:#bbb;border:1px solid #2c2c2c;
  border-radius:3px;font:11px ui-monospace,monospace;padding:2px;min-width:0}
#nv-gal{flex:1 1 auto;overflow-y:auto;padding:7px;display:flex;flex-direction:column;
  gap:7px;min-height:0}
.nv-daysep{font-size:9.5px;color:#4a4a4a;letter-spacing:.09em;padding:5px 2px 1px;
  border-top:1px solid #1e1e1e;flex:0 0 auto}
.nv-daysep:first-child{border-top:none;padding-top:0}
.nv-card{position:relative;border:1px solid #282828;border-radius:4px;overflow:hidden;
  cursor:pointer;background:#1c1c1c;flex:0 0 auto}
.nv-card:hover{border-color:#e8a13a88}
.nv-card.sel{border-color:#e8a13a}
.nv-card.broken{opacity:.32;border-style:dashed}
#nv-root.dropping{outline:2px dashed #e8a13a;outline-offset:-6px}
.nv-card img,.nv-card video{width:100%;display:block;aspect-ratio:3/2;
  object-fit:cover;background:#000}
.nv-card .nv-vbadge{position:absolute;top:3px;left:3px;background:#000a;color:#7fc4e8;
  border-radius:3px;padding:0 4px;font-size:9px;letter-spacing:.08em;z-index:3}
.nv-exrthumb{width:100%;aspect-ratio:3/2;background:#221a2b;color:#b98fd6;display:flex;
  align-items:center;justify-content:center;font-size:13px;letter-spacing:.14em}
.nv-star{position:absolute;top:3px;right:3px;width:18px;height:18px;border-radius:3px;
  background:#000a;display:flex;align-items:center;justify-content:center;font-size:11px;
  color:#555;z-index:3}
.nv-star.on{color:#e8c04a}
.nv-star:hover{background:#000d;color:#e8c04a}
.nv-meta{padding:4px 6px;font-size:10px;line-height:1.35}
.nv-meta .n{color:#e8a13a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nv-meta .f{color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#nv-info{flex:0 0 auto;max-height:44%;overflow-y:auto;background:#101010;
  border-top:1px solid #262626;padding:8px;font-size:10.5px;line-height:1.5;display:none}
#nv-info.open{display:block}
#nv-info h4{margin:0 0 6px;font-size:10px;color:#555;letter-spacing:.08em;font-weight:400}
.nv-inode{margin-bottom:9px;padding-bottom:7px;border-bottom:1px solid #1c1c1c}
.nv-inode .c{color:#e8a13a;margin-bottom:2px}
.nv-ifield{display:flex;gap:6px;color:#888}
.nv-ifield b{color:#5a5a5a;font-weight:400;flex:0 0 auto}
.nv-ifield span{color:#bbb;word-break:break-word;min-width:0}
#nv-toast{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);
  background:#000d;border:1px solid #333;border-radius:4px;padding:6px 12px;
  font-size:11px;color:#e8a13a;opacity:0;transition:opacity .2s;pointer-events:none;z-index:20}
#nv-toast.show{opacity:1}
#nv-help{position:absolute;inset:0;background:#0a0a0aee;z-index:30;display:none;
  padding:26px 30px;overflow-y:auto}
#nv-help.open{display:block}
#nv-help h3{margin:0 0 14px;font-size:13px;color:#e8a13a;font-weight:400;
  letter-spacing:.05em}
#nv-help h5{margin:16px 0 6px;font-size:10px;color:#555;letter-spacing:.09em;font-weight:400}
.nv-hrow{display:flex;gap:12px;padding:2.5px 0;font-size:11.5px}
.nv-hrow kbd{flex:0 0 118px;color:#e8a13a;font:inherit}
.nv-hrow span{color:#999}
/* Brand bar. Slim on purpose: it is a credit, not a header, and every
   pixel it takes is a pixel the image does not get. */
#nv-brand{flex:0 0 auto;display:flex;align-items:center;gap:9px;padding:2px 10px;
  background:#101010;border-top:1px solid #232323;font-size:10px;color:#5a5a5a;
  user-select:none;min-height:25px}
#nv-sig{position:relative;white-space:nowrap;color:#e8a13a;letter-spacing:.02em;
  font-size:16px;line-height:1;padding:0 3px 5px;
  font-family:"Segoe Script","Bradley Hand","Brush Script MT",
  "Lucida Handwriting","Apple Chancery",cursive}
#nv-sig svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:8px;
  color:#e8a13a;opacity:.7}
.nv-brole{color:#6a6a6a;letter-spacing:.05em;white-space:nowrap}
.nv-bsep{color:#333}
.nv-blink{color:#7fc4e8;text-decoration:none;white-space:nowrap}
.nv-blink:hover{color:#a9dbf5;text-decoration:underline}
.nv-bver{margin-left:auto;color:#3f3f3f;white-space:nowrap;
  font-variant-numeric:tabular-nums}
/* Guided tour. The spotlight is one element with an enormous spread
   shadow: that paints everything outside it dark without needing a mask,
   four backdrop strips, or a second stacking context to keep in sync. */
#nv-tour{position:absolute;inset:0;z-index:40;display:none}
#nv-tour.on{display:block}
#nv-tourspot{position:absolute;border:2px solid #e8a13a;border-radius:5px;
  box-shadow:0 0 0 9999px #000000c4,0 0 14px #e8a13a66;pointer-events:none;
  transition:left .18s,top .18s,width .18s,height .18s}
/* The card is parked at one of two fixed spots — low, or high when the
   spotlight is over the low one. Chasing the highlighted element with
   arbitrary coordinates is how a tour ends up half off the panel. */
#nv-tourcard{position:absolute;left:50%;transform:translateX(-50%);
  width:min(420px,calc(100% - 32px));bottom:22px;background:#161616;
  border:1px solid #3a3a3a;border-radius:7px;padding:13px 14px 11px;
  box-shadow:0 14px 40px #000d;transition:bottom .18s,top .18s}
#nv-tourcard.high{bottom:auto;top:22px}
.nv-tourhead{display:flex;align-items:baseline;gap:8px;margin-bottom:7px}
.nv-tourtitle{color:#e8a13a;font-size:13px;flex:1 1 auto}
.nv-tourcount{color:#666;font-size:10px;flex:0 0 auto;
  font-variant-numeric:tabular-nums}
.nv-tourbody{color:#c4c4c4;font-size:11.5px;line-height:1.65;min-height:62px}
.nv-tourprog{height:3px;background:#282828;border-radius:2px;margin:11px 0 10px;
  overflow:hidden}
.nv-tourbar{height:100%;width:0;background:#e8a13a}
.nv-tournav{display:flex;gap:6px;align-items:center}
.nv-tournav .nv-btn{padding:5px 10px;font-size:11px}
.nv-tourhint{flex:1 1 auto;text-align:center;color:#4d4d4d;font-size:9.5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#nv-ctx{position:fixed;background:#161616;border:1px solid #333;border-radius:4px;
  padding:4px 0;z-index:9999;display:none;box-shadow:0 6px 20px #000b;min-width:150px}
.nv-ctxi{padding:5px 12px;font-size:11px;color:#bbb;cursor:pointer;white-space:nowrap}
.nv-ctxi:hover{background:#e8a13a;color:#111}
.nv-ctxsep{height:1px;background:#2a2a2a;margin:4px 0}
`;

// =================================================================
// UI
// =================================================================
/**
 * The brand bar: authorship, contact, version.
 *
 * The signature is set type, not an image — a font stack ending in
 * `cursive` costs nothing to ship and keeps the "copy the folder and it
 * works" promise intact. Windows resolves it to Segoe Script, macOS to
 * Apple Chancery, and anything else falls back to whatever cursive face it
 * has. Swap in an inline SVG here if the logotype has to be exact.
 */
function buildBrand(doc) {
  const bar = el(doc, "div", "nv-brand");

  const sig = el(doc, "span", "nv-sig");
  sig.textContent = NV_AUTHOR;
  sig.title = NV_AUTHOR;
  // Hand-drawn underline flourish, so the name reads as a mark rather than
  // as italic text that failed to load a font.
  sig.insertAdjacentHTML("beforeend",
    '<svg viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M2 7C22 2 44 9 66 4.5 84 1 104 3 118 6" fill="none" ' +
    'stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>');

  const role = el(doc, "span", null, "nv-brole");
  role.textContent = T("brandRole");

  bar.append(sig, role);

  const link = (label, href) => {
    const sep = el(doc, "span", null, "nv-bsep");
    sep.textContent = "·";
    bar.appendChild(sep);
    if (!href) {
      const s = el(doc, "span", null, "nv-brole");
      s.textContent = label;
      bar.appendChild(s);
      return;
    }
    const a = doc.createElement("a");
    a.className = "nv-blink";
    a.href = href;
    a.textContent = label;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    bar.appendChild(a);
  };

  link(NV_EMAIL, `mailto:${NV_EMAIL}`);
  for (const l of NV_LINKS) link(l.label, l.href);

  const ver = el(doc, "span", null, "nv-bver");
  ver.textContent = `NukeViewer ${NV_VERSION}`;
  bar.appendChild(ver);

  return { bar, roleEl: role };
}

/** Thin vertical rule, for grouping controls inside a bar. */
function rule(doc) {
  return el(doc, "span", null, "nv-sep");
}

function el(doc, tag, id, cls) {
  const e = doc.createElement(tag);
  if (id) e.id = id;
  if (cls) e.className = cls;
  return e;
}

function buildUI(doc, container) {
  const style = doc.createElement("style");
  style.textContent = CSS;
  doc.head.appendChild(style);

  const root = el(doc, "div", "nv-root");
  const grip = el(doc, "div", "nv-grip");
  const fgrip = el(doc, "div", "nv-fgrip");
  // Edge and corner handles; the south-east one is fgrip, which already
  // carries the visible grip marks.
  const rzHandles = { se: fgrip };
  for (const edge of ["n", "s", "w", "e", "nw", "ne", "sw"]) {
    rzHandles[edge] = el(doc, "div", null, `nv-rz nv-rz-${edge}`);
  }
  const wrap = el(doc, "div", "nv-wrap");

  const bar = el(doc, "div", "nv-bar");
  const tabs = el(doc, "div", "nv-tabs");
  const label = el(doc, "div", "nv-label");

  const chan = el(doc, "div", "nv-chan");
  const chBtns = {};
  for (const c of ["C", "R", "G", "B", "A"]) {
    const b = el(doc, "div", null, "nv-ch");
    b.textContent = c;
    b.title = c === "C" ? T("tColor") : T("tChan", c);
    b.onclick = () => setChannel(c === "C" ? "rgb" : c.toLowerCase());
    chan.appendChild(b);
    chBtns[c] = b;
  }

  // Layer / AOV picker. Only shown when the current slot is an EXR; for
  // everything else the fixed C/R/G/B/A buttons still say it all.
  const layerSel = doc.createElement("select");
  layerSel.id = "nv-layer";
  layerSel.title = T("tLayer");
  layerSel.style.display = "none";

  // Colour controls. Same visibility rule as the layer picker: they only
  // appear on an EXR slot, because they only mean anything on float data.
  const viewSel = doc.createElement("select");
  viewSel.id = "nv-view";
  viewSel.title = T("tView");
  for (const v of NVEXR.DISPLAY_VIEWS) {
    const o = doc.createElement("option");
    o.value = v;
    o.textContent = VIEW_LABEL[v] || v;
    viewSel.appendChild(o);
  }

  const satIn = doc.createElement("input");
  satIn.id = "nv-sat";
  satIn.type = "number";
  satIn.min = "0"; satIn.max = "4"; satIn.step = "0.1";
  satIn.title = T("tSat");

  const mk = (txt, title, cls) => {
    const b = el(doc, "div", null, "nv-btn" + (cls ? " " + cls : ""));
    b.textContent = txt; if (title) b.title = title;
    return b;
  };

  const btnConnect = mk(T("bConnect"), T("tConnect"), "acc");
  const btnWipe = mk(T("bWipe"), T("tWipe"));
  const btnDiff = mk(T("bDiff"), T("tDiff"), "diff");
  const btnBlend = mk("over", T("tBlend"));
  const btnPin = mk("📌", T("tPin"));
  const btnInfo = mk("ⓘ", T("tInfo"));
  const btnExp = mk("⤓", T("tExp"));
  const btnGraph = mk("⤴", T("tGraph"), "acc");
  const btnGal = mk("▦", T("tGal"));
  const btn11 = mk("1:1", T("t11"));
  const btnFit = mk(T("bFit"), T("tFit"));
  const btnHelp = mk("?", T("tHelp"));
  const btnClip = mk("CLIP", T("tClip"));
  const btnCurves = mk("∿", T("tCurves"));
  const btnLockB = mk("B", T("tLockB"));
  const btnSwap = mk("⇄", T("tSwap"));
  const btnZoom = mk("100%", T("tZoom"));
  const btnGuides = mk("⊞", T("tGuides"));
  const btnFlip = mk("⇋", T("tFlip"));
  const btnUi = mk("A", T("tUiScale"));
  const btnTour = mk(T("bTour"), T("tTour"), "acc");
  const btnLang = mk(LANG === "es" ? "EN" : "ES", T("tLang"));
  const btnMode = mk("⛶", T("tMode"));
  const btnPop = mk("⧉", T("tPop"));
  const btnX = mk("✕", T("tClose"));

  const winGrp = el(doc, "div", "nv-wingrp");
  winGrp.append(btnTour, btnUi, btnHelp, btnLang, btnMode, btnPop, btnX);

  // Top bar: what you are looking at and what you are comparing it to.
  // Everything that answers "how is it being shown" moved to the options
  // bar at the bottom — twenty controls in one row was a row nobody could
  // read, and the far end fell off the edge in a narrow panel.
  bar.append(tabs, label, btnConnect, rule(doc), btnWipe, btnDiff, btnBlend,
    btnLockB, btnSwap, rule(doc), btnPin, winGrp);

  const body = el(doc, "div", "nv-body");
  const stage = el(doc, "div", "nv-stage");
  const imgB = el(doc, "img", "nv-imgB");
  const imgA = el(doc, "img", "nv-imgA");
  const cv = el(doc, "canvas", "nv-cv");
  const wipeLine = el(doc, "div", "nv-wipeline");
  const empty = el(doc, "div", "nv-empty");
  const probe = el(doc, "div", "nv-probe");
  const gainBox = el(doc, "div", "nv-gain");
  const toastEl = el(doc, "div", "nv-toast");
  const help = el(doc, "div", "nv-help");
  // Composition guides, positioned over the image rather than over the
  // stage: thirds that ignore the frame edges would be decoration.
  const guides = el(doc, "div", "nv-guides");

  // Timeline. Hidden until the current slot has more than one frame, which
  // is true for an IMAGE batch, a video container and an animated still
  // alike — the transport does not care which it is driving.
  const tlWrap = el(doc, "div", "nv-time");
  const tlPlay = mk("▶", T("tPlay"));
  const tlIn = mk("[", T("tIn"));
  const tlOut = mk("]", T("tOut"));
  const tlLoop = mk("⟳", T("tLoop"));
  const tlMute = mk("🔊", T("tMute"));
  const tlCount = el(doc, "div", "nv-tcount");
  const tlFps = doc.createElement("input");
  tlFps.id = "nv-tfps";
  tlFps.type = "number";
  tlFps.min = "0.1";
  tlFps.step = "1";
  tlFps.title = T("tFps");
  const tlTrack = el(doc, "div", "nv-ttrack");
  tlTrack.title = T("tTrack");
  const tlRange = el(doc, "div", "nv-trange");
  const tlHead = el(doc, "div", "nv-thead");
  tlTrack.append(tlRange, tlHead);
  tlWrap.append(tlPlay, tlCount, tlTrack, tlIn, tlOut, tlLoop, tlFps, tlMute);

  stage.append(imgB, imgA, cv, guides, wipeLine, empty, probe, gainBox, toastEl);

  const side = el(doc, "div", "nv-side");
  const filterBox = el(doc, "div", "nv-filter");
  const filterSel = doc.createElement("select");
  const btnFav = mk("★", T("tFav"));
  const btnExr = mk("EXR", T("tExrSrc"));
  const btnBroken = mk("⊘", T("tBroken"));
  const btnClr = mk("🗑", T("tClear"));
  filterBox.append(filterSel, btnFav, btnExr, btnBroken, btnClr);
  const gal = el(doc, "div", "nv-gal");
  const info = el(doc, "div", "nv-info");
  side.append(filterBox, gal, info);

  const brand = buildBrand(doc);
  const tour = buildTour(doc, mk);

  // Curve editor, folded away until asked for: it needs real height and
  // most sessions never open it.
  const curveWrap = el(doc, "div", "nv-curvewrap");
  const curveCv = el(doc, "canvas", "nv-curve");
  curveCv.width = 240; curveCv.height = 240;
  const curveSide = el(doc, "div", "nv-curveside");
  const curveChBtns = {};
  for (const ch of ["rgb", "r", "g", "b"]) {
    const b = mk(ch.toUpperCase(), T("tCurveCh"), "ch-" + ch);
    b.onclick = () => {
      state.curveCh = ch;
      syncColorUI();
      drawCurveEditor();
    };
    curveChBtns[ch] = b;
    curveSide.appendChild(b);
  }
  const btnCurveReset = mk(T("bReset"), T("tCurveReset"));
  btnCurveReset.onclick = () => resetCurve(false);
  btnCurveReset.oncontextmenu = (e) => { e.preventDefault(); resetCurve(true); };
  const curveHint = el(doc, "div", null, "nv-curvehint");
  curveHint.textContent = T("curveHint");
  curveSide.append(btnCurveReset, curveHint);
  curveWrap.append(curveCv, curveSide);

  // Options bar: how the image is being shown, and what to do with it.
  const opt = el(doc, "div", "nv-opt");
  opt.append(chan, layerSel, rule(doc), viewSel, satIn, btnClip, btnCurves,
    rule(doc), btnZoom, btn11, btnFit, btnGuides, btnFlip,
    rule(doc), btnInfo, btnExp, btnGraph, btnGal);

  body.append(stage, side);
  wrap.append(bar, body, curveWrap, tlWrap, opt, brand.bar, help, tour.tour);
  root.append(grip, fgrip, ...Object.values(rzHandles).filter((h) => h !== fgrip),
    wrap);
  (container || doc.body).appendChild(root);

  const ctx = el(doc, "div", "nv-ctx");
  doc.body.appendChild(ctx);

  const u = { doc, root, grip, fgrip, rzHandles, wrap, bar, tabs, label, chan, chBtns, layerSel, body, stage,
    imgA, imgB, cv, wipeLine, empty, probe, gainBox, toastEl, help, ctx,
    side, filterSel, gal, info, viewSel, satIn, btnClip,
    brandRole: brand.roleEl, brandBar: brand.bar,
    tour: tour.tour, tourSpot: tour.spot, tourCard: tour.card,
    tourTitle: tour.title, tourCount: tour.count, tourBody: tour.body,
    tourBar: tour.bar, tourPlay: tour.play, tourPrev: tour.prev,
    tourNext: tour.next, tourDone: tour.done, tourHint: tour.hint,
    opt, curveWrap, curveCv, curveChBtns, btnCurves, btnCurveReset,
    tlWrap, tlPlay, tlIn, tlOut, tlLoop, tlMute, tlCount, tlFps, tlTrack,
    tlRange, tlHead,
    btnConnect, btnWipe, btnDiff, btnBlend, btnPin, btnInfo, btnExp, btnGraph,
    btnGal, btn11, btnFit, btnHelp, btnLang, btnMode, btnPop, btnX, btnFav,
    btnExr, btnClr, btnBroken, btnLockB, btnSwap, btnZoom, btnGuides, btnFlip,
    btnUi, btnTour,
    winGrp, guides };

  btnConnect.onclick = () => connectViewer(getSelectedNode());
  btnConnect.oncontextmenu = (e) => { e.preventDefault(); disconnectAllViewers(); };
  btnWipe.onclick = () => toggleWipe();
  btnWipe.oncontextmenu = (e) => { e.preventDefault(); toggleWipeAxis(); };
  btnLockB.onclick = () => toggleLockB();
  btnSwap.onclick = () => swapAB();
  btnZoom.onclick = () => cycleZoom();
  btnZoom.oncontextmenu = (e) => { e.preventDefault(); fit(); };
  btnGuides.onclick = () => cycleGuides();
  btnFlip.onclick = () => toggleFlip(false);
  btnFlip.oncontextmenu = (e) => { e.preventDefault(); toggleFlip(true); };
  btnUi.onclick = () => stepUiScale(1);
  btnUi.oncontextmenu = (e) => { e.preventDefault(); stepUiScale(-1); };
  btnTour.onclick = () => startTour();
  btnDiff.onclick = () => toggleDiff();
  btnBlend.onclick = () => cycleBlend();
  btnPin.onclick = () => pinCurrent();
  btnInfo.onclick = () => toggleInfo();
  btnExp.onclick = () => exportCompare();
  btnExp.oncontextmenu = (e) => { e.preventDefault(); copyViewToClipboard(); };
  btnGraph.onclick = () => sendToGraph();
  btnGal.onclick = () => { state.galleryOpen = !state.galleryOpen; applyMode(); saveLocal(); };
  btn11.onclick = () => zoom11();
  btnFit.onclick = () => fit();
  btnHelp.onclick = () => toggleHelp();
  btnLang.onclick = () => toggleLang();
  btnMode.onclick = () => cycleMode();
  btnPop.onclick = () => openPopout();
  btnX.onclick = () => hide();
  btnFav.onclick = () => {
    state.favOnly = !state.favOnly;
    btnFav.classList.toggle("on", state.favOnly);
    renderGallery(); requestRender();
  };
  btnClr.onclick = () => { if (confirm(T("confirmClear"))) clearHistory(); };
  btnBroken.onclick = () => {
    state.hideBroken = !state.hideBroken;
    saveLocal();
    syncSrcBtn(u);
    renderGallery();
    toast(T(state.hideBroken ? "brokenHidden" : "brokenShown"));
  };
  // A missing file can come back — a re-scan costs one render.
  btnBroken.oncontextmenu = (e) => {
    e.preventDefault();
    brokenKeys.clear();
    bumpHistory();
    renderGallery();
    toast(T("brokenRecheck"));
  };
  syncSrcBtn(u);
  btnExr.onclick = () => {
    const i = GAL_SOURCES.indexOf(state.gallerySrc);
    state.gallerySrc = GAL_SOURCES[(i + 1) % GAL_SOURCES.length];
    if (state.gallerySrc === "img") loadImageFiles();
    if (state.gallerySrc === "exr") loadExrFiles();
    if (state.gallerySrc === "vid") loadVideoFiles();
    syncSrcBtn(u);
    saveLocal();
    renderGallery();
  };
  tlPlay.onclick = () => togglePlay();
  tlIn.onclick = () => setInPoint();
  tlOut.onclick = () => setOutPoint();
  tlLoop.onclick = () => {
    state.loop = !state.loop;
    const rec = currentVideo();
    if (rec?.src?.el) rec.src.el.loop = false;   // el rango lo manejamos acá
    saveLocal(); renderTimeline();
  };
  tlMute.onclick = () => {
    state.muted = !state.muted;
    const rec = currentVideo();
    if (rec?.src?.el) rec.src.el.muted = state.muted;
    saveLocal(); renderTimeline();
  };
  tlFps.onchange = () => {
    const v = parseFloat(tlFps.value);
    if (!(v > 0)) { renderTimeline(); return; }
    state.fps = v;
    // A source that measured its own rate keeps it; this is the override
    // for the ones that could not, and for plain image batches.
    const rec = currentVideo();
    if (rec && !rec.src?.fpsMeasured) {
      rec.fps = v;
      if (rec.src) {
        rec.src.fps = v;
        rec.count = Math.max(1, Math.round((rec.src.duration || 0) * v)) || rec.count;
      }
    }
    saveLocal(); renderTimeline(); requestRender();
  };
  attachTimeline(u);
  layerSel.onchange = () => setExrLayer(layerSel.value);
  viewSel.onchange = () => {
    state.view = viewSel.value;
    saveLocal();
    repaintExr();
    toast(T("viewSet", VIEW_LABEL[state.view] || state.view));
  };
  satIn.onchange = () => {
    const v = parseFloat(satIn.value);
    if (!(v >= 0)) { syncColorUI(); return; }
    state.sat = Math.min(4, v);
    saveLocal();
    repaintExr();
    requestRender();
  };
  btnClip.onclick = () => cycleClip();
  btnCurves.onclick = () => toggleCurves();
  attachCurves(u);
  gainBox.title = T("tExposure");
  gainBox.onmousedown = (e) => e.stopPropagation();
  gainBox.onclick = (e) => { e.stopPropagation(); resetExposure(); };
  filterSel.onchange = () => {
    state.filterNode = filterSel.value; renderGallery(); requestRender();
  };
  help.onclick = () => toggleHelp();

  buildHelp(u);
  attachMouse(u);
  attachGrip(u);
  return u;
}

function buildHelp(u) {
  const doc = u.doc;
  u.help.innerHTML = "";
  const secs = T("help");

  const h3 = doc.createElement("h3");
  h3.textContent = T("helpTitle");
  u.help.appendChild(h3);

  for (const [title, rows] of secs) {
    const h5 = doc.createElement("h5");
    h5.textContent = title;
    u.help.appendChild(h5);
    for (const [k, d] of rows) {
      const r = doc.createElement("div");
      r.className = "nv-hrow";
      const kb = doc.createElement("kbd"); kb.textContent = k;
      const sp = doc.createElement("span"); sp.textContent = d;
      r.append(kb, sp);
      u.help.appendChild(r);
    }
  }

  const foot = doc.createElement("div");
  foot.style.cssText = "margin-top:20px;font-size:10.5px;color:#444";
  foot.textContent = T("helpFoot");
  u.help.appendChild(foot);
}

/** Rewrites every interface string into the current language. */
function relabelUI() {
  for (const u of [mainUI, ui]) {
    if (!u || !u.btnLang) continue;
    u.btnLang.textContent = LANG === "es" ? "EN" : "ES";
    u.btnLang.title = T("tLang");
    u.btnConnect.textContent = T("bConnect");
    u.btnConnect.title = T("tConnect");
    u.btnWipe.textContent = T("bWipe"); u.btnWipe.title = T("tWipe");
    u.btnDiff.textContent = T("bDiff"); u.btnDiff.title = T("tDiff");
    u.btnBlend.title = T("tBlend");
    u.btnPin.title = T("tPin");
    u.btnInfo.title = T("tInfo");
    u.btnExp.title = T("tExp");
    u.btnGraph.title = T("tGraph");
    u.btnLockB.title = T("tLockB");
    u.btnSwap.title = T("tSwap");
    u.btnZoom.title = T("tZoom");
    u.btnGuides.title = T("tGuides");
    u.btnFlip.title = T("tFlip");
    u.btnUi.title = T("tUiScale");
    u.btnTour.textContent = T("bTour");
    u.btnTour.title = T("tTour");
    u.tourPrev.textContent = T("bTourPrev");
    u.tourPrev.title = T("tTourPrev");
    u.tourNext.title = T("tTourNext");
    u.tourPlay.title = T("tTourPause");
    u.tourDone.title = T("tTourEnd");
    u.tourHint.textContent = T("tourHint");
    if (tourOpen()) showTourStep(tourIdx);
    u.btnWipe.title = `${T("tWipe")} · ${T("tWipeVert")}`;
    u.btnGal.title = T("tGal");
    u.btn11.title = T("t11");
    u.btnFit.textContent = T("bFit"); u.btnFit.title = T("tFit");
    u.btnHelp.title = T("tHelp");
    u.btnMode.title = T("tMode");
    u.btnPop.title = T("tPop");
    u.btnX.title = T("tClose");
    u.btnFav.title = T("tFav");
    u.btnClr.title = T("tClear");
    u.btnBroken.title = T("tBroken");
    u.layerSel.title = T("tLayer");
    u.gainBox.title = T("tExposure");
    u.satIn.title = T("tSat");
    u.btnClip.title = T("tClip");
    u.btnCurves.title = T("tCurves");
    u.btnCurveReset.textContent = T("bReset");
    u.btnCurveReset.title = T("tCurveReset");
    for (const b of Object.values(u.curveChBtns)) b.title = T("tCurveCh");
    if (u.curveWrap.querySelector(".nv-curvehint")) {
      u.curveWrap.querySelector(".nv-curvehint").textContent = T("curveHint");
    }
    u.brandRole.textContent = T("brandRole");
    syncSrcBtn(u);
    u.tlPlay.title = T("tPlay");
    u.tlIn.title = T("tIn");
    u.tlOut.title = T("tOut");
    u.tlLoop.title = T("tLoop");
    u.tlMute.title = T("tMute");
    u.tlFps.title = T("tFps");
    u.tlTrack.title = T("tTrack");
    for (const [c, b] of Object.entries(u.chBtns)) {
      b.title = c === "C" ? T("tColor") : T("tChan", c);
    }
    buildHelp(u);
  }
}

/**
 * Syncs the layer picker and the channel buttons to the current slot.
 * Non-EXR slots keep the plain fixed C/R/G/B/A behaviour.
 */
function relabelChannels() {
  if (!ui.layerSel) return;
  const rec = slotExr(resolveSlot(state.current));

  // Only the layer picker is EXR-specific now: saturation, curves and the
  // clipping overlays work on any source, so hiding them on a PNG was
  // hiding the whole feature from the people most likely to want it.
  syncColorUI();
  if (!rec || !rec.layers.length) {
    ui.layerSel.style.display = "none";
    for (const b of Object.values(ui.chBtns)) b.style.opacity = "";
    return;
  }

  ui.layerSel.style.display = "";
  const sig = rec.layers.map((l) => l.id).join(" ");
  if (ui.layerSel.dataset.sig !== sig) {
    ui.layerSel.innerHTML = "";
    for (const l of rec.layers) {
      const o = ui.doc.createElement("option");
      o.value = l.id;
      o.textContent = l.label;
      ui.layerSel.appendChild(o);
    }
    ui.layerSel.dataset.sig = sig;
  }
  ui.layerSel.value = rec.layerId;

  // Dim the channel buttons this layer has no data for — a depth AOV has
  // one channel, not four, and pretending otherwise just misleads.
  const nch = rec.img?.nch ?? 0;
  const has = { C: true, R: nch >= 1, G: nch >= 2, B: nch >= 3, A: nch >= 4 };
  for (const [k, b] of Object.entries(ui.chBtns)) {
    b.style.opacity = has[k] ? "" : ".3";
  }
}

// =================================================================
// Guided tour
// =================================================================
/**
 * A spotlight walkthrough of the panel: it points at the real controls
 * rather than at screenshots, so what it teaches is what is actually on
 * screen, in whatever layout and language the user has.
 *
 * It advances on a timer that the user can pause, because an onboarding
 * that moves on while you are still reading is worse than none. Arrow keys
 * and the buttons override the timer; Esc leaves.
 */
const TOUR_STEP_MS = 9000;

let tourIdx = 0;
let tourPaused = false;
let tourRAF = 0;
let tourStart = 0;
let tourElapsed = 0;
let tourRestore = null;    // panel we opened for a step, to put back

function tourOpen() { return !!ui.tour && ui.tour.classList.contains("on"); }

/** Steps whose target is not currently on screen are dropped. */
function tourSteps() {
  return TOUR.filter((s) => {
    const el2 = ui[s.target];
    if (!el2) return false;
    if (s.opens) return true;
    return el2.offsetParent !== null || el2.getBoundingClientRect().width > 0;
  });
}

function startTour() {
  if (!ui.tour) return;
  if (!state.visible) show();
  tourIdx = 0;
  tourPaused = false;
  tourElapsed = 0;
  tourRestore = null;
  state.seenTour = true;
  saveLocal();
  ui.tour.classList.add("on");
  showTourStep(0);
}

function endTour() {
  if (!ui.tour) return;
  cancelAnimationFrame(tourRAF);
  tourRAF = 0;
  ui.tour.classList.remove("on");
  restoreTourPanel();
}

function restoreTourPanel() {
  if (tourRestore === "curves") {
    // Only undo it if the tour is what opened it.
    if (state.curvesOpen) toggleCurves();
  }
  tourRestore = null;
}

function stepTour(dir) {
  const steps = tourSteps();
  const next = tourIdx + dir;
  if (next < 0) return;
  if (next >= steps.length) return endTour();
  showTourStep(next);
}

function toggleTourPause() {
  tourPaused = !tourPaused;
  ui.tourPlay.textContent = T(tourPaused ? "bTourPlay" : "bTourPause");
  ui.tourPlay.classList.toggle("on", tourPaused);
  if (!tourPaused) {
    tourStart = performance.now() - tourElapsed;
    tourRAF = requestAnimationFrame(tourTick);
  } else {
    cancelAnimationFrame(tourRAF);
    tourRAF = 0;
  }
}

function showTourStep(i) {
  const steps = tourSteps();
  const step = steps[i];
  if (!step) return endTour();
  tourIdx = i;

  restoreTourPanel();
  if (step.opens === "curves" && !state.curvesOpen) {
    toggleCurves();
    tourRestore = "curves";
  }

  const [title, body] = step[LANG] || step.en;
  ui.tourTitle.textContent = title;
  ui.tourBody.textContent = body;
  ui.tourCount.textContent = `${i + 1} / ${steps.length}`;
  ui.tourPrev.style.visibility = i === 0 ? "hidden" : "";
  const last = i === steps.length - 1;
  ui.tourNext.textContent = last ? T("tourLast") : T("bTourNext");

  placeTourSpot(ui[step.target]);

  tourElapsed = 0;
  tourStart = performance.now();
  ui.tourBar.style.width = "0%";
  cancelAnimationFrame(tourRAF);
  // The last step never auto-advances: it would close itself out from
  // under someone who is still reading it.
  if (!tourPaused && !last) tourRAF = requestAnimationFrame(tourTick);
  ui.tourPlay.style.visibility = last ? "hidden" : "";
  ui.tourPlay.textContent = T(tourPaused ? "bTourPlay" : "bTourPause");
}

/**
 * Puts the spotlight over an element, and moves the card out of its way.
 *
 * The card lives at the bottom of the panel and jumps to the top when the
 * highlight would sit behind it. Two fixed positions rather than following
 * the element: a card that chases arbitrary coordinates is a card that ends
 * up half off the edge on the one layout nobody tested.
 */
function placeTourSpot(target) {
  const root = ui.root.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  const pad = 6;
  const y = r.top - root.top - pad;
  const h = r.height + pad * 2;

  ui.tourSpot.style.left = `${r.left - root.left - pad}px`;
  ui.tourSpot.style.top = `${y}px`;
  ui.tourSpot.style.width = `${r.width + pad * 2}px`;
  ui.tourSpot.style.height = `${h}px`;

  const cardH = ui.tourCard.offsetHeight || 190;
  const cardTop = root.height - cardH - 22;
  ui.tourCard.classList.toggle("high", y + h > cardTop - 10);
}

function tourTick(now) {
  if (!tourOpen() || tourPaused) return;
  tourElapsed = now - tourStart;
  const p = Math.min(1, tourElapsed / TOUR_STEP_MS);
  ui.tourBar.style.width = `${p * 100}%`;
  if (p >= 1) return stepTour(1);
  tourRAF = requestAnimationFrame(tourTick);
}

function buildTour(doc, mk) {
  const tour = el(doc, "div", "nv-tour");
  const spot = el(doc, "div", "nv-tourspot");
  // el()'s third argument is the id, and the stylesheet targets this one by
  // id for exactly that reason. Styling it by class while creating it with
  // an id is what once left the card invisible and unpositioned, which
  // reads as a frozen panel rather than as a bug.
  const card = el(doc, "div", "nv-tourcard");

  const head = el(doc, "div", null, "nv-tourhead");
  const title = el(doc, "div", null, "nv-tourtitle");
  const count = el(doc, "div", null, "nv-tourcount");
  head.append(title, count);

  const body = el(doc, "div", null, "nv-tourbody");

  const bar = el(doc, "div", null, "nv-tourprog");
  const barIn = el(doc, "div", null, "nv-tourbar");
  bar.appendChild(barIn);

  // Worded, not just glyphs: this is the one panel a first-time user reads,
  // and it is the wrong place to make them guess what a triangle does.
  const nav = el(doc, "div", null, "nv-tournav");
  const prev = mk(T("bTourPrev"), T("tTourPrev"));
  const play = mk(T("bTourPause"), T("tTourPause"));
  const next = mk(T("bTourNext"), T("tTourNext"), "acc");
  const hint = el(doc, "div", null, "nv-tourhint");
  hint.textContent = T("tourHint");
  const done = mk("✕", T("tTourEnd"));
  nav.append(prev, play, next, hint, done);

  card.append(head, body, bar, nav);
  tour.append(spot, card);

  prev.onclick = () => stepTour(-1);
  next.onclick = () => stepTour(1);
  play.onclick = () => toggleTourPause();
  done.onclick = () => endTour();

  // Anywhere on the dimmed area moves forward, the way every tour people
  // have already used behaves. The card swallows its own clicks so the
  // buttons still mean what they say.
  tour.addEventListener("click", (e) => {
    if (card.contains(e.target)) return;
    stepTour(1);
  });
  card.addEventListener("click", (e) => e.stopPropagation());

  return {
    tour, spot, card, title, count, body, bar: barIn,
    play, prev, next, done, hint,
  };
}

// =================================================================
// Toast
// =================================================================
let toastTimer = null;
function toast(msg) {
  if (!ui.toastEl) return;
  ui.toastEl.textContent = msg;
  ui.toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toastEl.classList.remove("show"), 1900);
}

// =================================================================
// Gallery context menu
// =================================================================
function showCtx(x, y, items) {
  const c = ui.ctx;
  c.innerHTML = "";
  for (const it of items) {
    if (it === null) {
      const s = ui.doc.createElement("div");
      s.className = "nv-ctxsep";
      c.appendChild(s);
      continue;
    }
    const d = ui.doc.createElement("div");
    d.className = "nv-ctxi";
    d.textContent = it.label;
    d.onclick = () => { hideCtx(); it.fn(); };
    c.appendChild(d);
  }
  c.style.display = "block";
  // The menu carries the UI zoom, and zoom scales an element's own
  // coordinate space: left:500px at 150% lands at 750px on screen. The
  // pointer position has to be divided back out or the menu drifts further
  // from the cursor the larger the interface gets.
  const z = state.uiScale || 1;
  const vw = ui.doc.defaultView.innerWidth;
  const vh = ui.doc.defaultView.innerHeight;
  c.style.left = Math.min(x, vw - 170 * z) / z + "px";
  c.style.top = Math.min(y, vh - c.offsetHeight * z - 10) / z + "px";
}

function hideCtx() { if (ui.ctx) ui.ctx.style.display = "none"; }

// =================================================================
// Layout
// =================================================================
/**
 * ComfyUI's shell lays the workspace out as a CSS grid with columns
 * `auto 1fr auto`, and #comfyui-body-right is the empty element sitting in
 * the right one — the mount point ComfyUI itself keeps a handle on as
 * `app.bodyRight`. Docking there makes the graph canvas give up the width
 * instead of being covered by it, and stops the panel from painting over
 * ComfyUI's menus, since the slot's stacking context sits below them.
 *
 * Returns null on anything unexpected — an older frontend, a different shell,
 * the popout window — and the caller falls back to the fixed overlay.
 */
function dockSlot() {
  if (!ui.doc || ui.doc !== document) return null;
  try { if (app.bodyRight?.isConnected) return app.bodyRight; } catch (e) {}
  return document.getElementById("comfyui-body-right");
}

function mountRoot(parent) {
  if (parent && ui.root.parentElement !== parent) parent.appendChild(ui.root);
}

/**
 * Marks ComfyUI's slot as hosting us. It is the one bit of styling we put on
 * an element we do not own, so it gets cleaned up on every mode change —
 * an empty flex slot is harmless, but leaving state behind is not a habit.
 */
function setHost(on) {
  let slot = null;
  try { slot = app.bodyRight; } catch (e) {}
  slot = slot || document.getElementById("comfyui-body-right");
  if (slot) slot.classList.toggle("nv-host", !!on);
}

/**
 * Nudges ComfyUI into recomputing the canvas backing store after the grid
 * reflows around us. LiteGraph sizes the canvas from its CSS box on resize,
 * so without this the graph stays stretched until the next window resize.
 * Coalesced to one dispatch per frame — the dock grip fires it per mousemove.
 */
let nudgeQueued = false;
function nudgeCanvas() {
  if (nudgeQueued) return;
  nudgeQueued = true;
  requestAnimationFrame(() => {
    nudgeQueued = false;
    try { window.dispatchEvent(new Event("resize")); } catch (e) {}
  });
}

/** The eight resize handles only exist while the window floats. */
function showResizeHandles(on) {
  if (!ui.rzHandles) return;
  for (const h of Object.values(ui.rzHandles)) h.style.display = on ? "block" : "none";
}

/** Keeps the floating panel inside the viewport and above a usable size. */
function clampFloat() {
  const w = ui.doc?.defaultView || window;
  const W = w.innerWidth, H = w.innerHeight;
  const f = state.float;
  f.w = Math.max(FLOAT_MIN_W, Math.min(f.w, W - 20));
  f.h = Math.max(FLOAT_MIN_H, Math.min(f.h, H - 20));
  f.x = Math.max(0, Math.min(f.x, W - f.w));
  f.y = Math.max(0, Math.min(f.y, H - f.h));
}

const MODE_ICON = { docked: "⛶", floating: "❑", fullscreen: "⇥", popout: "⛶" };

function applyMode() {
  if (!ui.root) return;
  ui.root.className = "";
  ui.root.style.left = ui.root.style.top = ui.root.style.height = "";
  if (state.mode === "docked") {
    // Fall back to the old right-edge overlay when the slot isn't there.
    const slot = dockSlot();
    mountRoot(slot || ui.doc.body);
    setHost(!!slot);
    ui.root.classList.add(slot ? "nv-dockslot" : "nv-docked");
    ui.root.style.width = state.dockWidth + "px";
    // Explicit "block", never "": both grips carry display:none from an ID
    // rule, and clearing the inline style hands the win back to that rule —
    // which is what left the floating window with no resize handle at all.
    ui.grip.style.display = "block";
    showResizeHandles(false);
    nudgeCanvas();
  } else if (state.mode === "floating") {
    mountRoot(ui.doc.body);
    setHost(false);
    clampFloat();
    ui.root.classList.add("nv-float");
    ui.root.style.left = state.float.x + "px";
    ui.root.style.top = state.float.y + "px";
    ui.root.style.width = state.float.w + "px";
    ui.root.style.height = state.float.h + "px";
    ui.grip.style.display = "none";
    showResizeHandles(true);
    nudgeCanvas();
  } else if (state.mode === "fullscreen") {
    mountRoot(ui.doc.body);
    setHost(false);
    ui.root.classList.add("nv-full");
    ui.root.style.width = "";
    ui.grip.style.display = "none";
    showResizeHandles(false);
    nudgeCanvas();
  } else {
    ui.root.classList.add("nv-popout");
    ui.root.style.width = "";
    ui.grip.style.display = "none";
    showResizeHandles(false);
  }
  ui.side.classList.toggle("hidden", !state.galleryOpen);
  ui.btnGal.classList.toggle("on", state.galleryOpen);
  if (state.galleryOpen && galleryDirty && state.visible) renderGallery();
  ui.info.classList.toggle("open", state.infoOpen);
  ui.btnInfo.classList.toggle("on", state.infoOpen);
  ui.help.classList.toggle("open", state.helpOpen);
  ui.btnHelp.classList.toggle("on", state.helpOpen);
  ui.btnMode.textContent = MODE_ICON[state.mode] || "⛶";
  ui.btnPop.style.display = state.mode === "popout" ? "none" : "";
}

const MODE_CYCLE = ["docked", "floating", "fullscreen"];

function cycleMode() {
  if (state.mode === "popout") return;
  const i = MODE_CYCLE.indexOf(state.mode);
  state.mode = MODE_CYCLE[(i + 1) % MODE_CYCLE.length];
  applyMode();
  // Re-parenting the root moves the canvas with it; redraw rather than
  // trusting every browser to keep the bitmap across the move.
  if (state.visible) requestRender();
  saveLocal();
}

function toggleHelp() {
  state.helpOpen = !state.helpOpen;
  applyMode();
}

const FLOAT_MIN_W = 360;
const FLOAT_MIN_H = 260;

function attachGrip(u) {
  let drag = null;          // "dock" | "move" | "rz:<edge>"
  let offX = 0, offY = 0;
  let start = null;         // geometria al empezar un resize

  u.grip.addEventListener("mousedown", (e) => {
    if (state.mode !== "docked") return;
    drag = "dock"; e.preventDefault();
  });

  // In floating mode the toolbar doubles as a title bar. It is full of
  // buttons, so a drag only starts on the bar's own background or on the
  // label — never on a child that has its own click handler.
  u.bar.addEventListener("mousedown", (e) => {
    if (state.mode !== "floating") return;
    if (e.target !== u.bar && e.target !== u.label) return;
    drag = "move";
    offX = e.clientX - state.float.x;
    offY = e.clientY - state.float.y;
    e.preventDefault();
  });

  // Resize from any edge or corner, the way a window does. The anchor is
  // the opposite side: dragging the left edge must not move the right one.
  for (const [edge, h] of Object.entries(u.rzHandles)) {
    h.addEventListener("mousedown", (e) => {
      if (state.mode !== "floating") return;
      drag = "rz:" + edge;
      start = { ...state.float, mx: e.clientX, my: e.clientY };
      e.preventDefault();
      e.stopPropagation();
    });
  }

  // Double-click on the title bar docks and undocks, the way every window
  // does. The mode button is one entry in a long toolbar; this is the
  // gesture people try first when a floating panel is in the way.
  u.bar.addEventListener("dblclick", (e) => {
    if (state.mode === "popout") return;
    if (e.target !== u.bar && e.target !== u.label) return;
    e.preventDefault();
    state.mode = state.mode === "docked" ? "floating" : "docked";
    applyMode();
    if (state.visible) requestRender();
    saveLocal();
  });

  u.doc.addEventListener("mousemove", (e) => {
    if (!drag) return;
    if (drag === "dock") {
      const W = u.doc.defaultView.innerWidth;
      state.dockWidth = Math.max(340, Math.min(W - 160, W - e.clientX));
      u.root.style.width = state.dockWidth + "px";
      nudgeCanvas();
      return;
    }
    const f = state.float;
    if (drag === "move") {
      f.x = e.clientX - offX;
      f.y = e.clientY - offY;
    } else {
      const edge = drag.slice(3);
      const dx = e.clientX - start.mx;
      const dy = e.clientY - start.my;
      const W = u.doc.defaultView.innerWidth;
      const H = u.doc.defaultView.innerHeight;
      const cl = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
      // Each pair clamps the size first and derives the position from it,
      // so hitting the minimum size pins the dragged edge instead of
      // pushing the opposite one across the screen.
      if (edge.includes("e")) f.w = cl(start.w + dx, FLOAT_MIN_W, W - start.x);
      if (edge.includes("w")) {
        const w = cl(start.w - dx, FLOAT_MIN_W, start.x + start.w);
        f.x = start.x + start.w - w;
        f.w = w;
      }
      if (edge.includes("s")) f.h = cl(start.h + dy, FLOAT_MIN_H, H - start.y);
      if (edge.includes("n")) {
        const h = cl(start.h - dy, FLOAT_MIN_H, start.y + start.h);
        f.y = start.y + start.h - h;
        f.h = h;
      }
    }
    clampFloat();
    u.root.style.left = f.x + "px";
    u.root.style.top = f.y + "px";
    u.root.style.width = f.w + "px";
    u.root.style.height = f.h + "px";
  });

  u.doc.addEventListener("mouseup", () => {
    if (!drag) return;
    drag = null;
    start = null;
    // The stage changed size, so the fitted image no longer is.
    if (state.visible) applyTransform();
    saveLocal();
  });
}

// =================================================================
// Comparison: wipe / difference / blend
// =================================================================
/**
 * Which slot is the B side of every comparison.
 *
 * By default it is the slot you came from, which makes B a side effect of
 * navigation. Locking it turns one slot into a fixed reference — the
 * difference between glancing at two renders and actually matching one to
 * the other. Every comparison path reads this, never state.previous.
 */
function bSlot() {
  return state.lockB != null ? state.lockB : state.previous;
}

function toggleLockB() {
  if (state.lockB != null) {
    state.lockB = null;
    syncCompareUI();
    requestRender();
    return toast(T("lockBOff"));
  }
  const b = state.previous;
  if (b === state.current) return toast(T("noB"));
  state.lockB = b;
  syncCompareUI();
  requestRender();
  toast(T("lockBOn", slotName(b)));
}

/** Short human name for a slot, for toasts and the lock button. */
function slotName(n) {
  if (n === 0) return "MAIN";
  if (n >= PIN_SLOT_BASE) return "PIN";
  return `B${n}`;
}

/** Swaps which side is which, keeping a locked B locked. */
function swapAB() {
  const b = bSlot();
  if (b === state.current) return toast(T("noB"));
  const a = state.current;
  state.galleryView = null;
  state.current = b;
  state.previous = a;
  if (state.lockB != null) state.lockB = a;
  syncCompareUI();
  requestRender();
  toast(T("swapped"));
}

function syncCompareUI() {
  for (const u of [mainUI, ui]) {
    if (!u?.btnLockB) continue;
    const on = state.lockB != null;
    u.btnLockB.classList.toggle("on", on);
    u.btnLockB.textContent = on ? slotName(state.lockB) : "B";
  }
}

function toggleWipe() {
  state.wipe = !state.wipe;
  if (state.wipe && state.blend === "difference") state.blend = "over";
  ui.btnWipe.classList.toggle("on", state.wipe);
  requestRender();
}

/** Horizontal or vertical wipe. Vertical is what a sky replacement needs. */
function toggleWipeAxis() {
  state.wipeVert = !state.wipeVert;
  state.wipeX = 0.5;
  saveLocal();
  requestRender();
  toast(T(state.wipeVert ? "wipeVert" : "wipeHoriz"));
}

/**
 * Mirroring, for judging a composition the way a fresh eye would. Applied
 * as part of the view transform, so the pixels are untouched — the probe
 * un-mirrors the coordinate before reading, and the export is unaffected.
 */
function toggleFlip(vertical) {
  if (vertical) state.flipY = !state.flipY;
  else state.flipX = !state.flipX;
  applyTransform();
  syncViewUI();
  toast(vertical
    ? T(state.flipY ? "flopOn" : "flopOff")
    : T(state.flipX ? "flipOn" : "flipOff"));
}

const GUIDE_MODES = ["off", "thirds", "safe", "grid"];

function cycleGuides() {
  const i = GUIDE_MODES.indexOf(state.guides);
  state.guides = GUIDE_MODES[(i + 1) % GUIDE_MODES.length];
  saveLocal();
  syncViewUI();
  renderGuides();
  toast(T("guidesSet", T("guides" +
    state.guides.charAt(0).toUpperCase() + state.guides.slice(1))));
}

const ZOOM_PRESETS = [0.25, 0.5, 1, 2, 4];

function cycleZoom() {
  const next = ZOOM_PRESETS.find((z) => z > state.zoom + 0.001) ?? ZOOM_PRESETS[0];
  state.zoom = next;
  applyTransform();
  toast(`${Math.round(next * 100)}%`);
}

function syncViewUI() {
  // Runs from applyTransform, so it runs on every frame of a pan. Writing
  // textContent unconditionally there is a layout invalidation per frame
  // for a string that almost never changes.
  const z = `${Math.round(state.zoom * 100)}%`;
  for (const u of [mainUI, ui]) {
    if (!u?.btnGuides) continue;
    u.btnGuides.classList.toggle("on", state.guides !== "off");
    u.btnFlip.classList.toggle("on", state.flipX || state.flipY);
    if (u.btnZoom.textContent !== z) u.btnZoom.textContent = z;
  }
}

/**
 * Lays the guides over the image, not over the stage. Thirds that follow
 * the panel instead of the frame would be decoration; these track the
 * transform, so they stay on the picture at any zoom or pan.
 */
function renderGuides() {
  if (!ui.guides) return;
  const d = state.guides !== "off" && stageDims();
  if (!d) { ui.guides.style.display = "none"; return; }

  const r = ui.stage.getBoundingClientRect();
  const w = d.w * state.zoom, h = d.h * state.zoom;
  ui.guides.style.display = "block";
  ui.guides.className = `nv-g-${state.guides}`;
  ui.guides.style.width = `${w}px`;
  ui.guides.style.height = `${h}px`;
  ui.guides.style.left = `${(r.width - w) / 2 + state.panX}px`;
  ui.guides.style.top = `${(r.height - h) / 2 + state.panY}px`;
}

/**
 * Panel-only zoom for text and icons. The stage is deliberately excluded:
 * scaling the image with the chrome would make every pixel measurement a
 * lie. CSS zoom rather than a font-size cascade because the icons are
 * glyphs too, and this catches them without touching twenty rules.
 */
const UI_SCALES = [0.85, 1, 1.15, 1.3, 1.5, 1.75];

function stepUiScale(dir) {
  const i = UI_SCALES.indexOf(state.uiScale);
  const n = Math.max(0, Math.min(UI_SCALES.length - 1,
    (i < 0 ? 1 : i) + (dir > 0 ? 1 : -1)));
  state.uiScale = UI_SCALES[n];
  applyUiScale();
  saveLocal();
  toast(T("uiScaleSet", Math.round(state.uiScale * 100)));
}

function applyUiScale() {
  for (const u of [mainUI, ui]) {
    if (!u?.root) continue;
    for (const elm of [u.bar, u.opt, u.side, u.tlWrap, u.curveWrap,
      u.brandBar, u.help, u.ctx]) {
      if (elm) elm.style.zoom = String(state.uiScale);
    }
  }
}

function toggleDiff() {
  state.blend = state.blend === "difference" ? "over" : "difference";
  if (state.blend === "difference") { state.wipe = false; ui.btnWipe.classList.remove("on"); }
  syncBlendUI();
  requestRender();
}

function cycleBlend() {
  const i = BLENDS.indexOf(state.blend);
  state.blend = BLENDS[(i + 1) % BLENDS.length];
  if (state.blend !== "over") { state.wipe = false; ui.btnWipe.classList.remove("on"); }
  syncBlendUI();
  saveLocal();
  requestRender();
}

function syncBlendUI() {
  ui.btnBlend.textContent = state.blend;
  ui.btnDiff.classList.toggle("on", state.blend === "difference");
  ui.btnBlend.classList.toggle("on", state.blend !== "over");
}

function adjustGain(d) {
  state.gain = Math.max(0.1, Math.min(20, +(state.gain + d).toFixed(2)));
  saveLocal();
  requestRender();
  const isDiff = state.blend === "difference";
  toast(isDiff ? T("gain", state.gain) : T("opacity", Math.round(state.gain * 100)));
}

// =================================================================
// Curves
// =================================================================
/**
 * Builds a 256-entry lookup from control points, with monotone cubic
 * interpolation (Fritsch–Carlson). Monotone matters: a plain spline
 * overshoots between close points, and an overshoot in a curve editor
 * shows up as a bright halo the user never asked for.
 */
function curveLut(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const lut = new Uint8Array(256);

  if (n < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-6, xs[i + 1] - xs[i]);
    m[i] = (ys[i + 1] - ys[i]) / dx[i];
  }

  const t = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * m[i];
      t[i + 1] = tau * b * m[i];
    }
  }

  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    while (seg < n - 2 && x > xs[seg + 1]) seg++;
    const h = dx[seg];
    const s = Math.max(0, Math.min(1, (x - xs[seg]) / h));
    const s2 = s * s, s3 = s2 * s;
    const y = (2 * s3 - 3 * s2 + 1) * ys[seg]
      + (s3 - 2 * s2 + s) * h * t[seg]
      + (-2 * s3 + 3 * s2) * ys[seg + 1]
      + (s3 - s2) * h * t[seg + 1];
    lut[i] = Math.max(0, Math.min(255, Math.round(y * 255)));
  }
  return lut;
}

function isIdentityCurve(pts) {
  return pts.length === 2 && pts[0][1] === 0 && pts[1][1] === 1
    && pts[0][0] === 0 && pts[1][0] === 1;
}

// Per-channel and master collapsed into one table per channel, so the
// pixel loops do a single array read instead of two.
let curveTables = null;

function rebuildCurves() {
  const c = state.curves;
  const flat = isIdentityCurve(c.rgb) && isIdentityCurve(c.r)
    && isIdentityCurve(c.g) && isIdentityCurve(c.b);
  if (flat) { curveTables = null; return; }

  const master = curveLut(c.rgb);
  const out = {};
  for (const ch of ["r", "g", "b"]) {
    const own = curveLut(c[ch]);
    const t = new Uint8Array(256);
    for (let i = 0; i < 256; i++) t[i] = master[own[i]];
    out[ch] = t;
  }
  curveTables = out;
}

function curvesActive() { return curveTables !== null; }

function resetCurve(all) {
  if (all) {
    for (const ch of ["rgb", "r", "g", "b"]) state.curves[ch] = [[0, 0], [1, 1]];
  } else {
    state.curves[state.curveCh] = [[0, 0], [1, 1]];
  }
  onCurveChange();
}

const CURVE_COLOUR = { rgb: "#e8a13a", r: "#e06a6a", g: "#6ac97a", b: "#6a9be0" };

/** Redraws the editor: grid, the four curves ghosted, the live one on top. */
function drawCurveEditor() {
  const cv = ui.curveCv;
  if (!cv || !state.curvesOpen) return;
  const ctx = cv.getContext("2d");
  const S = cv.width;
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, S, S);

  ctx.strokeStyle = "#232323";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = Math.round((S * i) / 4) + 0.5;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
  }
  ctx.strokeStyle = "#2b2b2b";
  ctx.beginPath(); ctx.moveTo(0, S); ctx.lineTo(S, 0); ctx.stroke();

  // Every channel is drawn, the inactive ones dimmed — a curve you cannot
  // see is a curve you forget you left bent.
  for (const ch of ["r", "g", "b", "rgb"]) {
    const active = ch === state.curveCh;
    if (!active && isIdentityCurve(state.curves[ch])) continue;
    const lut = curveLut(state.curves[ch]);
    ctx.strokeStyle = CURVE_COLOUR[ch];
    ctx.globalAlpha = active ? 1 : 0.28;
    ctx.lineWidth = active ? 1.6 : 1;
    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * S;
      const y = S - (lut[i] / 255) * S;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const pts = state.curves[state.curveCh];
  ctx.fillStyle = CURVE_COLOUR[state.curveCh];
  for (const [px, py] of pts) {
    const x = px * S, y = S - py * S;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function attachCurves(u) {
  let dragIdx = -1;

  const at = (e) => {
    const r = u.curveCv.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)),
    ];
  };

  const nearest = (x, y) => {
    const pts = state.curves[state.curveCh];
    let best = -1, bd = 0.05;      // radio de agarre, en unidades del grafico
    pts.forEach(([px, py], i) => {
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };

  u.curveCv.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = at(e);
    const pts = state.curves[state.curveCh];
    dragIdx = nearest(x, y);
    if (dragIdx < 0) {
      pts.push([x, y]);
      pts.sort((a, b) => a[0] - b[0]);
      dragIdx = pts.findIndex((p) => p[0] === x && p[1] === y);
      onCurveChange();
    }
  });

  u.doc.addEventListener("mousemove", (e) => {
    if (dragIdx < 0) return;
    const pts = state.curves[state.curveCh];
    const [x, y] = at(e);
    // The two endpoints keep their x: a curve that does not start at black
    // and end at white is a crop, not a curve.
    const last = pts.length - 1;
    pts[dragIdx] = [dragIdx === 0 ? 0 : dragIdx === last ? 1 : x, y];
    if (dragIdx !== 0 && dragIdx !== last) {
      pts.sort((a, b) => a[0] - b[0]);
      dragIdx = pts.findIndex((p) => p[1] === y && p[0] === x);
    }
    onCurveChange();
  });

  u.doc.addEventListener("mouseup", () => { dragIdx = -1; });

  // Right-click removes a point, except the two that hold the ends.
  u.curveCv.oncontextmenu = (e) => {
    e.preventDefault();
    const [x, y] = at(e);
    const i = nearest(x, y);
    const pts = state.curves[state.curveCh];
    if (i > 0 && i < pts.length - 1) {
      pts.splice(i, 1);
      onCurveChange();
    }
  };
}

function toggleCurves() {
  state.curvesOpen = !state.curvesOpen;
  ui.curveWrap.classList.toggle("open", state.curvesOpen);
  syncColorUI();
  drawCurveEditor();
  saveLocal();
}

function onCurveChange() {
  rebuildCurves();
  saveLocal();
  drawCurveEditor();
  syncColorUI();
  repaintExr();
  requestRender();
}

// =================================================================
// Channels
// =================================================================
function setChannel(ch) {
  state.channel = ch;
  for (const [k, b] of Object.entries(ui.chBtns)) {
    b.classList.toggle("on", (ch === "rgb" && k === "C") || k.toLowerCase() === ch);
  }
  // For EXR the isolate happens on the float data, not on 8-bit pixels,
  // so the cached canvases have to be repainted.
  repaintExr();
}

// =================================================================
// Compositor — canvas when it is needed
// =================================================================
const loadCache = new Map();

function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (loadCache.has(src)) return loadCache.get(src);
  const p = new Promise((res) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
  loadCache.set(src, p);
  if (loadCache.size > 40) loadCache.delete(loadCache.keys().next().value);
  return p;
}

function needsCanvas(a, b) {
  // EXR always composites: its pixels live in a canvas, not an <img>.
  if (a?.exrEntry || b?.exrEntry) return true;
  // So does a paused video: the frozen frame is a canvas, which is exactly
  // what makes difference, probe, channels and export work on video with
  // no special cases anywhere downstream. While playing we hand the stage
  // over to the <video> element instead and those tools stand down.
  if (a?.videoEntry || b?.videoEntry) return !isLivePlayback();
  // Colour correction on 8-bit happens in the compositor's post pass, so
  // anything active there forces the canvas path — through an <img> the
  // correction would simply never run.
  return state.channel !== "rgb" || state.blend !== "over"
    || state.sat !== 1 || state.clip !== "off" || curvesActive();
}

// An <img> reports naturalWidth, a canvas reports width. Both are valid
// drawImage sources, which is what lets EXR reuse the whole compositor.
function srcW(x) { return x.naturalWidth ?? x.width; }
function srcH(x) { return x.naturalHeight ?? x.height; }

/**
 * The drawable backing a slot: a decoded EXR canvas, the frozen frame of a
 * video, or a loaded image. Every one of them is a valid drawImage source,
 * which is the whole reason the compositor never had to learn about them.
 */
async function slotSource(s) {
  if (s?.exrEntry) return exrCache.get(s.exrEntry.key)?.canvas || null;
  if (s?.videoEntry) {
    const rec = videoCache.get(s.videoEntry.key);
    return rec && rec.frame >= 0 ? rec.canvas : null;
  }
  return loadImg(s?.src);
}

// Guards against stale async work. Every composite() run takes a ticket;
// image loading and EXR decoding are awaited, so a newer run can finish
// first. Any run whose ticket is no longer current bails instead of
// painting an out-of-date frame over a fresh one.
let compositeToken = 0;

/**
 * Draws the current slot into ui.cv, blending or wiping against the
 * previous slot when the mode calls for it.
 *
 * Source-agnostic on purpose: slotSource() hands back an <img> for regular
 * images and a canvas for EXR, and drawImage accepts either. That is what
 * lets EXR reuse the entire comparison pipeline instead of duplicating it.
 */
async function composite() {
  const token = ++compositeToken;
  const a = resolveSlot(state.current);

  const iA = await slotSource(a);
  if (token !== compositeToken) return;
  if (!iA) { ui.cv.style.display = "none"; return; }

  const W = srcW(iA), H = srcH(iA);
  ui.cv.width = W; ui.cv.height = H;
  const ctx = ui.cv.getContext("2d", { willReadFrequently: true });
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(iA, 0, 0, W, H);

  // blend against the previous buffer
  if (state.blend !== "over" && bSlot() !== state.current) {
    const b = resolveSlot(bSlot());
    const iB = await slotSource(b);
    if (token !== compositeToken) return;
    if (iB) {
      const map = {
        difference: "difference", add: "lighter",
        multiply: "multiply", screen: "screen",
      };
      ctx.globalCompositeOperation = map[state.blend] || "source-over";
      ctx.globalAlpha = state.blend === "difference" ? 1 : Math.min(1, state.gain);
      ctx.drawImage(iB, 0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }
  }

  // Wipe. The <img> path clips in element space; here we clip in image
  // space and draw the divider into the canvas, so the seam lands exactly
  // on the boundary no matter how the view is panned or zoomed. Runs
  // before the post pass so both sides get the same channel treatment.
  const wiping = (state.wipe || state.wipeMomentary) && state.blend === "over";
  if (wiping && bSlot() !== state.current) {
    const b = resolveSlot(bSlot());
    const iB = await slotSource(b);
    if (token !== compositeToken) return;
    if (iB) {
      const vert = state.wipeVert;
      const cut = Math.round((vert ? H : W) * state.wipeX);
      const thick = Math.max(1, Math.round((vert ? H : W) / 1200));
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, vert ? W : cut, vert ? cut : H);
      ctx.clip();
      ctx.drawImage(iB, 0, 0, W, H);
      ctx.restore();
      ctx.fillStyle = "#fff";
      ctx.globalAlpha = 0.85;
      if (vert) ctx.fillRect(0, cut, W, thick);
      else ctx.fillRect(cut, 0, thick, H);
      ctx.globalAlpha = 1;
    }
  }

  // post pass: difference gain + channel isolation + colour correction.
  // An EXR arrives already corrected from paintExr, on the real float,
  // so repeating it here would apply everything twice.
  const eightBit = !a.exrEntry;
  const needGain = state.blend === "difference" && state.gain !== 1;
  const needIso = state.channel !== "rgb" && eightBit;
  const needColour = eightBit
    && (state.sat !== 1 || state.clip !== "off" || curvesActive());
  if (needGain || needIso || needColour) {
    let data;
    try { data = ctx.getImageData(0, 0, W, H); }
    catch (e) { toast(T("cantRead")); return; }
    const d = data.data;
    const g = state.gain;
    const off = needIso ? { r: 0, g: 1, b: 2, a: 3 }[state.channel] : undefined;

    if (needGain || off !== undefined) {
      for (let i = 0; i < d.length; i += 4) {
        if (needGain) {
          d[i] = Math.min(255, d[i] * g);
          d[i + 1] = Math.min(255, d[i + 1] * g);
          d[i + 2] = Math.min(255, d[i + 2] * g);
        }
        if (off !== undefined) {
          const v = d[i + off];
          d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
        }
      }
    }

    // Colour correction runs last and only on 8-bit sources, sharing its
    // maths and its ramp with the float path so the same shot reads the
    // same way whichever file it came from.
    if (needColour) {
      NVEXR.post8(d, W, {
        sat: state.sat,
        // Isolating a channel already replaced the pixel with a grey; a
        // false-colour pass on top of that would be measuring the isolate.
        clip: off === undefined ? state.clip : "off",
        curve: curveTables,
      });
    }
    ctx.putImageData(data, 0, 0);
  }

  if (token !== compositeToken) return;
  ui.imgA.style.display = "none";
  ui.imgB.style.display = "none";
  // Explicit "block", not "": #nv-cv carries display:none from an ID rule,
  // and clearing the inline style just hands the win back to that rule.
  ui.cv.style.display = "block";
  ui.cv.style.transform = ui.imgA.style.transform;
  ui.cv.style.clipPath = "";
}

// =================================================================
// Pixel probe
// =================================================================
const probeCv = document.createElement("canvas");
let probeSrc = null;
let probeReady = false;

async function prepProbe(src) {
  if (src === probeSrc && probeReady) return;
  probeSrc = src; probeReady = false;
  const im = await loadImg(src);
  if (!im || probeSrc !== src) return;
  probeCv.width = im.naturalWidth;
  probeCv.height = im.naturalHeight;
  probeCv.getContext("2d", { willReadFrequently: true }).drawImage(im, 0, 0);
  probeReady = true;
}

/** Formats a float channel value the way a compositor reads it. */
function fmtFloat(v) {
  if (!isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a < 0.0001 || a >= 100000)) return v.toExponential(3);
  return v.toFixed(a < 10 ? 4 : 2);
}

/**
 * Probe for EXR slots: reports the untouched float values, negatives and
 * over-range included, instead of the tone-mapped 8-bit result.
 */
function probeExr(rec, clientX, clientY) {
  const r = ui.stage.getBoundingClientRect();
  const natW = rec.img.width, natH = rec.img.height;
  const cx = r.width / 2 + state.panX;
  const cy = r.height / 2 + state.panY;
  let px = Math.floor((clientX - r.left - cx) / state.zoom + natW / 2);
  let py = Math.floor((clientY - r.top - cy) / state.zoom + natH / 2);
  if (state.flipX) px = natW - 1 - px;
  if (state.flipY) py = natH - 1 - py;

  const vals = NVEXR.sampleFloat(rec.img, px, py);
  if (!vals) return hideProbe();

  const names = rec.layer?.channels.map((c) => c.split(".").pop()) || [];
  const rows = vals
    .map((v, i) => `<b>${escapeHTML(names[i] ?? i)}</b> <span>${fmtFloat(v)}</span>`)
    .join("<br>");

  // Swatch shows the displayed colour, the numbers show the real data.
  const disp = rec.canvas.getContext("2d").getImageData(px, py, 1, 1).data;
  const hex = "#" + [disp[0], disp[1], disp[2]]
    .map((v) => v.toString(16).padStart(2, "0")).join("");

  ui.probe.innerHTML =
    `<span class="sw" style="background:${hex}"></span>` +
    `<span>${hex}</span><br>${rows}<br>` +
    `<b>xy</b> <span>${px}, ${py}</span>  <b>·</b> <span>${natW}×${natH}</span>`;
  ui.probe.style.display = "block";
}

function updateProbe(clientX, clientY) {
  const slot = resolveSlot(state.current);
  const rec = slotExr(slot);
  if (rec?.img && rec.canvas) return probeExr(rec, clientX, clientY);

  // Which surface to sample. Difference, blend and channel isolation change
  // what "the pixel" means, so those are read off the composited canvas —
  // that is the value being asked about. Colour correction does not: it is
  // a way of looking, and a probe that reported the corrected number would
  // be measuring the viewer instead of the file. Those read the source.
  const composited = state.channel !== "rgb" || state.blend !== "over";
  const vidRec = slotVideo(slot);
  const r = ui.stage.getBoundingClientRect();

  let natW, natH, readCtx;
  if (composited && ui.cv.style.display !== "none" && ui.cv.width) {
    natW = ui.cv.width; natH = ui.cv.height;
    readCtx = ui.cv.getContext("2d", { willReadFrequently: true });
  } else if (vidRec && vidRec.frame >= 0) {
    natW = vidRec.canvas.width; natH = vidRec.canvas.height;
    readCtx = vidRec.canvas.getContext("2d", { willReadFrequently: true });
  } else {
    if (!slot.src) return hideProbe();
    prepProbe(slot.src);
    if (!probeReady) return hideProbe();
    natW = probeCv.width; natH = probeCv.height;
    readCtx = probeCv.getContext("2d", { willReadFrequently: true });
  }
  if (!natW) return hideProbe();

  const cx = r.width / 2 + state.panX;
  const cy = r.height / 2 + state.panY;
  let px = Math.floor((clientX - r.left - cx) / state.zoom + natW / 2);
  let py = Math.floor((clientY - r.top - cy) / state.zoom + natH / 2);
  // Mirroring is a view transform, so the reading has to be un-mirrored
  // before it hits the pixel data — otherwise the probe reports the wrong
  // side of the frame with total confidence.
  if (state.flipX) px = natW - 1 - px;
  if (state.flipY) py = natH - 1 - py;

  if (px < 0 || py < 0 || px >= natW || py >= natH) return hideProbe();

  let d;
  try { d = readCtx.getImageData(px, py, 1, 1).data; }
  catch (e) { return hideProbe(); }

  const hex = "#" + [d[0], d[1], d[2]]
    .map((v) => v.toString(16).padStart(2, "0")).join("");
  ui.probe.innerHTML =
    `<span class="sw" style="background:${hex}"></span>` +
    `<span>${hex}</span><br>` +
    `<b>rgba</b> <span>${d[0]} ${d[1]} ${d[2]} ${d[3]}</span><br>` +
    `<b>xy</b> <span>${px}, ${py}</span>  <b>·</b> <span>${natW}×${natH}</span>`;
  ui.probe.style.display = "block";
}

function hideProbe() { if (ui.probe) ui.probe.style.display = "none"; }

// =================================================================
// Metadata
// =================================================================
function toggleInfo() {
  state.infoOpen = !state.infoOpen;
  if (state.infoOpen && !state.galleryOpen) state.galleryOpen = true;
  applyMode(); saveLocal();
  if (state.infoOpen) loadMeta();
}

/** Info panel for EXR slots: header facts and the full channel list. */
function renderExrMeta(rec) {
  const doc = ui.doc;
  const h = rec.header;
  ui.info.innerHTML = "";

  const title = doc.createElement("h4");
  title.textContent = `EXR · ${h.width}×${h.height}`;
  ui.info.appendChild(title);

  const facts = [
    ["file", rec.entry.filename],
    ["compression", h.compression],
    ["layer", rec.layer?.label ?? "—"],
  ];
  if (h.tiled) facts.push(["tiled", "yes"]);
  if (h.multipart) facts.push(["multipart", "yes"]);
  if (h.deep) facts.push(["deep", "yes"]);

  for (const [k, v] of facts) {
    const f = doc.createElement("div");
    f.className = "nv-ifield";
    f.innerHTML = `<b>${escapeHTML(k)}</b><span>${escapeHTML(String(v))}</span>`;
    ui.info.appendChild(f);
  }

  const box = doc.createElement("div");
  box.className = "nv-inode";
  const c = doc.createElement("div");
  c.className = "c";
  c.textContent = `channels  (${h.channels.length})`;
  box.appendChild(c);
  for (const ch of h.channels) {
    const f = doc.createElement("div");
    f.className = "nv-ifield";
    f.innerHTML = `<b>${escapeHTML(ch.name)}</b><span>${escapeHTML(ch.type)}</span>`;
    box.appendChild(f);
  }
  ui.info.appendChild(box);
}

let metaAbort = null;
async function loadMeta() {
  if (!state.infoOpen) return;

  const rec = slotExr(resolveSlot(state.current));
  if (rec?.header) return renderExrMeta(rec);

  const m = resolveSlot(state.current).meta;
  if (!m?.filename) {
    ui.info.innerHTML = `<h4>METADATA</h4><div style="opacity:.4">
      ${T("metaNoFile")}</div>`;
    return;
  }
  ui.info.innerHTML = `<h4>METADATA</h4><div style="opacity:.4">${T("metaReading")}</div>`;
  const q = new URLSearchParams({
    filename: m.filename, subfolder: m.subfolder || "", type: m.type || "output",
  });
  try {
    metaAbort?.abort();
    metaAbort = new AbortController();
    const r = await fetch(apiURL(`/nukeviewer/meta?${q}`), { signal: metaAbort.signal });
    if (!r.ok) throw new Error("404");
    renderMeta(await r.json(), m);
  } catch (e) {
    if (e.name === "AbortError") return;
    ui.info.innerHTML = `<h4>METADATA</h4><div style="opacity:.4">
      ${T("metaNone")}</div>`;
  }
}

function renderMeta(d, m) {
  const doc = ui.doc;
  ui.info.innerHTML = "";
  const h = doc.createElement("h4");
  h.textContent = `METADATA · ${d.width || "?"}×${d.height || "?"}`;
  ui.info.appendChild(h);

  const fn = doc.createElement("div");
  fn.className = "nv-ifield";
  fn.innerHTML = `<b>file</b><span>${escapeHTML(m.filename)}</span>`;
  ui.info.appendChild(fn);

  const list = d.summary || [];
  if (!list.length && !d.parameters) {
    const e = doc.createElement("div");
    e.style.cssText = "opacity:.4;margin-top:8px";
    e.textContent = T("metaNoWorkflow");
    ui.info.appendChild(e);
    return;
  }
  if (d.parameters) {
    const p = doc.createElement("div");
    p.className = "nv-inode";
    p.innerHTML = `<div class="c">parameters</div>
      <div class="nv-ifield"><span>${escapeHTML(d.parameters)}</span></div>`;
    ui.info.appendChild(p);
  }
  for (const n of list) {
    const box = doc.createElement("div");
    box.className = "nv-inode";
    const c = doc.createElement("div");
    c.className = "c";
    c.textContent = `${n.class_type}  #${n.node_id}`;
    box.appendChild(c);
    for (const [k, v] of Object.entries(n.fields)) {
      const f = doc.createElement("div");
      f.className = "nv-ifield";
      f.innerHTML = `<b>${escapeHTML(k)}</b><span>${escapeHTML(String(v))}</span>`;
      box.appendChild(f);
    }
    ui.info.appendChild(box);
  }
}

function escapeHTML(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// =================================================================
// Export
// =================================================================
/** Promisified canvas.toBlob, because every caller here awaits it. */
function canvasBlob(cv, type = "image/png") {
  return new Promise((res) => cv.toBlob(res, type));
}

/**
 * Copies what is on the stage straight to the clipboard, which is how a
 * frame actually reaches a chat window or a note — a download that has to
 * be found in a folder afterwards is a slower version of the same task.
 */
async function copyViewToClipboard() {
  const a = resolveSlot(state.current);
  if (isLivePlayback()) return toast(T("vidPlaying"));
  let cv = null;
  if (needsCanvas(a) && ui.cv.style.display !== "none") {
    cv = ui.cv;
  } else {
    const iA = await slotSource(a);
    if (!iA) return toast(T("nothingExport"));
    cv = ui.doc.createElement("canvas");
    cv.width = srcW(iA); cv.height = srcH(iA);
    cv.getContext("2d").drawImage(iA, 0, 0);
  }
  try {
    const blob = await canvasBlob(cv);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    toast(T("copied"));
  } catch (e) {
    toast(T("copyFail"));
  }
}

/**
 * Drops what is on screen into the open graph as a working LoadImage node.
 *
 * LoadImage reads from ComfyUI's input/ directory and nowhere else, so the
 * pixels have to get there first. They go through ComfyUI's own
 * /upload/image route — the same path a drag-and-drop takes — which brings
 * its path sanitising along instead of us reinventing it. Everything lands
 * in input/nukeviewer/ so it stays obvious later what put it there.
 *
 * A file already sitting in input/ is used where it is: re-uploading it
 * would only make a second copy of something LoadImage can already reach.
 */
async function sendToGraph() {
  const a = resolveSlot(state.current);
  // LoadImage cannot decode EXR, and handing it a tone-mapped PNG instead
  // would quietly throw away the float that made the file worth opening.
  if (a.exrEntry) return toast(T("graphNoExr"));
  if (isLivePlayback()) return toast(T("vidPlaying"));

  let value = null;

  if (a.meta?.type === "input" && !a.videoEntry) {
    const sub = a.meta.subfolder || "";
    value = sub ? `${sub}/${a.meta.filename}` : a.meta.filename;
  } else {
    let blob = null, name = null;
    if (a.videoEntry) {
      const rec = slotVideo(a);
      if (!rec || rec.frame < 0) return toast(T("nothingExport"));
      blob = await canvasBlob(rec.canvas);
      const base = String(a.videoEntry.filename).replace(/\.[^.]+$/, "");
      name = `${base}_f${String(rec.frame + 1).padStart(4, "0")}.png`;
    } else if (a.src) {
      try {
        const r = await fetch(a.src);
        if (!r.ok) throw new Error(String(r.status));
        blob = await r.blob();
      } catch (e) { return toast(T("cantLoad")); }
      name = a.meta?.filename || "nukeviewer.png";
    } else {
      return toast(T("nothingExport"));
    }
    if (!blob) return toast(T("cantLoad"));

    const fd = new FormData();
    fd.append("image", new File([blob], name, { type: blob.type || "image/png" }));
    fd.append("type", "input");
    fd.append("subfolder", "nukeviewer");
    fd.append("overwrite", "true");
    let d;
    try {
      const up = await fetch(apiURL("/upload/image"), { method: "POST", body: fd });
      if (!up.ok) throw new Error(String(up.status));
      d = await up.json();
    } catch (e) { return toast(T("graphUpFail")); }
    value = d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
  }

  const node = LiteGraph.createNode("LoadImage");
  if (!node) return toast(T("graphNoNode"));
  node.title = `▶ ${value.split("/").pop()}`;
  app.graph.add(node);
  placeInView(node);

  const w = node.widgets?.find((x) => x.name === "image");
  if (w) {
    // The combo was built when the graph loaded and has never heard of this
    // file, so the value has to be added before it can be selected.
    if (Array.isArray(w.options?.values) && !w.options.values.includes(value)) {
      w.options.values.push(value);
    }
    w.value = value;
    try { w.callback?.(value, app.canvas, node); } catch (e) {}
  }

  try { app.canvas.selectNode?.(node); } catch (e) {}
  app.graph.setDirtyCanvas(true, true);
  toast(T("graphSent", value));
}

/** Puts a freshly created node near the middle of what the user is looking at. */
function placeInView(node) {
  try {
    const ds = app.canvas?.ds;
    const r = app.canvasEl?.getBoundingClientRect?.();
    if (ds?.offset && r?.width) {
      node.pos = [
        -ds.offset[0] + (r.width / ds.scale) / 2 - 110,
        -ds.offset[1] + (r.height / ds.scale) / 2 - 130,
      ];
      return;
    }
  } catch (e) { /* litegraph interno cambió: caemos al default */ }
  const sel = getSelectedNode();
  node.pos = sel ? [sel.pos[0] + 260, sel.pos[1]] : [80, 80];
}

async function exportCompare() {
  const a = resolveSlot(state.current);
  if (!a.src && !a.exrEntry && !a.videoEntry) return toast(T("nothingExport"));
  // A playing video has no frame to hand over — the pixels are on a <video>
  // element, not in a canvas we own. Pause and the frozen frame exports.
  if (isLivePlayback()) return toast(T("vidPlaying"));

  // when a composited canvas exists, export exactly what is on screen
  if (needsCanvas(a) && ui.cv.style.display !== "none") {
    return downloadCanvas(ui.cv, "nukeviewer_view");
  }

  const b = resolveSlot(bSlot());
  const iA = await slotSource(a);
  if (!iA) return toast(T("cantLoad"));

  if ((!b.src && !b.exrEntry && !b.videoEntry) || bSlot() === state.current) {
    const cv = ui.doc.createElement("canvas");
    cv.width = srcW(iA); cv.height = srcH(iA);
    cv.getContext("2d").drawImage(iA, 0, 0);
    return downloadCanvas(cv, "nukeviewer_shot");
  }

  const iB = await slotSource(b);
  if (!iB) return toast(T("cantLoadB"));

  const W = Math.max(srcW(iA), srcW(iB));
  const H = Math.max(srcH(iA), srcH(iB));
  const cv = ui.doc.createElement("canvas");
  cv.width = W; cv.height = H + 34;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#111"; ctx.fillRect(0, 0, W, H + 34);

  const half = Math.round(W * state.wipeX);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 34, half, H); ctx.clip();
  ctx.drawImage(iB, 0, 34, W, H); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(half, 34, W - half, H); ctx.clip();
  ctx.drawImage(iA, 0, 34, W, H); ctx.restore();

  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(half, 34); ctx.lineTo(half, H + 34); ctx.stroke();
  ctx.fillStyle = "#e8a13a"; ctx.font = "16px ui-monospace, monospace";
  ctx.fillText(`◀ ${b.label}`, 12, 23);
  const rt = `${a.label} ▶`;
  ctx.fillText(rt, W - ctx.measureText(rt).width - 12, 23);

  downloadCanvas(cv, "nukeviewer_compare");
}

function downloadCanvas(cv, name) {
  cv.toBlob((blob) => {
    const a = ui.doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}_${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(T("exported"));
  }, "image/png");
}

// =================================================================
// Render
// =================================================================
function applyTransform() {
  const sx = state.flipX ? -state.zoom : state.zoom;
  const sy = state.flipY ? -state.zoom : state.zoom;
  const t = `translate(${state.panX}px, ${state.panY}px) scale(${sx}, ${sy})`;
  ui.imgA.style.transform = t;
  ui.imgB.style.transform = t;
  ui.cv.style.transform = t;
  if (mountedVideo) mountedVideo.style.transform = t;
  ui.stage.classList.toggle("px", state.zoom >= 2.5);
  renderGuides();
  syncViewUI();
}

function tabThumb(slot) {
  const s = resolveSlot(slot);
  return s.src ? { src: s.src, label: s.label } : null;
}

function renderTabs() {
  ui.tabs.innerHTML = "";
  const mk = (n, txt, cls) => {
    const t = ui.doc.createElement("div");
    t.className = "nv-tab" + (cls ? " " + cls : "");
    t.textContent = txt;
    const filled = n === 0 ? state.history.length > 0
      : n >= PIN_SLOT_BASE ? true : !!state.buffers[n];
    if (filled) t.classList.add("filled");
    if (state.current === n && !state.galleryView) t.classList.add("active");
    t.onclick = () => selectSlot(n);

    if (filled) {
      const th = tabThumb(n);
      if (th) {
        const tip = ui.doc.createElement("div");
        tip.className = "nv-tip";
        const im = ui.doc.createElement("img");
        im.src = th.src; im.loading = "lazy";
        const lb = ui.doc.createElement("div");
        lb.textContent = th.label;
        tip.append(im, lb);
        t.appendChild(tip);
      }
    }

    if (n >= PIN_SLOT_BASE) {
      t.oncontextmenu = (e) => { e.preventDefault(); removePin(n); };
      t.title = T("tPinTab");
    } else {
      t.title = n === 0 ? T("tMain")
        : (state.buffers[n] ? getNodeTitle(state.buffers[n]) : T("tBufEmpty", n));
    }
    ui.tabs.appendChild(t);
  };
  mk(0, "M");
  for (let i = 1; i <= NUM_BUFFERS; i++) mk(i, String(i));
  for (const p of state.pins) mk(p.id, "📌", "pin");
}

function renderFilter() {
  const cur = state.filterNode;
  const source = gallerySource();
  const names = [...new Set(source.map((e) => e.nodeTitle))].sort();
  ui.filterSel.innerHTML = "";
  const all = ui.doc.createElement("option");
  all.value = ""; all.textContent = T("all", source.length);
  ui.filterSel.appendChild(all);
  for (const n of names) {
    const o = ui.doc.createElement("option");
    o.value = n; o.textContent = n;
    ui.filterSel.appendChild(o);
  }
  ui.filterSel.value = names.includes(cur) ? cur : "";
  state.filterNode = ui.filterSel.value;
}

function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return T("today");
  if (diff === 1) return T("yesterday");
  return d.toLocaleDateString(undefined,
    { day: "2-digit", month: "short" }).toUpperCase();
}

/**
 * A card whose file did not load. The detection is necessarily late — the
 * browser has to try first — so the card is pulled out of the DOM there and
 * then rather than waiting for the next full render.
 *
 * The history entry itself is untouched: the file may be back tomorrow, and
 * losing the record of what was made is a worse outcome than a gap.
 */
function markBroken(key, card) {
  if (brokenKeys.has(key)) return;
  brokenKeys.add(key);
  bumpHistory();
  if (state.hideBroken) {
    card.remove();
    // MAIN may have been pointing at this very file.
    if (state.current === 0 && state.visible) requestRender();
  } else {
    card.classList.add("broken");
  }
}

/** The gallery source button shows the source it is on — label is state. */
function syncSrcBtn(u) {
  const t = u || ui;
  if (!t?.btnExr) return;
  t.btnExr.textContent = GAL_LABEL[state.gallerySrc] || "HIST";
  t.btnExr.title = T("tSrc");
  t.btnExr.classList.toggle("on", state.gallerySrc !== "hist");
  if (t.btnBroken) {
    t.btnBroken.classList.toggle("on", state.hideBroken);
    t.btnBroken.title = T("tBroken");
  }
}

/**
 * Rebuilds the gallery from scratch on every call, including after each
 * generation. Fine at this size, but it is the first thing to make
 * incremental if batch runs start feeling sticky.
 */
let galleryDirty = false;

function renderGallery() {
  if (!ui.gal) return;
  // Rebuilding 150 cards for a panel nobody can see is pure cost, and
  // generations arrive whether or not the gallery is open. The work is
  // deferred to the moment it becomes visible.
  if (!state.galleryOpen || !state.visible) { galleryDirty = true; return; }
  galleryDirty = false;
  renderFilter();
  ui.gal.innerHTML = "";
  let lastDay = null;

  const entries = galleryEntries();
  if (!entries.length && state.gallerySrc !== "hist") {
    const empty = ui.doc.createElement("div");
    empty.className = "nv-daysep";
    empty.textContent = state.gallerySrc === "vid"
      ? T("vidNoFiles") : T("exrNoFiles");
    ui.gal.appendChild(empty);
  }

  // Say how many were hidden. A gallery that quietly drops cards is
  // indistinguishable from one that lost them.
  if (state.hideBroken && brokenKeys.size) {
    const note = ui.doc.createElement("div");
    note.className = "nv-daysep";
    note.textContent = T("brokenCount", brokenKeys.size);
    ui.gal.appendChild(note);
  }

  for (const e of entries.slice(0, 150)) {
    const dl = dayLabel(e.ts);
    if (dl !== lastDay) {
      const sep = ui.doc.createElement("div");
      sep.className = "nv-daysep";
      sep.textContent = dl;
      ui.gal.appendChild(sep);
      lastDay = dl;
    }

    const card = ui.doc.createElement("div");
    card.className = "nv-card";
    if (state.galleryView?.key === e.key) card.classList.add("sel");

    // No browser decodes EXR, so there is no thumbnail to be had — say so
    // instead of showing a broken image.
    let im;
    if (e.isExr) {
      im = ui.doc.createElement("div");
      im.className = "nv-exrthumb";
      im.textContent = "EXR";
    } else if (e.isVideo) {
      // A <video> seeked just past the start is its own poster frame. An
      // animated WebP or GIF is a plain image and animates by itself, so it
      // gets the <img> path below only if the container cannot take it.
      im = ui.doc.createElement("video");
      im.src = `${e.url}#t=0.1`;
      im.preload = "metadata";
      im.muted = true;
      im.onerror = () => markBroken(e.key, card);
    } else {
      im = ui.doc.createElement("img");
      im.src = e.url; im.loading = "lazy";
      im.onerror = () => markBroken(e.key, card);
    }

    const star = ui.doc.createElement("div");
    star.className = "nv-star" + (state.favs[e.key] ? " on" : "");
    star.textContent = "★";
    star.onclick = (ev) => {
      ev.stopPropagation();
      if (state.favs[e.key]) delete state.favs[e.key];
      else state.favs[e.key] = true;
      saveLocal();
      renderGallery();
    };

    const meta = ui.doc.createElement("div");
    meta.className = "nv-meta";
    const n = ui.doc.createElement("div"); n.className = "n"; n.textContent = e.nodeTitle;
    const f = ui.doc.createElement("div"); f.className = "f";
    // Show the size for EXR: a 150 MB AOV render takes a visible moment
    // to download and decode, and knowing that up front explains the wait.
    f.textContent = e.isExr && e.size
      ? `${e.filename}  ·  ${(e.size / 1048576).toFixed(0)} MB`
      : e.filename;
    meta.append(n, f);

    card.append(im, star, meta);
    if (e.isVideo) {
      const badge = ui.doc.createElement("div");
      badge.className = "nv-vbadge";
      badge.textContent = "VID";
      card.appendChild(badge);
    }
    card.onclick = () => { state.galleryView = e; resetView(); requestRender(); };
    card.oncontextmenu = (ev) => {
      ev.preventDefault();
      const items = [];
      for (let i = 1; i <= NUM_BUFFERS; i++) {
        items.push({
          label: T("sendToBuffer", i),
          fn: () => { pinFromEntry(e, i); },
        });
      }
      items.push(null, {
        label: state.favs[e.key] ? T("unfav") : T("fav"),
        fn: () => {
          if (state.favs[e.key]) delete state.favs[e.key];
          else state.favs[e.key] = true;
          saveLocal(); renderGallery();
        },
      });
      showCtx(ev.clientX, ev.clientY, items);
    };
    ui.gal.appendChild(card);
  }
}

/** Sends a gallery entry to a fixed slot, as a named pin. */
function pinFromEntry(e, slotHint) {
  const id = PIN_SLOT_BASE + ++pinSeq;
  const label = `${e.nodeTitle} · ${e.filename}`;
  state.pins.unshift(e.isExr
    ? { id, label, exrEntry: e }
    : e.isVideo
      ? { id, label, videoEntry: e }
      : { id, label, src: e.url });
  if (state.pins.length > 6) state.pins.length = 6;
  selectSlot(id);
  toast(T("pinnedAs"));
}

let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

/**
 * Render path for EXR slots. Their pixels live in an offscreen canvas that
 * paintExr() keeps up to date, so everything goes through composite().
 */
function renderExr(a) {
  const rec = slotExr(a);

  ui.label.textContent = a.label;
  ui.imgA.style.display = "none";
  ui.imgB.style.display = "none";
  ui.wipeLine.style.display = "none";
  ui.imgA.removeAttribute("src");

  if (!rec || !rec.canvas) {
    ui.cv.style.display = "none";
    ui.empty.textContent = a.label;
    ui.gainBox.style.display = "none";
    hideProbe();
    renderTabs();
    relabelChannels();
    return;
  }

  ui.empty.textContent = "";
  composite();
  if (!state.viewInit) { state.viewInit = true; fit(); }

  ui.gainBox.style.display = "block";
  const ev = state.exposure > 0 ? `+${state.exposure}` : `${state.exposure}`;
  const bits = [`EV ${ev}`];
  bits.push(state.view === "raw"
    ? `γ${state.gammaView}` : (VIEW_LABEL[state.view] || state.view));
  if (state.sat !== 1) bits.push(`sat ${state.sat}`);
  if (state.clip !== "off") bits.push(state.clip === "clip" ? "CLIP" : "FC");
  ui.gainBox.textContent = bits.join(" · ");

  applyTransform();
  renderTabs();
  relabelChannels();
  renderTimeline();
  if (state.infoOpen) loadMeta();
}

/**
 * Render path for video slots, in two states, and the difference is the
 * whole design:
 *
 *   playing  the <video> element itself is on the stage and runs its own
 *            clock. Nothing reads pixels, so comparison and the probe stand
 *            down for as long as it plays.
 *   paused   the frozen frame is a canvas and everything goes through
 *            composite(), exactly like EXR — every existing tool works and
 *            none of them had to learn what a video is.
 */
function renderVideo(a) {
  const rec = slotVideo(a);
  ui.label.textContent = a.label;
  ui.imgA.style.display = "none";
  ui.imgB.style.display = "none";
  ui.wipeLine.style.display = "none";
  ui.imgA.removeAttribute("src");
  ui.imgA.style.clipPath = "";

  if (!rec || rec.loading || rec.error) {
    mountVideo(null);
    ui.cv.style.display = "none";
    ui.empty.textContent = a.label;
    ui.gainBox.style.display = "none";
    hideProbe();
    renderTabs();
    renderTimeline();
    return;
  }

  ui.empty.textContent = "";

  if (isLivePlayback()) {
    ui.cv.style.display = "none";
    mountVideo(rec);
    ui.gainBox.style.display = "block";
    ui.gainBox.textContent = T("vidPlaying");
  } else {
    mountVideo(null);
    if (rec.frame < 0) {
      // The first frame is still being decoded.
      ui.cv.style.display = "none";
      ui.empty.textContent = T("vidLoading");
    } else {
      composite();
    }
    ui.gainBox.style.display = state.blend !== "over" ? "block" : "none";
    if (state.blend !== "over") {
      ui.gainBox.textContent = state.blend === "difference"
        ? `diff  ×${state.gain}`
        : `${state.blend}  ${Math.round(Math.min(1, state.gain) * 100)}%`;
    }
  }

  if (!state.viewInit) { state.viewInit = true; fit(); }
  applyTransform();
  renderTabs();
  renderTimeline();
  if (state.infoOpen) loadMeta();
}

/**
 * Moves the <video> element onto the stage, or takes it off. Only one is
 * ever mounted: the element belongs to its record and is also what frame
 * extraction draws from, so leaving a stale one parked would paint an old
 * clip behind the current frame.
 */
let mountedVideo = null;
function mountVideo(rec) {
  const elv = rec?.src?.el || null;
  if (mountedVideo === elv) return;
  if (mountedVideo) {
    try { mountedVideo.remove(); } catch (e) {}
  }
  mountedVideo = elv;
  if (mountedVideo) {
    mountedVideo.className = "nv-vidlayer";
    mountedVideo.muted = state.muted;
    ui.stage.insertBefore(mountedVideo, ui.stage.firstChild);
    mountedVideo.style.transform =
      `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  }
}

function render() {
  const a = resolveSlot(state.current);

  if (a.exrEntry) { renderExr(a); return; }
  if (a.videoEntry) { renderVideo(a); return; }
  mountVideo(null);

  if (a.src) {
    if (ui.imgA.getAttribute("src") !== a.src) {
      ui.imgA.onload = () => {
        if (!state.viewInit) { state.viewInit = true; fit(); }
        if (needsCanvas()) composite();
      };
      ui.imgA.src = a.src;
    }
    ui.empty.textContent = "";
  } else {
    ui.imgA.style.display = "none";
    ui.cv.style.display = "none";
    ui.imgA.removeAttribute("src");
    ui.empty.textContent = a.label;
    ui.label.textContent = a.label;
    hideProbe();
    renderTabs();
    renderTimeline();
    return;
  }

  ui.label.textContent = a.label;
  const wiping = (state.wipe || state.wipeMomentary) && state.blend === "over";

  if (needsCanvas()) {
    composite();
    ui.wipeLine.style.display = "none";
  } else {
    ui.cv.style.display = "none";
    ui.imgA.style.display = "";

    if (wiping && bSlot() !== state.current) {
      const b = resolveSlot(bSlot());
      if (b.src) {
        if (ui.imgB.getAttribute("src") !== b.src) ui.imgB.src = b.src;
        // Same reason as #nv-cv above: #nv-imgB is display:none by ID rule.
        ui.imgB.style.display = "block";
        const pct = state.wipeX * 100;
        if (state.wipeVert) {
          ui.imgA.style.clipPath = `inset(${pct}% 0 0 0)`;
          ui.imgB.style.clipPath = `inset(0 0 ${100 - pct}% 0)`;
          ui.wipeLine.style.left = "";
          ui.wipeLine.style.top = `${pct}%`;
        } else {
          ui.imgA.style.clipPath = `inset(0 0 0 ${pct}%)`;
          ui.imgB.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
          ui.wipeLine.style.top = "";
          ui.wipeLine.style.left = `${pct}%`;
        }
        ui.wipeLine.classList.toggle("vert", state.wipeVert);
        ui.wipeLine.style.display = "block";
        ui.label.textContent = state.wipeVert
          ? `${b.label}  ▲ WIPE ▼  ${a.label}`
          : `${b.label}  ◀ WIPE ▶  ${a.label}`;
      }
    } else {
      ui.imgB.style.display = "none";
      ui.imgA.style.clipPath = "";
      ui.wipeLine.style.display = "none";
    }
  }

  // indicador de ganancia / opacidad
  if (state.blend !== "over") {
    ui.gainBox.style.display = "block";
    ui.gainBox.textContent = state.blend === "difference"
      ? `diff  ×${state.gain}`
      : `${state.blend}  ${Math.round(Math.min(1, state.gain) * 100)}%`;
  } else {
    ui.gainBox.style.display = "none";
  }

  applyTransform();
  renderTabs();
  renderTimeline();
  if (state.infoOpen) loadMeta();
}

// =================================================================
// View — zoom is deliberately NOT reset when the buffer changes
// =================================================================
/** Pixel dimensions of whatever is on the stage — image, EXR or video. */
function stageDims() {
  const s = resolveSlot(state.current);
  const rec = slotExr(s);
  if (rec?.img) return { w: rec.img.width, h: rec.img.height };
  const v = slotVideo(s);
  if (v?.src?.width) return { w: v.src.width, h: v.src.height };
  if (v?.canvas?.width) return { w: v.canvas.width, h: v.canvas.height };
  if (ui.imgA?.naturalWidth) {
    return { w: ui.imgA.naturalWidth, h: ui.imgA.naturalHeight };
  }
  return null;
}

function fit() {
  const d = stageDims();
  if (!d) return;
  const r = ui.stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  state.zoom = Math.min(r.width / d.w, r.height / d.h) * 0.94;
  state.panX = 0; state.panY = 0;
  applyTransform();
}

function zoom11() {
  state.zoom = 1;
  applyTransform();
  toast(T("oneToOne"));
}

function resetView() { state.viewInit = false; }

/**
 * Switches slots. Note what this does to `previous`: the slot you are
 * leaving becomes the B side of every comparison. That is why reaching
 * buffer 3 by way of buffer 5 gives you a different wipe than reaching it
 * from buffer 7 — the B side is a side effect of navigation, unless
 * state.lockB has been set, which is exactly what that lock is for.
 *
 * The view transform is deliberately left alone, so zoom and pan survive a
 * slot change. That is the Nuke behaviour and it is the whole point of
 * comparing at 400%.
 */
function selectSlot(n) {
  state.galleryView = null;
  if (state.current !== n) {
    if (state.playing) { state.playing = false; stopPlayback(); }
    state.previous = state.current;
    state.current = n;
    state.batchIndex = 0;
    // The range belongs to the clip you were watching, not to the next one.
    state.inPoint = 0;
    state.outPoint = -1;
  }
  if (!state.visible) show();
  else requestRender();
}

// =================================================================
// Playback and timeline
// =================================================================
/**
 * Frame count and playhead for the current slot, whatever is feeding it.
 * An IMAGE batch reports its length through resolveSlot; a video reports
 * its own. From here down nothing else needs to know the difference.
 */
function frameInfo() {
  const s = resolveSlot(state.current);
  const rec = slotVideo(s);
  const count = Math.max(1, rec ? rec.count : (s.batch || 1));
  return {
    s, rec, count,
    frame: Math.min(state.batchIndex, count - 1),
    fps: rec?.fps || state.fps,
  };
}

/** The in/out range, clamped to the current length. */
function rangeOf(count) {
  const a = Math.max(0, Math.min(state.inPoint, count - 1));
  const b = state.outPoint < 0
    ? count - 1
    : Math.max(a, Math.min(state.outPoint, count - 1));
  return { a, b };
}

/** True while the <video> element itself is on the stage, playing. */
function isLivePlayback() {
  if (!state.playing) return false;
  const rec = slotVideo(resolveSlot(state.current));
  return !!rec && rec.kind === "video" && !rec.error;
}

function setFrame(i) {
  const { count } = frameInfo();
  const { a, b } = rangeOf(count);
  let n = Math.round(i);
  if (n > b) n = state.loop ? a : b;
  if (n < a) n = state.loop ? b : a;
  state.batchIndex = n;
  requestRender();
  renderTimeline();
}

function stepFrame(dir) {
  const { count } = frameInfo();
  if (count < 2) return;
  if (state.playing) togglePlay();
  setFrame(state.batchIndex + dir);
}

function setInPoint() {
  const { count, frame } = frameInfo();
  state.inPoint = frame;
  if (state.outPoint >= 0 && state.outPoint < frame) state.outPoint = count - 1;
  renderTimeline();
}

function setOutPoint() {
  const { frame } = frameInfo();
  state.outPoint = frame;
  if (state.inPoint > frame) state.inPoint = 0;
  renderTimeline();
}

let playRAF = 0, playLast = 0, playAcc = 0;

function togglePlay() {
  const { count } = frameInfo();
  if (count < 2) return;
  state.playing = !state.playing;
  if (state.playing) startPlayback(); else stopPlayback();
  renderTimeline();
  requestRender();
}

function startPlayback() {
  const { rec, count } = frameInfo();
  const { a, b } = rangeOf(count);
  if (state.batchIndex >= b) state.batchIndex = a;

  const elv = rec?.kind === "video" ? rec.src?.el : null;
  if (elv) {
    elv.muted = state.muted;
    elv.loop = false;                 // el loop respeta el rango, no el archivo
    elv.currentTime = state.batchIndex / rec.fps;
    elv.play().catch(() => { /* autoplay bloqueado: queda pausado */ });
  }
  playLast = 0; playAcc = 0;
  playRAF = requestAnimationFrame(playTick);
}

/**
 * Stops and freezes. The freeze is the important half: it repaints the
 * frame the element stopped on into the record's canvas, which is what
 * gives difference, probe and export something to work with.
 */
function stopPlayback() {
  if (playRAF) cancelAnimationFrame(playRAF);
  playRAF = 0;
  const { rec, count } = frameInfo();
  const elv = rec?.kind === "video" ? rec.src?.el : null;
  if (elv) {
    elv.pause();
    // floor, not round: currentTime sits inside the frame being shown, so
    // rounding would report the next one from the halfway mark on.
    state.batchIndex = Math.max(0,
      Math.min(Math.floor(elv.currentTime * rec.fps), count - 1));
    rec.frame = -1;
    wantFrame(rec, state.batchIndex);
  }
  requestRender();
}

function playTick(now) {
  if (!state.playing) return;
  const { rec, count, fps } = frameInfo();
  const { a, b } = rangeOf(count);
  const elv = rec?.kind === "video" ? rec.src?.el : null;

  if (elv) {
    // The element runs its own clock; we only follow it, so the counter and
    // the playhead report what is actually on screen.
    const f = Math.max(0, Math.min(Math.floor(elv.currentTime * rec.fps), count - 1));
    if (f !== state.batchIndex) { state.batchIndex = f; renderTimeline(); }
    if (elv.ended || f >= b) {
      if (state.loop) {
        elv.currentTime = a / rec.fps;
        elv.play().catch(() => {});
      } else {
        state.playing = false;
        stopPlayback();
        renderTimeline();
        return;
      }
    }
  } else {
    // Frames we step ourselves: image batches and animated stills. A time
    // accumulator rather than a fixed step, so a slow decode drops frames
    // instead of playing everything in slow motion.
    if (!playLast) playLast = now;
    playAcc += now - playLast;
    playLast = now;
    const step = 1000 / Math.max(0.1, fps);
    if (playAcc >= step) {
      const jump = Math.min(Math.floor(playAcc / step), 8);
      playAcc -= jump * step;
      let n = state.batchIndex + jump;
      if (n > b) {
        if (!state.loop) {
          state.playing = false;
          state.batchIndex = b;
          stopPlayback();
          renderTimeline();
          return;
        }
        const span = Math.max(1, b - a + 1);
        n = a + ((n - a) % span);
      }
      state.batchIndex = n;
      requestRender();
      renderTimeline();
    }
  }
  playRAF = requestAnimationFrame(playTick);
}

function renderTimeline() {
  if (!ui.tlWrap) return;
  const { count, frame, fps, rec } = frameInfo();
  if (count < 2) { ui.tlWrap.style.display = "none"; return; }
  ui.tlWrap.style.display = "flex";

  const { a, b } = rangeOf(count);
  ui.tlPlay.textContent = state.playing ? "❚❚" : "▶";
  ui.tlPlay.classList.toggle("on", state.playing);
  ui.tlLoop.classList.toggle("on", state.loop);
  ui.tlMute.classList.toggle("on", !state.muted);
  ui.tlMute.style.display = rec?.kind === "video" ? "" : "none";
  // A container with B-frames or a variable rate can hand back a different
  // frame than the one asked for. Report what is on screen, flagged, rather
  // than the number that was requested.
  const off = rec && rec.frame >= 0 && rec.actual != null && rec.actual !== frame;
  ui.tlCount.textContent = off
    ? `${rec.actual + 1}* / ${count}`
    : `${frame + 1} / ${count}`;
  ui.tlCount.title = off ? T("frameOff") : "";
  if (ui.doc.activeElement !== ui.tlFps) ui.tlFps.value = String(fps);

  const pct = (x) => (count < 2 ? 0 : (x / (count - 1)) * 100);
  ui.tlHead.style.left = `${pct(frame)}%`;
  ui.tlRange.style.left = `${pct(a)}%`;
  ui.tlRange.style.right = `${100 - pct(b)}%`;
}

function attachTimeline(u) {
  let scrubbing = false;

  const seekTo = (e) => {
    const r = u.tlTrack.getBoundingClientRect();
    const { count } = frameInfo();
    if (count < 2 || !r.width) return;
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    setFrame(t * (count - 1));
  };

  u.tlTrack.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (state.playing) togglePlay();
    scrubbing = true;
    seekTo(e);
    e.preventDefault();
  });
  u.doc.addEventListener("mousemove", (e) => { if (scrubbing) seekTo(e); });
  u.doc.addEventListener("mouseup", () => { scrubbing = false; });

  u.tlTrack.oncontextmenu = (e) => {
    e.preventDefault();
    state.inPoint = 0;
    state.outPoint = -1;
    renderTimeline();
    toast(T("rangeFull"));
  };
}

function show() {
  state.visible = true;
  ui.root.style.display = "block";
  // Marked dirty rather than rendered here: applyMode() below draws it once
  // if the panel is open, and rendering twice on every open is the kind of
  // waste that only shows up with a full gallery.
  galleryDirty = true;
  applyMode();
  syncBlendUI();
  render();
  if (!state.viewInit) setTimeout(() => { if (!state.viewInit) { state.viewInit = true; fit(); } }, 60);

  // First time the panel is ever opened, run the tour — but only then, and
  // only because the user opened it. Popping a walkthrough over ComfyUI at
  // startup, uninvited, would be the other kind of onboarding.
  if (!state.seenTour) {
    setTimeout(() => { if (!state.seenTour && state.visible) startTour(); }, 350);
  }
}

function hide() {
  state.visible = false;
  state.wipeMomentary = false;
  if (state.playing) { state.playing = false; stopPlayback(); }
  // Closing the panel with the tour up would otherwise leave it running,
  // waiting behind a hidden panel to reappear on the next open.
  if (tourOpen()) endTour();
  hideCtx();
  if (ui.root) ui.root.style.display = "none";
  // display:none drops the panel out of ComfyUI's grid, so the canvas gets
  // its column back — but only once it re-measures.
  nudgeCanvas();
}

// =================================================================
// Popout
// =================================================================
/** True inside ComfyUI Desktop, which is Electron. */
function isDesktopApp() {
  return !!window.electronAPI || /electron/i.test(navigator.userAgent || "");
}

/** ComfyUI's own address, with a hint to open the viewer on arrival. */
function browserURL() {
  const loc = window.location;
  const origin = /^https?:$/.test(loc.protocol) ? loc.origin
    : `http://${loc.hostname || "127.0.0.1"}:8188`;
  return `${origin}${loc.pathname || "/"}?nukeviewer=1`;
}

/**
 * Opens ComfyUI in the real browser. Used when the in-page popout cannot
 * work — the browser tab gets its own graph, so buffers keep working,
 * unlike a standalone page that would only see the gallery.
 */
function openInBrowser() {
  // Same call ComfyUI's own frontend uses for external links, which is
  // the form Electron actually honours.
  const w = window.open(browserURL(), "_blank", "noopener,noreferrer");
  if (w) return toast(T("popoutBrowser"));

  // Nothing opened at all — hand over the address instead of failing mute.
  const url = browserURL();
  try {
    navigator.clipboard?.writeText(url);
    toast(T("popoutCopied"));
  } catch (e) {
    toast(url);
  }
}

function openPopout() {
  if (popoutWin && !popoutWin.closed) { popoutWin.focus(); return; }

  // Electron denies about:blank popups, so the document.write popout below
  // has nothing to write into and silently does nothing. Skip straight to
  // the browser there rather than pretending to open a window.
  if (isDesktopApp()) return openInBrowser();

  popoutWin = window.open("", "NukeViewer",
    "width=1400,height=900,menubar=no,toolbar=no,location=no");
  if (!popoutWin) return openInBrowser();

  const d = popoutWin.document;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>NukeViewer</title>
    <style>html,body{margin:0;padding:0;background:#191919;overflow:hidden;
      width:100%;height:100%}</style></head><body></body></html>`);
  d.close();

  hide();
  const prev = state.mode;
  state.mode = "popout";
  ui = buildUI(d, d.body);
  attachKeys(d);
  setChannel(state.channel);
  resetView();
  show();

  popoutWin.addEventListener("beforeunload", () => {
    popoutWin = null;
    ui = mainUI;
    state.mode = prev === "popout" ? "docked" : prev;
    applyMode();
    renderGallery();
    resetView();
    show();
  });
}

// =================================================================
// Mouse
// =================================================================
function attachMouse(u) {
  let dragging = false, lastX = 0, lastY = 0;

  u.stage.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    u.stage.style.cursor = "grabbing";
  });
  u.doc.addEventListener("mouseup", () => {
    dragging = false;
    if (u.stage) u.stage.style.cursor = "crosshair";
  });
  u.doc.addEventListener("mousedown", (e) => {
    if (!u.ctx.contains(e.target)) hideCtx();
  });

  u.stage.addEventListener("mousemove", (e) => {
    if ((state.wipe || state.wipeMomentary) && state.blend === "over" && !dragging) {
      const r = u.stage.getBoundingClientRect();
      state.wipeX = state.wipeVert
        ? Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
        : Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      requestRender();
    }
    if (dragging) {
      state.panX += e.clientX - lastX;
      state.panY += e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      applyTransform();
    }
    updateProbe(e.clientX, e.clientY);
  });

  u.stage.addEventListener("mouseleave", hideProbe);

  // Space plays only while the pointer is over the panel — see onKeyDown.
  u.root.addEventListener("mouseenter", () => { state.hover = true; });
  u.root.addEventListener("mouseleave", () => { state.hover = false; });

  attachDrop(u);

  // zoom towards the cursor
  u.stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = u.stage.getBoundingClientRect();
    const mx = e.clientX - r.left - r.width / 2;
    const my = e.clientY - r.top - r.height / 2;
    const f = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nz = Math.max(0.02, Math.min(60, state.zoom * f));
    const k = nz / state.zoom;
    state.panX = mx - (mx - state.panX) * k;
    state.panY = my - (my - state.panY) * k;
    state.zoom = nz;
    applyTransform();
  }, { passive: false });
}

/**
 * Files dropped on the panel go into ComfyUI's input/ and open here.
 *
 * The upload goes through ComfyUI's own route, so a dropped file is
 * immediately usable by LoadImage as well — the point is not just to look
 * at it, it is to get it into the graph's reach. Which is also why the drop
 * is swallowed here: ComfyUI's canvas has its own drop handler and would
 * otherwise try to read the file as a workflow.
 */
function attachDrop(u) {
  const over = (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    u.root.classList.add("dropping");
  };
  u.root.addEventListener("dragover", over);
  u.root.addEventListener("dragenter", over);
  u.root.addEventListener("dragleave", (e) => {
    if (e.target === u.root) u.root.classList.remove("dropping");
  });
  u.root.addEventListener("drop", async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    e.stopPropagation();
    u.root.classList.remove("dropping");
    await importFiles([...e.dataTransfer.files]);
  });
}

async function importFiles(files) {
  let opened = null;
  let n = 0;
  for (const file of files) {
    const playable = isPlayable(file.name);
    const still = /\.(png|jpe?g|webp|bmp|exr)$/i.test(file.name);
    if (!playable && !still) continue;

    const fd = new FormData();
    fd.append("image", file, file.name);
    fd.append("type", "input");
    fd.append("subfolder", "nukeviewer");
    fd.append("overwrite", "false");
    let d;
    try {
      const r = await fetch(apiURL("/upload/image"), { method: "POST", body: fd });
      if (!r.ok) throw new Error(String(r.status));
      d = await r.json();
    } catch (err) { continue; }
    n++;

    const entry = {
      key: `${/\.exr$/i.test(d.name) ? "exr" : playable ? "vid" : "file"}` +
        `|input|${d.subfolder || ""}|${d.name}`,
      url: imageURL({ filename: d.name, subfolder: d.subfolder, type: "input" }),
      filename: d.name,
      subfolder: d.subfolder || "",
      type: "input",
      nodeTitle: d.subfolder || "input",
      ts: Date.now(),
      isExr: /\.exr$/i.test(d.name) || undefined,
      isVideo: playable || undefined,
    };
    opened = entry;
  }

  if (!n) return toast(T("dropNone"));
  // Re-listing keeps the on-disk sources honest instead of splicing the new
  // entries into three arrays by hand.
  loadImageFiles(); loadExrFiles(); loadVideoFiles();
  if (opened) {
    state.galleryView = opened;
    resetView();
    requestRender();
  }
  toast(T("dropped", n));
}

// =================================================================
// Keyboard
// =================================================================
/**
 * Whether the keystroke belongs to a text field. Checked first in the key
 * handler, since this listener runs in capture phase on the document and
 * would otherwise eat characters out of ComfyUI's own inputs.
 */
function isTyping(e) {
  const t = e.target;
  if (!t) return false;
  const tag = t.tagName?.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable;
}

/**
 * The single key handler, in two deliberate tiers.
 *
 * Only three keys are global — backquote, V and Shift+V — because a global
 * key is taken away from ComfyUI for every user, permanently. Everything
 * else sits behind the `state.visible` gate further down. Think twice
 * before promoting a key above that line.
 */
function onKeyDown(e) {
  if (isTyping(e)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;

  // ---- global keys
  // Match e.code as well as e.key: on ES/LATAM layouts the grave accent is a
  // dead key and never arrives as "`". e.code reports the physical top-left
  // key regardless of layout.
  if (k === "`" || e.code === "Backquote") {
    e.preventDefault(); state.visible ? hide() : show(); return;
  }
  if (k === "v" || k === "V") {
    e.preventDefault();
    if (e.shiftKey) disconnectAllViewers();
    else connectViewer(getSelectedNode());
    return;
  }

  // ---- from here down, only with the viewer open
  if (!state.visible) return;

  // The tour owns the keyboard while it is up: the keys it needs are keys
  // the viewer also uses, and half-running both would be worse than either.
  if (tourOpen()) {
    if (k === "Escape") { e.preventDefault(); endTour(); return; }
    if (k === "ArrowRight") { e.preventDefault(); stepTour(1); return; }
    if (k === "ArrowLeft") { e.preventDefault(); stepTour(-1); return; }
    if (e.code === "Space") { e.preventDefault(); toggleTourPause(); return; }
    return;
  }

  if (k === "Escape") {
    e.preventDefault();
    if (state.helpOpen) toggleHelp(); else hide();
    return;
  }

  if (k === "0" || k === "m" || k === "M") { e.preventDefault(); selectSlot(0); return; }

  if (k >= "1" && k <= "9") {
    e.preventDefault(); e.stopPropagation();
    const n = parseInt(k, 10);
    const node = getSelectedNode();
    if (node) { state.buffers[n] = node.id; saveLocal(); }
    selectSlot(n);
    return;
  }

  // Exposure and gamma. Matched on e.code so they land on any keyboard
  // layout, same reason as the toggle key above.
  if (e.code === "Comma" || e.code === "Period") {
    e.preventDefault();
    const dir = e.code === "Period" ? 1 : -1;
    if (e.shiftKey) adjustGammaView(dir * 0.1);
    else adjustExposure(dir * 0.5);
    return;
  }

  // Space is the transport key everywhere, but it is also how ComfyUI pans
  // its graph — and in docked mode that graph is right there next to us.
  // Requiring the pointer over the viewer keeps both alive.
  if (e.code === "Space") {
    if (!state.hover) return;
    e.preventDefault(); e.stopPropagation();
    togglePlay();
    return;
  }

  // Checked before the switch: `I` and `O` alone are metadata and blend,
  // and the switch below matches upper and lower case together, so the
  // shifted pair has to be intercepted here or it never gets a chance.
  if (e.shiftKey && (k === "I" || k === "O" || k === "C" || k === "B")) {
    e.preventDefault();
    if (k === "I") setInPoint();
    else if (k === "O") setOutPoint();
    else if (k === "C") cycleClip();
    else toggleLockB();
    return;
  }

  switch (k) {
    case "p": case "P": e.preventDefault(); pinCurrent(); return;
    case "z": case "Z": e.preventDefault(); zoom11(); return;
    case "f": case "F": e.preventDefault(); fit(); return;
    case "i": case "I": e.preventDefault(); toggleInfo(); return;
    case "e": case "E": e.preventDefault(); exportCompare(); return;
    case "n": case "N": e.preventDefault(); sendToGraph(); return;
    case "y": case "Y": e.preventDefault(); cycleGuides(); return;
    case "u": case "U": e.preventDefault(); toggleCurves(); return;
    case "Tab": e.preventDefault(); swapAB(); return;
    case "h": case "H": e.preventDefault(); toggleFlip(e.shiftKey); return;
    case "x": case "X": e.preventDefault(); toggleDiff(); return;
    case "o": case "O": e.preventDefault(); cycleBlend(); return;
    case "[": e.preventDefault(); adjustGain(state.blend === "difference" ? -0.5 : -0.1); return;
    case "]": e.preventDefault(); adjustGain(state.blend === "difference" ? 0.5 : 0.1); return;
    case "?": e.preventDefault(); toggleHelp(); return;
    case "d": case "D": e.preventDefault(); cycleMode(); return;
    case "c": case "C": e.preventDefault(); setChannel("rgb"); return;
    case "r": case "R": e.preventDefault(); setChannel("r"); return;
    case "b": case "B": e.preventDefault(); setChannel("b"); return;
    case "a": case "A": e.preventDefault(); setChannel("a"); return;
    case "ArrowLeft": e.preventDefault(); stepFrame(e.shiftKey ? -10 : -1); return;
    case "ArrowRight": e.preventDefault(); stepFrame(e.shiftKey ? 10 : 1); return;
    case "Home": e.preventDefault(); setFrame(rangeOf(frameInfo().count).a); return;
    case "End": e.preventDefault(); setFrame(rangeOf(frameInfo().count).b); return;
    case "k": case "K": e.preventDefault(); togglePlay(); return;
    case "g": case "G":
      e.preventDefault();
      if (e.shiftKey) setChannel("g");
      else { state.galleryOpen = !state.galleryOpen; applyMode(); saveLocal(); }
      return;
    case "w": case "W":
      e.preventDefault();
      if (e.shiftKey) {
        if (!state.wipeMomentary) { state.wipeMomentary = true; requestRender(); }
      } else toggleWipe();
      return;
  }
}

function onKeyUp(e) {
  if ((e.key === "w" || e.key === "W" || e.key === "Shift") && state.wipeMomentary) {
    state.wipeMomentary = false;
    requestRender();
  }
}

function attachKeys(doc) {
  doc.addEventListener("keydown", onKeyDown, true);
  doc.addEventListener("keyup", onKeyUp, true);
}

// =================================================================
// Registration
// =================================================================
app.registerExtension({
  name: "maxsarlija.NukeViewer",

  async beforeRegisterNodeDef(nodeType) {
    const orig = nodeType.prototype.getExtraMenuOptions;
    nodeType.prototype.getExtraMenuOptions = function (canvas, options) {
      orig?.apply(this, arguments);
      const self = this;
      const subs = [{
        content: T("ctxConnect"),
        callback: () => connectViewer(self),
      }, null];
      for (let i = 1; i <= NUM_BUFFERS; i++) {
        subs.push({
          content: `Buffer ${i}${state.buffers[i] === self.id ? "   ✓" : ""}`,
          callback: () => {
            state.buffers[i] = self.id;
            saveLocal();
            selectSlot(i);
          },
        });
      }
      options.push(null, {
        content: "NukeViewer ▸",
        has_submenu: true,
        submenu: { options: subs },
      });
    };
  },

  async setup() {
    loadLocal();
    mainUI = buildUI(document, document.body);
    ui = mainUI;
    applyMode();
    applyUiScale();
    rebuildCurves();
    ui.curveWrap.classList.toggle("open", state.curvesOpen);
    drawCurveEditor();
    setChannel("rgb");
    syncBlendUI();
    syncCompareUI();
    syncViewUI();
    syncColorUI();
    attachKeys(document);
    hookAPI();
    loadHistoryFromDisk();
    loadExrFiles();
    loadVideoFiles();
    loadImageFiles();
    // Deliberately does not call applyMode(): nudgeCanvas() dispatches a
    // resize event of its own, and going through applyMode here would loop.
    window.addEventListener("resize", () => {
      if (!state.visible) return;
      if (state.mode === "floating" && ui.root) {
        clampFloat();
        ui.root.style.left = state.float.x + "px";
        ui.root.style.top = state.float.y + "px";
        ui.root.style.width = state.float.w + "px";
        ui.root.style.height = state.float.h + "px";
      }
      applyTransform();
    });

    // Arrived here from the Desktop "separate window" fallback — open the
    // viewer straight away instead of landing on a bare graph.
    try {
      if (new URLSearchParams(location.search).has("nukeviewer")) show();
    } catch (e) { /* odd URL, nothing to do */ }
    console.log(
      `[NukeViewer ${NV_VERSION}] \` toggle · V connect · X diff · Z 1:1 · ? help  [${LANG}]`
    );

  },
});
