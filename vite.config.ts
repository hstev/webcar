import { defineConfig } from 'vite';

// Rutas relativas: el build funciona tanto en la raíz de un dominio como en
// GitHub Pages bajo /webcar/.
export default defineConfig({
  base: './',
});
