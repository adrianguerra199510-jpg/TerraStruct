# TerraStruct

Aplicación para el **análisis y diseño de fundaciones, pilotes, muros de retención y estabilidad de taludes**, con **memoria de cálculo en PDF y Word**.

## Qué hace

**Fundaciones**
- Zapatas aisladas o combinadas de **cualquier geometría** (rectangular, circular, L, T, trapezoidal, triangular, poligonal libre; los vértices se editan en tabla o arrastrando en el dibujo).
- Columnas de **cualquier forma** (rectangular, circular, poligonal regular, L, T, I/H, cruz o libre), con giro, posición y cargas D, L, W, E (P, Vx, Vy, Mx, My).
- Presión de contacto lineal **sin tracción** (contacto parcial por iteración), deslizamiento y volcamiento en servicio.
- Diseño ACI 318: flexión (barrido de secciones), cortante en una dirección, punzonamiento con momento desbalanceado (perímetro crítico numérico), aplastamiento, desarrollo y barras de espera.
- Ayudas: espesor mínimo automático y ampliación por presión.

**Muros de retención**
- Voladizo de concreto, **contrafuertes internos** y **externos**, gravedad de concreto, gravedad de **mampostería**, **gaviones**, **mampostería reforzada**; todos admiten **llave de corte**.
- Empuje Rankine (plano virtual) o Coulomb, talud, sobrecarga, nivel freático/subpresión, pasivo frontal, **sismo (Mononobe–Okabe)**.
- Volcamiento, deslizamiento, presión de contacto, capacidad portante (Meyerhof/Vesic) y diseño estructural por elemento.

**Estabilidad de taludes**
- Equilibrio límite con superficies **circulares** y **no circulares** (poligonales) y método de las dovelas: **Bishop simplificado**, **Spencer** (fuerzas y momentos), **Janbu simplificado** (con f0) y **Fellenius**.
- Superficie del terreno y estratos con contornos poligonales libres (incluido estrato **impenetrable**), **línea piezométrica**, **sobrecargas** y casos **sísmicos pseudoestáticos** (kh, kv), cada uno con su FS mínimo.
- Búsqueda automática de la superficie crítica (malla de entradas, salidas y radios, con afinamiento local); en modo no circular, los círculos críticos y superficies de bloque por los contactos entre estratos se optimizan vértice a vértice (admisibilidad cinemática y mα ≥ 0.2). Mapa de superficies por FS y superficie del usuario (círculo o poligonal).

**Memoria de cálculo**: carátula, contenido, hipótesis, fórmulas con valores sustituidos, tablas, figuras y cuadro de armado. Por elemento o del proyecto completo. Unidades SI (kN, kPa, MPa) o técnicas (tonf, kgf/cm²).

## Uso

- **Sin instalar nada**: abra `release/TerraStruct.html` en Chrome o Edge (funciona sin conexión). Desde Chrome/Edge puede *Instalar* la app para tener el icono en el escritorio.
- **Desarrollo**: `npm install`, `npm run dev`; `npm run build` (carpeta `dist/`, PWA); `npm run build:single` (un solo HTML); `npm test`; `npm run icons` regenera los iconos.

Los datos se guardan automáticamente en el navegador y se pueden exportar/abrir como `.terrastruct.json`.

## Verificación del motor

`npm test` incluye comparaciones contra soluciones analíticas (presiones con excentricidad, momentos de zapata, Ka de Coulomb y Mononobe–Okabe contra el método de cuña de prueba, equilibrio de la presión de base en muros, números de estabilidad de Taylor, talud infinito y deslizamiento plano en taludes, etc.).

## Limitaciones

La estabilidad de taludes no incluye refuerzos (anclajes, clavos, geosintéticos) ni análisis de desplazamientos (Newmark). No incluye asentamientos de zapatas, zapatas sobre base elástica ni diseño sísmico de la estructura. Es una ayuda de cálculo: los resultados deben ser revisados y avalados por un ingeniero responsable.

## Servidor MCP (usar TerraStruct desde Claude)

`release/terrastruct-mcp.mjs` es un servidor [MCP](https://modelcontextprotocol.io) en un solo archivo (solo necesita Node 18+, o el propio `TerraStruct.exe`). Permite que Claude analice, dimensione y dibuje zapatas, muros, pilotes y taludes, genere memorias PDF/Word y lea o edite proyectos `.terrastruct.json`.

- **Claude Code** dentro de este repositorio: ya está configurado en `.mcp.json`.
- **Claude Code** en otra carpeta: `claude mcp add terrastruct -- node /ruta/a/release/terrastruct-mcp.mjs`.
- **Claude Desktop en Windows sin Node**: el ZIP de la aplicación trae el servidor en `resources/mcp/` y las instrucciones en `CONECTAR-CON-CLAUDE.txt`.

Herramientas: `list_examples`, `get_input`, `analyze`, `auto_design`, `draw`, `report`, `project_open`, `project_get_element`, `project_save_element`, `project_remove_element`, `project_set_info`, `project_report`. El código está en `mcp/` y se compila con `npm run build:mcp`.

## Aplicación de escritorio (Electron)

`npm run electron` abre la app en una ventana propia. `npm run dist:win` genera `release-electron/TerraStruct-1.0.0-win.zip` (descomprimir y ejecutar `TerraStruct.exe`; puede compilarse desde Windows o Linux).
