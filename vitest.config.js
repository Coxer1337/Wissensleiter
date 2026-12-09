import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Nur die Tests dieses Projekts. «wissensleiter/» ist eine alte Kopie des
    // Ordners, die beim Umzug entstanden ist und sonst alles doppelt testet.
    include: ['tests/**/*.test.js'],
    exclude: ['node_modules/**', 'wissensleiter/**'],
  },
});
