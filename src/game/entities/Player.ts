import type { Texture } from 'pixi.js';
import { PLAYER } from '../config';
import { clamp, damp, lerp, wrapAngle, type OBB } from '../math';
import { VehicleView } from './VehicleView';

/**
 * Coche del jugador. Mientras está vivo gira hacia el punto del mundo bajo el
 * cursor con una velocidad angular limitada y un agarre que baja con la velocidad
 * (derrape). Tras un choque pasa a ser un cuerpo libre con fricción y giro.
 */
export class Player implements OBB {
  readonly hl = PLAYER.length / 2;
  readonly hw = PLAYER.width / 2;
  readonly mass = 1.2;
  readonly view: VehicleView;

  x = 0;
  y = 0;
  angle = -Math.PI / 2;
  vx = 0;
  vy = 0;
  speed = 0;
  angVel = 0;
  alive = true;
  /** Ángulo entre la velocidad y la orientación (para derrapes y humo). */
  slip = 0;
  /** Valor de dirección -1..1 (se usa para inclinar el coche). */
  steer = 0;

  constructor(tex: Texture, lightTex: Texture) {
    this.view = new VehicleView(tex, lightTex, PLAYER.length, PLAYER.width);
  }

  reset(x: number, y: number, angle: number, speed: number): void {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.speed = speed;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.angVel = 0;
    this.alive = true;
    this.slip = 0;
    this.steer = 0;
    this.render();
  }

  /** La velocidad sube sola hacia `baseSpeed`; mantener el clic frena. */
  drive(dt: number, targetX: number, targetY: number, baseSpeed: number, braking: boolean): void {
    const desired = baseSpeed * (braking ? PLAYER.brakeFactor : 1);
    this.speed = damp(this.speed, desired, braking ? 2.6 : 1.4, dt);

    const dx = targetX - this.x;
    const dy = targetY - this.y;
    if (dx * dx + dy * dy > 30 * 30) {
      const diff = wrapAngle(Math.atan2(dy, dx) - this.angle);
      const rate = clamp(diff * PLAYER.steerGain, -PLAYER.turnRate, PLAYER.turnRate);
      this.angle = wrapAngle(this.angle + rate * dt);
      this.steer = damp(this.steer, rate / PLAYER.turnRate, 12, dt);
    } else {
      this.steer = damp(this.steer, 0, 8, dt);
    }

    const k = clamp((this.speed - PLAYER.startSpeed) / (PLAYER.maxSpeed - PLAYER.startSpeed), 0, 1);
    const grip = lerp(PLAYER.gripLow, PLAYER.gripHigh, k);
    this.vx = damp(this.vx, Math.cos(this.angle) * this.speed, grip, dt);
    this.vy = damp(this.vy, Math.sin(this.angle) * this.speed, grip, dt);
    this.integrate(dt);
  }

  /** Movimiento sin control (tras chocar o salirse). */
  coast(dt: number, friction: number): void {
    const f = Math.exp(-friction * dt);
    this.vx *= f;
    this.vy *= f;
    this.angVel *= Math.exp(-1.6 * dt);
    this.angle = wrapAngle(this.angle + this.angVel * dt);
    this.speed = Math.hypot(this.vx, this.vy);
    this.integrate(dt);
  }

  private integrate(dt: number): void {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const v = Math.hypot(this.vx, this.vy);
    this.slip = v > 20 ? Math.abs(wrapAngle(Math.atan2(this.vy, this.vx) - this.angle)) : 0;
  }

  render(): void {
    this.view.place(this.x, this.y, this.angle);
    // Ligero balanceo de la carrocería en curva.
    this.view.body.skew.x = this.alive ? -this.steer * 0.06 : 0;
  }

  /** Luces de freno (reutiliza las luces traseras de la vista). */
  setBrakeLights(on: boolean): void {
    const rear = this.view.lights.slice(2);
    for (const l of rear) {
      l.tint = 0xff2a2a;
      l.visible = on;
      l.scale.set(0.5);
    }
  }
}
