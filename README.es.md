# ComfyUI-NukeViewer

![License](https://img.shields.io/badge/license-MIT-blue)
![ComfyUI](https://img.shields.io/badge/ComfyUI-custom%20node-6E44FF)
![Version](https://img.shields.io/badge/version-0.2.0--beta-orange)
![Dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)
![EXR](https://img.shields.io/badge/EXR-layers%20%26%20AOVs-e8a13a)
![Frontend](https://img.shields.io/badge/frontend-vanilla%20JS-f7df1e)

**[English](README.md)** · **[Guía rápida / quick guide](GUIDE.md)** ·
**[Issues](https://github.com/maxsarlijagit/ComfyUI-NukeViewer/issues)**

> Esta es la traducción. El README principal del proyecto es
> [el inglés](README.md); si algo diverge, ese manda.

> **Beta 0.2.0.** Probado sobre ComfyUI 0.30.2 con `comfyui-frontend-package`
> 1.42.15. No hay piso mínimo declarado porque no está testeado más abajo.
> Bugs y pedidos: [issues](https://github.com/maxsarlijagit/ComfyUI-NukeViewer/issues).

Un viewer estilo Nuke para ComfyUI. Conectá el viewer a cualquier nodo,
compará buffers con wipe o diferencia, medí píxeles, abrí EXR con todos sus
AOVs, reproducí video con timeline, corregí color sobre datos float, y
navegá una galería persistente de todo lo que generaste.

![NukeViewer acoplado al lado de un grafo de ComfyUI](docs/img/hero.png)

No registra ningún nodo. No aparece nada en el menú *Add Node*: es una
extensión de interfaz, se maneja por teclado y por menú contextual.

Interfaz bilingüe, español e inglés, detectada del navegador y conmutable
desde la barra.

---

## De un vistazo

| | |
|---|---|
| **Nueve buffers numerados + MAIN** | Atados a IDs de nodo: una corrida los refresca todos |
| **`V` sobre cualquier nodo** | Inyecta un preview y muestra resultados intermedios que nunca lo tuvieron |
| **Wipe · diferencia · blend** | Con lado B fijable, intercambio A/B y wipe vertical |
| **EXR con capas y AOVs** | Decodificado en el browser. Sin OpenEXR, sin OpenImageIO, sin `pip install` |
| **Corrección de color** | Transformadas de display, saturación, curvas, recorte y falso color |
| **Video y secuencias** | mp4, webm, WebP/GIF animado y batches de IMAGE, en una sola timeline |
| **Sonda de píxel** | Float real sobre EXR, negativos incluidos. Mide el archivo, no la vista |
| **Ida y vuelta al grafo** | `N` devuelve lo que estás viendo como un `LoadImage` funcional |
| **Cero dependencias** | Sin paso de compilación. Copiás la carpeta y reiniciás |

### Cómo está dispuesto el panel

Dos barras. La de arriba responde *qué estoy mirando y contra qué lo
comparo*; la de abajo, *cómo se muestra y qué hago con eso*. El panel de
curvas y la timeline aparecen entre medio cuando corresponde.

![Disposición del panel: barra superior, stage, galería, curvas, timeline, barra de opciones y firma](docs/img/layout.svg)

---

## Instalación

Clonala dentro de tu directorio `custom_nodes`:

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/maxsarlijagit/ComfyUI-NukeViewer.git
```

O bajá el ZIP y descomprimilo ahí. Queda así:

```
ComfyUI/custom_nodes/ComfyUI-NukeViewer/
    __init__.py
    nv_server.py
    pyproject.toml
    ruff.toml
    LICENSE
    THIRD-PARTY-NOTICES.md
    README.md
    README.es.md
    GUIDE.md
    web/
        nukeviewer.js          la interfaz completa
        nv_exr.mjs             lectura de header, capas y tonemap de EXR
        nv_video.mjs           acceso a cuadros de video y WebP/GIF animado
        vendor/exr/            decodificador EXR (ver licencias abajo)
```

No hay paso de compilación, ni `pip install`, ni dependencias. Copiás la
carpeta y funciona.

Después: **reiniciá ComfyUI por completo** y hacé **Ctrl+Shift+R** en el
navegador. Los dos pasos hacen falta y son distintos — mirá
[El ciclo de desarrollo](#el-ciclo-de-desarrollo).

Para confirmar que cargó, abrí la consola (F12):

```
[NukeViewer 0.2.0-beta] ` toggle · V connect · X diff · Z 1:1 · ? help  [es]
```

Y en el log de arranque de ComfyUI:

```
[NukeViewer] routes registered at /nukeviewer/*
```

Si ves el primero pero no el segundo, el frontend anda y perdiste solo el
historial persistente, la metadata de PNG y el listado de EXR.

---

## La idea

ComfyUI no tiene viewer. Colgás nodos `PreviewImage` y entrecerrás los ojos
mirando miniaturas desperdigadas por el canvas. Nuke resolvió esto hace
décadas: un viewer, buffers numerados, comparación A/B instantánea.

Este addon trae ese modelo.

**Apretá `V` con cualquier nodo seleccionado.** El addon inyecta un
`PreviewImage`, lo cablea a la salida IMAGE de ese nodo, lo asigna a un
buffer libre y encola el prompt. Ahora podés ver resultados intermedios que
antes no tenían preview.

`Shift+V` elimina todos los previews inyectados de una.

---

## Buffers, MAIN y pins

**Nueve buffers numerados** más **MAIN**. Los buffers guardan el *ID del
nodo*, no la imagen — así que al re-ejecutar el grafo todos se actualizan
solos.

**MAIN** (`0` o `M`) muestra siempre la generación más reciente, venga del
nodo que venga. Engancha el evento `executed` de la API, así que no se le
escapa nada.

Al pasar el mouse sobre la pestaña de un buffer aparece una miniatura con el
nombre del nodo.

**Pins** — `P` congela la vista actual en un slot que **nunca se actualiza**.
Sirve para comparar "antes del cambio" contra un buffer vivo sin perder la
referencia. Aparecen como pestañas violetas 📌 y se borran con click derecho.
El tope es de 6.

---

## Comparación

| Modo | Tecla | Qué hace |
|---|---|---|
| Wipe | `W` | Pantalla partida entre el buffer actual y el anterior. `Shift+W` es momentáneo. |
| Diferencia | `X` | A menos B. Lo que no cambió queda negro, el drift se ilumina. |
| Blend | `O` | Cicla `over` · `difference` · `add` · `multiply` · `screen` |
| Ganancia | `[` `]` | Amplifica la diferencia hasta ×20, o fija la opacidad del blend |

El lado B de cualquier comparación es **el slot que miraste anteúltimo**, y se
asigna solo al cambiar de slot — salvo que lo fijes con `Shift+B`, que lo deja
clavado en un slot mientras navegás el resto. `Tab` intercambia A y B.

El modo diferencia es el que más rinde en la práctica. Encadenás dos pasadas
de edición y ves al instante cuánto te tocó el modelo las zonas que le
pediste que dejara quietas.

![Modo diferencia con la ganancia subida, el drift iluminado sobre negro](docs/img/difference.png)

![Wipe a mitad de arrastre, con las dos etiquetas](docs/img/wipe.png)

---

## EXR

Los EXR se abren en el viewer con todas sus capas. La decodificación pasa
entera en el navegador: el backend solo enumera los archivos, y los bytes los
sirve el `/view` de ComfyUI, que no filtra por extensión.

**Para abrirlos:** ciclá el botón de fuente de la galería hasta **EXR**. Lista los `.exr` de tus
directorios `input/` y `output/`, con el tamaño de cada archivo — un render
con AOVs pesa cientos de megas y conviene saberlo antes de esperar.

### Capas y AOVs

El selector de capas aparece en la barra cuando el slot es un EXR. Los
canales se agrupan por el prefijo anterior al último punto, igual que en
Nuke:

- `ViewLayer.Combined.R/G/B/A` → capa **Combined**, rgba
- `ViewLayer.Normal.X/Y/Z` → capa **Normal**, tratada como triplete
- `ViewLayer.CryptoObject00.r/g/b/a` → capa propia, rgba en minúscula
- `ViewLayer.Depth.Z` → capa mono, suelta

Los canales que no forman triplete quedan como capas mono independientes, así
que depth, mist, índices de objeto y máscaras siguen siendo alcanzables en
vez de descartarse. Un render de Blender Cycles con 117 canales se resuelve
en unas 41 capas navegables.

Los botones `R G B A` se atenúan según los canales que la capa realmente
tenga: un pase de profundidad tiene uno, no cuatro.

### Exposición y gamma

| Tecla | Acción |
|---|---|
| `,` `.` | Exposición ∓0.5 stops |
| `Shift` + `,` `.` | Gamma de vista |
| Click en el indicador | Resetea a 0 stops / γ2.2 |

Esto solo tiene sentido sobre datos float. En un PNG de 8 bits "subir la
exposición" es multiplicar valores ya recortados: el highlight quemado no
vuelve porque el dato no está. Sobre un EXR lineal, la exposición en stops es
la operación real y recupera rango que estaba ahí todo el tiempo.

El indicador abajo a la derecha muestra `EV +2.0 · γ2.2`.

### Sonda sobre EXR

Sobre un EXR la sonda reporta **el valor float verdadero** de cada canal de la
capa activa, con sus nombres, incluidos negativos y valores por encima de 1.0.
El swatch de color sigue mostrando lo que ves; los números, el dato crudo.

### Metadata de EXR

`I` sobre un EXR muestra resolución, compresión, capa activa, y la lista
completa de canales con su tipo de píxel. Si el archivo es tiled, multipart o
deep, también lo dice.

---

## Sonda de píxel

Pasando el mouse por la imagen aparece abajo a la izquierda una lectura en
vivo de hex, RGBA, coordenadas y dimensiones.

Lee también del canvas compuesto — o sea que en modo diferencia te dice el
delta numérico exacto entre buffers, no una impresión visual.

---

## Canales

`R`, `Shift+G`, `B`, `A` aíslan un canal en escala de grises. `C` vuelve a
color. Sobre un EXR el aislado se aplica al float, antes del tonemap, no a
píxeles de 8 bits ya recortados.

---

## Vista

El zoom y el pan pertenecen al viewer, no a la imagen — al cambiar de buffer
conservás el encuadre, exactamente como en Nuke. Podés comparar una zona al
400% saltando entre buffers sin perder la posición.

- `Z` — 1:1, píxel real, con vecino más cercano arriba de 2.5×
- `F` — encajar en pantalla
- La rueda hace zoom hacia el cursor, no hacia el centro
- Arrastrar con el botón izquierdo hace pan

---

## Galería

Una barra lateral persistente con todo lo generado, agrupada por día, con
miniatura, nombre de nodo y archivo.

- La estrella marca favoritos; el botón ★ filtra solo esos
- El desplegable filtra por nodo generador
- Click derecho en una miniatura → mandarla a un buffer
- El botón de fuente cicla **HIST → IMG → EXR → VID**: el historial de la
  sesión, las imágenes en disco, los `.exr`, o los videos — las tres últimas
  leyendo `input/` y `output/`

**Traer imágenes de afuera.** La fuente `IMG` es la que hace visible todo lo
que ComfyUI *importó* en vez de generar: el historial sólo sabe de lo que vio
producirse, así que un archivo que alguien dejó en `input/` antes no se podía
abrir desde acá. Y podés **soltar archivos sobre el panel**: se suben a
`input/nukeviewer/` por la misma ruta que usa el drag-and-drop de ComfyUI, así
que quedan al alcance de `LoadImage` además de abrirse en el viewer.

**Tarjetas rotas.** Si el archivo ya no está en disco, la tarjeta se retira
sola en vez de quedar como un recuadro gris — el botón `⊘` alterna ese
comportamiento y el pie de la galería dice cuántas ocultó. **La entrada del
historial no se toca**: el archivo puede volver mañana, y perder el registro de
lo que se generó es peor que un hueco. Click derecho en `⊘` vuelve a chequear.
- El historial sobrevive reinicios (`ComfyUI/user/nukeviewer/history.json`,
  tope de 2000 entradas en disco y 400 en memoria)

La galería dibuja hasta 150 tarjetas por vez, y se saltea la reconstrucción
entera mientras el panel está cerrado.

![La galería agrupada por día, con un favorito marcado](docs/img/gallery.png)

---

## La guía interactiva

El botón **Guía**, arriba a la derecha, abre un recorrido de trece pasos que
señala los controles **sobre la interfaz real**, no sobre capturas: lo que
explica es lo que está en pantalla, en el idioma y la disposición que tengas.

Avanza solo cada nueve segundos con una barra de progreso, y se pausa con la
barra espaciadora o el botón `❚❚` — un onboarding que sigue de largo mientras
todavía estás leyendo es peor que ninguno. Las flechas navegan, `Esc` sale.
Los pasos cuyo control no está en pantalla se saltean en vez de apuntar a la
nada, y el paso de curvas abre el panel de curvas para mostrarlo de verdad.

Se abre sola **una vez**, la primera vez que abrís el panel — no al arrancar
ComfyUI. Después queda en el botón.

![La guía interactiva, con el spotlight sobre un control](docs/img/tour.png)

---

## Herramientas de compositor

**Lado B fijo** (`Shift+B`, o el botón `B`). Por defecto el lado B de toda
comparación es el slot del que venís, así que B es un efecto secundario de la
navegación. Fijarlo convierte un slot en referencia y lo deja ahí mientras te
movés — la diferencia entre mirar dos renders de reojo y realmente igualar uno
al otro. El botón muestra qué slot quedó fijo.

**Intercambiar A y B** (`Tab`). Si B está fijo, sigue fijo después del
intercambio.

**Wipe vertical.** Click derecho sobre el botón Wipe alterna el eje. Un
reemplazo de cielo se juzga con un corte horizontal, no vertical.

**Espejar** (`H` horizontal, `Shift+H` vertical). El truco viejo para mirar una
composición con ojos nuevos. Es transformada de vista, no de píxeles: la sonda
des-espeja la coordenada antes de leer, y el export no se entera.

**Guías** (`Y`, o el botón `⊞`): tercios → zonas seguras → grilla. Van sobre la
imagen y siguen el zoom y el paneo, no sobre el panel — unos tercios pegados al
borde del panel serían decoración.

**Zoom con lectura numérica.** El chip de la barra muestra el zoom real; click
cicla 25/50/100/200/400, click derecho hace fit.

**Copiar al portapapeles.** Click derecho sobre el botón de export copia la
vista como PNG, que es como una imagen llega a un chat sin pasar por una
carpeta de descargas.

**Tamaño de interfaz.** El botón `A`, arriba a la derecha, agranda texto e
iconos; con click derecho los achica. Va de 85% a 175% y se persiste. Escala
sólo el panel: la imagen queda intacta, porque escalarla junto con la interfaz
convertiría en mentira cada medición de píxel.

---

## Corrección de color

Los controles viven en la **barra de opciones**, abajo, y están siempre
visibles: saturación, curvas y recorte funcionan sobre EXR, PNG y cuadros de
video por igual. La única excepción es la transformada de display, que se
deshabilita —no se esconde— cuando el slot no es float, con el tooltip
explicando por qué.

Sobre 8 bits la matemática es la misma y comparte la rampa y los colores de
marca con el camino float, así que un plano que en EXR se lee "dos stops
pasado" se lee igual en el PNG de al lado. Lo que no puede hacer es recuperar
nada: un highlight ya aplastado a 255 no vuelve.

![La barra de opciones con el selector de vista y el panel de curvas abierto](docs/img/colour.png)

### Curvas

`U`, o el botón `∿`. Panel de 240×240 con RGB maestro y curva por canal.

- Click agrega un punto, arrastrar lo mueve, click derecho sobre un punto lo
  borra. Los dos extremos sólo suben y bajan — una curva que no arranca en
  negro y termina en blanco es un recorte, no una curva.
- Interpolación **cúbica monótona** (Fritsch–Carlson). La monotonía importa:
  un spline común se pasa de largo entre dos puntos cercanos, y ese exceso
  aparece como un halo brillante que nadie pidió.
- Se dibujan las cuatro curvas a la vez, las inactivas atenuadas. Una curva
  que no ves es una curva que te olvidás de que dejaste doblada.
- Las curvas se aplican al final, sobre valores ya display-referred, que es
  donde se comportan como espera cualquiera que haya usado una: el punto medio
  del gráfico es el gris medio.
- Por dentro, el canal y el maestro se colapsan en una sola tabla de 256
  entradas por canal, así que el loop por píxel hace una lectura y no dos.

**Transformada de display.** Reemplaza al `pow(1/gamma)` pelado de antes:

| Vista | Qué es |
|---|---|
| `sRGB` | La curva estándar, exacta. Por defecto. |
| `Rec.709` | La curva de video, exacta. |
| `Filmic ~` | Aproximación analítica de ACES (fit de Narkowicz). |
| `AgX ~` | AgX en su forma compacta: matriz, log2, sigmoide, matriz. |
| `raw γ` | El comportamiento viejo: `pow(1/gamma)` con la gamma de vista. |

La tilde no es decoración. `Filmic` y `AgX` son aproximaciones analíticas de
transformadas cuya implementación de referencia es un LUT y una config de
OCIO: alcanzan para juzgar una imagen, no para igualar un pipeline de estudio
píxel a píxel. `sRGB` y `Rec.709` sí son las curvas exactas.

La gamma de vista (`Shift+,` `.`) **sólo hace algo con la vista `raw`**. En
las demás el valor se guarda pero no se aplica, y el viewer te lo avisa en vez
de dejarte pensar que la tecla se rompió.

**Saturación** en luz lineal, con pesos de luma Rec.709 — el mismo lugar donde
opera el nodo `Saturation` de Nuke. Sobre 8 bits pasa por tablas de sRGB a
lineal y vuelta: un `pow` por canal por píxel se sentiría a 4K.

**Recorte y falso color** (`Shift+C`, o el botón `CLIP`):

- **Recorte:** rayas rojas donde algún canal pasa de 1.0, azules donde cae por
  debajo de 0.0. Sobre EXR eso es información real, porque el dato existe más
  allá de 1.0. Sobre 8 bits no hay un "más de 1.0" del que avisar, así que
  marca dónde el archivo **ya** está pegado a 255 o a 0 — que también sirve.
- **Falso color:** luminancia mapeada a stops con una escala fija, documentada
  en la ayuda (`?`). Amarillo es el gris medio.

Ninguno de los dos se persiste: son sondas, y encontrarlas prendidas tres días
después se lee como un viewer roto.

**Nada de esto se hornea en el export.** `E` escribe lo que ves, incluida la
transformada de display, porque es un PNG de referencia visual. El modo
diferencia, en cambio, se calcula sobre los canvas ya corregidos: si vas a
medir, dejá la vista fija en ambos lados.

---

## Al grafo como LoadImage

`N`, o el botón `⤴`, mete lo que estás viendo en el workflow abierto como un
nodo `LoadImage` funcional, ubicado en el centro de la vista actual y ya
seleccionado.

`LoadImage` lee de `input/` y de ningún otro lado, así que el archivo se copia
ahí primero, por la misma ruta `/upload/image` que usa el drag-and-drop de
ComfyUI — con su saneo de rutas incluido. Todo cae en `input/nukeviewer/`.

- Una imagen que **ya estaba en `input/`** se usa donde está, sin duplicarla.
- Sobre un **video pausado** sube el cuadro congelado como PNG, con el número
  de cuadro en el nombre.
- Sobre un **EXR** se niega y te lo dice: `LoadImage` no lee EXR, y mandarle un
  PNG tonemapeado en silencio sería tirar el float que hacía valioso al archivo.

---

## Video y timeline

Cualquier slot con más de un cuadro muestra una timeline sobre el borde
inferior del stage: playhead arrastrable, contador de cuadro, fps editable,
loop, y marcadores de entrada y salida. Da igual de dónde salgan los cuadros —
un batch de IMAGE, un `.mp4`, un WebP animado: el transporte es el mismo.

![Un slot de video con la fila de timeline y el rango marcado](docs/img/timeline.png)

**Qué se reproduce**

| Fuente | Cómo llega |
|---|---|
| Batch de IMAGE | Cualquier nodo que emita varias imágenes |
| `.mp4` · `.webm` · `.mov` | `SaveVideo`, `SaveWEBM`, VideoHelperSuite |
| WebP / GIF / APNG animado | `SaveAnimatedWEBP`, `SaveAnimatedPNG`, VHS |
| Archivos del disco | Fuente **VID** de la galería: `input/` y `output/` |

`V` sobre un nodo de video lo asigna a un buffer directamente, sin inyectar un
`PreviewImage` — `SaveVideo` no tiene salida IMAGE donde engancharlo.

**Reproduciendo vs. pausado.** Mientras reproduce, en el stage está el
elemento `<video>` con su propio reloj, y diferencia, sonda, aislado de canal y
export quedan en pausa: nadie está leyendo píxeles. Al pausar, el cuadro se
congela en un canvas y **todo eso vuelve a funcionar exactamente igual que con
una imagen fija**, porque para el resto del viewer un cuadro congelado es una
imagen más. Ese es el motivo de que comparar dos videos no tenga problemas de
sincronización: no se reproducen dos videos a la vez, se comparan dos cuadros
congelados del mismo índice.

El playhead es uno solo y lo comparten todos los slots, así que cambiar de
buffer te deja en el mismo cuadro. Con dos renders del mismo plano en dos
buffers, eso es justamente lo que querés.

**fps.** HTML5 no reporta el framerate, así que se mide: se reproducen unos
cuadros en silencio y se toma la mediana entre presentaciones. Si el archivo
tiene framerate variable o la medición falla, el campo de la timeline es
editable y manda el valor que pongas.

**Límites honestos.** El índice de cuadro sale del tiempo real que reporta el
navegador, no del que pediste, así que en un archivo con framerate variable
podés pedir el 47 y que te muestre el 46 — vas a ver el número real, no el
inventado. Y la decodificación cuadro a cuadro de WebP/GIF animado usa
`ImageDecoder`, que hoy sólo existe en Chromium: en ComfyUI Desktop, que es
Electron, siempre está.

---

## Metadata

`I` abre un panel que lee el workflow embebido en el PNG: prompt, seed, steps,
guidance, modelo y demás parámetros, desglosados por nodo.

Sirve al iterar prompts: ves exactamente qué prompt produjo qué resultado en
vez de adivinar.

---

## Exportar

`E` escribe un PNG de la comparación actual — las dos mitades del wipe con
sus etiquetas, o la vista compuesta si estás en diferencia o blend.

---

## Disposición

El panel tiene **dos barras**. La de arriba responde *qué estoy mirando y
contra qué lo comparo*: buffers, nombre del slot, conectar, wipe, diferencia,
blend, lado B, intercambiar, pin, y los controles de ventana pegados al borde
derecho. La de abajo responde *cómo se muestra y qué hago con eso*: canales,
capa, vista, saturación, recorte, curvas, zoom, guías, espejo, metadata,
export, al grafo y galería.

Veinte controles en una sola fila era una fila que nadie podía leer, y en un
panel angosto el extremo derecho se caía del borde — incluido el botón que lo
vuelve a dockear. Ahora ambas barras scrollean en horizontal si hace falta y
los controles de ventana quedan fijos, siempre visibles.

Entre medio, cuando corresponde, aparecen dos filas más: el panel de curvas
(plegado salvo que lo pidas) y la timeline (sólo si el slot tiene más de un
cuadro). No hay barra izquierda: sería un tercer borde de interfaz comiéndole
ancho al stage para repetir controles que ya tienen lugar.

| Modo | Cómo |
|---|---|
| Acoplado | Panel a la derecha, arrastrá el borde izquierdo para redimensionar. Por defecto. |
| Flotante | `D` otra vez, o doble click en la barra. Se mueve arrastrando la barra y **se redimensiona desde cualquier borde o esquina**, como cualquier ventana |
| Pantalla completa | `D` otra vez, o el botón de modo |
| Ventana aparte | Botón ⧉ |

El modo acoplado es un dock de verdad, no una superposición: el panel se monta
en el slot de layout que ComfyUI expone a la derecha (`#comfyui-body-right`),
así que el canvas del grafo cede el ancho en vez de quedar tapado, y los menús
de ComfyUI quedan por encima del panel en vez de por debajo. En un frontend que
no exponga ese slot, el panel vuelve a la superposición fija de siempre.

**Sobre ComfyUI Desktop**, el botón ⧉ abre ComfyUI en tu navegador en vez de
una ventana aparte. Desktop es Electron y su manejador de ventanas deniega
los popups a `about:blank`, que es lo que necesita una ventana escrita por
JavaScript. La pestaña del navegador tiene su propio grafo, así que el viewer
funciona completo ahí, buffers incluidos — cosa que una página suelta no
podría hacer.

Buffers, disposición, idioma, favoritos, exposición y gamma persisten en
localStorage.

---

## Atajos

### Globales — funcionan siempre

| Tecla | Acción |
|---|---|
| `` ` `` | Abrir / cerrar el viewer |
| `V` | Conectar viewer al nodo seleccionado |
| `Shift+V` | Desconectar todos los auto-preview |

El resto solo dispara con el viewer abierto, así no chocan con los atajos de
ComfyUI.

La tecla de apertura se matchea por posición física, no por el carácter que
produce. En teclados español y latinoamericano el acento grave es una *dead
key* y nunca llega como `` ` ``, así que se usa la tecla de arriba a la
izquierda — la que dice `|°¬` en tu teclado.

### Con el viewer abierto

| Tecla | Acción |
|---|---|
| `0` · `M` | MAIN — último generado |
| `1`–`9` | Buffer (asigna si hay un nodo seleccionado) |
| `P` | Pin de la vista actual |
| `←` `→` | Cuadro anterior / siguiente |
| `Shift` + `←` `→` | Saltar 10 cuadros |
| `Espacio` · `K` | Reproducir / pausa (`Espacio` sólo con el mouse sobre el viewer) |
| `Inicio` · `Fin` | Primer / último cuadro del rango |
| `Shift+I` · `Shift+O` | Marcar entrada / salida |
| `W` | Wipe toggle |
| `Shift+W` | Wipe momentáneo |
| `X` | Modo diferencia |
| `O` | Ciclar blend |
| `[` `]` | Ganancia de diferencia / opacidad de blend |
| `,` `.` | Exposición ∓0.5 stops (EXR) |
| `Shift` + `,` `.` | Gamma de vista (EXR) |
| `Z` | Zoom 1:1 |
| `F` | Encajar |
| `R` `Shift+G` `B` `A` | Aislar canal |
| `C` | Volver a color |
| `I` | Panel de metadata |
| `E` | Exportar comparación |
| `N` | Llevar al grafo como `LoadImage` |
| `Shift+C` | Recorte → falso color → apagado (EXR) |
| `Tab` | Intercambiar A y B |
| `Shift+B` | Fijar / soltar el lado B |
| `Y` | Guías: tercios → zonas seguras → grilla |
| `U` | Panel de curvas |
| `H` · `Shift+H` | Espejar horizontal / vertical |
| `G` | Galería |
| `D` | Ciclar acoplado → flotante → pantalla completa |
| `?` | Ayuda de atajos |
| `Esc` | Cerrar |

Click derecho en cualquier nodo → **NukeViewer ▸** para conectar o asignar
sin teclado.

---

## Un flujo de compositing

1. `V` sobre el nodo que genera el cielo → buffer 1
2. `V` sobre el composite final → buffer 2
3. `X` para diferencia — ves exactamente qué regiones cambiaron
4. `[` `]` para subir la ganancia si el drift es sutil
5. Sonda sobre el horizonte para verificar el match de luminancia
6. `Z` para revisar el borde de la máscara a píxel real
7. `E` para exportar la comparación

---

## El ciclo de desarrollo

No hay build, ni tests, ni linter para el frontend. Editás en el lugar. Lo que
cambia es **qué hace falta recargar**:

| Cambiaste | Hacé |
|---|---|
| `nv_server.py` o `__init__.py` | Reiniciar ComfyUI por completo |
| Cualquier cosa en `web/` | Ctrl+Shift+R en el navegador |

ComfyUI sirve el JS cacheado: una recarga normal ejecuta el código viejo y
hace parecer roto un arreglo que está bien.

Para el Python hay configuración de `ruff` en `ruff.toml` (línea de 79,
py313). No hay dependencia instalada; corré tu propio ruff si querés.

---

## Backend

Siete rutas registradas dentro del propio servidor de ComfyUI:

| Ruta | Método | Para qué |
|---|---|---|
| `/nukeviewer/history` | GET | Leer el historial guardado |
| `/nukeviewer/history` | POST | Agregar entradas |
| `/nukeviewer/history` | DELETE | Vaciar |
| `/nukeviewer/meta` | GET | Leer metadata de un PNG |
| `/nukeviewer/exr/list` | GET | Enumerar los `.exr` de `input/` y `output/` |
| `/nukeviewer/video/list` | GET | Enumerar archivos reproducibles — contenedores y animados |
| `/nukeviewer/image/list` | GET | Enumerar imágenes en disco, para alcanzar lo importado |

El registro ocurre al importar, envuelto en un `except` que solo imprime. Si
el backend falla, el frontend igual anda: perdés persistencia, metadata y
listado de EXR, nada más.

---

## Limitaciones conocidas

Cosas que conviene saber antes de encontrártelas:

- **Los EXR no tienen miniatura en la galería.** Ningún navegador decodifica
  EXR, así que la tarjeta muestra un cartel con el nombre y el tamaño. Recién
  al abrirlo se decodifica.
- **Los buffers 1–9 necesitan el grafo vivo.** Guardan IDs de nodo, así que
  solo funcionan en la pestaña que tiene el grafo cargado. MAIN, la galería y
  los EXR no dependen de eso.
- **El lado B es implícito por defecto** — es el slot anterior. `Shift+B` lo
  fija, pero hay que acordarse de fijarlo.
- **Los pins no sobreviven una recarga.** Se guardan en memoria, no en
  localStorage.
- **Los `PreviewImage` inyectados por `V` quedan en el grafo.** Corré
  `Shift+V` antes de guardar un workflow limpio.
- **Los EXR grandes tardan.** Un render de 150 MB se descarga entero y se
  descomprime antes de mostrar nada. La caché retiene hasta 600 MB de buffers
  y después descarta los que no estén pineados.
- **Cambiar de capa vuelve a decodificar.** El archivo queda en caché, pero
  la descompresión se rehace.
- **Las miniaturas de la galería recortan.** Están fijas a 3:2 con
  `object-fit: cover`, así que un retrato 9:16 se ve por el centro.
- **La reproducción de video se apoya en `<video>`**, así que sobre un archivo
  con framerate variable el número de cuadro es aproximado. La UI muestra el
  cuadro real con un asterisco cuando no coincide con el pedido.

---

## Si algo no anda

**Aprieto `` ` `` y no pasa nada.** Mirá la consola del browser (F12) buscando
la línea `[NukeViewer …]`. Si no está, el archivo nunca cargó: confirmá que la
carpeta esté directamente en `custom_nodes/` (no un nivel más adentro),
reiniciá ComfyUI por completo y hacé Ctrl+Shift+R. Una recarga normal sirve la
copia cacheada.

**El panel anda pero no hay historial ni metadata.** Cargó el frontend y no el
backend. Buscá `[NukeViewer] routes registered at /nukeviewer/*` en el log de
arranque; si en cambio dice `backend unavailable`, el mensaje que sigue es el
motivo. El viewer funciona igual: esa falla es deliberadamente no fatal.

**Los atajos no responden.** El handler ignora todo mientras haya un campo de
texto con foco, incluidos los widgets de ComfyUI. Hacé click sobre la imagen
primero.

**Un EXR tarda una eternidad o falla.** Un render multi-AOV pesa cientos de
megas y se descarga y descomprime entero antes de mostrar nada; por eso la
galería muestra el tamaño de cada archivo. Si falla del todo, el panel de
metadata (`I`) suele decir por qué.

**Un video no se deja scrubear.** WebP y GIF animados necesitan
`ImageDecoder`, que hoy sólo existe en Chromium — ComfyUI Desktop es Electron,
así que ahí siempre está, pero una pestaña de Firefox no. Los contenedores
(`.mp4`, `.webm`) andan en cualquier lado.

**El número de cuadro tiene un asterisco.** El contenedor devolvió un cuadro
distinto al pedido, que pasa con framerate variable. El número que ves es el
real; corregí los fps en el campo de la timeline.

**Los buffers 1–9 están vacíos en otra pestaña.** Guardan IDs de nodo, así que
sólo resuelven en la pestaña que tiene el grafo cargado. MAIN, la galería y las
fuentes de archivo andan en todas.

---

## Créditos y licencias

Desarrollo y diseño: **Max Sarlija** — [hello@maxsarlija.com](mailto:hello@maxsarlija.com).
La misma firma aparece en la barra inferior del panel.

Este proyecto es MIT. Incluye código de terceros en `web/vendor/exr/`, con sus
avisos preservados y reproducidos en
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md); el detalle técnico de qué
se vendorizó y qué se parcheó está en
[`web/vendor/exr/README.md`](web/vendor/exr/README.md):

| Componente | Origen | Licencia |
|---|---|---|
| `EXRLoader` | [three.js](https://github.com/mrdoob/three.js) | MIT |
| `DataUtils` | three.js | MIT |
| `fflate` | [fflate](https://github.com/101arrowz/fflate) | MIT |
| Partes de `EXRLoader` derivadas de TinyEXR | Syoyo Fujita | BSD 3-Clause |
| Partes de `EXRLoader` derivadas de OpenEXR | Industrial Light & Magic | BSD 3-Clause |

`EXRLoader` está vendorizado con dos cambios: sus líneas de import, y un
parche acotado a la selección de canales que permite leer AOVs arbitrarios.
Ningún códec fue modificado. Está todo documentado en el README del vendor.

---

## Licencia

MIT — ver [`LICENSE`](LICENSE). Hacé lo que quieras con esto.
