import { ColorMatrixFilter, Container, Sprite, type Texture } from 'pixi.js';
import type { Textures } from '../textures';

export type DayPhase = 'mañana' | 'día' | 'tarde' | 'noche';

/**
 * Hora local del equipo (0..24). Para probar se puede forzar con `?hora=21` en la URL.
 */
export function currentHour(): number {
  const forced = new URLSearchParams(location.search).get('hora');
  if (forced !== null && !Number.isNaN(Number(forced))) return ((Number(forced) % 24) + 24) % 24;
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
}

export function phaseForHour(h: number): DayPhase {
  if (h >= 6 && h < 10) return 'mañana';
  if (h >= 10 && h < 17) return 'día';
  if (h >= 17 && h < 20) return 'tarde';
  return 'noche';
}

export interface LitVehicle {
  x: number;
  y: number;
  angle: number;
  hl: number;
  /** false = accidentado (sin faros). */
  lit: boolean;
}

/**
 * Ambiente según la hora: un filtro de color sobre la escena (tono cálido por la
 * mañana y la tarde, oscuro y azulado de noche) y, de noche, luces aditivas
 * (faros, pilotos y farolas) en una capa encima de la escena oscurecida.
 */
export class Lighting {
  /** Luz sobre el suelo (haces de faros y farolas): va debajo de los vehículos. */
  readonly layer = new Container();
  /** Pilotos traseros: encima de los vehículos, pequeños. */
  readonly topLayer = new Container();
  private readonly filter = new ColorMatrixFilter();
  /** Filtro de los vehículos: de noche se oscurecen mucho menos que el escenario. */
  private readonly actorFilter = new ColorMatrixFilter();
  phase: DayPhase = 'día';

  private readonly beams: Sprite[] = [];
  private readonly tails: Sprite[] = [];
  private readonly glows: Sprite[] = [];

  constructor(private readonly tex: Textures) {
    this.layer.blendMode = 'add';
    this.topLayer.blendMode = 'add';
  }

  get night(): boolean {
    return this.phase === 'noche';
  }

  /** Filtro de ambiente a aplicar a la escena (null de día: sin coste extra). */
  get sceneFilter(): ColorMatrixFilter | null {
    return this.phase === 'día' ? null : this.filter;
  }

  /** Filtro de ambiente para los vehículos y partículas. */
  get actorsFilter(): ColorMatrixFilter | null {
    return this.phase === 'día' ? null : this.phase === 'noche' ? this.actorFilter : this.filter;
  }

  setPhase(phase: DayPhase): void {
    this.phase = phase;
    const f = this.filter;
    if (phase === 'mañana') {
      f.tint(0xffe6cc, false);
      f.brightness(1.04, true);
    } else if (phase === 'tarde') {
      f.tint(0xffbf86, false);
      f.brightness(0.96, true);
      f.saturate(0.12, true);
    } else if (phase === 'noche') {
      f.tint(0x8494cc, false);
      f.brightness(0.62, true);
      f.saturate(-0.2, true);
      this.actorFilter.tint(0xd6dcff, false);
      this.actorFilter.brightness(0.92, true);
    } else {
      f.reset();
    }
    this.layer.visible = phase === 'noche';
    this.topLayer.visible = phase === 'noche';
  }

  private sprite(pool: Sprite[], i: number, tex: Texture, anchorX: number, top = false): Sprite {
    let s = pool[i];
    if (!s) {
      s = new Sprite(tex);
      s.anchor.set(anchorX, 0.5);
      pool.push(s);
      (top ? this.topLayer : this.layer).addChild(s);
    }
    s.visible = true;
    return s;
  }

  /**
   * @param lamps posiciones [x,y,...] de las farolas por pieza.
   * @param view rectángulo visible del mundo, para no dibujar luces fuera de pantalla.
   */
  update(
    vehicles: LitVehicle[],
    lamps: Iterable<number[]>,
    view: { x0: number; y0: number; x1: number; y1: number },
  ): void {
    if (!this.night) return;
    const inView = (x: number, y: number, m: number) =>
      x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;

    let b = 0;
    let t = 0;
    vehicles.forEach((v, idx) => {
      if (!inView(v.x, v.y, 320)) return;
      const c = Math.cos(v.angle), s = Math.sin(v.angle);
      const own = idx === 0; // el primero es el jugador: algo más de alcance para ver la carretera
      if (v.lit) {
        const beam = this.sprite(this.beams, b++, this.tex.beam, 0);
        beam.position.set(v.x + c * (v.hl - 2), v.y + s * (v.hl - 2));
        beam.rotation = v.angle;
        beam.tint = 0xfff1c4;
        beam.alpha = own ? 0.3 : 0.2;
        beam.scale.set(own ? 0.95 : 0.7, own ? 0.85 : 0.7);
      }
      const tail = this.sprite(this.tails, t++, this.tex.soft, 0.5, true);
      tail.position.set(v.x - c * (v.hl + 1), v.y - s * (v.hl + 1));
      tail.tint = 0xff2a1a;
      tail.alpha = 0.45;
      tail.scale.set(0.32);
    });
    for (let i = b; i < this.beams.length; i++) this.beams[i].visible = false;
    for (let i = t; i < this.tails.length; i++) this.tails[i].visible = false;

    let g = 0;
    for (const heads of lamps) {
      for (let i = 0; i < heads.length; i += 2) {
        if (!inView(heads[i], heads[i + 1], 140)) continue;
        const glow = this.sprite(this.glows, g++, this.tex.soft, 0.5);
        glow.position.set(heads[i], heads[i + 1]);
        glow.tint = 0xffc870;
        glow.alpha = 0.32;
        glow.scale.set(5.5);
      }
    }
    for (let i = g; i < this.glows.length; i++) this.glows[i].visible = false;
  }
}
