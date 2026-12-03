<p align="center">
  <a href="https://hstev.github.io/webcar/"><img src="docs/banner.svg" alt="WebCar — carreras infinitas con el ratón" width="100%"></a>
</p>

<p align="center">
  <a href="https://hstev.github.io/webcar/"><b>▶ Jugar ahora</b></a> ·
  <a href="https://github.com/hstev/webcar/actions/workflows/deploy.yml"><img src="https://github.com/hstev/webcar/actions/workflows/deploy.yml/badge.svg" alt="Deploy" align="center"></a>
</p>

# WebCar

Juego de carreras web en vista cenital que se controla con el ratón. La velocidad no para de subir; pierdes si chocas o te sales de la carretera, y la muerte se repite a cámara lenta.

- Carretera **infinita y procedural**: curvas, rotondas con tráfico y **retornos** donde todo pasa a ir en sentido contrario.
- **Terrenos** que cambian cada 2 km (pradera, ciudad, bosque otoñal, desierto y nieve) y **día o noche** según la hora de tu equipo.
- **Modo demo**: si nadie juega en 10 s, el coche conduce solo.
- En **español e inglés** (por defecto, el idioma del navegador).

```bash
nvm use          # Node 26 (.nvmrc)
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + build de producción en dist/
```

## Controles

| Acción | Control |
|---|---|
| Girar | Mover el ratón: el coche gira hacia el cursor |
| Frenar | Mantener pulsado el botón izquierdo |
| Pausa | `P` / `Esc` |
| Sonido | `M` |
| Idioma | Botón **ES/EN** abajo a la derecha |
| Empezar / reintentar | Clic o `Enter` |
| Demo | Sin interacción durante 10 s en el menú o tras perder, el coche conduce solo; al mover el ratón se ofrece empezar una partida desde cero |

## Stack y por qué

| Pieza | Elección | Motivo |
|---|---|---|
| Render | **PixiJS v8** (WebGL, WebGPU opcional) | Render 2D por lotes en GPU: cientos de sprites y partículas a 60+ FPS. Más ligero que un motor 3D para una vista cenital. |
| Lenguaje | **TypeScript** | Tipos para la geometría, la física y el estado del juego. |
| Build | **Vite** | Arranque instantáneo, HMR y bundle de producción optimizado. |
| Física | Propia (arcade) | Basta con OBB + SAT, impulsos y fricción. Un motor físico completo (Matter, Rapier) sería más pesado y menos controlable para este tipo de juego. |
| UI | DOM + CSS | El HUD y los menús quedan nítidos y no cargan la GPU. |
| Audio | Web Audio sintetizado | Sin archivos: motor, chirrido de neumáticos y golpes. |
| Assets | Procedurales | Coches, árboles y césped se dibujan y se convierten en texturas al arrancar, sin descargas. |

## Arquitectura

```
src/
  main.ts                  arranque de PixiJS
  game/
    Game.ts                bucle, estados (menú/jugando/muriendo/fin), cámara, colisiones
    Autopilot.ts           piloto del modo demo: carril por tiempo hasta colisión, frenado en curvas
    config.ts              todos los parámetros de ajuste
    math.ts / physics.ts   vectores, OBB/SAT, resolución de impactos
    textures.ts            texturas procedurales
    road/
      Route.ts             eje continuo que sigue el tráfico (con arcos de rotonda)
      RoadGenerator.ts     generación procedural: rectas, curvas en S, rotondas
      RoadRenderer.ts      dibujo por capas (arcén, asfalto, marcas, isletas, decoración)
    entities/
      Player.ts            conducción hacia el cursor, agarre/derrape
      Traffic.ts           NPC por carriles, adelantamientos, coches parados, rotondas
      VehicleView.ts       sprite + sombra + intermitentes
    fx/                    partículas, marcas de frenada, sonido
  ui/hud.ts                HUD y pantallas
  i18n.ts                  textos en español e inglés (idioma del navegador por defecto)
```

### Decisiones clave

- **Generación infinita**: la carretera se genera unos 4200 px por delante y se destruye unos 1600 px por detrás. Su orientación avanza en el sentido actual (±82°) y cada tramo se comprueba contra los anteriores para que nunca se cruce.
- **Retornos**: cada 0,5–1,4 km (más frecuentes con la dificultad), la carretera gira 180° con chevrones de aviso y desde ahí se conduce en sentido contrario (hacia abajo de la pantalla) hasta el siguiente retorno. El tramo lateral del retorno separa unos 2000 px la ida de la vuelta, y los tramos cercanos al jugador no se borran aunque queden atrás en la ruta.
- **Modo demo**: el piloto automático elige el carril con más tiempo libre hasta el siguiente vehículo (sin cruzar carriles ocupados), toma las curvas cerradas por dentro y frena según la curvatura que viene. La demo no tiene sonido ni cuenta para el récord, y se reinicia sola tras chocar.
- **Rotondas**: un anillo con isleta sólida. Chocar con la isleta es un choque; salir del anillo es una salida de carretera. Su radio crece con la velocidad para que sigan siendo transitables. El tráfico circula en sentido antihorario.
- **Dificultad**: `v = vmax − (vmax − v0)·e^(−t/τ)`. Con la velocidad aumentan la densidad de tráfico, la frecuencia de rotondas, lo cerrado de las curvas, los coches parados y los cambios de carril.
- **Simulación sub-paso** (≤ 1/120 s): evita atravesar objetos a alta velocidad. En la cámara lenta el paso se reduce, así que se ve fluida y no a saltos.
- **Cámara lenta**: la escala temporal baja a 0.12, la cámara hace zoom sobre el coche y la escena se desatura con un `ColorMatrixFilter`. Hay destello, viñeta, chispas, cristales, humo y un sonido grave. Los coches golpeados chocan con otros y se produce una reacción en cadena.
- **Rendimiento**: los tramos de carretera son `Graphics` estáticos que se teselan una vez. Las partículas y marcas de frenada usan pools fijos de sprites, y las texturas compartidas permiten que todo se dibuje por lotes.

Ajusta la sensación de juego en `src/game/config.ts`.

## Despliegue

Cada push a `main` publica el juego en GitHub Pages con [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): instala con la versión de Node de `.nvmrc`, hace `npm run build` y sube `dist/` con las acciones oficiales de Pages (todas sobre Node 24). `vite.config.ts` usa `base: './'`, así que el build funciona bajo `/webcar/`.

La primera vez hay que activar Pages en **Settings → Pages → Source: GitHub Actions**.

Para probar el día o la noche sin esperar: `?hora=22` en la URL.
