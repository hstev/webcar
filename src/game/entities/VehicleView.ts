import { Container, Sprite, type Texture } from 'pixi.js';

/** Sprite de vehículo con sombra y 4 intermitentes (delanteros/traseros, izq./der.). */
export class VehicleView {
  readonly root = new Container();
  readonly shadow: Sprite;
  readonly body: Sprite;
  /** [delantero-izq, delantero-der, trasero-izq, trasero-der] */
  readonly lights: Sprite[] = [];

  constructor(tex: Texture, lightTex: Texture | null, length: number, width: number) {
    this.shadow = new Sprite(tex);
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0x000000;
    this.shadow.alpha = 0.3;
    this.shadow.width = length;
    this.shadow.height = width;
    this.body = new Sprite(tex);
    this.body.anchor.set(0.5);
    this.body.width = length;
    this.body.height = width;
    this.root.addChild(this.shadow, this.body);

    if (lightTex) {
      const hl = length / 2 - 2;
      const hw = width / 2 - 1;
      for (const [x, y] of [[hl, -hw], [hl, hw], [-hl, -hw], [-hl, hw]]) {
        const l = new Sprite(lightTex);
        l.anchor.set(0.5);
        l.tint = 0xffa41b;
        l.blendMode = 'add';
        l.scale.set(0.38);
        l.position.set(x, y);
        l.visible = false;
        this.lights.push(l);
        this.root.addChild(l);
      }
    }
  }

  /** Posiciona el vehículo; la sombra se proyecta siempre hacia abajo a la derecha. */
  place(x: number, y: number, angle: number, lift = 0): void {
    this.root.position.set(x, y);
    this.root.rotation = angle;
    const ox = 4 + lift, oy = 6 + lift;
    const c = Math.cos(-angle), s = Math.sin(-angle);
    this.shadow.position.set(ox * c - oy * s, ox * s + oy * c);
  }

  /** side: -1 izquierda, 1 derecha, 2 emergencia, 0 apagado. */
  setBlinker(side: number, on: boolean): void {
    if (!this.lights.length) return;
    const left = on && (side === -1 || side === 2);
    const right = on && (side === 1 || side === 2);
    this.lights[0].visible = this.lights[2].visible = left;
    this.lights[1].visible = this.lights[3].visible = right;
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
