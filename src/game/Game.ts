import { Application, ColorMatrixFilter, Container, Graphics, TilingSprite } from 'pixi.js';
import { GEN_AHEAD, KEEP_BEHIND, KMH_PER_PX, MAX_STEP, METERS_PER_PX, PLAYER, SLOWMO } from './config';
import { Autopilot } from './Autopilot';
import { Player } from './entities/Player';
import { Traffic } from './entities/Traffic';
import { Particles } from './fx/Particles';
import { SkidMarks } from './fx/SkidMarks';
import { Sound } from './fx/Sound';
import { Lighting, currentHour, phaseForHour } from './fx/Lighting';
import { clamp, damp, lerp, obbContact, obbCorners, rand } from './math';
import { RoadGenerator, type Piece } from './road/RoadGenerator';
import { RoadRenderer } from './road/RoadRenderer';
import { createTextures, type Textures } from './textures';
import { BIOMES, biomeIndexAt } from './biomes';
import { Hud, type DeathCause } from '../ui/hud';

type State = 'menu' | 'playing' | 'dying' | 'over';

const BEST_KEY = 'webcar.best';

export class Game {
  private readonly tex: Textures;
  private readonly scene = new Container();
  private readonly world = new Container();
  /** Suelo actual y suelo entrante (fundido al cambiar de bioma). */
  private readonly ground: TilingSprite;
  private readonly groundNext: TilingSprite;
  private biome = 0;
  private groundFade = 1;
  private readonly reticle = new Graphics();
  private readonly deathFilter = new ColorMatrixFilter();

  private readonly gen = new RoadGenerator();
  private readonly road: RoadRenderer;
  private readonly traffic: Traffic;
  private readonly player: Player;
  private readonly particles: Particles;
  private readonly skids: SkidMarks;
  private readonly sound = new Sound();
  private readonly lighting: Lighting;
  private readonly actors = new Container();
  private phaseClock = 0;
  private readonly hud = new Hud();

  private state: State = 'menu';
  private paused = false;
  private cause: DeathCause = 'crash';
  private elapsed = 0;
  private timeScale = 1;
  private deathClock = 0;
  private baseSpeed: number = PLAYER.startSpeed;
  private difficulty = 0;

  private playerS = 0;
  private maxS = 0;
  private routeHint = 0;
  private best = Number(localStorage.getItem(BEST_KEY) ?? 0);

  private readonly mouse = { x: 0, y: 0 };
  /** Clic izquierdo mantenido: freno. */
  private braking = false;

  // ---- modo demostración (atracción): conduce solo si nadie empieza a jugar
  private demo = false;
  private demoPrompt = false;
  private idleClock = 0;
  private promptClock = 0;
  private readonly autopilot = new Autopilot();
  private aiTarget = { x: 0, y: 0, brake: false };
  private lastImpactSound = 0;
  /** Al empezar, el coche va recto hasta que el jugador mueve el ratón. */
  private steerArmed = false;
  private readonly armOrigin = { x: 0, y: 0 };
  private readonly cam = { x: 0, y: 0, zoom: 1 };
  private shake = 0;
  private hudClock = 0;
  private smokeClock = 0;
  private readonly wheels: number[] = [0, 0, 0, 0];
  private readonly corners: number[] = [];

  constructor(private readonly app: Application) {
    this.tex = createTextures(app.renderer);
    const groundTex = this.tex.biomes[0].ground;
    this.ground = new TilingSprite({ texture: groundTex, width: app.screen.width, height: app.screen.height });
    this.groundNext = new TilingSprite({ texture: groundTex, width: app.screen.width, height: app.screen.height });
    this.groundNext.alpha = 0;
    this.road = new RoadRenderer(this.gen, this.tex);
    this.traffic = new Traffic(this.gen, this.tex);
    this.player = new Player(this.tex.player, this.tex.soft);
    this.particles = new Particles(this.tex);
    this.skids = new SkidMarks(this.tex.pixel);

    this.world.addChild(
      this.road.decor,
      this.road.shoulders,
      this.road.asphalt,
      this.road.markings,
      this.skids.layer,
      this.road.islands,
    );
    // Los vehículos van en su propio contenedor (misma transformación que el mundo):
    // de noche se oscurecen menos que el escenario y quedan encima de los haces de luz.
    this.actors.addChild(this.traffic.layer, this.player.view.root, this.particles.layer, this.particles.addLayer);
    this.scene.addChild(this.ground, this.groundNext, this.world);
    this.lighting = new Lighting(this.tex);
    app.stage.addChild(this.scene, this.lighting.layer, this.actors, this.lighting.topLayer, this.reticle);

    this.traffic.onImpact = (e) => {
      this.particles.sparks(e.x, e.y, e.nx, e.ny, e.strength);
      this.particles.debris(e.x, e.y, 0, 0, Math.min(14, 3 + e.strength / 80), 0x555555);
      this.particles.glass(e.x, e.y, 0, 0, Math.min(10, 2 + e.strength / 120));
      for (let i = 0; i < 4; i++) this.particles.smoke(e.x, e.y, 0, 0, true);
      this.shake = Math.min(28, this.shake + e.strength / 45);
      // En la cámara lenta los golpes encadenados suenan, pero sin amontonarse.
      const now = performance.now();
      if (this.state === 'dying' && !this.demo && now - this.lastImpactSound > 350) {
        this.lastImpactSound = now;
        this.sound.crash(clamp(e.strength / 700, 0.2, 0.7), true);
      }
    };

    this.bindInput();
    this.hud.onStart = () => this.start();
    this.hud.onMute = () => this.hud.setMuted(this.sound.toggleMute());
    this.hud.setMuted(this.sound.muted);

    this.reset();
    this.hud.showMenu(this.best);
    app.ticker.add((t) => this.frame(t.deltaMS / 1000));
  }

  // ---------------------------------------------------------------- input

  private bindInput(): void {
    const canvas = this.app.canvas;
    window.addEventListener('pointermove', (e) => {
      const moved = Math.hypot(e.clientX - this.mouse.x, e.clientY - this.mouse.y);
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.activity(moved > 4);
      if (!this.steerArmed && Math.hypot(e.clientX - this.armOrigin.x, e.clientY - this.armOrigin.y) > 12) {
        this.steerArmed = true;
        this.hud.hintText(null);
      }
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      if (this.demo) return this.activity(true);
      if (e.button === 0) this.braking = true;
    });
    window.addEventListener('pointerup', () => (this.braking = false));
    window.addEventListener('blur', () => {
      this.braking = false;
      if (this.state === 'playing' && !this.demo) this.setPaused(true);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      this.activity(true);
      if (e.code === 'KeyM') this.hud.setMuted(this.sound.toggleMute());
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.state === 'playing' && !this.demo) this.setPaused(!this.paused);
      if (e.code === 'Enter' && (this.state === 'menu' || this.state === 'over' || this.demo)) {
        e.preventDefault();
        this.start();
      }
    });
    document.getElementById('pause')!.addEventListener('click', () => this.setPaused(false));
  }

  /** Cualquier interacción: reinicia la espera de la demo o, durante la demo, ofrece jugar. */
  private activity(significant: boolean): void {
    if (!significant) return;
    this.idleClock = 0;
    this.promptClock = 0;
    if (this.demo && !this.demoPrompt) {
      this.demoPrompt = true;
      this.hud.demoPrompt(true, this.best);
    }
  }

  /** Arranca (o reinicia) la demostración con el piloto automático. */
  private startDemo(): void {
    this.reset();
    this.demo = true;
    this.demoPrompt = false;
    this.state = 'playing';
    this.paused = false;
    this.autopilot.reset();
    this.player.speed = PLAYER.startSpeed * 0.5;
    this.hud.demo(true);
  }

  private setPaused(p: boolean): void {
    this.paused = p;
    this.hud.setPaused(p);
  }

  // ------------------------------------------------------------ lifecycle

  private reset(): void {
    this.gen.reset();
    this.road.clear();
    this.traffic.reset();
    this.particles.clear();
    this.skids.clear();
    this.elapsed = 0;
    this.timeScale = 1;
    this.deathClock = 0;
    this.baseSpeed = PLAYER.startSpeed;
    this.difficulty = 0;
    this.playerS = this.maxS = 240;
    this.routeHint = 0;
    this.shake = 0;
    this.applyTimeOfDay();
    this.biome = 0;
    this.groundFade = 1;
    this.ground.texture = this.tex.biomes[0].ground;
    this.groundNext.alpha = 0;

    this.gen.ensure(GEN_AHEAD + 600, 0, PLAYER.startSpeed, (p) => this.onPieceAdded(p));
    this.player.reset(0, -240, -Math.PI / 2, 0);
    this.player.setBrakeLights(false);
    this.traffic.populate(0);
    this.traffic.render(0);
    this.updateWheels();

    this.cam.x = this.player.x;
    this.cam.y = this.player.y - 200;
    this.cam.zoom = this.baseZoom();
  }

  private start(): void {
    this.sound.unlock();
    // Desde la demo se empieza de cero.
    const fromDemo = this.demo;
    this.demo = false;
    this.demoPrompt = false;
    this.idleClock = 0;
    if (fromDemo) this.hud.demo(false);
    if (this.state !== 'menu' || fromDemo) this.reset();
    this.state = 'playing';
    this.setPaused(false);
    this.player.speed = PLAYER.startSpeed * 0.5;
    // El cursor puede estar en cualquier sitio (p. ej. sobre el botón "Otra vez"):
    // el coche sigue recto hasta que el jugador mueva el ratón.
    this.steerArmed = false;
    this.armOrigin.x = this.mouse.x;
    this.armOrigin.y = this.mouse.y;
    (document.activeElement as HTMLElement | null)?.blur();
    this.hud.playing();
    this.hud.hintText('hintSteer');
  }

  private die(cause: DeathCause): void {
    if (this.state !== 'playing') return;
    this.state = 'dying';
    this.cause = cause;
    this.deathClock = 0;
    this.player.alive = false;
    this.player.setBrakeLights(true);
    this.braking = false;
    this.hud.hintText(null);

    const p = this.player;
    if (cause === 'offroad') {
      p.angVel += p.steer * 2.2 + rand(-1.2, 1.2);
      this.shake = Math.max(this.shake, 7);
      for (let i = 0; i < 14; i++) this.particles.dust(p.x, p.y, p.vx, p.vy, BIOMES[this.biome].dust);
      if (!this.demo) this.sound.crash(0.45, true);
    } else {
      this.particles.glass(p.x, p.y, p.vx, p.vy, 16);
      this.particles.debris(p.x, p.y, p.vx, p.vy, 10, 0xb71c1c);
      if (!this.demo) this.sound.crash(1, true);
    }
    this.scene.filters = [...this.baseFilters(), this.deathFilter];
    this.actors.filters = [...this.actorFilters(), this.deathFilter];
    this.hud.dying(cause);
  }

  private finish(): void {
    this.state = 'over';
    if (this.demo) return; // la demo no cuenta para el récord; se reinicia sola
    const meters = this.meters();
    const record = meters > this.best;
    if (record) {
      this.best = meters;
      localStorage.setItem(BEST_KEY, String(Math.floor(meters)));
    }
    this.hud.showGameOver(this.cause, meters, this.best, record);
  }

  private meters(): number {
    return Math.max(0, this.maxS - 240) * METERS_PER_PX;
  }

  private onPieceAdded(p: Piece): void {
    this.road.add(p);
  }

  // ----------------------------------------------------------------- loop

  private frame(rawDt: number): void {
    const dtReal = Math.min(rawDt, 1 / 20);
    // Tras unos segundos de cámara lenta la escena se congela (y el sonido se detiene).
    const active = (this.state === 'playing' || this.state === 'dying') && !this.paused;

    if (this.state === 'dying' || this.state === 'over') {
      this.deathClock += dtReal;
      this.timeScale = damp(this.timeScale, SLOWMO.scale, 1 / SLOWMO.rampIn, dtReal);
      if (this.state === 'dying' && this.deathClock >= SLOWMO.duration) this.finish();
      if (this.demo && this.deathClock >= SLOWMO.duration + 1.2) this.startDemo();
      const k = clamp(this.deathClock / 0.4, 0, 1);
      this.deathFilter.saturate(-0.55 * k, false);
      this.deathFilter.brightness(1 - 0.12 * k, true);
    }

    // Sin interacción durante 10 s en el menú o la pantalla final: empieza la demo.
    if (!this.demo && (this.state === 'menu' || this.state === 'over')) {
      this.idleClock += dtReal;
      if (this.idleClock > 10) this.startDemo();
    }
    if (this.demo && this.demoPrompt) {
      // Si tras ofrecer jugar no hay respuesta, la demo sigue a pantalla limpia.
      this.promptClock += dtReal;
      if (this.promptClock > 8) {
        this.demoPrompt = false;
        this.hud.demoPrompt(false, this.best);
      }
    }
    if (this.demo && this.state === 'playing' && !this.paused) {
      this.aiTarget = this.autopilot.drive(dtReal, this.gen, this.player, this.playerS, this.routeHint, this.traffic.npcs);
      this.braking = this.aiTarget.brake;
    }

    if (active) {
      const dt = dtReal * this.timeScale;
      const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
      for (let i = 0; i < steps; i++) this.step(dt / steps);
      this.particles.update(dt);

      this.gen.ensure(this.maxS + GEN_AHEAD, this.difficulty, this.speedAt(this.elapsed + 4), (p) => this.onPieceAdded(p));
      this.gen.prune(
        this.playerS - KEEP_BEHIND,
        (p) => {
          this.road.remove(p);
          this.traffic.onPieceRemoved(p);
        },
        this.player.x,
        this.player.y,
        1900,
      );
      this.traffic.render(dt);
    }

    this.updateBiome(dtReal);
    this.player.setBrakeLights(this.braking || !this.player.alive);
    this.drawReticle();
    this.player.render();
    this.updateCamera(dtReal);
    this.updateLights(dtReal);

    this.hudClock -= dtReal;
    if (this.hudClock <= 0) {
      this.hudClock = 0.08;
      const s01 = clamp((this.player.speed - PLAYER.startSpeed * 0.5) / (PLAYER.maxSpeed - PLAYER.startSpeed * 0.5), 0, 1);
      const shownBest = this.demo ? this.best : Math.max(this.best, this.meters());
      this.hud.stats(this.player.speed * KMH_PER_PX, this.meters(), shownBest, s01);
    }
    // La demo es silenciosa.
    const alive = this.state === 'playing' && !this.paused && !this.demo;
    const moving = active && !this.demo;
    const offroad = moving && this.gen.surfaceAt(this.player.x, this.player.y) !== 'road';
    this.sound.update({
      running: alive,
      speed: moving ? this.player.speed : 0,
      slip: moving ? clamp((this.player.slip - 0.08) * 3, 0, 1) : 0,
      offroad,
      throttle: alive && !this.braking,
      timeScale: this.paused ? 1 : this.timeScale,
    });
  }

  /** Velocidad que se alcanza sola tras `t` segundos de partida (la dificultad). */
  private speedAt(t: number): number {
    return PLAYER.maxSpeed - (PLAYER.maxSpeed - PLAYER.startSpeed) * Math.exp(-t / PLAYER.speedTau);
  }

  /** Un paso de simulación de duración `h` (ya escalada por la cámara lenta). */
  private step(h: number): void {
    const p = this.player;

    if (this.state === 'playing') {
      this.elapsed += h;
      this.baseSpeed = this.speedAt(this.elapsed);
      this.difficulty = (this.baseSpeed - PLAYER.startSpeed) / (PLAYER.maxSpeed - PLAYER.startSpeed);
      const target = this.demo
        ? this.aiTarget
        : this.steerArmed
          ? this.screenToWorld(this.mouse.x, this.mouse.y)
          : { x: p.x + Math.cos(p.angle) * 400, y: p.y + Math.sin(p.angle) * 400 };
      p.drive(h, target.x, target.y, this.baseSpeed, this.braking);
    } else {
      const surface = this.gen.surfaceAt(p.x, p.y);
      p.coast(h, surface === 'road' ? 0.75 : 1.7);
    }

    const proj = this.gen.route.project(p.x, p.y, this.routeHint);
    this.routeHint = proj.index;
    this.playerS = proj.s;
    if (this.state === 'playing') this.maxS = Math.max(this.maxS, proj.s);

    this.traffic.update(h, this.playerS, this.difficulty, p, this.state === 'playing');

    if (this.state === 'playing' && !this.demo) this.passBy();

    // Choques con vehículos (también tras morir: reacción en cadena).
    for (const n of this.traffic.npcs) {
      const c = obbContact(p, n);
      if (!c) continue;
      if (n.mode !== 'wreck') this.traffic.wreck(n);
      this.traffic.impact(p, n, c);
      this.die('crash');
    }

    // Isleta de rotonda: obstáculo sólido.
    const hit = this.gen.islandContact(obbCorners(p, this.corners));
    if (hit) {
      p.x += hit.nx * hit.depth;
      p.y += hit.ny * hit.depth;
      const vn = p.vx * hit.nx + p.vy * hit.ny;
      if (vn < 0) {
        p.vx -= 1.35 * vn * hit.nx;
        p.vy -= 1.35 * vn * hit.ny;
        p.angVel += clamp(-vn / 120, 0, 6) * (Math.random() < 0.5 ? -1 : 1);
        if (-vn > 60) {
          this.particles.sparks(hit.x, hit.y, -hit.nx, -hit.ny, -vn);
          this.shake = Math.min(28, this.shake - vn / 40);
        }
      }
      this.die('island');
    }

    if (this.state === 'playing' && this.gen.surfaceAt(p.x, p.y) === 'off') this.die('offroad');

    this.tireEffects(h);
  }

  private updateWheels(): void {
    const p = this.player;
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    const bx = -p.hl + 7, wy = p.hw - 3;
    this.wheels[0] = p.x + c * bx - s * -wy;
    this.wheels[1] = p.y + s * bx + c * -wy;
    this.wheels[2] = p.x + c * bx - s * wy;
    this.wheels[3] = p.y + s * bx + c * wy;
  }

  /** Marcas de frenada, humo de neumáticos, polvo y humo del coche destrozado. */
  private tireEffects(h: number): void {
    const p = this.player;
    const prev = this.wheels.slice();
    this.updateWheels();
    const onRoad = this.gen.surfaceAt(p.x, p.y) === 'road';
    const sliding = p.slip > 0.12 || (!p.alive && p.speed > 40) || (this.braking && p.speed > PLAYER.startSpeed);

    if (sliding) {
      const alpha = clamp(0.15 + p.slip * 0.6, 0.15, 0.55);
      for (let i = 0; i < 4; i += 2) {
        if (onRoad) this.skids.add(prev[i], prev[i + 1], this.wheels[i], this.wheels[i + 1], alpha);
        else this.skids.add(prev[i], prev[i + 1], this.wheels[i], this.wheels[i + 1], 0.35, 7, BIOMES[this.biome].track);
      }
    }

    this.smokeClock += h;
    while (this.smokeClock > 0.025) {
      this.smokeClock -= 0.025;
      if (onRoad && p.slip > 0.25 && p.speed > 100) {
        this.particles.tireSmoke(this.wheels[0], this.wheels[1], p.vx, p.vy, p.slip);
        this.particles.tireSmoke(this.wheels[2], this.wheels[3], p.vx, p.vy, p.slip);
      }
      if (!onRoad && p.speed > 60) {
        const b = BIOMES[this.biome];
        this.particles.dust(p.x, p.y, p.vx, p.vy, b.dust);
        this.particles.grassBits(this.wheels[0], this.wheels[1], p.vx, p.vy, b.bits);
        this.particles.grassBits(this.wheels[2], this.wheels[3], p.vx, p.vy, b.bits);
      }
      if (!p.alive && this.cause !== 'offroad' && Math.random() < 0.5) {
        const fx = p.x + Math.cos(p.angle) * p.hl * 0.6;
        const fy = p.y + Math.sin(p.angle) * p.hl * 0.6;
        this.particles.smoke(fx, fy, p.vx, p.vy, true);
      }
    }
  }

  /** Sonido de paso cuando el jugador adelanta a un vehículo de cerca. */
  private passBy(): void {
    const p = this.player;
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    for (const n of this.traffic.npcs) {
      if (n.passed || n.mode === 'wreck') continue;
      const dx = n.x - p.x, dy = n.y - p.y;
      const along = dx * c + dy * s;
      if (along > -10) continue;
      n.passed = true;
      const lat = -dx * s + dy * c;
      if (along < -140 || Math.abs(lat) > 120) continue;
      const rel = (p.speed - n.speed) / 700;
      this.sound.whoosh(rel * (1 - Math.abs(lat) / 200) * (n.type.name === 'truck' ? 1.5 : 1), lat / 120);
    }
  }

  /** Filtro de ambiente según la hora del equipo (mañana, día, tarde, noche). */
  private actorFilters(): ColorMatrixFilter[] {
    const f = this.lighting.actorsFilter;
    return f ? [f] : [];
  }

  private baseFilters(): ColorMatrixFilter[] {
    const f = this.lighting.sceneFilter;
    return f ? [f] : [];
  }

  private applyTimeOfDay(dying = false): void {
    this.lighting.setPhase(phaseForHour(currentHour()));
    this.road.night = this.lighting.night;
    const filters = this.baseFilters();
    this.scene.filters = dying ? [...filters, this.deathFilter] : filters.length ? filters : null;
    const af = this.actorFilters();
    this.actors.filters = dying ? [...af, this.deathFilter] : af.length ? af : null;
  }

  private updateLights(dt: number): void {
    // Revisa la hora de vez en cuando por si cambia la franja durante la partida.
    this.phaseClock += dt;
    if (this.phaseClock > 30) {
      this.phaseClock = 0;
      if (phaseForHour(currentHour()) !== this.lighting.phase) {
        this.applyTimeOfDay(this.state === 'dying' || this.state === 'over');
      }
    }
    for (const l of [this.lighting.layer, this.lighting.topLayer, this.actors]) {
      l.position.copyFrom(this.world.position);
      l.scale.copyFrom(this.world.scale);
    }
    if (!this.lighting.night) return;
    const { width, height } = this.app.screen;
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(width, height);
    const p = this.player;
    const vehicles = [{ x: p.x, y: p.y, angle: p.angle, hl: p.hl, lit: p.alive }];
    for (const n of this.traffic.npcs) vehicles.push({ x: n.x, y: n.y, angle: n.angle, hl: n.hl, lit: n.mode !== 'wreck' });
    this.lighting.update(vehicles, this.road.lamps.values(), { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
  }

  /** Cambia el terreno cada BIOME_EVERY_M metros con un fundido del suelo. */
  private updateBiome(dt: number): void {
    if (this.state === 'playing') {
      const idx = biomeIndexAt(this.playerS);
      if (idx !== this.biome) {
        this.biome = idx;
        this.groundNext.texture = this.tex.biomes[idx].ground;
        this.groundNext.alpha = 0;
        this.groundFade = 0;
      }
    }
    if (this.groundFade < 1) {
      this.groundFade = Math.min(1, this.groundFade + dt / 1.6);
      this.groundNext.alpha = this.groundFade;
      if (this.groundFade >= 1) {
        this.ground.texture = this.groundNext.texture;
        this.groundNext.alpha = 0;
      }
    }
  }

  // --------------------------------------------------------------- camera

  private baseZoom(): number {
    return clamp(Math.min(this.app.screen.width, this.app.screen.height) / 950, 0.55, 1.3);
  }

  private updateCamera(dt: number): void {
    const p = this.player;
    const base = this.baseZoom();
    let tx: number, ty: number, tz: number, follow: number;

    if (this.state === 'dying' || this.state === 'over') {
      tx = p.x;
      ty = p.y;
      tz = base * lerp(1.15, 1.75, clamp(this.deathClock / 1.2, 0, 1));
      follow = 3;
    } else {
      const v = Math.hypot(p.vx, p.vy);
      const look = this.state === 'menu' ? 200 : clamp(v * 0.42, 0, 460);
      const dirX = v > 1 ? p.vx / v : Math.cos(p.angle);
      const dirY = v > 1 ? p.vy / v : Math.sin(p.angle);
      tx = p.x + dirX * look;
      ty = p.y + dirY * look;
      const k = clamp((this.player.speed - PLAYER.startSpeed) / (PLAYER.maxSpeed - PLAYER.startSpeed), 0, 1);
      tz = base * lerp(1.05, 0.62, k);
      follow = 5;
    }

    this.cam.x = damp(this.cam.x, tx, follow, dt);
    this.cam.y = damp(this.cam.y, ty, follow, dt);
    this.cam.zoom = damp(this.cam.zoom, tz, 2.2, dt);
    this.shake *= Math.exp(-5 * dt);

    const { width, height } = this.app.screen;
    const z = this.cam.zoom;
    const sx = (Math.random() - 0.5) * this.shake;
    const sy = (Math.random() - 0.5) * this.shake;
    this.world.scale.set(z);
    this.world.position.set(width / 2 - this.cam.x * z + sx, height / 2 - this.cam.y * z + sy);

    for (const g of [this.ground, this.groundNext]) {
      g.width = width;
      g.height = height;
      g.tileScale.set(z);
      g.tilePosition.set(this.world.x, this.world.y);
    }
  }

  private screenToWorld(x: number, y: number): { x: number; y: number } {
    const z = this.cam.zoom;
    return { x: (x - this.world.x) / z, y: (y - this.world.y) / z };
  }

  private worldToScreen(x: number, y: number): { x: number; y: number } {
    const z = this.cam.zoom;
    return { x: x * z + this.world.x, y: y * z + this.world.y };
  }

  /** Retícula en el cursor y línea guía desde el coche. */
  private drawReticle(): void {
    const g = this.reticle;
    g.clear();
    if (this.state !== 'playing' || this.paused || this.demo) return;
    const { x, y } = this.mouse;
    const car = this.worldToScreen(this.player.x, this.player.y);
    g.moveTo(car.x, car.y).lineTo(x, y).stroke({ width: 2, color: 0xffffff, alpha: 0.18 });
    g.circle(x, y, 13).stroke({ width: 2.5, color: this.braking ? 0xff5252 : 0xffffff, alpha: 0.9 });
    g.circle(x, y, 2.5).fill({ color: 0xffffff, alpha: 0.9 });
  }
}
