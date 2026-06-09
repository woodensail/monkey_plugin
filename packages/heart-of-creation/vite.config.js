import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/index.js',
      userscript: {
        name: 'Heart of Creation - Auto Job Manager',
        namespace: 'http://tampermonkey.net/',
        version: '0.1',
        match: '*://*/heart_of_creation/*',
        grant: 'none',
        'run-at': 'document-idle',
      },
      build: {
        fileName: 'heart-of-creation.user.js',
      },
    }),
  ],
});
