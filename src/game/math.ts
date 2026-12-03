export const TAU = Math.PI * 2;

export const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Interpolación exponencial independiente del framerate. */
export const damp = (a: number, b: number, lambda: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1));
export const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p: number) => Math.random() < p;

/** Normaliza un ángulo a (-π, π]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function dampAngle(a: number, b: number, lambda: number, dt: number): number {
  return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));
}

export function distToSegmentSq(
  px: number, py: number, ax: number, ay: number, bx: number, by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const len = abx * abx + aby * aby;
  let t = len > 0 ? ((px - ax) * abx + (py - ay) * aby) / len : 0;
  t = clamp(t, 0, 1);
  const dx = ax + abx * t - px;
  const dy = ay + aby * t - py;
  return dx * dx + dy * dy;
}

/** Caja orientada: centro, ángulo del eje largo, semilongitud y semiancho. */
export interface OBB {
  x: number;
  y: number;
  angle: number;
  hl: number;
  hw: number;
}

export interface Contact {
  /** Normal unitaria que apunta de A hacia B. */
  nx: number;
  ny: number;
  depth: number;
}

function projRadius(o: OBB, ax: number, ay: number): number {
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  return o.hl * Math.abs(c * ax + s * ay) + o.hw * Math.abs(-s * ax + c * ay);
}

/** Test de ejes separadores (SAT) entre dos OBB. */
export function obbContact(a: OBB, b: OBB): Contact | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const reach = a.hl + a.hw + b.hl + b.hw;
  if (dx * dx + dy * dy > reach * reach) return null;

  let depth = Infinity;
  let nx = 0;
  let ny = 0;
  const angles = [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2];
  for (const ang of angles) {
    const ax = Math.cos(ang);
    const ay = Math.sin(ang);
    const d = dx * ax + dy * ay;
    const overlap = projRadius(a, ax, ay) + projRadius(b, ax, ay) - Math.abs(d);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const s = d < 0 ? -1 : 1;
      nx = ax * s;
      ny = ay * s;
    }
  }
  return { nx, ny, depth };
}

/** Esquinas de una OBB como [x0,y0,x1,y1,...]. */
export function obbCorners(o: OBB, out: number[] = []): number[] {
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  const lx = c * o.hl, ly = s * o.hl;
  const wx = -s * o.hw, wy = c * o.hw;
  out.length = 0;
  out.push(
    o.x + lx + wx, o.y + ly + wy,
    o.x + lx - wx, o.y + ly - wy,
    o.x - lx - wx, o.y - ly - wy,
    o.x - lx + wx, o.y - ly + wy,
  );
  return out;
}
