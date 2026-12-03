import { clamp, rand, type Contact, type OBB } from './math';

export interface Body extends OBB {
  vx: number;
  vy: number;
  angVel: number;
  mass: number;
}

/**
 * Resuelve un contacto entre dos cuerpos (normal de A hacia B): separa,
 * aplica un impulso con rebote `e` y añade giro según el punto de impacto.
 * Devuelve la magnitud del impulso (0 si ya se estaban alejando).
 */
export function resolveContact(a: Body, b: Body, c: Contact, e = 0.3): number {
  const invA = 1 / a.mass;
  const invB = 1 / b.mass;
  const corr = c.depth / (invA + invB);
  a.x -= c.nx * corr * invA;
  a.y -= c.ny * corr * invA;
  b.x += c.nx * corr * invB;
  b.y += c.ny * corr * invB;

  const vn = (b.vx - a.vx) * c.nx + (b.vy - a.vy) * c.ny;
  if (vn >= 0) return 0;
  const j = (-(1 + e) * vn) / (invA + invB);
  a.vx -= j * invA * c.nx;
  a.vy -= j * invA * c.ny;
  b.vx += j * invB * c.nx;
  b.vy += j * invB * c.ny;

  // Par de giro aproximado: punto de contacto ≈ punto medio entre centros.
  const px = (a.x + b.x) / 2;
  const py = (a.y + b.y) / 2;
  const ta = (px - a.x) * c.ny - (py - a.y) * c.nx;
  const tb = (px - b.x) * c.ny - (py - b.y) * c.nx;
  const k = 0.0007;
  const drama = clamp(j / 350, 0, 1.6);
  a.angVel = clamp(a.angVel - ta * j * invA * k + rand(-2, 2) * drama * invA, -9, 9);
  b.angVel = clamp(b.angVel + tb * j * invB * k + rand(-2, 2) * drama * invB, -9, 9);
  return j;
}
