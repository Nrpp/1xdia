// Lógica pura del reto (sin DOM ni red): se testea con node --test.

export const EXERCISES = {
  pushups: { name: 'Flexiones', one: 'flexión', many: 'flexiones', emoji: '💪' },
  squats: { name: 'Sentadillas', one: 'sentadilla', many: 'sentadillas', emoji: '🦵' },
  situps: { name: 'Abdominales', one: 'abdominal', many: 'abdominales', emoji: '🔥' },
};

export const repsWord = (exercise, n) => (n === 1 ? EXERCISES[exercise]?.one : EXERCISES[exercise]?.many) || 'reps';

/** Fecha 'YYYY-MM-DD' en una zona horaria (por defecto la del reto). */
export function dateIn(timeZone = 'Europe/Madrid', d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Número de día del reto (1 = día de inicio). <1 si aún no ha empezado. */
export function dayNumber(startDate, today) {
  return daysBetween(startDate, today) + 1;
}

export function required(day, increment = 1) {
  return Math.max(1, day) * increment;
}

/** Fecha del día N del reto. */
export function dateOfDay(startDate, day) {
  return addDays(startDate, day - 1);
}

/**
 * Un envío no cuenta si los demás lo marcan como no válido:
 * hace falta al menos un 🚩 y más 🚩 que 👍.
 */
export function isRejected(votes = []) {
  const down = votes.filter((v) => v.vote === -1).length;
  const up = votes.filter((v) => v.vote === 1).length;
  return down >= 1 && down > up;
}

/** Un envío completa su día si llega a las reps exigidas y no ha sido rechazado. */
export function completes(sub, votes = []) {
  return sub.reps_done >= sub.reps_required && !isRejected(votes);
}

/**
 * Estado de un miembro.
 * - subs: envíos del miembro ({ day, reps_done, reps_required, late, id })
 * - votesBySub: { [submissionId]: votes[] }
 * - firstDay: primer día que le cuenta (si se unió tarde)
 */
export function memberStatus({ challenge, subs, votesBySub = {}, today, firstDay = 1 }) {
  const todayN = dayNumber(challenge.start_date, today);
  const inc = challenge.increment || 1;
  const byDay = new Map(subs.map((s) => [s.day, s]));
  const done = (d) => {
    const s = byDay.get(d);
    return !!s && completes(s, votesBySub[s.id]);
  };
  const missed = [];
  for (let d = Math.max(1, firstDay); d < todayN; d++) if (!done(d)) missed.push(d);
  const debt = missed.reduce((a, d) => a + required(d, inc), 0);
  const doneToday = todayN >= 1 && done(todayN);

  // Racha: días seguidos completados A TIEMPO, contando hacia atrás desde hoy (o ayer si hoy aún no)
  let streak = 0;
  for (let d = doneToday ? todayN : todayN - 1; d >= 1; d--) {
    const s = byDay.get(d);
    if (s && !s.late && completes(s, votesBySub[s.id])) streak++;
    else break;
  }
  const total = subs.filter((s) => !isRejected(votesBySub[s.id])).reduce((a, s) => a + s.reps_done, 0);
  const daysDone = subs.filter((s) => completes(s, votesBySub[s.id])).length;
  return {
    todayN,
    todayRequired: required(todayN, inc),
    doneToday,
    missed,
    debt,
    streak,
    total,
    daysDone,
    pendingTotal: (doneToday ? 0 : required(todayN, inc)) + debt,
  };
}

/** Clasificación: menos deuda primero, luego más reps totales, luego más racha. */
export function ranking(rows) {
  return [...rows].sort((a, b) => a.status.debt - b.status.debt || b.status.total - a.status.total || b.status.streak - a.status.streak);
}

/** Total de reps que habrá hecho alguien que cumpla hasta el día N: N(N+1)/2 * inc. */
export function cumulative(day, increment = 1) {
  return ((day * (day + 1)) / 2) * increment;
}

/** Día en que el que vaya al día llegará a `target` reps acumuladas. */
export function dayToReach(target, increment = 1) {
  let d = 1;
  while (cumulative(d, increment) < target) d++;
  return d;
}

/** Día del reto en que un miembro se unió (para no meterle deuda de antes). */
export function joinDay(challenge, joinedAtIso) {
  const joined = dateIn(challenge.timezone || 'Europe/Madrid', new Date(joinedAtIso));
  return Math.max(1, dayNumber(challenge.start_date, joined));
}
