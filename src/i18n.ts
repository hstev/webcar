/**
 * Internacionalización mínima (sin dependencias).
 * Idioma inicial: el elegido por el jugador (localStorage) o el del navegador.
 * En el HTML: data-i18n (texto), data-i18n-html (HTML), data-i18n-label (title + aria-label).
 */
export type Lang = 'es' | 'en';

const es = {
  title: 'WebCar — carreras con el ratón',
  lead: 'Conduce con el ratón. La velocidad no deja de subir.',
  howtoSteer: '<b>Mueve el ratón</b>: el coche gira hacia el cursor.',
  howtoBrake: '<b>Mantén pulsado el botón</b>: frenas.',
  howtoRules: 'No choques ni te salgas de la carretera. En las rotondas, rodea la isleta.',
  howtoKeys: '<kbd>P</kbd> / <kbd>Esc</kbd> pausa · <kbd>M</kbd> sonido · el terreno cambia cada 2 km.',
  start: 'Arrancar',
  orEnter: 'o pulsa <kbd>Enter</kbd>',
  menuBest: 'Récord: {m} m',
  causeCrash: '¡Choque!',
  causeOffroad: '¡Te saliste de la carretera!',
  causeIsland: '¡Contra la rotonda!',
  newRecord: '¡Nuevo récord!',
  distance: 'Distancia',
  best: 'Récord',
  hudBest: 'récord',
  retry: 'Otra vez',
  paused: 'Pausa',
  clickToContinue: 'Haz clic para continuar',
  hintSteer: 'Mueve el ratón para girar',
  mute: 'Silenciar (M)',
  language: 'Idioma: español (cambiar a inglés)',
  fatal: 'No se pudo iniciar el juego (WebGL no disponible).',
  demoBanner: 'Mueve el ratón para jugar',
  demoAsk: '¿Te atreves a superar el récord? Empieza desde cero.',
};

type Key = keyof typeof es;

const en: Record<Key, string> = {
  title: 'WebCar — mouse racing',
  lead: 'Drive with your mouse. The speed never stops rising.',
  howtoSteer: '<b>Move the mouse</b>: the car steers towards the cursor.',
  howtoBrake: '<b>Hold the mouse button</b>: brake.',
  howtoRules: "Don't crash or leave the road. At roundabouts, drive around the island.",
  howtoKeys: '<kbd>P</kbd> / <kbd>Esc</kbd> pause · <kbd>M</kbd> sound · the scenery changes every 2 km.',
  start: 'Start',
  orEnter: 'or press <kbd>Enter</kbd>',
  menuBest: 'Best: {m} m',
  causeCrash: 'Crash!',
  causeOffroad: 'You left the road!',
  causeIsland: 'You hit the roundabout!',
  newRecord: 'New record!',
  distance: 'Distance',
  best: 'Best',
  hudBest: 'best',
  retry: 'Play again',
  paused: 'Paused',
  clickToContinue: 'Click to continue',
  hintSteer: 'Move the mouse to steer',
  mute: 'Mute (M)',
  language: 'Language: English (switch to Spanish)',
  fatal: 'The game could not start (WebGL is not available).',
  demoBanner: 'Move the mouse to play',
  demoAsk: 'Think you can beat the record? Start from scratch.',
};

const DICTS: Record<Lang, Record<Key, string>> = { es, en };
const STORAGE_KEY = 'webcar.lang';

function detect(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'es' || saved === 'en') return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l.toLowerCase().slice(0, 2);
    if (code === 'es' || code === 'en') return code;
  }
  return 'en';
}

let current: Lang = detect();
const listeners: (() => void)[] = [];

export function lang(): Lang {
  return current;
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return DICTS[current][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

export function setLang(l: Lang): void {
  current = l;
  localStorage.setItem(STORAGE_KEY, l);
  applyDom();
  for (const fn of listeners) fn();
}

export function toggleLang(): void {
  setLang(current === 'es' ? 'en' : 'es');
}

export function onLangChange(fn: () => void): void {
  listeners.push(fn);
}

/** Traduce los elementos marcados del documento. */
export function applyDom(root: ParentNode = document): void {
  document.documentElement.lang = current;
  document.title = t('title');
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as Key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as Key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach((el) => {
    const text = t(el.dataset.i18nLabel as Key);
    el.title = text;
    el.setAttribute('aria-label', text);
  });
}
