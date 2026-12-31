import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

const ch = { start_date: '2026-01-01', increment: 1, timezone: 'Europe/Madrid' };
const sub = (day, done = day, extra = {}) => ({ id: 's' + day, day, reps_required: day, reps_done: done, late: false, ...extra });

test('día del reto y flexiones que tocan', () => {
  assert.equal(L.dayNumber('2026-01-01', '2026-01-01'), 1);
  assert.equal(L.dayNumber('2026-01-01', '2026-02-01'), 32);
  assert.equal(L.required(15), 15);
  assert.equal(L.required(15, 2), 30);
  assert.equal(L.dateOfDay('2026-01-30', 3), '2026-02-01');
});

test('al día: sin deuda y racha completa', () => {
  const s = L.memberStatus({ challenge: ch, subs: [sub(1), sub(2), sub(3), sub(4), sub(5)], today: '2026-01-05' });
  assert.equal(s.todayN, 5);
  assert.equal(s.doneToday, true);
  assert.equal(s.debt, 0);
  assert.equal(s.streak, 5);
  assert.equal(s.total, 15);
  assert.equal(s.pendingTotal, 0);
});

test('deuda acumulada por días fallados', () => {
  const s = L.memberStatus({ challenge: ch, subs: [sub(1), sub(2), sub(4)], today: '2026-01-06' });
  assert.deepEqual(s.missed, [3, 5]);
  assert.equal(s.debt, 8);
  assert.equal(s.doneToday, false);
  assert.equal(s.pendingTotal, 6 + 8);
  assert.equal(s.streak, 0, 'ayer (día 5) no se hizo');
});

test('recuperar un día tarde quita deuda pero no suma racha', () => {
  const s = L.memberStatus({ challenge: ch, subs: [sub(1), sub(2), sub(3, 3, { late: true }), sub(4)], today: '2026-01-04' });
  assert.equal(s.debt, 0);
  assert.equal(s.streak, 1);
});

test('hacer menos de las exigidas no completa el día', () => {
  const s = L.memberStatus({ challenge: ch, subs: [sub(1), sub(2, 1)], today: '2026-01-03' });
  assert.deepEqual(s.missed, [2]);
});

test('votos: rechazado si hay más 🚩 que 👍', () => {
  assert.equal(L.isRejected([{ vote: -1 }]), true);
  assert.equal(L.isRejected([{ vote: -1 }, { vote: 1 }]), false);
  assert.equal(L.isRejected([{ vote: -1 }, { vote: -1 }, { vote: 1 }]), true);
  const s = L.memberStatus({ challenge: ch, subs: [sub(1), sub(2)], votesBySub: { s2: [{ vote: -1 }] }, today: '2026-01-03' });
  assert.deepEqual(s.missed, [2]);
  assert.equal(s.total, 1);
});

test('quien se une tarde no arrastra deuda anterior', () => {
  const s = L.memberStatus({ challenge: ch, subs: [sub(5)], today: '2026-01-06', firstDay: 5 });
  assert.equal(s.debt, 0);
});

test('reto que aún no ha empezado', () => {
  const s = L.memberStatus({ challenge: ch, subs: [], today: '2025-12-30' });
  assert.ok(s.todayN < 1);
  assert.equal(s.debt, 0);
  assert.equal(s.doneToday, false);
});

test('ranking: menos deuda, luego más total', () => {
  const r = L.ranking([
    { name: 'A', status: { debt: 5, total: 100, streak: 0 } },
    { name: 'B', status: { debt: 0, total: 50, streak: 3 } },
    { name: 'C', status: { debt: 0, total: 80, streak: 1 } },
  ]);
  assert.deepEqual(r.map((x) => x.name), ['C', 'B', 'A']);
});

test('acumulado y día para llegar a 1000', () => {
  assert.equal(L.cumulative(10), 55);
  assert.equal(L.dayToReach(1000), 45);
});

test('palabras en singular/plural', () => {
  assert.equal(L.repsWord('pushups', 1), 'flexión');
  assert.equal(L.repsWord('pushups', 2), 'flexiones');
});
