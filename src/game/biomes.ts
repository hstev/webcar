import { METERS_PER_PX } from './config';

export type BigDecor = 'tree' | 'pine' | 'cactus' | 'building';
export type SmallDecor = 'bush' | 'rock' | 'planter';

/** Paleta y vegetación de cada tipo de terreno. */
export interface BiomeDef {
  name: string;
  ground: number;
  /** Manchas del suelo (mismo tono ± variación). */
  groundTones: number[];
  /** Puntitos (flores, piedras, hojas, destellos). */
  specks: number[];
  shoulder: number;
  curb: number;
  island: number;
  islandInner: number;
  /** Polvo que levanta el coche fuera de la carretera. */
  dust: number;
  /** Trozos que salen despedidos (hierba, arena, nieve). */
  bits: number[];
  /** Marcas de neumático sobre el terreno. */
  track: number;
  big: BigDecor;
  bigTones: number[];
  small: SmallDecor;
  smallTones: number[];
  /** Proporción de decoración grande frente a pequeña. */
  bigRatio: number;
  /** Multiplicador de densidad de decoración. */
  density: number;
  snowy?: boolean;
  /** Decoración alineada con la carretera y sin solaparse (edificios). */
  urban?: boolean;
}

const CITY: BiomeDef = {
  name: 'Ciudad',
  ground: 0x8d9096,
  groundTones: [0x878a90, 0x93969b, 0x80838a, 0x989ba0],
  specks: [0x6e7177, 0xa5a8ad],
  shoulder: 0xb4b3ab,
  curb: 0xe3e2dc,
  island: 0xa9a79d,
  islandInner: 0x6f9f4f,
  dust: 0xb8b8b8,
  bits: [0x9a9a9a, 0x6e6e6e],
  track: 0x3c3c3c,
  big: 'building',
  bigTones: [0x9aa0a8, 0xc9b79c, 0xa5553f, 0x6f7d8c, 0xd8d2c4, 0x7a6a5c],
  small: 'planter',
  smallTones: [0x3f7f34, 0x4a8a3a],
  bigRatio: 0.85,
  density: 5,
  urban: true,
};

export const BIOMES: BiomeDef[] = [
  {
    name: 'Pradera',
    ground: 0x4f8a3a,
    groundTones: [0x4a8336, 0x55913f, 0x5a9744, 0x46792f],
    specks: [0xf7f1a1, 0xe9e4f5, 0xf5b8d0],
    shoulder: 0x7c6a4b,
    curb: 0xd9d4c7,
    island: 0x5b9a45,
    islandInner: 0x6aa84f,
    dust: 0xa88b5c,
    bits: [0x3d7a2c, 0x6b4f2a],
    track: 0x3a2a12,
    big: 'tree',
    bigTones: [0x2f6b2a, 0x3c7d31, 0x24592a, 0x4a8a3a],
    small: 'bush',
    smallTones: [0x3f7f34, 0x5c9b3e],
    bigRatio: 0.7,
    density: 1,
  },
  {
    name: 'Bosque otoñal',
    ground: 0x7d7a3a,
    groundTones: [0x857a35, 0x726d33, 0x8c6f30, 0x6e7438],
    specks: [0xe07a1f, 0xc0392b, 0xf2c94c],
    shoulder: 0x6e5236,
    curb: 0xd9cdb8,
    island: 0x8a7d3c,
    islandInner: 0x9a8a44,
    dust: 0x9c7a4a,
    bits: [0xd35400, 0xc0392b, 0x6b4f2a],
    track: 0x3a2610,
    big: 'tree',
    bigTones: [0xd35400, 0xc0392b, 0xe6a01e, 0x9b3d1f, 0x7a8b2a],
    small: 'bush',
    smallTones: [0xb5651d, 0x8e5a2b],
    bigRatio: 0.8,
    density: 1.25,
  },
  {
    name: 'Desierto',
    ground: 0xd9b77c,
    groundTones: [0xe0c08a, 0xcfa96c, 0xe6c995, 0xc9a165],
    specks: [0x9c7b52, 0xb08d62, 0xf2dfb5],
    shoulder: 0xc09358,
    curb: 0xe8dcc2,
    island: 0xceaa6e,
    islandInner: 0xd8b77f,
    dust: 0xd9b77c,
    bits: [0xc9a165, 0xe0c08a],
    track: 0x9c7442,
    big: 'cactus',
    bigTones: [0x4f8a3a, 0x3f7a3a, 0x5c9447],
    small: 'rock',
    smallTones: [0x9a8a78, 0xa0785a, 0x857565],
    bigRatio: 0.45,
    density: 0.55,
  },
  {
    name: 'Nieve',
    ground: 0xe9eef3,
    groundTones: [0xdfe7ef, 0xf4f7fa, 0xd5dee8, 0xffffff],
    specks: [0xc5d3e0, 0xffffff],
    shoulder: 0xaab6c2,
    curb: 0xf2f4f7,
    island: 0xf4f7fa,
    islandInner: 0xe2e9f0,
    dust: 0xffffff,
    bits: [0xffffff, 0xdfe7ef],
    track: 0x9aa7b5,
    big: 'pine',
    bigTones: [0x1f4d3a, 0x2a5e45, 0x183f30],
    small: 'rock',
    smallTones: [0x8a96a3, 0x76828f],
    bigRatio: 0.85,
    density: 1.1,
    snowy: true,
  },
];

// La ciudad aparece dos veces en el ciclo: tras la pradera y tras el desierto.
BIOMES.splice(1, 0, CITY);
BIOMES.splice(4, 0, CITY);

/** Cada cuántos metros cambia el terreno. */
export const BIOME_EVERY_M = 2000;

export function biomeIndexAt(s: number): number {
  return Math.floor(Math.max(0, s) * METERS_PER_PX / BIOME_EVERY_M) % BIOMES.length;
}
