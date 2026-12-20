// Buduje main.js (jedyny plik, który Obsidian ładuje) z src/. Bez minifikacji: kursant
// zgłaszający błąd ma czytelny stack, a rozmiar nie gra roli dla pluginu desktopowego.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2021',
  external: ['obsidian', 'electron'],
  outfile: 'main.js',
  logLevel: 'info',
  legalComments: 'inline',
  // MIT wymaga dołączenia noty; pliki ikon jej nie mają, więc dokładamy ją sami.
  banner: { js: '/* Ikony: Hugeicons (@hugeicons/core-free-icons), licencja MIT, (c) 2025 Hugeicons. Pełny tekst: THIRD_PARTY_LICENSES.md */' },
});
