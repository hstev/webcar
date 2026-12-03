import { ROAD_HALF, ROAD_W, SAMPLE_STEP } from '../config';
import { chance, clamp, distToSegmentSq, lerp, rand, wrapAngle } from '../math';
import { Route } from './Route';

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PathPiece extends Bounds {
  kind: 'path';
  id: number;
  /** Eje como [x0,y0,x1,y1,...]. */
  pts: number[];
  sStart: number;
  sEnd: number;
  /** Longitud sin marcas viales al inicio/fin (donde la pieza entra en una rotonda). */
  trimStart: number;
  trimEnd: number;
  /** Retorno: curva de 180° tras la cual se circula en sentido contrario (1 = gira a la derecha). */
  uturn?: 1 | -1;
}

export interface RingPiece extends Bounds {
  kind: 'ring';
  id: number;
  cx: number;
  cy: number;
  /** Radio del eje de la calzada circular. */
  R: number;
  W: number;
  /** Ángulos (desde el centro) del punto de entrada y de salida. */
  aIn: number;
  aOut: number;
  sStart: number;
  sEnd: number;
  /** Fin del arco circular en la ruta (donde empieza la curva de salida). */
  sArcEnd: number;
  aArcEnd: number;
  /** Curvas de incorporación y salida (asfalto ensanchado en las bocas). */
  merges: number[][];
}

export type Piece = PathPiece | RingPiece;

export type Surface = 'road' | 'off' | 'island';

export interface IslandContact {
  ring: RingPiece;
  nx: number;
  ny: number;
  depth: number;
  x: number;
  y: number;
}

const NORTH = -Math.PI / 2;
const DEG = Math.PI / 180;

/**
 * Genera la carretera de forma procedural, siempre avanzando "hacia el norte"
 * (desviación limitada) para que nunca se cruce consigo misma.
 */
export class RoadGenerator {
  route = new Route();
  readonly pieces: Piece[] = [];

  private x = 0;
  private y = 0;
  private heading = NORTH;
  private nextId = 1;
  private sinceRing = 0;
  private ringGap = 2600;
  private lastKind: Piece['kind'] | null = null;
  /** El último tramo termina con la recta de aproximación que necesita una rotonda. */
  private lastApproach = false;
  /** Sentido general de avance: hacia arriba de la pantalla o, tras un retorno, hacia abajo. */
  private forward = NORTH;
  private sinceTurn = 0;
  private turnGap = 9000;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.route = new Route();
    this.pieces.length = 0;
    this.x = 0;
    this.y = 0;
    this.heading = NORTH;
    this.sinceRing = 0;
    this.ringGap = 2600;
    this.lastKind = null;
    this.lastApproach = false;
    this.forward = NORTH;
    this.sinceTurn = 0;
    this.turnGap = rand(8000, 10000);
    this.route.push(this.x, this.y);
  }

  /**
   * Genera piezas hasta que la ruta cubra `sTarget`.
   * `speed` determina el tamaño de las rotondas (más velocidad → rotondas más grandes).
   */
  ensure(sTarget: number, difficulty: number, speed: number, onAdd: (p: Piece) => void): void {
    let guard = 0;
    while (this.route.length < sTarget && guard++ < 20) {
      // Retorno: solo tras un tramo normal (no en la aproximación a una rotonda).
      if (this.lastKind === 'path' && !this.lastApproach && this.sinceTurn >= this.turnGap) {
        const u = this.tryUTurn(speed);
        if (u) {
          this.sinceTurn = 0;
          this.turnGap = rand(lerp(9000, 5000, difficulty), lerp(14000, 8000, difficulty));
          this.sinceRing += u.sEnd - u.sStart;
          onAdd(u);
          continue;
        }
        this.sinceTurn = this.turnGap - 1500; // reintenta en el siguiente tramo
      }
      const wantRing = this.lastKind === 'path' && this.lastApproach && this.sinceRing >= this.ringGap;
      const ring = wantRing ? this.tryRing(speed) : null;
      if (ring) {
        this.commitRing(ring);
        this.sinceRing = 0;
        this.ringGap = rand(lerp(3600, 1900, difficulty), lerp(6200, 3200, difficulty));
        onAdd(ring);
        continue;
      }
      const path = this.makePath(difficulty);
      this.sinceRing += path.sEnd - path.sStart;
      this.sinceTurn += path.sEnd - path.sStart;
      onAdd(path);
    }
  }

  /**
   * Elimina piezas que quedaron muy atrás en la ruta, salvo que sigan cerca de
   * (x, y): tras un retorno el tramo de ida puede quedar al lado y aún en pantalla.
   */
  prune(sMin: number, onRemove: (p: Piece) => void, x = 0, y = 0, keepRadius = 0): void {
    while (this.pieces.length > 2 && this.pieces[0].sEnd < sMin) {
      const p = this.pieces[0];
      const dx = Math.max(p.minX - x, 0, x - p.maxX);
      const dy = Math.max(p.minY - y, 0, y - p.maxY);
      if (keepRadius > 0 && Math.hypot(dx, dy) < keepRadius) break;
      onRemove(this.pieces.shift()!);
    }
  }

  pieceAtS(s: number): Piece | null {
    for (const p of this.pieces) if (s >= p.sStart && s <= p.sEnd) return p;
    return null;
  }

  surfaceAt(x: number, y: number): Surface {
    let onRoad = false;
    for (const p of this.pieces) {
      if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) continue;
      if (p.kind === 'ring') {
        const d = Math.hypot(x - p.cx, y - p.cy);
        if (d < p.R - p.W / 2) return 'island';
        if (d <= p.R + p.W / 2) onRoad = true;
        else if (!onRoad && p.merges.some((m) => pathDistSq(m, x, y) <= ROAD_HALF * ROAD_HALF)) onRoad = true;
      } else if (!onRoad && pathDistSq(p.pts, x, y) <= ROAD_HALF * ROAD_HALF) {
        onRoad = true;
      }
    }
    return onRoad ? 'road' : 'off';
  }

  /** Distancia aproximada del punto al borde de la calzada más cercana (negativa si está encima). */
  clearance(x: number, y: number): number {
    let best = Infinity;
    for (const p of this.pieces) {
      if (x < p.minX - 400 || x > p.maxX + 400 || y < p.minY - 400 || y > p.maxY + 400) continue;
      if (p.kind === 'ring') {
        best = Math.min(best, Math.hypot(x - p.cx, y - p.cy) - (p.R + p.W / 2));
        for (const m of p.merges) best = Math.min(best, Math.sqrt(pathDistSq(m, x, y)) - ROAD_HALF);
      } else {
        best = Math.min(best, Math.sqrt(pathDistSq(p.pts, x, y)) - ROAD_HALF);
      }
    }
    return best;
  }

  /** Contacto de cualquiera de los puntos dados con la isleta central de una rotonda. */
  islandContact(points: number[]): IslandContact | null {
    for (const p of this.pieces) {
      if (p.kind !== 'ring') continue;
      const r = p.R - p.W / 2;
      for (let i = 0; i < points.length; i += 2) {
        const dx = points[i] - p.cx;
        const dy = points[i + 1] - p.cy;
        const d = Math.hypot(dx, dy);
        if (d < r && d > 0) {
          return { ring: p, nx: dx / d, ny: dy / d, depth: r - d, x: points[i], y: points[i + 1] };
        }
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ tramos

  private makePath(difficulty: number): PathPiece {
    const approachRing = this.sinceRing >= this.ringGap - 1800;
    const afterRing = this.lastKind === 'ring';
    const first = this.lastKind === null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const pts = this.buildPath(difficulty, { first, afterRing, approachRing, calm: attempt >= 6 });
      if (!this.overlapsOld(pts.pts)) return this.commitPath(pts.pts, pts.heading, afterRing, approachRing);
    }
    // Último recurso: rectas en el sentido de avance o desviadas, la primera que quede libre.
    let fallback: ReturnType<typeof turtle> | null = null;
    for (const offDeg of [0, 30, -30, 60, -60, 80, -80]) {
      const t = turtle(this.x, this.y, this.heading);
      if (afterRing) t.straight(360);
      const dev = wrapAngle(t.h - (this.forward + offDeg * DEG));
      if (Math.abs(dev) > 0.01) t.arc(450, -dev);
      t.straight(approachRing ? 1100 : 900);
      if (approachRing && offDeg !== 0) {
        // La rotonda necesita llegar casi en el sentido de avance.
        t.arc(450, -wrapAngle(t.h - this.forward));
        t.straight(380);
      }
      fallback ??= t;
      if (!this.overlapsOld(t.pts)) {
        fallback = t;
        break;
      }
    }
    return this.commitPath(fallback!.pts, fallback!.h, afterRing, approachRing);
  }

  private buildPath(
    difficulty: number,
    o: { first: boolean; afterRing: boolean; approachRing: boolean; calm: boolean },
  ): { pts: number[]; heading: number } {
    let x = this.x;
    let y = this.y;
    let h = this.heading;
    const pts = [x, y];

    const straight = (len: number) => {
      const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
      const step = len / n;
      for (let i = 0; i < n; i++) {
        x += Math.cos(h) * step;
        y += Math.sin(h) * step;
        pts.push(x, y);
      }
    };
    const arc = (radius: number, delta: number) => {
      const len = radius * Math.abs(delta);
      const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
      const dh = delta / n;
      const step = len / n;
      for (let i = 0; i < n; i++) {
        h += dh / 2;
        x += Math.cos(h) * step;
        y += Math.sin(h) * step;
        h += dh / 2;
        pts.push(x, y);
      }
    };

    if (o.first) straight(1100);
    if (o.afterRing) straight(360);

    const budget = o.first ? 900 : rand(1000, 1900);
    const maxDev = (o.calm ? 35 : lerp(50, 82, difficulty)) * DEG;
    const minR = lerp(700, 380, difficulty);
    const maxR = lerp(1200, 660, difficulty);
    let acc = 0;
    while (acc < budget) {
      if (chance(0.3)) {
        const len = rand(140, 480) * lerp(1, 0.55, difficulty);
        straight(len);
        acc += len;
        continue;
      }
      const dev = wrapAngle(h - this.forward);
      let target = rand(-maxDev, maxDev);
      // Favorece curvas en S alternando el lado.
      if (Math.abs(target - dev) < 18 * DEG) target = -Math.sign(dev || 1) * rand(20, maxDev / DEG) * DEG;
      const delta = clamp(target, -maxDev, maxDev) - dev;
      const radius = rand(minR, maxR);
      arc(radius, delta);
      acc += radius * Math.abs(delta);
    }

    if (o.approachRing) {
      // Entrada recta y casi al norte para que la rotonda quede bien orientada.
      const dev = wrapAngle(h - this.forward);
      const target = clamp(dev, -30 * DEG, 30 * DEG);
      if (Math.abs(target - dev) > 0.01) arc(Math.max(minR, 420), target - dev);
      straight(380);
    }
    return { pts, heading: h };
  }

  private commitPath(pts: number[], heading: number, afterRing: boolean, approachRing: boolean): PathPiece {
    const sStart = this.route.length;
    // Junto a una rotonda la ruta del tráfico no llega al anillo en ángulo recto:
    // se omiten los puntos del tramo recto que sustituyen las curvas de incorporación.
    const total = polyLength(pts);
    let acc = 0;
    for (let i = 2; i < pts.length; i += 2) {
      acc += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (afterRing && acc < MERGE) continue;
      if (approachRing && total - acc < MERGE) continue;
      this.route.push(pts[i], pts[i + 1]);
    }
    const piece: PathPiece = {
      kind: 'path',
      id: this.nextId++,
      pts,
      sStart,
      sEnd: this.route.length,
      trimStart: afterRing ? MERGE - 10 : 0,
      trimEnd: 0,
      ...boundsOf(pts, ROAD_HALF + 30),
    };
    // trimEnd se ajusta en commitRing si la siguiente pieza resulta ser una rotonda.
    this.x = pts[pts.length - 2];
    this.y = pts[pts.length - 1];
    this.heading = heading;
    this.pieces.push(piece);
    this.lastKind = 'path';
    this.lastApproach = approachRing;
    return piece;
  }

  /** ¿El tramo nuevo pasa demasiado cerca de piezas anteriores (excepto la contigua)? */
  private overlapsOld(pts: number[]): boolean {
    const margin = ROAD_W + 40;
    const n = this.pieces.length - 1;
    for (let k = 0; k < n; k++) {
      const p = this.pieces[k];
      for (let i = 0; i < pts.length; i += 6) {
        const x = pts[i], y = pts[i + 1];
        if (x < p.minX - margin || x > p.maxX + margin || y < p.minY - margin || y > p.maxY + margin) continue;
        if (p.kind === 'ring') {
          if (Math.hypot(x - p.cx, y - p.cy) < p.R + p.W / 2 + margin) return true;
        } else if (pathDistSq(p.pts, x, y) < margin * margin) {
          return true;
        }
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- retornos

  /**
   * Curva de 180°: endereza, gira 90°, recorre un tramo lateral largo (para alejarse
   * de la carretera ya recorrida), vuelve a girar 90° y sigue en sentido contrario.
   */
  private tryUTurn(speed: number): PathPiece | null {
    const r = clamp(260 + speed * 0.2, 320, 560);
    const sides: (1 | -1)[] = Math.random() < 0.5 ? [1, -1] : [-1, 1];
    for (const side of sides) {
      const t = turtle(this.x, this.y, this.heading);
      const dev = wrapAngle(t.h - this.forward);
      if (Math.abs(dev) > 0.01) t.arc(500, -dev);
      t.straight(320);
      t.arc(r, (side * Math.PI) / 2);
      t.straight(Math.max(600, 2000 - 2 * r) + rand(0, 300));
      t.arc(r, (side * Math.PI) / 2);
      t.straight(380);
      if (this.overlapsOld(t.pts)) continue;
      const piece = this.commitPath(t.pts, t.h, false, false);
      piece.uturn = side;
      this.forward = wrapAngle(this.forward + Math.PI);
      return piece;
    }
    return null;
  }

  // ---------------------------------------------------------------- rotondas

  private tryRing(speed: number): RingPiece | null {
    const W = ROAD_W;
    const R = clamp(230 + speed * 0.24, 270, 580);
    const cx = this.x + Math.cos(this.heading) * R;
    const cy = this.y + Math.sin(this.heading) * R;
    const aIn = this.heading + Math.PI;
    // Salida hacia el norte con desviación aleatoria (a veces recto, a veces a un lado).
    const aOut = this.forward + rand(-55, 55) * DEG;

    const outer = R + W / 2;
    const margin = ROAD_W + 40;
    for (let k = 0; k < this.pieces.length - 1; k++) {
      const p = this.pieces[k];
      if (p.kind === 'ring') {
        if (Math.hypot(cx - p.cx, cy - p.cy) < outer + p.R + p.W / 2 + margin) return null;
      } else if (pathDistSq(p.pts, cx, cy) < (outer + margin) ** 2) {
        return null;
      }
    }

    return {
      kind: 'ring',
      id: this.nextId++,
      cx,
      cy,
      R,
      W,
      aIn,
      aOut,
      sStart: 0,
      sEnd: 0,
      sArcEnd: 0,
      aArcEnd: 0,
      merges: [],
      minX: cx - R - MERGE - ROAD_W,
      maxX: cx + R + MERGE + ROAD_W,
      minY: cy - R - MERGE - ROAD_W,
      maxY: cy + R + MERGE + ROAD_W,
    };
  }

  /** Añade a la ruta una curva cúbica desde (ax,ay) con dirección (atx,aty) hasta (bx,by) con dirección (btx,bty). */
  private bezier(ax: number, ay: number, atx: number, aty: number, bx: number, by: number, btx: number, bty: number): number[] {
    const k = Math.hypot(bx - ax, by - ay) * 0.56;
    const pts: number[] = [];
    const c1x = ax + atx * k, c1y = ay + aty * k;
    const c2x = bx - btx * k, c2y = by - bty * k;
    const n = Math.max(4, Math.ceil((k * 2.4) / SAMPLE_STEP));
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const x = u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx;
      const y = u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by;
      this.route.push(x, y);
      pts.push(x, y);
    }
    return pts;
  }

  private commitRing(ring: RingPiece): void {
    const prev = this.pieces[this.pieces.length - 1];
    if (prev?.kind === 'path') prev.trimEnd = MERGE - 10;

    ring.sStart = this.route.length;
    const { cx, cy, R } = ring;
    // Circulación antihoraria vista desde arriba (tráfico por la derecha):
    // con y hacia abajo eso equivale a ángulos decrecientes.
    let sweep = (ring.aIn - ring.aOut) % (Math.PI * 2);
    if (sweep <= 0.2) sweep += Math.PI * 2;
    // Ángulo que ocupa cada curva de incorporación sobre el anillo. Curvas amplias:
    // su radio debe superar el desplazamiento del carril interior o el carril "da la vuelta".
    const phi = Math.min(clamp(320 / R, 0.45, 0.9), (sweep - 0.3) / 2);
    const aStart = ring.aIn - phi;
    const aEnd = ring.aOut + phi;
    const tangent = (a: number): [number, number] => [Math.sin(a), -Math.cos(a)];
    const onRing = (a: number): [number, number] => [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
    // Las rectas de entrada/salida empiezan en el eje del anillo; las curvas empalman a MERGE px de él.
    const out = MERGE;

    // Incorporación: desde la recta de entrada hasta el carril circular, tangente a ambos.
    const ax = cx + Math.cos(ring.aIn) * (R + out);
    const ay = cy + Math.sin(ring.aIn) * (R + out);
    ring.merges.push(this.bezier(ax, ay, -Math.cos(ring.aIn), -Math.sin(ring.aIn), ...onRing(aStart), ...tangent(aStart)));

    const arcSweep = sweep - 2 * phi;
    const n = Math.ceil((R * arcSweep) / SAMPLE_STEP);
    for (let i = 1; i <= n; i++) this.route.push(...onRing(aStart - (arcSweep * i) / n));
    ring.sArcEnd = this.route.length;
    ring.aArcEnd = aEnd;

    // Salida: del anillo a la recta de salida.
    const [ex, ey] = onRing(aEnd);
    const [etx, ety] = tangent(aEnd);
    const fx = cx + Math.cos(ring.aOut) * (R + out);
    const fy = cy + Math.sin(ring.aOut) * (R + out);
    ring.merges.push(this.bezier(ex, ey, etx, ety, fx, fy, Math.cos(ring.aOut), Math.sin(ring.aOut)));
    ring.sEnd = this.route.length;

    this.x = ring.cx + Math.cos(ring.aOut) * ring.R;
    this.y = ring.cy + Math.sin(ring.aOut) * ring.R;
    this.heading = ring.aOut;
    this.pieces.push(ring);
    this.lastKind = 'ring';
  }
}

/** "Tortuga" que traza ejes de carretera con rectas y arcos muestreados. */
function turtle(x: number, y: number, h: number) {
  const pts = [x, y];
  const t = {
    pts,
    h,
    straight(len: number) {
      const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
      const step = len / n;
      for (let i = 0; i < n; i++) {
        x += Math.cos(t.h) * step;
        y += Math.sin(t.h) * step;
        pts.push(x, y);
      }
    },
    arc(radius: number, delta: number) {
      const len = radius * Math.abs(delta);
      const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
      const dh = delta / n;
      const step = len / n;
      for (let i = 0; i < n; i++) {
        t.h += dh / 2;
        x += Math.cos(t.h) * step;
        y += Math.sin(t.h) * step;
        t.h += dh / 2;
        pts.push(x, y);
      }
    },
  };
  return t;
}

/** Distancia del borde de la rotonda a la que terminan las curvas de incorporación. */
const MERGE = 300;

function polyLength(pts: number[]): number {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

function boundsOf(pts: number[], pad: number): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

export function pathDistSq(pts: number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 2; i += 2) {
    const d = distToSegmentSq(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
    if (d < best) best = d;
  }
  return best;
}
