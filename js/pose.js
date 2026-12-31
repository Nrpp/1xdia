// Detector de postura MediaPipe (en el propio móvil; ningún fotograma sale del dispositivo).
// En la APK va incluido (funciona sin internet); en la web se carga del CDN.
const VERSION = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const CDN_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const LOCAL = new URL('../vendor/mediapipe', import.meta.url).href;

let promise = null;

async function sources() {
  try {
    const r = await fetch(`${LOCAL}/pose_landmarker_lite.task`, { method: 'HEAD' });
    if (r.ok) return { lib: `${LOCAL}/vision_bundle.mjs`, wasm: `${LOCAL}/wasm`, model: `${LOCAL}/pose_landmarker_lite.task` };
  } catch {}
  return { lib: `${CDN}/vision_bundle.mjs`, wasm: `${CDN}/wasm`, model: CDN_MODEL };
}

export function loadLandmarker() {
  if (promise) return promise;
  promise = (async () => {
    const src = await sources();
    const vision = await import(/* @vite-ignore */ src.lib);
    const fileset = await vision.FilesetResolver.forVisionTasks(src.wasm);
    const make = (delegate) =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: src.model, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try { return await make('GPU'); } catch { return await make('CPU'); }
  })();
  promise.catch(() => (promise = null));
  return promise;
}

const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [0, 11], [0, 12],
];

/** Dibuja el esqueleto. mirror = la imagen está volteada horizontalmente. */
export function drawSkeleton(ctx, lm, W, H, color = '#39ff88', mirror = false) {
  if (!lm) return;
  const X = (p) => (mirror ? 1 - p.x : p.x) * W;
  ctx.save();
  ctx.lineWidth = Math.max(3, W / 150);
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  for (const [a, b] of CONNECTIONS) {
    const p = lm[a], q = lm[b];
    if (!p || !q || (p.visibility ?? 1) < 0.4 || (q.visibility ?? 1) < 0.4) continue;
    ctx.beginPath();
    ctx.moveTo(X(p), p.y * H);
    ctx.lineTo(X(q), q.y * H);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.shadowBlur = 0;
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const p = lm[i];
    if (!p || (p.visibility ?? 1) < 0.4) continue;
    ctx.beginPath();
    ctx.arc(X(p), p.y * H, ctx.lineWidth, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
