// Todos los valores de ajuste del juego en un solo lugar.
// Unidades: píxeles de mundo (1 px ≈ 0.1 m) y segundos.

export const LANE_W = 58;
export const LANES = 3;
export const ROAD_W = LANE_W * LANES;
export const ROAD_HALF = ROAD_W / 2;
/** Desplazamientos laterales de cada carril respecto al eje de la carretera. */
export const LANE_OFFSETS = [-LANE_W, 0, LANE_W];

export const PLAYER = {
  length: 46,
  width: 24,
  startSpeed: 330,
  maxSpeed: 1550,
  /** Segundos característicos de la curva de velocidad: v = max - (max - start)·e^(-t/τ) */
  speedTau: 95,
  /** Al mantener pulsado el botón, la velocidad baja a este factor. */
  brakeFactor: 0.55,
  /** Velocidad angular máxima (rad/s). */
  turnRate: 3.3,
  /** Ganancia del giro hacia el cursor. */
  steerGain: 7,
  gripLow: 11,
  gripHigh: 4.5,
} as const;

/** Paso máximo de simulación; los frames se subdividen para no atravesar objetos. */
export const MAX_STEP = 1 / 120;
/** Distancia de ruta que se mantiene generada por delante del jugador. */
export const GEN_AHEAD = 4200;
/** Distancia por detrás del jugador a partir de la cual se destruyen piezas. */
export const KEEP_BEHIND = 1600;
/** Muestreo de los ejes de carretera. */
export const SAMPLE_STEP = 14;

export const TRAFFIC = {
  spawnAhead: 1900,
  despawnBehind: 1300,
  gapEasy: 950,
  gapHard: 330,
  minSpeed: 140,
  maxSpeed: 270,
} as const;

export const SLOWMO = {
  scale: 0.12,
  rampIn: 0.12,
  /** Segundos reales de cámara lenta antes de mostrar la pantalla final. */
  duration: 3,
} as const;

/** Conversión para el HUD. */
export const KMH_PER_PX = 0.25;
export const METERS_PER_PX = 0.1;

export const COLORS = {
  grass: 0x4f8a3a,
  shoulder: 0x7c6a4b,
  curb: 0xd9d4c7,
  asphalt: 0x3b3f45,
  line: 0xf2f2f2,
  yellow: 0xf2c94c,
  island: 0x5b9a45,
} as const;
