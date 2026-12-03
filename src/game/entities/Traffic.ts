import { Container, type Texture } from 'pixi.js';
import { LANE_OFFSETS, LANE_W, TRAFFIC } from '../config';
import { chance, clamp, damp, dampAngle, lerp, obbContact, pick, rand, randInt, wrapAngle, type Contact } from '../math';
import { resolveContact, type Body } from '../physics';
import type { RouteSample } from '../road/Route';
import type { Piece, RingPiece, RoadGenerator } from '../road/RoadGenerator';
import type { Textures, VehicleType } from '../textures';
import { VehicleView } from './VehicleView';

export type NpcMode = 'route' | 'ring' | 'wreck';

export class Npc implements Body {
  readonly hl: number;
  readonly hw: number;
  readonly mass: number;
  readonly view: VehicleView;

  mode: NpcMode = 'route';
  x = 0;
  y = 0;
  angle = 0;
  vx = 0;
  vy = 0;
  angVel = 0;

  // ruta
  s = 0;
  offset = 0;
  targetOffset = 0;
  baseSpeed = 0;
  speed = 0;
  stopped = false;
  /** -1/1 intermitente, 2 emergencia, 0 nada. */
  blink = 0;
  private blinkClock = rand(0, 1);
  laneChangeCooldown = rand(1, 3);

  // rotonda
  ring: RingPiece | null = null;
  ringA = 0;
  ringR = 0;
  /** Ángulo que le queda hasta la salida de la rotonda. */
  ringLeft = 0;
  /** El jugador ya lo adelantó (para el sonido de paso). */
  passed = false;

  constructor(readonly type: VehicleType, tex: Texture, lightTex: Texture) {
    this.hl = type.length / 2;
    this.hw = type.width / 2;
    this.mass = type.mass;
    this.view = new VehicleView(tex, lightTex, type.length, type.width);
  }

  render(dt: number): void {
    this.view.place(this.x, this.y, this.angle);
    this.blinkClock += dt;
    this.view.setBlinker(this.blink, this.blinkClock % 0.7 < 0.38);
  }
}

export interface ImpactEvent {
  x: number;
  y: number;
  nx: number;
  ny: number;
  strength: number;
}

interface Obstacle {
  x: number;
  y: number;
  hl: number;
  hw: number;
  vx: number;
  vy: number;
}

const tmp: RouteSample = { x: 0, y: 0, angle: 0 };
const TAU = Math.PI * 2;
const RING_SPEED = 190;

export class Traffic {
  readonly layer = new Container();
  readonly npcs: Npc[] = [];
  onImpact: (e: ImpactEvent) => void = () => {};

  private readonly populatedRings = new Set<number>();
  private budget = 0;
  private nextGap = 600;
  private lastPlayerS = 0;

  constructor(private readonly gen: RoadGenerator, private readonly tex: Textures) {}

  reset(): void {
    for (const n of this.npcs) n.view.destroy();
    this.npcs.length = 0;
    this.populatedRings.clear();
    this.budget = 0;
    this.nextGap = 600;
    this.lastPlayerS = 0;
  }

  /** Coloca el tráfico inicial delante de la salida. */
  populate(difficulty: number): void {
    for (let s = 1400; s < TRAFFIC.spawnAhead; s += rand(350, 600)) this.spawnRoute(s, difficulty);
  }

  // ---------------------------------------------------------------- spawn

  private pickType(): { type: VehicleType; tex: Texture } {
    const r = Math.random();
    const type = this.tex.vehicles[r < 0.68 ? 0 : r < 0.9 ? 1 : 2];
    return { type, tex: pick(type.textures) };
  }

  private add(npc: Npc): Npc {
    this.npcs.push(npc);
    this.layer.addChild(npc.view.root);
    return npc;
  }

  spawnRoute(s: number, difficulty: number): boolean {
    const route = this.gen.route;
    if (s > route.length - 200) return false;
    const piece = this.gen.pieceAtS(s);
    if (!piece || piece.kind !== 'path') return false;

    let near = 0;
    const busy = new Set<number>();
    for (const n of this.npcs) {
      if (n.mode !== 'route') continue;
      const ds = Math.abs(n.s - s);
      if (ds < 140) near++;
      if (ds < 200) busy.add(Math.round(n.targetOffset / LANE_W));
    }
    // Nunca bloquea los tres carriles a la vez.
    if (near >= 2) return false;
    const lanes = LANE_OFFSETS.filter((o) => !busy.has(Math.round(o / LANE_W)));
    if (!lanes.length) return false;

    const { type, tex } = this.pickType();
    const npc = this.add(new Npc(type, tex, this.tex.soft));
    npc.s = s;
    npc.offset = npc.targetOffset = pick(lanes);
    const truckFactor = type.name === 'truck' ? 0.78 : 1;
    npc.baseSpeed = rand(TRAFFIC.minSpeed, TRAFFIC.maxSpeed) * lerp(1, 1.35, difficulty) * truckFactor;
    npc.stopped = type.name !== 'truck' && chance(0.04 + 0.1 * difficulty);
    if (npc.stopped) {
      npc.baseSpeed = 0;
      npc.blink = 2;
    }
    npc.speed = npc.baseSpeed;
    route.sample(s, npc.offset, tmp);
    npc.x = tmp.x;
    npc.y = tmp.y;
    npc.angle = tmp.angle;
    return true;
  }

  /** Tráfico que circula por una rotonda recién generada. */
  spawnRing(ring: RingPiece, difficulty: number): void {
    const count = randInt(1, 1 + Math.round(3 * difficulty));
    const used: number[] = [];
    for (let i = 0; i < count; i++) {
      const offset = pick(LANE_OFFSETS);
      const r = ring.R + offset;
      let a = 0;
      let ok = false;
      for (let tries = 0; tries < 8 && !ok; tries++) {
        a = rand(0, Math.PI * 2);
        ok = used.every((u) => Math.abs(wrapAngle(u - a)) * r > 130);
      }
      if (!ok) continue;
      used.push(a);
      const type = this.tex.vehicles[chance(0.8) ? 0 : 1];
      const npc = this.add(new Npc(type, pick(type.textures), this.tex.soft));
      npc.mode = 'ring';
      npc.ring = ring;
      npc.ringA = a;
      npc.ringR = r;
      npc.offset = npc.targetOffset = offset;
      npc.ringLeft = (((a - ring.aArcEnd) % TAU) + TAU) % TAU;
      npc.baseSpeed = npc.speed = rand(130, 200) * lerp(1, 1.2, difficulty);
      npc.x = ring.cx + Math.cos(a) * r;
      npc.y = ring.cy + Math.sin(a) * r;
      npc.angle = a - Math.PI / 2;
    }
  }

  onPieceRemoved(piece: Piece): void {
    if (piece.kind !== 'ring') return;
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i];
      if (n.ring === piece) this.removeAt(i);
    }
  }

  private removeAt(i: number): void {
    this.npcs[i].view.destroy();
    this.npcs[i] = this.npcs[this.npcs.length - 1];
    this.npcs.pop();
  }

  // --------------------------------------------------------------- update

  /**
   * @param playerS avance del jugador sobre la ruta.
   * @param player obstáculo para que el tráfico no le embista por detrás.
   * @param spawn si es false (cámara lenta / fin de partida) no aparece tráfico nuevo.
   */
  update(dt: number, playerS: number, difficulty: number, player: Obstacle, spawn: boolean): void {
    if (spawn) {
      this.budget += Math.max(0, playerS - this.lastPlayerS);
      if (this.budget >= this.nextGap) {
        this.budget = 0;
        this.nextGap = lerp(TRAFFIC.gapEasy, TRAFFIC.gapHard, difficulty) * rand(0.6, 1.4);
        this.spawnRoute(playerS + TRAFFIC.spawnAhead + rand(0, 300), difficulty);
      }
    }
    this.lastPlayerS = Math.max(this.lastPlayerS, playerS);

    // El tráfico de cada rotonda aparece cuando el jugador se acerca a ella.
    for (const p of this.gen.pieces) {
      if (p.kind !== 'ring' || this.populatedRings.has(p.id)) continue;
      if (Math.hypot(player.x - p.cx, player.y - p.cy) < p.R + 1500) {
        this.populatedRings.add(p.id);
        this.spawnRing(p, difficulty);
      }
    }

    const route = this.gen.route;
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i];
      if (n.mode === 'wreck') {
        const f = Math.exp(-1.4 * dt);
        n.vx *= f;
        n.vy *= f;
        n.angVel *= Math.exp(-1.8 * dt);
        n.angle += n.angVel * dt;
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        n.speed = Math.hypot(n.vx, n.vy);
        if (Math.hypot(n.x - player.x, n.y - player.y) > 2600) this.removeAt(i);
        continue;
      }

      // Frena ante lo que tenga delante (otros vehículos o el jugador).
      let desired = n.baseSpeed;
      // En la rotonda y al acercarse a ella se circula más despacio.
      if (n.mode === 'ring' || this.gen.pieceAtS(n.s + 160)?.kind === 'ring') {
        desired = Math.min(desired, RING_SPEED * lerp(1, 1.2, difficulty));
      }
      const gap = this.gapAhead(n, player);
      if (gap) {
        const follow = Math.max(0, gap.speed);
        desired = Math.min(desired, gap.dist < 25 ? follow * 0.5 : gap.dist < 60 ? follow : lerp(follow, desired, 0.5));
      }
      n.speed = damp(n.speed, desired, desired < n.speed ? 6 : 1.5, dt);

      const px = n.x, py = n.y;
      if (n.mode === 'ring' && n.ring) {
        const da = (n.speed / n.ringR) * dt;
        n.ringA -= da;
        n.ringLeft -= da;
        if (n.ringLeft <= 0) {
          if (chance(0.75)) {
            // Toma la salida: pasa a seguir la ruta justo donde empieza la curva de salida.
            n.mode = 'route';
            n.s = n.ring.sArcEnd;
            n.ring = null;
            n.blink = 0;
          } else {
            n.ringLeft += TAU;
          }
        }
        if (n.ring) {
          // Intermitente derecho poco antes de salir.
          n.blink = n.ringLeft < 0.6 ? 1 : 0;
          n.x = n.ring.cx + Math.cos(n.ringA) * n.ringR;
          n.y = n.ring.cy + Math.sin(n.ringA) * n.ringR;
          n.angle = n.ringA - Math.PI / 2;
        }
      }
      if (n.mode === 'route') {
        this.maybeChangeLane(n, gap !== null, difficulty, dt);
        const lateral = clamp(n.targetOffset - n.offset, -75 * dt, 75 * dt);
        n.offset += lateral;
        if (Math.abs(n.targetOffset - n.offset) < 0.5 && n.blink !== 2) n.blink = 0;
        n.s = Math.min(n.s + n.speed * dt, route.length - 1);
        route.sample(n.s, n.offset, tmp);
        n.x = tmp.x;
        n.y = tmp.y;
        // Orientación según el movimiento real (curvas, cambios de carril, incorporaciones).
        // Nunca puede apuntar en contra de la ruta (±60° como máximo).
        const mx = n.x - px, my = n.y - py;
        let heading = n.speed > 15 && mx * mx + my * my > 0.25 ? Math.atan2(my, mx) : n.angle;
        const off = wrapAngle(heading - tmp.angle);
        if (Math.abs(off) > 1.05) heading = tmp.angle + Math.sign(off) * 1.05;
        n.angle = dampAngle(n.angle, heading, 14, dt);
        if (n.s < playerS - TRAFFIC.despawnBehind || n.s > playerS + 4000) {
          this.removeAt(i);
          continue;
        }
      }
      n.vx = Math.cos(n.angle) * n.speed;
      n.vy = Math.sin(n.angle) * n.speed;
    }

    this.resolveWrecks();
  }

  render(dt: number): void {
    for (const n of this.npcs) n.render(dt);
  }

  private maybeChangeLane(n: Npc, blocked: boolean, difficulty: number, dt: number): void {
    n.laneChangeCooldown -= dt;
    if (n.stopped || n.laneChangeCooldown > 0 || n.offset !== n.targetOffset) return;
    // Bloqueado → intenta adelantar; con dificultad alta a veces cambia sin motivo.
    const want = blocked ? chance(1.5 * dt) : chance(0.12 * difficulty * dt);
    if (!want) return;
    const piece = this.gen.pieceAtS(n.s + 400);
    if (!piece || piece.kind !== 'path' || this.gen.pieceAtS(n.s)?.kind !== 'path') return;
    const options = LANE_OFFSETS.filter((o) => Math.abs(o - n.offset) === LANE_W);
    const target = pick(options);
    for (const o of this.npcs) {
      if (o === n || o.mode !== 'route') continue;
      if (Math.abs(o.targetOffset - target) < LANE_W / 2 && Math.abs(o.s - n.s) < 150) return;
    }
    n.targetOffset = target;
    n.blink = target > n.offset ? 1 : -1;
    n.laneChangeCooldown = rand(2.5, 6);
  }

  /** Obstáculo más cercano en el carril de delante de `n`. */
  private gapAhead(n: Npc, player: Obstacle): { dist: number; speed: number } | null {
    const c = Math.cos(n.angle);
    const s = Math.sin(n.angle);
    let best: { dist: number; speed: number } | null = null;
    const check = (o: Obstacle) => {
      const dx = o.x - n.x;
      const dy = o.y - n.y;
      const along = dx * c + dy * s;
      if (along <= 0) return;
      const reach = n.hl + o.hl + 90;
      if (along > reach) return;
      const lat = Math.abs(-dx * s + dy * c);
      if (lat > n.hw + o.hw + 6) return;
      const dist = along - n.hl - o.hl;
      if (!best || dist < best.dist) best = { dist, speed: o.vx * c + o.vy * s };
    };
    for (const o of this.npcs) if (o !== n) check(o);
    check(player);
    return best;
  }

  /** Los vehículos accidentados empujan (y accidentan) a los que golpean. */
  private resolveWrecks(): void {
    const list = this.npcs;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.mode !== 'wreck') continue;
      for (let j = 0; j < list.length; j++) {
        const b = list[j];
        if (j === i || (b.mode === 'wreck' && j < i)) continue;
        const c = obbContact(a, b);
        if (!c) continue;
        if (b.mode !== 'wreck') this.wreck(b);
        this.impact(a, b, c);
      }
    }
  }

  wreck(n: Npc): void {
    n.mode = 'wreck';
    n.blink = 2;
    n.ring = null;
  }

  impact(a: Body, b: Body, c: Contact): void {
    const j = resolveContact(a, b, c, 0.25);
    if (j > 20) {
      this.onImpact({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        nx: c.nx,
        ny: c.ny,
        strength: j,
      });
    }
  }
}
