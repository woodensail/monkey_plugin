import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/index.js',
      userscript: {
        name: 'Theresmore Plugin',
        namespace: 'http://tampermonkey.net/',
        version: '0.1',
        match: '*://theresmoregame.g8hh.com.cn/*',
        grant: 'none',
        'run-at': 'document-idle',
      },
      build: {
        fileName: 'theresmore.user.js',
      },
    }),
  ],
});
