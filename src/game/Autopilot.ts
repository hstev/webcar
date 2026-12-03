import { LANE_OFFSETS, PLAYER } from './config';
import type { Npc } from './entities/Traffic';
import type { Player } from './entities/Player';
import { clamp, wrapAngle } from './math';
import type { RoadGenerator } from './road/RoadGenerator';
import type { RouteSample } from './road/Route';

export interface AutopilotOutput {
  x: number;
  y: number;
  brake: boolean;
}

const tmp: RouteSample = { x: 0, y: 0, angle: 0 };
const tmp2: RouteSample = { x: 0, y: 0, angle: 0 };

/**
 * Piloto automático del modo demostración: sigue la ruta, elige el carril más
 * despejado (con algo de inercia para no zigzaguear) y frena ante curvas
 * cerradas o vehículos que no puede esquivar.
 */
export class Autopilot {
  private lane = 0;
  private laneHold = 0;

  reset(): void {
    this.lane = 0;
    this.laneHold = 0;
  }

  drive(dt: number, gen: RoadGenerator, player: Player, playerS: number, hint: number, npcs: Npc[]): AutopilotOutput {
    const route = gen.route;
    const v = Math.max(player.speed, 1);
    const inRing = gen.pieceAtS(playerS + 120)?.kind === 'ring';

    // Tiempo hasta alcanzar al vehículo más cercano de cada carril (∞ = libre).
    const HORIZON = 3;
    const ttc = LANE_OFFSETS.map(() => HORIZON);
    const reach = v * HORIZON + 300;
    for (const n of npcs) {
      const dx = n.x - player.x, dy = n.y - player.y;
      if (dx * dx + dy * dy > reach * reach) continue;
      const pr = route.project(n.x, n.y, hint, 10, Math.ceil(reach / 14) + 10);
      route.sample(pr.s, 0, tmp);
      const c = Math.cos(tmp.angle), sn = Math.sin(tmp.angle);
      const gap = pr.s - playerS - n.hl - PLAYER.length / 2;
      if (gap < -PLAYER.length) continue; // ya quedó atrás
      const along = n.vx * c + n.vy * sn; // velocidad del NPC en el sentido de la ruta
      const closing = v - along;
      const t = gap <= 0 ? 0 : closing > 1 ? gap / closing : HORIZON;
      if (t >= HORIZON) continue;
      const lat = -(n.x - tmp.x) * sn + (n.y - tmp.y) * c;
      // También bloquea el carril al que está cambiando.
      const lats = n.mode === 'route' ? [lat, n.targetOffset] : [lat];
      LANE_OFFSETS.forEach((o, i) => {
        if (lats.some((l) => Math.abs(l - o) < n.hw + PLAYER.width / 2 + 14)) ttc[i] = Math.min(ttc[i], t);
      });
    }

    // Posición lateral real del coche y carriles que ocupa ahora mismo.
    route.sample(playerS, 0, tmp2);
    const pLat = -(player.x - tmp2.x) * Math.sin(tmp2.angle) + (player.y - tmp2.y) * Math.cos(tmp2.angle);
    const occupied = LANE_OFFSETS.map((o) => Math.abs(pLat - o) < LANE_OFFSETS[1] - LANE_OFFSETS[0] - 6);
    let nearest = 0;
    LANE_OFFSETS.forEach((o, i) => {
      if (Math.abs(pLat - o) < Math.abs(pLat - LANE_OFFSETS[nearest])) nearest = i;
    });
    const nowTtc = Math.min(...ttc.filter((_, i) => occupied[i]), HORIZON);

    // Puntuación: tiempo libre, con preferencia por quedarse y por no rozar la isleta.
    const score = (i: number) =>
      ttc[i] + (i === this.lane ? 0.35 : 0) - (inRing && LANE_OFFSETS[i] < 0 ? 0.25 : 0);
    this.laneHold -= dt;
    let best = this.lane;
    for (let i = 0; i < ttc.length; i++) if (score(i) > score(best)) best = i;
    if (best !== this.lane && (this.laneHold <= 0 || ttc[this.lane] < 1)) {
      // Avanza hacia el mejor carril solo por carriles que estén libres.
      // Punto de partida: el carril objetivo si el coche aún lo ocupa (en curvas corta por dentro).
      const from = occupied[this.lane] ? this.lane : nearest;
      const dir = Math.sign(best - from);
      let reachable = from;
      for (let i = from; i !== best; i += dir) {
        if (ttc[i + dir] < 0.6) break;
        reachable = i + dir;
      }
      if (reachable !== this.lane && score(reachable) > score(this.lane)) {
        this.lane = reachable;
        this.laneHold = 0.6;
      }
    }
    let offset = LANE_OFFSETS[this.lane];

    // Curvatura máxima en el tramo que se recorrerá pronto.
    let maxCurv = 0;
    let turnSign = 0;
    const span = clamp(v * 1.9, 300, 2200);
    route.sample(playerS, 0, tmp2);
    let prevAngle = tmp2.angle;
    for (let d = 40; d <= span; d += 40) {
      route.sample(playerS + d, 0, tmp2);
      const k = wrapAngle(tmp2.angle - prevAngle) / 40;
      if (Math.abs(k) > maxCurv) {
        maxCurv = Math.abs(k);
        turnSign = Math.sign(k);
      }
      prevAngle = tmp2.angle;
    }
    const neededRadius = maxCurv > 0 ? 1 / maxCurv : Infinity;
    const turnRadius = v / PLAYER.turnRate;
    const tooFastForCurve = turnRadius > neededRadius * 0.5;
    // Curva cerrada: hacia el lado interior (el centro de giro está en +normal si gira a la derecha).
    if (neededRadius < 900 && !inRing) {
      const inside = turnSign * LANE_OFFSETS[LANE_OFFSETS.length - 1] * 0.5;
      const insideLane = turnSign > 0 ? LANE_OFFSETS.length - 1 : 0;
      if (ttc[insideLane] > 1.2 && ttc[1] > 1.2) offset = inside;
    }
    // En curvas cerradas apunta más cerca para no cortar por dentro.
    const ahead = clamp(Math.min(v * 0.32, neededRadius * 0.45), 110, 300);
    route.sample(playerS + ahead, offset, tmp);
    const blocked = Math.min(ttc[this.lane], nowTtc) < 1.3;

    return { x: tmp.x, y: tmp.y, brake: tooFastForCurve || blocked };
  }
}
