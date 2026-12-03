import { Container, Sprite, type Texture } from 'pixi.js';

/** Marcas de neumático en un buffer circular de sprites reutilizados. */
export class SkidMarks {
  readonly layer = new Container();
  private readonly sprites: Sprite[] = [];
  private next = 0;

  constructor(private readonly tex: Texture, private readonly max = 1400) {}

  clear(): void {
    for (const s of this.sprites) s.visible = false;
  }

  add(x0: number, y0: number, x1: number, y1: number, alpha: number, width = 5, tint = 0x111111): void {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.5 || len > 60) return;
    let s = this.sprites[this.next];
    if (!s) {
      s = new Sprite(this.tex);
      s.anchor.set(0, 0.5);
      this.sprites.push(s);
      this.layer.addChild(s);
    }
    this.next = (this.next + 1) % this.max;
    s.visible = true;
    s.position.set(x0, y0);
    s.rotation = Math.atan2(y1 - y0, x1 - x0);
    s.width = len + 1;
    s.height = width;
    s.tint = tint;
    s.alpha = alpha;
  }
}
