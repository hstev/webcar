import { Container, Sprite, type Texture } from 'pixi.js';
import { rand } from '../math';
import type { Textures } from '../textures';

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  drag: number;
  grow: number;
  spin: number;
  alpha: number;
  sx: number;
  sy: number;
}

/** Sistema de partículas con pool fijo de sprites (sin reservar memoria en juego). */
export class Particles {
  readonly layer = new Container();
  readonly addLayer = new Container();
  private readonly pool: Particle[] = [];
  private readonly active: Particle[] = [];

  constructor(private readonly tex: Textures, private readonly max = 900) {
    this.addLayer.blendMode = 'add';
  }

  clear(): void {
    for (const p of this.active) this.release(p);
    this.active.length = 0;
  }

  private spawn(texture: Texture, additive: boolean): Particle | null {
    if (this.active.length >= this.max) return null;
    let p = this.pool.pop();
    if (!p) {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      p = { sprite, vx: 0, vy: 0, life: 0, maxLife: 1, drag: 0, grow: 0, spin: 0, alpha: 1, sx: 1, sy: 1 };
    }
    p.sprite.texture = texture;
    p.sprite.visible = true;
    (additive ? this.addLayer : this.layer).addChild(p.sprite);
    this.active.push(p);
    return p;
  }

  private release(p: Particle): void {
    p.sprite.removeFromParent();
    this.pool.push(p);
  }

  private emit(
    texture: Texture, additive: boolean, x: number, y: number, vx: number, vy: number,
    o: { life: number; drag: number; grow: number; scale: number; tint: number; alpha: number; spin?: number; w?: number; h?: number },
  ): void {
    const p = this.spawn(texture, additive);
    if (!p) return;
    p.sprite.position.set(x, y);
    p.sprite.tint = o.tint;
    p.sprite.rotation = rand(0, Math.PI * 2);
    p.sprite.scale.set(o.scale);
    if (o.w) {
      p.sprite.width = o.w;
      p.sprite.height = o.h ?? o.w;
    }
    p.sx = p.sprite.scale.x;
    p.sy = p.sprite.scale.y;
    p.vx = vx;
    p.vy = vy;
    p.life = p.maxLife = o.life;
    p.drag = o.drag;
    p.grow = o.grow;
    p.spin = o.spin ?? 0;
    p.alpha = o.alpha;
    p.sprite.alpha = o.alpha;
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.release(p);
        this.active[i] = this.active[this.active.length - 1];
        this.active.pop();
        continue;
      }
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      p.vy *= f;
      const s = p.sprite;
      s.x += p.vx * dt;
      s.y += p.vy * dt;
      s.rotation += p.spin * dt;
      const t = 1 - p.life / p.maxLife;
      const k = Math.max(0.05, 1 + p.grow * t);
      s.scale.set(p.sx * k, p.sy * k);
      s.alpha = p.alpha * (1 - t * t);
    }
  }

  // ------------------------------------------------------------- presets

  /** Chispas en un impacto; `nx,ny` es la normal del choque. */
  sparks(x: number, y: number, nx: number, ny: number, strength: number): void {
    const n = Math.min(70, 12 + strength / 12);
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const tx = -ny * side, ty = nx * side;
      const sp = rand(150, 700) * Math.min(1.6, 0.5 + strength / 500);
      const mix = rand(0.2, 1);
      this.emit(this.tex.pixel, true, x, y, (tx * mix + nx * rand(-0.6, 0.6)) * sp, (ty * mix + ny * rand(-0.6, 0.6)) * sp, {
        life: rand(0.25, 0.7), drag: 3.5, grow: -0.6, scale: 1, tint: Math.random() < 0.5 ? 0xffd25a : 0xff8a1f,
        alpha: 1, w: rand(5, 11), h: 2,
      });
    }
    this.emit(this.tex.soft, true, x, y, 0, 0, { life: 0.35, drag: 0, grow: 3, scale: 2.2, tint: 0xffe2a0, alpha: 0.9 });
  }

  debris(x: number, y: number, vx: number, vy: number, count: number, tint: number): void {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(60, 380);
      this.emit(this.tex.shard, false, x, y, vx * 0.4 + Math.cos(a) * sp, vy * 0.4 + Math.sin(a) * sp, {
        life: rand(1.2, 2.4), drag: 2.2, grow: 0, scale: rand(0.6, 1.4), tint, alpha: 1, spin: rand(-14, 14),
      });
    }
  }

  glass(x: number, y: number, vx: number, vy: number, count: number): void {
    this.debris(x, y, vx, vy, count, 0xbfe6ff);
  }

  smoke(x: number, y: number, vx: number, vy: number, dark = false): void {
    this.emit(this.tex.soft, false, x + rand(-6, 6), y + rand(-6, 6), vx * 0.25 + rand(-30, 30), vy * 0.25 + rand(-30, 30), {
      life: rand(1.2, 2.6), drag: 1.4, grow: rand(2.5, 4.5), scale: rand(0.9, 1.4),
      tint: dark ? 0x2b2b2b : 0xd8d8d8, alpha: dark ? 0.55 : 0.35,
    });
  }

  tireSmoke(x: number, y: number, vx: number, vy: number, amount: number): void {
    this.emit(this.tex.soft, false, x, y, vx * 0.15 + rand(-20, 20), vy * 0.15 + rand(-20, 20), {
      life: rand(0.5, 1.1), drag: 2, grow: 2.2, scale: 0.8, tint: 0xe6e6e6, alpha: 0.12 + 0.25 * amount,
    });
  }

  dust(x: number, y: number, vx: number, vy: number, tint = 0xa88b5c): void {
    this.emit(this.tex.soft, false, x + rand(-8, 8), y + rand(-8, 8), vx * 0.3 + rand(-50, 50), vy * 0.3 + rand(-50, 50), {
      life: rand(0.8, 1.8), drag: 1.8, grow: rand(2.5, 4), scale: rand(1, 1.6), tint, alpha: 0.5,
    });
  }

  grassBits(x: number, y: number, vx: number, vy: number, colors: readonly number[]): void {
    this.emit(this.tex.pixel, false, x, y, vx * 0.5 + rand(-120, 120), vy * 0.5 + rand(-120, 120), {
      life: rand(0.6, 1.2), drag: 3, grow: 0, scale: 1, tint: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1, w: rand(2, 4), h: rand(2, 4), spin: rand(-10, 10),
    });
  }
}
