import { applyDom, lang, onLangChange, t, toggleLang } from '../i18n';

export type DeathCause = 'crash' | 'offroad' | 'island';

const causeText = (c: DeathCause) =>
  t(c === 'crash' ? 'causeCrash' : c === 'offroad' ? 'causeOffroad' : 'causeIsland');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Interfaz en DOM (nítida y barata): marcador, menús, destello y viñeta. */
export class Hud {
  private readonly speed = $('hud-speed');
  private readonly dist = $('hud-dist');
  private readonly best = $('hud-best');
  private readonly bar = $('hud-bar');
  private readonly hud = $('hud');
  private readonly menu = $('menu');
  private readonly over = $('gameover');
  private readonly pause = $('pause');
  private readonly flashEl = $('flash');
  private readonly vignetteEl = $('vignette');
  private readonly causeEl = $('slowmo-text');
  private readonly mute = $<HTMLButtonElement>('mute');
  private readonly hint = $('steer-hint');
  private readonly langBtn = $<HTMLButtonElement>('lang');
  private readonly demoBanner = $('demo-banner');
  private readonly menuAsk = $('menu-ask');

  // Estado de los textos dinámicos, para re-traducirlos al cambiar de idioma.
  private menuBest = 0;
  private cause: DeathCause | null = null;
  private hintKey: 'hintSteer' | null = null;

  onStart: () => void = () => {};
  onMute: () => void = () => {};

  constructor() {
    for (const id of ['btn-start', 'btn-retry']) {
      $(id).addEventListener('click', (e) => {
        e.stopPropagation();
        this.onStart();
      });
    }
    this.mute.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onMute();
    });
    this.langBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.langBtn.blur();
      toggleLang();
    });
    onLangChange(() => this.refreshTexts());
    applyDom();
    this.refreshTexts();
  }

  /** Vuelve a pintar los textos que dependen del estado. */
  private refreshTexts(): void {
    this.langBtn.textContent = lang().toUpperCase();
    $('menu-best').textContent = this.menuBest > 0 ? t('menuBest', { m: Math.floor(this.menuBest) }) : '';
    if (this.cause) {
      $('go-cause').textContent = causeText(this.cause);
      if (this.causeEl.className) this.causeEl.textContent = causeText(this.cause);
    }
    if (this.hintKey) this.hint.textContent = t(this.hintKey);
  }

  setMuted(muted: boolean): void {
    this.mute.textContent = muted ? '🔇' : '🔊';
  }

  stats(kmh: number, meters: number, best: number, speed01: number): void {
    this.speed.textContent = String(Math.round(kmh));
    this.dist.textContent = `${Math.floor(meters)} m`;
    this.best.textContent = `${Math.floor(best)} m`;
    this.bar.style.transform = `scaleX(${speed01.toFixed(3)})`;
  }

  showMenu(best: number): void {
    this.hintText(null);
    this.menuAsk.hidden = true;
    this.menuBest = best;
    this.refreshTexts();
    this.menu.hidden = false;
    this.over.hidden = true;
    this.hud.hidden = true;
  }

  playing(): void {
    this.menu.hidden = true;
    this.over.hidden = true;
    this.pause.hidden = true;
    this.hud.hidden = false;
    this.causeEl.className = '';
    this.vignetteEl.className = '';
    document.body.classList.add('playing');
  }

  dying(cause: DeathCause): void {
    this.cause = cause;
    this.causeEl.textContent = causeText(cause);
    this.causeEl.className = 'show';
    this.vignetteEl.className = cause === 'offroad' ? 'show dust' : 'show';
    if (cause !== 'offroad') {
      this.flashEl.classList.remove('go');
      void this.flashEl.offsetWidth; // reinicia la animación CSS
      this.flashEl.classList.add('go');
    }
    document.body.classList.remove('playing');
  }

  showGameOver(cause: DeathCause, meters: number, best: number, record: boolean): void {
    this.cause = cause;
    $('go-cause').textContent = causeText(cause);
    $('go-dist').textContent = `${Math.floor(meters)} m`;
    $('go-best').textContent = `${Math.floor(best)} m`;
    $('go-record').hidden = !record;
    this.causeEl.className = '';
    this.over.hidden = false;
  }

  /** Pista de controles en la parte inferior (null = ocultar). */
  hintText(key: 'hintSteer' | null): void {
    this.hintKey = key;
    this.hint.hidden = !key;
    if (key) this.hint.textContent = t(key);
  }

  /** Modo demostración: rótulo DEMO, marcador visible y cursor normal. */
  demo(on: boolean): void {
    this.demoBanner.hidden = !on;
    this.menu.hidden = true;
    this.over.hidden = true;
    this.pause.hidden = true;
    this.hud.hidden = false;
    this.causeEl.className = '';
    this.vignetteEl.className = '';
    this.hintText(null);
    document.body.classList.remove('playing');
  }

  /** Durante la demo, al mover el ratón: ofrece empezar una partida desde cero. */
  demoPrompt(show: boolean, best: number): void {
    this.menuBest = best;
    this.refreshTexts();
    this.menuAsk.hidden = !show;
    this.menu.hidden = !show;
    this.demoBanner.hidden = show;
  }

  setPaused(paused: boolean): void {
    this.pause.hidden = !paused;
    document.body.classList.toggle('playing', !paused);
  }
}
