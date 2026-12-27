import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativa: o mesmo build serve para GitHub Pages, domínio próprio e aplicativo.
export default defineConfig({ base: './', plugins: [react()] });
