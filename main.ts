// EMBERWING — Archipelago Run: hand-in program (Node 22, standard library
// only). It preflights the game files and screenshots, mirrors game/ and
// screenshots/ into the output directory (/output in the grader,
// MAKEFUN_OUTPUT_DIR elsewhere) and writes dossier.json with the vendored
// make.fun library, exactly as the gate rebuilds it.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Preflight: fail loudly here, where the maker can read it, rather than
// silently in the grader. The game must be complete before it is copied.
const problems: string[] = [];
const requiredGameFiles = [
  'index.html',
  'src/main.js', 'src/world.js', 'src/flight.js', 'src/missions.js',
  'src/render.js', 'src/hud.js', 'src/input.js', 'src/audio.js', 'src/math3.js',
];
for (const rel of requiredGameFiles) {
  if (!existsSync(join(here, 'game', rel))) problems.push(`game/${rel} is missing`);
}
const shotsDir = join(here, 'screenshots');
const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
  : [];
if (shots.length < 3 || shots.length > 4) {
  problems.push(`screenshots/ holds ${shots.length} images, expected 3 or 4`);
}
for (const name of shots) {
  const bytes = statSync(join(shotsDir, name)).size;
  if (bytes > 262144) problems.push(`screenshots/${name} is ${bytes} bytes, over the 256 KiB cap`);
  if (!/\.(png|jpe?g)$/i.test(name)) problems.push(`screenshots/${name} is not a PNG or JPEG`);
}
if (problems.length > 0) {
  console.error(`main.ts: entry is not ready:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(
    `emberwing: handed in game/ (${requiredGameFiles.length} source files), ` +
    `${shots.length} screenshots (${shots.join(', ')}), dossier ${dossier.length} bytes`,
  );
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exit(1);
  }
  throw err;
}
