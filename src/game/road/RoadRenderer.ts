import { Container, Graphics, Sprite } from 'pixi.js';
import { COLORS, LANE_W, ROAD_HALF, ROAD_W } from '../config';
import { pick, rand, randInt, wrapAngle } from '../math';
import { BIOMES, biomeIndexAt } from '../biomes';
import type { Textures } from '../textures';
import { pathDistSq, type PathPiece, type Piece, type RingPiece, type RoadGenerator } from './RoadGenerator';

/**
 * Dibuja cada pieza una sola vez en Graphics estáticos (la GPU los cachea)
 * repartidos por capas para que los cruces y rotondas se vean limpios.
 */
export class RoadRenderer {
  readonly decor = new Container();
  readonly shoulders = new Container();
  readonly asphalt = new Container();
  readonly markings = new Container();
  readonly islands = new Container();

  private readonly views = new Map<number, Container[]>();
  /** Último tramo dibujado: si llega una rotonda detrás, se recortan sus marcas. */
  private lastPath: PathPiece | null = null;
  private readonly markViews = new Map<number, Graphics>();
  /** Decoración de las últimas piezas, por si una pieza nueva pasa por encima. */
  private readonly recentDecor: Container[] = [];
  /** Farolas por pieza: posiciones [x,y,...] del foco de luz (solo de noche). */
  readonly lamps = new Map<number, number[]>();
  /** De noche se dibujan farolas a lo largo de la carretera. */
  night = false;

  constructor(private readonly gen: RoadGenerator, private readonly tex: Textures) {}

  /** Se llama por cada pieza nueva; se dibuja al instante (nada aparece de golpe en pantalla). */
  add(piece: Piece): void {
    if (piece.kind === 'ring') {
      // El tramo anterior ya está dibujado: solo se repintan sus marcas recortadas.
      if (this.lastPath && this.lastPath.trimEnd > 0) this.drawMarkings(this.lastPath);
      this.drawRing(piece);
      this.lastPath = null;
    } else {
      this.drawPath(piece);
      this.lastPath = piece;
    }

    // La decoración se crea al instante (sin esperas visibles). Si la pieza nueva
    // pasa sobre árboles de piezas anteriores, esos árboles se retiran.
    for (const c of this.recentDecor) {
      for (let i = c.children.length - 1; i >= 0; i--) {
        const ch = c.children[i];
        const size = Math.max(ch.width, ch.height) / 2;
        if (pieceClearance(piece, ch.x, ch.y) < Math.max(45, size * 0.75)) ch.destroy();
      }
    }
    const decor = this.drawDecor(piece);
    this.recentDecor.push(decor);
    if (this.recentDecor.length > 3) this.recentDecor.shift();
    if (this.night && piece.kind === 'path') this.drawLamps(piece);
  }

  remove(piece: Piece): void {
    if (this.lastPath === piece) this.lastPath = null;
    this.markViews.delete(piece.id);
    this.lamps.delete(piece.id);
    for (const v of this.views.get(piece.id) ?? []) v.destroy({ children: true });
    this.views.delete(piece.id);
  }

  clear(): void {
    for (const layer of [this.decor, this.shoulders, this.asphalt, this.markings, this.islands]) {
      for (const c of layer.removeChildren()) c.destroy({ children: true });
    }
    this.views.clear();
    this.lamps.clear();
    this.markViews.clear();
    this.lastPath = null;
    this.recentDecor.length = 0;
  }

  private track(piece: Piece, layer: Container, view: Container): void {
    layer.addChild(view);
    let list = this.views.get(piece.id);
    if (!list) this.views.set(piece.id, (list = []));
    list.push(view);
  }

  // --------------------------------------------------------------- tramos

  private biome(p: Piece) {
    const i = biomeIndexAt(p.sStart);
    return { def: BIOMES[i], tex: this.tex.biomes[i] };
  }

  private drawPath(p: PathPiece): void {
    const pts = p.pts;
    const { def } = this.biome(p);

    const shoulder = new Graphics();
    strokePolyline(shoulder, pts, ROAD_W + 46, def.shoulder);
    strokePolyline(shoulder, pts, ROAD_W + 12, def.curb);
    this.track(p, this.shoulders, shoulder);

    const asphalt = new Graphics();
    strokePolyline(asphalt, pts, ROAD_W, COLORS.asphalt);
    this.track(p, this.asphalt, asphalt);

    this.drawMarkings(p);
    if (p.uturn) this.drawChevrons(p, p.uturn);
  }

  /** Líneas de borde y de carril (se pueden repintar si cambia el recorte). */
  private drawMarkings(p: PathPiece): void {
    const old = this.markViews.get(p.id);
    if (old) {
      const list = this.views.get(p.id);
      list?.splice(list.indexOf(old), 1);
      old.destroy();
    }
    const pts = p.pts;
    const marks = new Graphics();
    const total = polylineLength(pts);
    const from = p.trimStart;
    const to = total - p.trimEnd;
    for (const side of [-1, 1]) {
      const edge = offsetPolyline(pts, side * (ROAD_HALF - 7));
      dashPolyline(marks, edge, from, to, Infinity, 0);
      const lane = offsetPolyline(pts, side * (LANE_W / 2));
      dashPolyline(marks, lane, from, to, 34, 30);
    }
    marks.stroke({ width: 3.5, color: COLORS.line, alpha: 0.9 });
    this.track(p, this.markings, marks);
    this.markViews.set(p.id, marks);
  }

  /** Paneles de chevrones en el exterior de las curvas de un retorno. */
  private drawChevrons(p: PathPiece, side: 1 | -1): void {
    const pts = p.pts;
    const g = new Graphics();
    let acc = 0;
    let next = 0;
    for (let i = 4; i < pts.length; i += 2) {
      const ax = pts[i - 4], ay = pts[i - 3];
      const bx = pts[i - 2], by = pts[i - 1];
      const cx = pts[i], cy = pts[i + 1];
      const h1 = Math.atan2(by - ay, bx - ax);
      const h2 = Math.atan2(cy - by, cx - bx);
      const len = Math.hypot(cx - bx, cy - by) || 1;
      acc += len;
      // Solo en las curvas cerradas del retorno (mismo sentido de giro).
      const curv = wrapAngle(h2 - h1) / len;
      if (curv * side < 1 / 650 || acc < next) continue;
      next = acc + 75;
      const tx = (cx - bx) / len, ty = (cy - by) / len;
      // Exterior de la curva: lado contrario al giro (normal derecha = (-ty, tx)).
      const ox = -(-ty) * side, oy = -tx * side;
      const px = bx + ox * (ROAD_HALF + 34), py = by + oy * (ROAD_HALF + 34);
      const rot = (x: number, y: number) => [px + tx * x - ty * y, py + ty * x + tx * y];
      const quad = (q: number[][]) => q.flatMap(([x, y]) => rot(x, y));
      g.poly(quad([[-15, -8], [15, -8], [15, 8], [-15, 8]])).fill(0xd32f2f).stroke({ width: 1.5, color: 0x5a1010 });
      // Chevron blanco apuntando hacia donde gira la carretera.
      g.poly(quad([[-8, -5], [4, 0], [-8, 5], [-4, 0]])).fill(0xffffff);
      g.poly(quad([[1, -5], [13, 0], [1, 5], [5, 0]])).fill(0xffffff);
    }
    this.track(p, this.islands, g);
  }

  // ------------------------------------------------------------- rotondas

  private drawRing(r: RingPiece): void {
    const { cx, cy, R, W } = r;
    const inner = R - W / 2;
    const outer = R + W / 2;

    const { def, tex } = this.biome(r);
    const shoulder = new Graphics();
    shoulder.circle(cx, cy, R).stroke({ width: W + 46, color: def.shoulder });
    shoulder.circle(cx, cy, R).stroke({ width: W + 12, color: def.curb });
    // Bocas ensanchadas: el asfalto sigue las curvas de incorporación y salida.
    for (const m of r.merges) {
      strokePolyline(shoulder, m, ROAD_W + 46, def.shoulder);
      strokePolyline(shoulder, m, ROAD_W + 12, def.curb);
    }
    this.track(r, this.shoulders, shoulder);

    const asphalt = new Graphics();
    asphalt.circle(cx, cy, R).stroke({ width: W, color: COLORS.asphalt });
    for (const m of r.merges) strokePolyline(asphalt, m, ROAD_W, COLORS.asphalt);
    this.track(r, this.asphalt, asphalt);

    const marks = new Graphics();
    // Borde exterior con huecos en la entrada y la salida.
    const gap = Math.asin(Math.min(1, (ROAD_HALF + 4) / (outer - 7))) + 0.04;
    const edgeR = outer - 7;
    // Las bocas ensanchadas ocupan [aIn - φ, aIn + gap] y [aOut - gap, aOut + φ].
    const phi = r.aArcEnd - r.aOut;
    const cuts: [number, number][] = [
      [r.aIn - phi - 0.05, r.aIn + gap],
      [r.aOut - gap, r.aOut + phi + 0.05],
    ];
    const inCut = (a: number) =>
      cuts.some(([c0, c1]) => {
        const rel = (((a - c0) % TAU) + TAU) % TAU;
        return rel <= c1 - c0;
      });
    const steps = Math.ceil((edgeR * TAU) / 10);
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 4) dashPolyline(marks, run, 0, Infinity, Infinity, 0);
      run = [];
    };
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * TAU;
      if (inCut(ang)) flush();
      else run.push(cx + Math.cos(ang) * edgeR, cy + Math.sin(ang) * edgeR);
    }
    flush();
    dashPolyline(marks, arcPoints(cx, cy, inner + 7, 0, TAU), 0, Infinity, Infinity, 0);
    dashPolyline(marks, arcPoints(cx, cy, R - LANE_W / 2, 0, TAU), 0, Infinity, 30, 30);
    dashPolyline(marks, arcPoints(cx, cy, R + LANE_W / 2, 0, TAU), 0, Infinity, 30, 30);
    marks.stroke({ width: 3.5, color: COLORS.line, alpha: 0.9 });

    // Línea de ceda el paso en la boca de entrada.
    const tx = -Math.sin(r.aIn), ty = Math.cos(r.aIn);
    const bx = cx + Math.cos(r.aIn) * (outer + 4);
    const by = cy + Math.sin(r.aIn) * (outer + 4);
    const giveWay = new Graphics();
    for (let o = -ROAD_HALF + 10; o < ROAD_HALF - 10; o += 22) {
      giveWay.moveTo(bx + tx * o, by + ty * o).lineTo(bx + tx * (o + 12), by + ty * (o + 12));
    }
    giveWay.stroke({ width: 6, color: COLORS.line, alpha: 0.9 });
    marks.addChild(giveWay);
    this.track(r, this.markings, marks);

    // Isleta: bordillo rojo/blanco, césped y vegetación.
    const island = new Container();
    const ig = new Graphics();
    ig.circle(cx, cy, inner).fill(def.island);
    ig.circle(cx, cy, inner - 5).stroke({ width: 10, color: 0xf2f2f2 });
    const segs = Math.max(16, Math.round((inner * TAU) / 40));
    for (let i = 0; i < segs; i += 2) {
      const a0 = (i / segs) * TAU;
      const a1 = ((i + 1) / segs) * TAU;
      const pts = arcPoints(cx, cy, inner - 5, a0, a1);
      ig.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ig.lineTo(pts[k], pts[k + 1]);
    }
    ig.stroke({ width: 10, color: 0xd63031 });
    ig.circle(cx, cy, inner * 0.55).fill(def.islandInner);
    island.addChild(ig);
    const bushes = randInt(6, 12);
    for (let i = 0; i < bushes; i++) {
      const a = rand(0, TAU);
      const d = rand(inner * 0.6, inner - 30);
      island.addChild(this.decorSprite(pick(tex.small), cx + Math.cos(a) * d, cy + Math.sin(a) * d, rand(0.8, 1.4)));
    }
    island.addChild(this.decorSprite(pick(tex.big), cx, cy, rand(1.3, 1.8)));
    this.track(r, this.islands, island);
  }

  // ----------------------------------------------------------- decoración

  private drawDecor(p: Piece): Container {
    const c = new Container();
    if (p.kind === 'path') {
      const pts = p.pts;
      const { def, tex } = this.biome(p);
      const count = Math.floor((pts.length / 2 / 3) * def.density);
      const placed: number[] = []; // [x, y, radio] de lo ya colocado (zonas urbanas)
      for (let i = 0; i < count; i++) {
        const k = randInt(0, pts.length / 2 - 2) * 2;
        const dx = pts[k + 2] - pts[k];
        const dy = pts[k + 3] - pts[k + 1];
        const len = Math.hypot(dx, dy) || 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        const isBig = Math.random() < def.bigRatio;
        const t = isBig ? pick(tex.big) : pick(tex.small);

        if (def.urban) {
          // Edificios en fila, paralelos a la calle, sin solaparse entre sí.
          const depth = t.height;
          const radius = Math.hypot(t.width, t.height) / 2;
          // Primera fila junto a la acera y manzanas detrás.
          const row = Math.random() < 0.55 ? rand(0, 25) : rand(depth + 30, depth + 420);
          const off = ROAD_HALF + (isBig ? 45 + depth / 2 + row : rand(30, 60));
          const x = pts[k] + (-dy / len) * off * side;
          const y = pts[k + 1] + (dx / len) * off * side;
          const need = isBig ? radius * 0.75 : 25;
          if (this.gen.clearance(x, y) < need || pieceClearance(p, x, y) < need) continue;
          let free = true;
          for (let j = 0; j < placed.length && free; j += 3) {
            if (Math.hypot(placed[j] - x, placed[j + 1] - y) < placed[j + 2] + radius * 0.85) free = false;
          }
          if (!free) continue;
          placed.push(x, y, radius * 0.85);
          const s = this.decorSprite(t, x, y, 1);
          s.rotation = Math.atan2(dy, dx) + (Math.random() < 0.5 ? 0 : Math.PI);
          c.addChild(s);
          continue;
        }

        const off = ROAD_HALF + rand(60, 520);
        const x = pts[k] + (-dy / len) * off * side;
        const y = pts[k + 1] + (dx / len) * off * side;
        if (this.gen.clearance(x, y) < 45 || pieceClearance(p, x, y) < 45) continue;
        c.addChild(this.decorSprite(t, x, y, isBig ? rand(0.8, 1.5) : rand(0.8, 1.6)));
      }
    }
    this.track(p, this.decor, c);
    return c;
  }

  /** Farolas alternas a ambos lados; la luz cae sobre el borde de la calzada. */
  private drawLamps(p: PathPiece): void {
    const pts = p.pts;
    const g = new Graphics();
    const heads: number[] = [];
    let acc = 0;
    let next = 120;
    let side = 1;
    for (let i = 2; i < pts.length; i += 2) {
      const dx = pts[i] - pts[i - 2], dy = pts[i + 1] - pts[i - 1];
      const len = Math.hypot(dx, dy) || 1;
      acc += len;
      if (acc < next) continue;
      next += 300;
      side = -side;
      const nx = (-dy / len) * side, ny = (dx / len) * side;
      const px = pts[i] + nx * (ROAD_HALF + 30), py = pts[i + 1] + ny * (ROAD_HALF + 30);
      const hx = pts[i] + nx * (ROAD_HALF - 12), hy = pts[i + 1] + ny * (ROAD_HALF - 12);
      g.moveTo(px, py).lineTo(hx, hy).stroke({ width: 3, color: 0x2a2d33 });
      g.circle(px, py, 5).fill(0x2a2d33);
      g.roundRect(hx - 5, hy - 5, 10, 10, 3).fill(0xfff2c0);
      heads.push(hx, hy);
    }
    this.lamps.set(p.id, heads);
    this.track(p, this.islands, g);
  }

  private decorSprite(tex: Sprite['texture'], x: number, y: number, scale: number): Sprite {
    const s = new Sprite(tex);
    s.anchor.set(0.5);
    s.position.set(x, y);
    s.scale.set(scale);
    s.rotation = rand(0, TAU);
    return s;
  }
}

const TAU = Math.PI * 2;

/** Distancia de (x,y) al borde de la calzada de una pieza (negativa si está encima). */
function pieceClearance(p: Piece, x: number, y: number): number {
  const m = 400;
  if (x < p.minX - m || x > p.maxX + m || y < p.minY - m || y > p.maxY + m) return Infinity;
  if (p.kind === 'path') return Math.sqrt(pathDistSq(p.pts, x, y)) - ROAD_HALF;
  let d = Math.hypot(x - p.cx, y - p.cy) - (p.R + p.W / 2);
  for (const mg of p.merges) d = Math.min(d, Math.sqrt(pathDistSq(mg, x, y)) - ROAD_HALF);
  return d;
}

function strokePolyline(g: Graphics, pts: number[], width: number, color: number): void {
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.stroke({ width, color, join: 'round', cap: 'butt' });
}

function polylineLength(pts: number[]): number {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

/** Polilínea desplazada lateralmente usando normales promediadas en los vértices. */
function offsetPolyline(pts: number[], off: number): number[] {
  const n = pts.length / 2;
  const out = new Array<number>(pts.length);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1) * 2;
    const b = Math.min(n - 1, i + 1) * 2;
    const dx = pts[b] - pts[a];
    const dy = pts[b + 1] - pts[a + 1];
    const len = Math.hypot(dx, dy) || 1;
    out[i * 2] = pts[i * 2] - (dy / len) * off;
    out[i * 2 + 1] = pts[i * 2 + 1] + (dx / len) * off;
  }
  return out;
}

function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number): number[] {
  const n = Math.max(2, Math.ceil((r * (a1 - a0)) / 12));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return out;
}

/**
 * Añade al path del Graphics los trozos de la polilínea entre las distancias
 * [from, to], alternando `on` px visibles y `off` px ocultos (on = ∞ → continua).
 */
function dashPolyline(g: Graphics, pts: number[], from: number, to: number, on: number, off: number): void {
  let dist = 0;
  let drawing = false;
  const period = on + off;
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2], ay = pts[i - 1];
    const bx = pts[i], by = pts[i + 1];
    const seg = Math.hypot(bx - ax, by - ay);
    if (seg === 0) continue;
    let t = 0;
    while (t < seg) {
      const d = dist + t;
      let visible: boolean;
      let next: number;
      if (d < from) {
        visible = false;
        next = from;
      } else if (d >= to) {
        visible = false;
        next = Infinity;
      } else if (on === Infinity) {
        visible = true;
        next = to;
      } else {
        const phase = (d - from) % period;
        visible = phase < on;
        next = Math.min(to, d + (visible ? on - phase : period - phase));
      }
      const tEnd = Math.min(seg, next - dist);
      const x0 = ax + ((bx - ax) * t) / seg, y0 = ay + ((by - ay) * t) / seg;
      const x1 = ax + ((bx - ax) * tEnd) / seg, y1 = ay + ((by - ay) * tEnd) / seg;
      if (visible) {
        if (!drawing) g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        drawing = true;
      } else {
        drawing = false;
      }
      if (tEnd <= t) break;
      t = tEnd;
    }
    dist += seg;
  }
}
