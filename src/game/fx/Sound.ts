/**
 * Sonido 100% sintetizado con Web Audio (sin archivos).
 *
 * Cadena: fuentes → filtro maestro (se cierra en cámara lenta) → compresor → volumen → salida.
 * - Motor con marchas: las RPM suben dentro de cada marcha y caen al cambiar.
 * - Viento, chirrido de neumáticos, rodadura sobre tierra.
 * - "Whoosh" al adelantar, golpes metálicos y cristales en los choques.
 */

const GEARS = [0, 260, 480, 720, 1000, 1300, 1700];
const VOLUME = 0.55;

export interface SoundFrame {
  running: boolean;
  /** Velocidad en px/s. */
  speed: number;
  /** Derrape 0..1. */
  slip: number;
  /** Acelerador pulsado. */
  throttle: boolean;
  /** El coche rueda fuera del asfalto. */
  offroad: boolean;
  timeScale: number;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private masterFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;

  // motor
  private engineOsc: OscillatorNode[] = [];
  private engineFilter!: BiquadFilterNode;
  private engineGain!: GainNode;
  private engineAM!: GainNode;
  private engineLfo!: OscillatorNode;
  private gear = 1;
  private shiftDip = 0;

  // ruidos continuos
  private wind!: { filter: BiquadFilterNode; gain: GainNode };
  private screech!: { a: BiquadFilterNode; b: BiquadFilterNode; gain: GainNode };
  private rumble!: GainNode;

  muted = localStorage.getItem('webcar.muted') === '1';

  /** Debe llamarse desde un gesto del usuario (clic/tecla). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;

    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : VOLUME;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 20000;
    this.masterFilter.connect(comp).connect(this.out).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.buildEngine(ctx);

    // Viento: ruido grave que crece con la velocidad.
    const windF = ctx.createBiquadFilter();
    windF.type = 'lowpass';
    windF.Q.value = 0.7;
    const windG = ctx.createGain();
    windG.gain.value = 0;
    this.loopNoise().connect(windF).connect(windG).connect(this.masterFilter);
    this.wind = { filter: windF, gain: windG };

    // Chirrido: dos bandas resonantes.
    const sA = ctx.createBiquadFilter();
    sA.type = 'bandpass';
    sA.frequency.value = 1900;
    sA.Q.value = 9;
    const sB = ctx.createBiquadFilter();
    sB.type = 'bandpass';
    sB.frequency.value = 3200;
    sB.Q.value = 12;
    const sG = ctx.createGain();
    sG.gain.value = 0;
    const src = this.loopNoise();
    src.connect(sA).connect(sG);
    src.connect(sB).connect(sG);
    sG.connect(this.masterFilter);
    this.screech = { a: sA, b: sB, gain: sG };

    // Rodadura sobre tierra/hierba.
    const rF = ctx.createBiquadFilter();
    rF.type = 'lowpass';
    rF.frequency.value = 220;
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    this.loopNoise().connect(rF).connect(this.rumble).connect(this.masterFilter);
  }

  private loopNoise(): AudioBufferSourceNode {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.5);
    return s;
  }

  private buildEngine(ctx: AudioContext): void {
    // Saturación suave para dar cuerpo.
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 3;
    this.engineAM = ctx.createGain();
    this.engineAM.gain.value = 0.75;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    const parts: [OscillatorType, number, number][] = [
      ['sawtooth', 1, 0.5],
      ['sawtooth', 2.005, 0.22],
      ['sine', 0.5, 0.6],
      ['triangle', 3, 0.08],
    ];
    const mix = ctx.createGain();
    for (const [type, , gain] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(mix);
      o.start();
      this.engineOsc.push(o);
    }
    // Modulación de amplitud a la frecuencia de explosión: aspereza del motor.
    this.engineLfo = ctx.createOscillator();
    this.engineLfo.type = 'sine';
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.25;
    this.engineLfo.connect(lfoDepth).connect(this.engineAM.gain);
    this.engineLfo.start();

    mix.connect(shaper).connect(this.engineFilter).connect(this.engineAM).connect(this.engineGain).connect(this.masterFilter);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('webcar.muted', this.muted ? '1' : '0');
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : VOLUME, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  update(f: SoundFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const slow = f.timeScale;

    // Cámara lenta: todo suena apagado y grave.
    const open = Math.pow(Math.max(0, (slow - 0.1) / 0.9), 2);
    this.masterFilter.frequency.setTargetAtTime(600 + 19400 * open, t, 0.08);

    // ---- motor con marchas
    let g = 1;
    while (g < GEARS.length - 2 && f.speed > GEARS[g]) g++;
    if (g !== this.gear) {
      if (g > this.gear) this.shiftDip = 1;
      this.gear = g;
    }
    const lo = GEARS[g - 1], hi = GEARS[g];
    const rpm = Math.min(1.15, Math.max(0, (f.speed - lo) / (hi - lo)));
    const pitch = 0.4 + 0.6 * slow;
    const base = (42 + rpm * 95 + g * 6) * pitch;
    const ratios = [1, 2.005, 0.5, 3];
    this.engineOsc.forEach((o, i) => o.frequency.setTargetAtTime(base * ratios[i], t, 0.04));
    this.engineLfo.frequency.setTargetAtTime(base * 0.5, t, 0.04);
    // Con el acelerador pisado el motor suena más fuerte y brillante (carga).
    const load = f.throttle ? 1 : 0.45;
    this.engineFilter.frequency.setTargetAtTime((300 + rpm * 1600 * load + g * 120) * pitch, t, 0.08);
    const dip = this.shiftDip > 0 ? 0.35 : 1;
    this.shiftDip = Math.max(0, this.shiftDip - 0.12);
    const idle = f.speed < 5 ? 0.07 : 0;
    this.engineGain.gain.setTargetAtTime(f.running ? Math.max(idle, (0.06 + 0.08 * load) * dip) : 0, t, f.running ? 0.06 : 0.5);

    // ---- viento
    const v01 = Math.min(1, f.speed / 1550);
    this.wind.filter.frequency.setTargetAtTime((250 + v01 * 1300) * pitch, t, 0.1);
    this.wind.gain.gain.setTargetAtTime(f.running ? 0.02 + v01 * v01 * 0.14 : 0, t, 0.2);

    // ---- chirrido (con un leve vibrato)
    const wobble = 1 + Math.sin(t * 23) * 0.04;
    this.screech.a.frequency.setTargetAtTime(1900 * pitch * wobble, t, 0.03);
    this.screech.b.frequency.setTargetAtTime(3200 * pitch * wobble, t, 0.03);
    const screech = f.offroad ? 0 : Math.min(0.32, f.slip * 0.55);
    this.screech.gain.gain.setTargetAtTime(screech, t, 0.05);

    // ---- tierra
    this.rumble.gain.setTargetAtTime(f.offroad && f.speed > 30 ? Math.min(0.5, f.speed / 900) : 0, t, 0.08);
  }

  /** Paso rápido junto a otro vehículo. `pan` -1 izquierda .. 1 derecha. */
  whoosh(intensity: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx || intensity <= 0.02) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(1600, t);
    f.frequency.exponentialRampToValueAtTime(350, t + 0.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 * Math.min(1, intensity), t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(f).connect(g).connect(p).connect(this.masterFilter);
    src.start(t, Math.random());
    src.stop(t + 0.5);
  }

  /** Choque: golpe grave, chapa y cristales. `slow` = cámara lenta (más grave y largo). */
  crash(power: number, slow: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const stretch = slow ? 2.6 : 1;
    const pitch = slow ? 0.45 : 1;
    // Usa la salida sin filtro para que el golpe se oiga aunque la cámara lenta apague el resto.
    const dest = this.out;

    // Ruido del impacto.
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = pitch;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(5000 * pitch, t);
    f.frequency.exponentialRampToValueAtTime(100, t + 0.7 * stretch);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.8 * power, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9 * stretch);
    src.connect(f).connect(g).connect(dest);
    src.start(t);
    src.stop(t + 1 * stretch);

    // Golpe grave.
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(110 * pitch, t);
    thump.frequency.exponentialRampToValueAtTime(28, t + 0.5 * stretch);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.9 * power, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.6 * stretch);
    thump.connect(tg).connect(dest);
    thump.start(t);
    thump.stop(t + 0.7 * stretch);

    // Chapa: parciales inarmónicos que resuenan.
    const partials = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < partials; i++) {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'triangle' : 'sine';
      o.frequency.value = (280 + Math.random() * 1500) * pitch;
      const og = ctx.createGain();
      const dur = (0.25 + Math.random() * 0.6) * stretch;
      og.gain.setValueAtTime(0.07 * power, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(og).connect(dest);
      o.start(t);
      o.stop(t + dur);
    }

    // Cristales: chasquidos agudos repartidos en el tiempo.
    const shards = Math.round(4 + power * 8);
    for (let i = 0; i < shards; i++) {
      const at = t + Math.random() * 0.45 * stretch;
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.playbackRate.value = pitch;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = (3500 + Math.random() * 4500) * pitch;
      hp.Q.value = 6;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.25 * power, at);
      sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.07 * stretch);
      s.connect(hp).connect(sg).connect(dest);
      s.start(at, Math.random());
      s.stop(at + 0.1 * stretch);
    }
  }
}
