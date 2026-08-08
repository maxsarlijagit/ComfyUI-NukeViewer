# NukeViewer — usage guide · guía de uso

Short and task-oriented. The full reference lives in
[`README.md`](README.md) (English) and [`README.es.md`](README.es.md)
(español). Inside the panel, the **Guide / Guía** button runs the same tour
interactively, pointing at each control on the real interface.

Guía corta y orientada a tareas. La referencia completa está en
[`README.md`](README.md) (inglés) y [`README.es.md`](README.es.md) (español).
Dentro del panel, el botón **Guide / Guía** abre el mismo recorrido de forma
interactiva, señalando cada control sobre la interfaz real.

---

# English

## The first five minutes

1. Press **`` ` ``** (the key above Tab) to open the panel. It docks on the
   right and the graph canvas gives up the width rather than being covered.
2. The first time, the **interactive guide** opens by itself. Space pauses,
   the arrows navigate, clicking anywhere moves on, `Esc` leaves. After that
   the **Guide** button reopens it whenever you want.
3. Generate something. It appears in **MAIN** (`0` or `M`) and in the gallery
   on its own.
4. Select a node in the graph and press a number **`1`–`9`**: that buffer is
   now bound to that node. Press the number again to look at it.
5. With two buffers loaded, press **`X`**. That is difference mode: whatever
   didn't change goes black.

## How do I…

**…see a node that has no preview.** Select it and press **`V`**. A
`PreviewImage` is wired to its IMAGE output, assigned to a free buffer, and
the prompt is queued. `Shift+V` disconnects every one you injected — run it
before saving the workflow, or they travel with it.

**…compare two versions of the same shot.** Put one in each buffer. `W` is
the wipe (right-click the button to flip its axis), `X` is difference, `O`
cycles blends, `[` and `]` set the gain. If you are going to move between
several buffers, pin the reference with **`Shift+B`**: the B side stops
changing on its own. `Tab` swaps the two sides.

**…freeze a reference that never updates.** `P` pins the current view into
its own slot. Pinned slots ignore re-runs, so you can keep "before" on screen
while the graph keeps working. Right-click the 📌 tab to drop it.

**…measure a pixel.** Move the mouse over the image. On EXR the number is the
real float, negatives and over-range included. Colour correction does not
change what the probe reports: it measures the file, not the view. In
difference mode it reports the numeric delta between the two buffers.

**…tell whether something is blown out.** `Shift+C` cycles clipping stripes
and false colour. On EXR, clipping marks what goes above 1.0 — data that
genuinely exists in float. On PNG it marks what is already pinned at 255. The
false-colour scale is in the help panel (`?`); yellow is mid grey.

**…make it look right.** The options bar at the bottom: the view transform
(sRGB, Rec.709, Filmic, AgX — EXR only), saturation, and `U` for curves.
Exposure is `,` and `.` in stops. Everything except the view transform works
on PNG and video frames too.

**…open an EXR with its AOVs.** In the gallery, the source button cycles
`HIST → IMG → EXR → VID`. Pick `EXR` and click a file. The layer dropdown
appears in the options bar. A Blender render with 117 channels resolves into
about 41 navigable layers.

**…play a video or an image batch.** Any slot with more than one frame shows
the timeline. Space plays (with the pointer over the panel), the arrows step
frame by frame, `Shift`+arrows jump ten, `Shift+I` and `Shift+O` set the
range. **Pause to compare and measure**: while it plays, difference and the
probe stand down, because nothing is reading pixels.

**…bring in an image from outside.** Drop the file onto the panel. It uploads
to `input/nukeviewer/` and lands within `LoadImage`'s reach as well as
opening here. You can also browse everything on disk with the gallery's `IMG`
source — that is how anything ComfyUI *imported* rather than generated
becomes visible.

**…send what I'm looking at to the workflow.** **`N`**, or the `⤴` button. It
creates a working `LoadImage` node at the centre of the view, already
selected. On a paused video it uploads the frozen frame, frame number in the
filename.

**…save or share the comparison.** `E` exports a PNG of exactly what is on
screen. Right-clicking that same button copies it to the clipboard instead.

**…get the panel out of the side.** `D` cycles docked → floating →
fullscreen; double-clicking the toolbar does the same. Floating moves by
dragging the toolbar and resizes from any edge or corner.

**…make the text bigger.** The `A` button, top right. Right-click makes it
smaller. It scales the panel only, never the image.

**…hide the images that no longer exist.** They hide themselves. The `⊘`
button in the gallery toggles that, and the footer says how many were
hidden — the history entry is kept either way, because the file may come
back. Right-click `⊘` to check again.

## Worth knowing up front

- **Buffers hold node IDs, not images.** That is why a re-run refreshes them
  all at once, and why they only resolve in the tab that has the graph
  loaded.
- **Zoom and pan survive a buffer change.** Deliberately: it is what lets you
  compare the same detail at 400%.
- **The display transform only applies to EXR.** 8-bit has no range left to
  transform, so the selector greys out rather than disappearing.
- **Export includes the view and the correction**, and so does difference
  mode. If you are measuring, keep the view fixed on both sides.
- **`V` leaves `PreviewImage` nodes in the graph.** `Shift+V` before saving.

---

# Español

## Primeros cinco minutos

1. Apretá **`` ` ``** (la tecla arriba del Tab) para abrir el panel. Se acopla
   a la derecha y el canvas del grafo cede el ancho en vez de quedar tapado.
2. La primera vez se abre sola la **guía interactiva**. Espacio pausa, las
   flechas navegan, un click en cualquier lado avanza, `Esc` sale. Después la
   volvés a abrir cuando quieras con el botón **Guía**.
3. Generá algo. Aparece solo en **MAIN** (`0` o `M`) y en la galería.
4. Seleccioná un nodo del grafo y apretá un número **`1`–`9`**: ese buffer
   queda atado a ese nodo. Volvé a apretar el número para mirarlo.
5. Con dos buffers cargados, apretá **`X`**. Eso es modo diferencia: lo que no
   cambió queda negro.

## Cómo hago para…

**…ver un nodo que no tiene preview.** Seleccionalo y apretá **`V`**. Se le
engancha un `PreviewImage` a la salida IMAGE, se asigna a un buffer libre y se
encola el prompt. `Shift+V` desconecta todos los que hayas inyectado — corrélo
antes de guardar el workflow, o se van con él.

**…comparar dos versiones del mismo plano.** Poné una en cada buffer. `W` es
wipe (click derecho en el botón cambia el eje), `X` es diferencia, `O` cicla
los blends, `[` y `]` mueven la ganancia. Si vas a ir y venir entre varios
buffers, fijá la referencia con **`Shift+B`**: el lado B deja de cambiar solo.
`Tab` intercambia los dos lados.

**…congelar una referencia que no se actualice.** `P` pinea la vista actual en
un slot propio. Los pines ignoran las corridas, así que tenés el "antes" en
pantalla mientras el grafo sigue trabajando. Click derecho en la pestaña 📌
para soltarlo.

**…medir un píxel.** Movés el mouse sobre la imagen. Sobre EXR el número es el
float real, negativos y sobre-rango incluidos. La corrección de color no
altera lo que reporta: mide el archivo, no la vista. En modo diferencia
reporta el delta numérico entre los dos buffers.

**…ver si algo está quemado.** `Shift+C` cicla rayas de recorte y falso color.
Sobre EXR el recorte marca lo que pasa de 1.0 — dato que en float existe de
verdad. Sobre PNG marca lo que ya está pegado a 255. La escala del falso color
está en la ayuda (`?`); el amarillo es el gris medio.

**…hacer que se vea bien.** La barra de opciones, abajo: la transformada de
display (sRGB, Rec.709, Filmic, AgX — sólo EXR), la saturación, y `U` para las
curvas. La exposición se mueve con `,` y `.` en stops. Todo salvo la
transformada anda también sobre PNG y cuadros de video.

**…abrir un EXR con sus AOVs.** En la galería, el botón de fuente cicla
`HIST → IMG → EXR → VID`. Elegí `EXR` y hacé click en un archivo. El
desplegable de capa aparece en la barra de opciones. Un render de Blender con
117 canales se resuelve en unas 41 capas navegables.

**…reproducir un video o un batch.** Cualquier slot con más de un cuadro
muestra la timeline. Espacio reproduce (con el mouse sobre el panel), las
flechas van cuadro a cuadro, `Shift`+flechas saltan de a diez, `Shift+I` y
`Shift+O` marcan el rango. **Pausá para comparar y medir**: mientras
reproduce, diferencia y sonda se apagan, porque nadie está leyendo píxeles.

**…traer una imagen de afuera.** Soltá el archivo sobre el panel. Se sube a
`input/nukeviewer/`, queda al alcance de `LoadImage` y se abre acá. También
podés navegar todo lo que hay en disco con la fuente `IMG` de la galería — es
la forma de ver lo que ComfyUI *importó* en vez de generar.

**…mandar lo que estoy viendo al workflow.** **`N`**, o el botón `⤴`. Crea un
nodo `LoadImage` funcional en el centro de la vista, ya seleccionado. Sobre un
video pausado sube el cuadro congelado, con el número de cuadro en el nombre.

**…guardar o compartir la comparación.** `E` exporta un PNG de exactamente lo
que está en pantalla. Click derecho sobre ese mismo botón lo copia al
portapapeles.

**…sacar el panel del costado.** `D` cicla acoplado → flotante → pantalla
completa; doble click en la barra hace lo mismo. En flotante se mueve
arrastrando la barra y se redimensiona desde cualquier borde o esquina.

**…agrandar la letra.** El botón `A` arriba a la derecha. Click derecho la
achica. Escala sólo el panel, nunca la imagen.

**…ocultar las imágenes que ya no están.** Se ocultan solas. El botón `⊘` de
la galería alterna eso, y el pie dice cuántas ocultó — la entrada del historial
queda igual, porque el archivo puede volver. Click derecho en `⊘` vuelve a
chequear.

## Lo que conviene saber antes

- **Los buffers guardan IDs de nodo, no imágenes.** Por eso se refrescan solos
  al volver a correr el grafo, y por eso sólo resuelven en la pestaña que
  tiene el grafo cargado.
- **El zoom y el paneo sobreviven al cambio de buffer.** Es a propósito: sirve
  para comparar el mismo detalle al 400%.
- **La transformada de display sólo aplica sobre EXR.** En 8 bits no queda
  rango que transformar, así que el selector se deshabilita en vez de
  esconderse.
- **El export incluye la vista y la corrección**, y el modo diferencia
  también. Si vas a medir, dejá la vista fija en los dos lados.
- **`V` deja nodos `PreviewImage` en el grafo.** `Shift+V` antes de guardar.
