/**
 * Eje continuo de la carretera (incluye el arco que recorre cada rotonda).
 * El tráfico lo usa para circular y el juego para medir el avance del jugador.
 * Cada vértice guarda una normal promediada, así la posición con desplazamiento
 * lateral (carril) es continua incluso en las esquinas.
 */
export interface RouteSample {
  x: number;
  y: number;
  /** Dirección de avance. */
  angle: number;
}

export interface RouteProjection {
  index: number;
  s: number;
  distSq: number;
}

export class Route {
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  readonly ss: number[] = [];
  private readonly nxs: number[] = [];
  private readonly nys: number[] = [];

  get count(): number {
    return this.xs.length;
  }

  get length(): number {
    const n = this.ss.length;
    return n ? this.ss[n - 1] : 0;
  }

  push(x: number, y: number): void {
    const n = this.xs.length;
    if (n === 0) {
      this.xs.push(x);
      this.ys.push(y);
      this.ss.push(0);
      this.nxs.push(0);
      this.nys.push(0);
      return;
    }
    const px = this.xs[n - 1];
    const py = this.ys[n - 1];
    const d = Math.hypot(x - px, y - py);
    if (d < 0.5) return;
    // Normal derecha del segmento nuevo (en pantalla, con y hacia abajo).
    const nx = -(y - py) / d;
    const ny = (x - px) / d;
    if (n === 1) {
      this.nxs[0] = nx;
      this.nys[0] = ny;
    } else {
      // El vértice previo promedia la normal del segmento anterior y la nueva.
      const ax = this.nxs[n - 1] + nx;
      const ay = this.nys[n - 1] + ny;
      const al = Math.hypot(ax, ay) || 1;
      this.nxs[n - 1] = ax / al;
      this.nys[n - 1] = ay / al;
    }
    this.xs.push(x);
    this.ys.push(y);
    this.ss.push(this.ss[n - 1] + d);
    this.nxs.push(nx);
    this.nys.push(ny);
  }

  /** Índice i tal que ss[i] <= s < ss[i+1]. */
  indexAt(s: number): number {
    const ss = this.ss;
    let lo = 0;
    let hi = ss.length - 2;
    if (hi < 0) return 0;
    if (s <= ss[0]) return 0;
    if (s >= ss[hi]) return hi;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ss[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  sample(s: number, offset: number, out: RouteSample): RouteSample {
    const i = this.indexAt(s);
    const j = Math.min(i + 1, this.xs.length - 1);
    const seg = this.ss[j] - this.ss[i] || 1;
    const t = Math.min(Math.max((s - this.ss[i]) / seg, 0), 1);
    const dx = this.xs[j] - this.xs[i];
    const dy = this.ys[j] - this.ys[i];
    const nx = this.nxs[i] + (this.nxs[j] - this.nxs[i]) * t;
    const ny = this.nys[i] + (this.nys[j] - this.nys[i]) * t;
    out.x = this.xs[i] + dx * t + nx * offset;
    out.y = this.ys[i] + dy * t + ny * offset;
    out.angle = Math.atan2(dy, dx);
    return out;
  }

  /** Proyección del punto sobre la ruta buscando cerca del índice `hint`. */
  project(x: number, y: number, hint: number, back = 40, ahead = 160): RouteProjection {
    const n = this.xs.length;
    const from = Math.max(0, hint - back);
    const to = Math.min(n - 1, hint + ahead);
    let best = from;
    let bestD = Infinity;
    for (let i = from; i <= to; i++) {
      const dx = this.xs[i] - x;
      const dy = this.ys[i] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // Refina sobre el segmento siguiente.
    let s = this.ss[best];
    if (best < n - 1) {
      const ax = this.xs[best], ay = this.ys[best];
      const bx = this.xs[best + 1], by = this.ys[best + 1];
      const len = this.ss[best + 1] - s;
      const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len || 1);
      if (t > 0) s += Math.min(t, 1) * len;
    }
    return { index: best, s, distSq: bestD };
  }
}
