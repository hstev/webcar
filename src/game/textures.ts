import { Graphics, Rectangle, type Renderer, type Texture } from 'pixi.js';
import { BIOMES, type BiomeDef } from './biomes';
import { rand } from './math';

export interface VehicleType {
  name: 'car' | 'van' | 'truck';
  length: number;
  width: number;
  mass: number;
  textures: Texture[];
}

export interface BiomeTextures {
  ground: Texture;
  big: Texture[];
  small: Texture[];
}

export interface Textures {
  player: Texture;
  vehicles: VehicleType[];
  biomes: BiomeTextures[];
  soft: Texture;
  pixel: Texture;
  shard: Texture;
  /** Cono de luz de los faros (origen a la izquierda, apunta a +x). */
  beam: Texture;
}

const CAR_COLORS = [0x2d6cdf, 0xf0f0f0, 0x222831, 0xf2c94c, 0x27ae60, 0x9b51e0, 0xe67e22, 0x7f8c8d, 0x56ccf2];
const VAN_COLORS = [0xf5f5f5, 0x34495e, 0xd35400, 0x16a085];
const TRUCK_CAB = [0xc0392b, 0x2980b9, 0xf39c12, 0x2c3e50];

function shade(color: number, f: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((color >> 8) & 255) * f));
  const b = Math.min(255, Math.round((color & 255) * f));
  return (r << 16) | (g << 8) | b;
}

/** Turismo visto desde arriba, apuntando hacia +x y centrado en el origen. */
function drawCar(g: Graphics, L: number, W: number, color: number, stripes = false): void {
  const x0 = -L / 2, y0 = -W / 2;
  // retrovisores
  g.roundRect(L * 0.08, y0 - 2.5, 4, 3, 1).fill(shade(color, 0.7));
  g.roundRect(L * 0.08, -y0 - 0.5, 4, 3, 1).fill(shade(color, 0.7));
  g.roundRect(x0, y0, L, W, 7).fill(color).stroke({ width: 1.2, color: shade(color, 0.55) });
  if (stripes) {
    g.rect(x0 + 2, -3.5, L - 4, 2.5).fill(0xffffff);
    g.rect(x0 + 2, 1, L - 4, 2.5).fill(0xffffff);
  }
  g.roundRect(L * 0.06, y0 + 3, L * 0.17, W - 6, 3).fill(0x16202b); // parabrisas
  g.roundRect(-L * 0.36, y0 + 3.5, L * 0.12, W - 7, 2.5).fill(0x16202b); // luneta
  g.roundRect(-L * 0.24, y0 + 3, L * 0.3, W - 6, 4).fill(shade(color, 1.12)); // techo
  if (stripes) {
    g.rect(-L * 0.24, -3.5, L * 0.3, 2.5).fill(0xffffff);
    g.rect(-L * 0.24, 1, L * 0.3, 2.5).fill(0xffffff);
  }
  g.roundRect(-x0 - 3.5, y0 + 2, 3, 5, 1).fill(0xfff4c2); // faros
  g.roundRect(-x0 - 3.5, -y0 - 7, 3, 5, 1).fill(0xfff4c2);
  g.roundRect(x0 + 0.5, y0 + 2, 2.5, 5, 1).fill(0xd61f1f); // pilotos
  g.roundRect(x0 + 0.5, -y0 - 7, 2.5, 5, 1).fill(0xd61f1f);
}

function drawVan(g: Graphics, L: number, W: number, color: number): void {
  const x0 = -L / 2, y0 = -W / 2;
  g.roundRect(L * 0.22, y0 - 2.5, 4, 3, 1).fill(shade(color, 0.7));
  g.roundRect(L * 0.22, -y0 - 0.5, 4, 3, 1).fill(shade(color, 0.7));
  g.roundRect(x0, y0, L, W, 6).fill(color).stroke({ width: 1.2, color: shade(color, 0.55) });
  g.roundRect(L * 0.24, y0 + 3, L * 0.13, W - 6, 3).fill(0x16202b);
  g.roundRect(x0 + 3, y0 + 3, L * 0.68, W - 6, 3).fill(shade(color, 1.08));
  g.rect(x0 + 3, -0.5, L * 0.68, 1).fill(shade(color, 0.8));
  g.roundRect(-x0 - 3.5, y0 + 2, 3, 5, 1).fill(0xfff4c2);
  g.roundRect(-x0 - 3.5, -y0 - 7, 3, 5, 1).fill(0xfff4c2);
  g.roundRect(x0 + 0.5, y0 + 2, 2.5, 5, 1).fill(0xd61f1f);
  g.roundRect(x0 + 0.5, -y0 - 7, 2.5, 5, 1).fill(0xd61f1f);
}

function drawTruck(g: Graphics, L: number, W: number, cab: number): void {
  const x0 = -L / 2, y0 = -W / 2;
  const cabL = L * 0.22;
  const boxL = L - cabL - 3;
  g.roundRect(x0, y0, boxL, W, 3).fill(0xe9e6df).stroke({ width: 1.2, color: 0x9a968c });
  for (let i = 1; i < 6; i++) g.rect(x0 + (boxL * i) / 6, y0 + 2, 1, W - 4).fill(0xcfcac0);
  g.rect(x0 + boxL, -3, 3, 6).fill(0x333333);
  const cx = x0 + boxL + 3;
  g.roundRect(cx + cabL * 0.55, y0 - 2.5, 4, 3, 1).fill(shade(cab, 0.7));
  g.roundRect(cx + cabL * 0.55, -y0 - 0.5, 4, 3, 1).fill(shade(cab, 0.7));
  g.roundRect(cx, y0, cabL, W, 4).fill(cab).stroke({ width: 1.2, color: shade(cab, 0.55) });
  g.roundRect(cx + cabL * 0.55, y0 + 3, cabL * 0.3, W - 6, 2).fill(0x16202b);
  g.roundRect(cx + cabL - 3, y0 + 2, 3, 5, 1).fill(0xfff4c2);
  g.roundRect(cx + cabL - 3, -y0 - 7, 3, 5, 1).fill(0xfff4c2);
  g.roundRect(x0 + 0.5, y0 + 2, 2.5, 5, 1).fill(0xd61f1f);
  g.roundRect(x0 + 0.5, -y0 - 7, 2.5, 5, 1).fill(0xd61f1f);
}

function drawTree(g: Graphics, r: number, base: number): void {
  g.circle(6, 8, r).fill({ color: 0x000000, alpha: 0.22 });
  g.circle(0, 0, r).fill(shade(base, 0.8));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand(-0.3, 0.3);
    g.circle(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * rand(0.42, 0.55)).fill(base);
  }
  g.circle(-r * 0.25, -r * 0.25, r * 0.35).fill(shade(base, 1.25));
}

function drawPine(g: Graphics, r: number, base: number, snowy: boolean): void {
  g.circle(7, 9, r * 0.95).fill({ color: 0x000000, alpha: 0.2 });
  const star = (radius: number, inner: number, rot: number): number[] => {
    const pts: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = rot + (i / 16) * Math.PI * 2;
      const d = i % 2 === 0 ? radius : radius * inner;
      pts.push(Math.cos(a) * d, Math.sin(a) * d);
    }
    return pts;
  };
  g.poly(star(r, 0.62, 0)).fill(shade(base, 0.85));
  g.poly(star(r * 0.72, 0.6, 0.2)).fill(base);
  g.poly(star(r * 0.42, 0.6, 0.4)).fill(shade(base, 1.2));
  if (snowy) {
    for (let i = 0; i < 7; i++) {
      const a = rand(0, Math.PI * 2);
      const d = rand(r * 0.15, r * 0.75);
      g.circle(Math.cos(a) * d, Math.sin(a) * d, rand(r * 0.08, r * 0.17)).fill({ color: 0xffffff, alpha: 0.9 });
    }
  }
  g.circle(0, 0, r * 0.1).fill(snowy ? 0xffffff : 0x5a3d22);
}

function drawCactus(g: Graphics, r: number, base: number): void {
  g.circle(6, 8, r * 0.55).fill({ color: 0x000000, alpha: 0.2 });
  const arms = 2 + Math.floor(rand(0, 2));
  const rot = rand(0, Math.PI * 2);
  for (let i = 0; i < arms; i++) {
    const a = rot + (i / arms) * Math.PI * 2 + rand(-0.3, 0.3);
    g.moveTo(0, 0).lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8)
      .stroke({ width: r * 0.36, color: shade(base, 0.85), cap: 'round' });
  }
  g.circle(0, 0, r * 0.42).fill(base).stroke({ width: 1.5, color: shade(base, 0.7) });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.moveTo(0, 0).lineTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4).stroke({ width: 1, color: shade(base, 1.25) });
  }
  if (Math.random() < 0.5) g.circle(r * 0.1, -r * 0.1, r * 0.1).fill(0xf06292);
}

function drawRock(g: Graphics, r: number, base: number): void {
  const n = 7;
  const pts: number[] = [];
  const shadow: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = r * rand(0.7, 1);
    pts.push(Math.cos(a) * d, Math.sin(a) * d);
    shadow.push(Math.cos(a) * d + 4, Math.sin(a) * d + 5);
  }
  g.poly(shadow).fill({ color: 0x000000, alpha: 0.22 });
  g.poly(pts).fill(base).stroke({ width: 1.2, color: shade(base, 0.7) });
  g.poly([pts[0] * 0.5, pts[1] * 0.5, pts[8] * 0.6, pts[9] * 0.6, pts[10] * 0.7, pts[11] * 0.7, -r * 0.1, -r * 0.1])
    .fill(shade(base, 1.18));
}

/** Edificio visto desde arriba: azotea con pretil, equipos de aire y depósito. */
function drawBuilding(g: Graphics, w: number, h: number, color: number): void {
  g.rect(-w / 2 + 8, -h / 2 + 10, w, h).fill({ color: 0x000000, alpha: 0.28 });
  g.rect(-w / 2, -h / 2, w, h).fill(shade(color, 0.78));
  g.rect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8).fill(color);
  const units = 1 + Math.floor(rand(0, 4));
  for (let i = 0; i < units; i++) {
    const uw = rand(10, 18), uh = rand(8, 14);
    const x = rand(-w / 2 + 8, w / 2 - 8 - uw), y = rand(-h / 2 + 8, h / 2 - 8 - uh);
    g.rect(x + 2, y + 2, uw, uh).fill({ color: 0x000000, alpha: 0.2 });
    g.rect(x, y, uw, uh).fill(0xd5d8dc).stroke({ width: 1, color: 0x8a8f96 });
    g.circle(x + uw / 2, y + uh / 2, Math.min(uw, uh) * 0.3).fill(0x9aa1a9);
  }
  if (Math.random() < 0.5) {
    const r = rand(6, 10);
    const x = rand(-w / 2 + 12, w / 2 - 12), y = rand(-h / 2 + 12, h / 2 - 12);
    g.circle(x + 2, y + 3, r).fill({ color: 0x000000, alpha: 0.2 });
    g.circle(x, y, r).fill(0x6d5a4a).stroke({ width: 1.5, color: 0x4a3c30 });
  }
  if (Math.random() < 0.4) {
    // Lucernario / acceso a la azotea.
    g.rect(rand(-w / 2 + 6, w / 2 - 26), rand(-h / 2 + 6, h / 2 - 20), 20, 14).fill(shade(color, 0.65));
  }
}

function drawPlanter(g: Graphics, base: number): void {
  g.rect(-9, -9, 22, 22).fill({ color: 0x000000, alpha: 0.2 });
  g.rect(-11, -11, 22, 22).fill(0x9b9a92).stroke({ width: 1, color: 0x6f6e68 });
  g.rect(-8, -8, 16, 16).fill(0x5a4632);
  drawTree(g, 10, base);
}

function drawGround(g: Graphics, size: number, b: BiomeDef): void {
  g.rect(0, 0, size, size).fill(b.ground);
  const tones = b.groundTones;
  const blobs = b.big === 'cactus' ? 140 : 260;
  for (let i = 0; i < blobs; i++) {
    const x = rand(0, size);
    const y = rand(0, size);
    const r = b.big === 'cactus' ? rand(4, 18) : rand(2, 11);
    // Repite cerca de los bordes para que el mosaico no tenga costuras.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox, py = y + oy;
        if (px + r < 0 || py + r < 0 || px - r > size || py - r > size) continue;
        g.circle(px, py, r).fill({ color: tones[i % tones.length], alpha: 0.55 });
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const x = rand(3, size - 3), y = rand(3, size - 3);
    g.circle(x, y, rand(1, 1.8)).fill(b.specks[i % b.specks.length]);
  }
  if (b.urban) {
    // Losas de hormigón (la cuadrícula divide el mosaico, así no hay costuras).
    for (let i = 0; i <= size; i += 64) {
      g.rect(i - 1, 0, 2, size).fill({ color: 0x6b6e74, alpha: 0.5 });
      g.rect(0, i - 1, size, 2).fill({ color: 0x6b6e74, alpha: 0.5 });
    }
  }
}

export function createTextures(renderer: Renderer): Textures {
  const bake = (draw: (g: Graphics) => void, resolution = 2, frame?: Rectangle): Texture => {
    const g = new Graphics();
    draw(g);
    const tex = renderer.generateTexture({ target: g, resolution, antialias: true, frame });
    g.destroy();
    return tex;
  };

  const vehicles: VehicleType[] = [
    {
      name: 'car', length: 46, width: 24, mass: 1,
      textures: CAR_COLORS.map((c) => bake((g) => drawCar(g, 46, 24, c))),
    },
    {
      name: 'van', length: 56, width: 26, mass: 1.6,
      textures: VAN_COLORS.map((c) => bake((g) => drawVan(g, 56, 26, c))),
    },
    {
      name: 'truck', length: 84, width: 30, mass: 4,
      textures: TRUCK_CAB.map((c) => bake((g) => drawTruck(g, 84, 30, c))),
    },
  ];

  const biomes: BiomeTextures[] = BIOMES.map((b) => ({
    ground: bake((g) => drawGround(g, 256, b), 1, new Rectangle(0, 0, 256, 256)),
    big: b.bigTones.flatMap((c, i) =>
      [0, 1].map((k) => bake((g) => {
        const r = 24 + i * 3 + k * 5;
        if (b.big === 'building') drawBuilding(g, rand(110, 230), rand(90, 170), c);
        else if (b.big === 'pine') drawPine(g, r, c, !!b.snowy);
        else if (b.big === 'cactus') drawCactus(g, r * 0.8, c);
        else drawTree(g, r, c);
      }, 1)),
    ),
    small: b.smallTones.map((c) => bake((g) => {
      if (b.small === 'rock') drawRock(g, 10, c);
      else if (b.small === 'planter') drawPlanter(g, c);
      else drawTree(g, 11, c);
    }, 1)),
  }));

  return {
    player: bake((g) => drawCar(g, 46, 24, 0xe53935, true)),
    vehicles,
    biomes,
    soft: bake((g) => {
      for (let i = 8; i >= 1; i--) g.circle(0, 0, i * 2).fill({ color: 0xffffff, alpha: 0.13 });
    }),
    pixel: bake((g) => g.rect(0, 0, 8, 8).fill(0xffffff), 1),
    shard: bake((g) => g.poly([0, 0, 6, 2, 2, 5]).fill(0xffffff)),
    beam: bake((g) => {
      const L = 300;
      for (let i = 0; i < 12; i++) {
        const k = 1 - i * 0.075;
        const len = L * k;
        const half = 9 + len * 0.36;
        g.poly([0, -11, len, -half, len * 1.04, 0, len, half, 0, 11]).fill({ color: 0xffffff, alpha: 0.07 });
      }
    }, 1),
  };
}
