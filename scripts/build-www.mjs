// Prepara www/ (lo que va dentro de la APK): app + supabase-js + MediaPipe (offline).
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'vendor/mediapipe/wasm'), { recursive: true });
for (const f of ['index.html', 'css', 'js', 'icons']) cpSync(join(root, f), join(out, f), { recursive: true });
cpSync(join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), join(out, 'vendor/supabase.js'));
const mp = join(root, 'node_modules/@mediapipe/tasks-vision');
cpSync(join(mp, 'vision_bundle.mjs'), join(out, 'vendor/mediapipe/vision_bundle.mjs'));
cpSync(join(mp, 'wasm'), join(out, 'vendor/mediapipe/wasm'), { recursive: true });
const cache = join(root, '.cache/pose_landmarker_lite.task');
if (!existsSync(cache)) {
  mkdirSync(dirname(cache), { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error('No se pudo descargar el modelo: ' + res.status);
  writeFileSync(cache, Buffer.from(await res.arrayBuffer()));
}
cpSync(cache, join(out, 'vendor/mediapipe/pose_landmarker_lite.task'));
console.log('www/ listo');
