import { Application } from 'pixi.js';
import { Game } from './game/Game';
import { t } from './i18n';
import './style.css';

async function boot(): Promise<void> {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: 0x4f8a3a,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    powerPreference: 'high-performance',
    preference: 'webgl',
  });
  document.getElementById('app')!.appendChild(app.canvas);
  const game = new Game(app);
  // Acceso para depurar desde la consola (solo en desarrollo).
  if (import.meta.env.DEV) Object.assign(window, { __game: game });
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div class="fatal">${t('fatal')}<br><small>${String(err)}</small></div>`,
  );
});
