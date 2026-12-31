import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RepCounter, HoldCounter, angle, LM } from '../js/counters.js';

const P = (x, y, visibility = 0.99) => ({ x, y, visibility });

function blank() {
  return Array.from({ length: 33 }, () => P(0.5, 0.5, 0.1));
}

/** Pose lateral de flexión (lado izquierdo visible) con ángulo de codo `deg`. */
function pushupPose(deg, hipOffset = 0) {
  const lm = blank();
  const E = { x: 0.4, y: 0.6 };
  const S = { x: E.x, y: E.y - 0.12 };
  const rad = (deg * Math.PI) / 180;
  // vector E->S apunta hacia arriba (0,-1); rotamos `deg` para la muñeca
  const W = { x: E.x + Math.sin(rad) * 0.12, y: E.y - Math.cos(rad) * 0.12 };
  lm[LM.L_SHOULDER] = P(S.x, S.y);
  lm[LM.L_ELBOW] = P(E.x, E.y);
  lm[LM.L_WRIST] = P(W.x, W.y);
  lm[LM.L_HIP] = P(0.65, S.y + hipOffset);
  lm[LM.L_KNEE] = P(0.78, S.y);
  lm[LM.L_ANKLE] = P(0.9, S.y);
  return lm;
}

function squatPose(kneeDeg) {
  const lm = blank();
  const K = { x: 0.5, y: 0.7 };
  const A = { x: 0.5, y: 0.9 };
  const rad = (kneeDeg * Math.PI) / 180;
  const H = { x: K.x - Math.sin(rad) * 0.2, y: K.y + Math.cos(rad) * 0.2 };
  lm[LM.L_HIP] = P(H.x, H.y);
  lm[LM.L_KNEE] = P(K.x, K.y);
  lm[LM.L_ANKLE] = P(A.x, A.y);
  lm[LM.L_SHOULDER] = P(H.x + 0.05, H.y - 0.25);
  return lm;
}

function run(counter, frames) {
  const events = [];
  for (const f of frames) {
    const r = counter.update(f);
    if (r.event) events.push(r.event);
  }
  return events;
}

const sweep = (from, to, steps) => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

test('angle básico', () => {
  assert.equal(Math.round(angle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })), 90);
  assert.equal(Math.round(angle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })), 180);
});

test('pose sintética genera el ángulo esperado', () => {
  const lm = pushupPose(90);
  assert.equal(Math.round(angle(lm[LM.L_SHOULDER], lm[LM.L_ELBOW], lm[LM.L_WRIST])), 90);
});

test('cuenta flexiones completas', () => {
  const c = new RepCounter('pushups');
  const oneRep = [...sweep(170, 70, 10), ...sweep(70, 170, 10)];
  const frames = [...oneRep, ...oneRep, ...oneRep].map((d) => pushupPose(d));
  const ev = run(c, frames);
  assert.equal(c.reps, 3);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 3);
  assert.ok(ev.every((e) => e.quality >= 90), 'buena técnica = calidad alta');
});

test('flexión a medias no cuenta y avisa', () => {
  const c = new RepCounter('pushups');
  const frames = [...sweep(170, 115, 8), ...sweep(115, 170, 8)].map((d) => pushupPose(d));
  const ev = run(c, frames);
  assert.equal(c.reps, 0);
  assert.equal(ev[0]?.type, 'partial');
});

test('detecta cadera hundida', () => {
  const c = new RepCounter('pushups');
  const frames = [...sweep(170, 70, 10), ...sweep(70, 170, 10)].map((d) => pushupPose(d, d < 160 ? 0.12 : 0));
  const ev = run(c, frames);
  assert.equal(c.reps, 1);
  assert.deepEqual(ev[0].issues, ['hips_sag']);
  assert.ok(ev[0].quality < 90);
});

test('no cuenta si no empieza desde arriba', () => {
  const c = new RepCounter('pushups');
  const frames = [...sweep(100, 70, 5), ...sweep(70, 120, 5)].map((d) => pushupPose(d));
  run(c, frames);
  assert.equal(c.reps, 0);
});

test('ignora fotogramas con poca visibilidad', () => {
  const c = new RepCounter('pushups');
  const lm = pushupPose(170).map((p) => ({ ...p, visibility: 0.1 }));
  const r = c.update(lm);
  assert.equal(r.value, null);
  assert.match(r.feedback, /No te veo/);
});

test('cuenta sentadillas', () => {
  const c = new RepCounter('squats');
  const rep = [...sweep(175, 80, 10), ...sweep(80, 175, 10)];
  run(c, [...rep, ...rep].map((d) => squatPose(d)));
  assert.equal(c.reps, 2);
});

test('plancha: solo suma tiempo con el cuerpo recto', () => {
  const h = new HoldCounter();
  const straight = pushupPose(170);
  let t = 0;
  for (let i = 0; i < 31; i++) h.update(straight, (t = i * 100));
  assert.ok(Math.abs(h.seconds - 3) < 0.15, `seconds=${h.seconds}`);
  const sag = pushupPose(170, 0.15);
  for (let i = 31; i < 61; i++) h.update(sag, i * 100);
  assert.ok(Math.abs(h.seconds - 3) < 0.15);
});
