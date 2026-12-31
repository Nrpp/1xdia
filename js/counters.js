// Lógica pura de conteo de repeticiones y evaluación de técnica a partir de
// los 33 puntos (landmarks) de MediaPipe Pose. Sin DOM: se testea en Node.
//
// Coordenadas normalizadas: x,y en [0,1] (y crece hacia abajo), visibility 0..1.

export const LM = {
  NOSE: 0,
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_ELBOW: 13, R_ELBOW: 14,
  L_WRIST: 15, R_WRIST: 16,
  L_HIP: 23, R_HIP: 24,
  L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
};

const SIDE = {
  left: { s: LM.L_SHOULDER, e: LM.L_ELBOW, w: LM.L_WRIST, h: LM.L_HIP, k: LM.L_KNEE, a: LM.L_ANKLE },
  right: { s: LM.R_SHOULDER, e: LM.R_ELBOW, w: LM.R_WRIST, h: LM.R_HIP, k: LM.R_KNEE, a: LM.R_ANKLE },
};

const MIN_VIS = 0.5;

/** Ángulo ABC en grados (vértice en B). */
export function angle(a, b, c) {
  const abx = a.x - b.x, aby = a.y - b.y;
  const cbx = c.x - b.x, cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (!mag) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, dot / mag))) * 180) / Math.PI;
}

const vis = (p) => (p && p.visibility != null ? p.visibility : 1);

function sideVisibility(lm, side, keys) {
  return keys.reduce((acc, k) => acc + vis(lm[SIDE[side][k]]), 0) / keys.length;
}

/** Elige el lado del cuerpo mejor visto por la cámara. */
function bestSide(lm, keys) {
  const l = sideVisibility(lm, 'left', keys);
  const r = sideVisibility(lm, 'right', keys);
  return l >= r ? { side: 'left', v: l } : { side: 'right', v: r };
}

/** Distancia (con signo) del punto p a la recta a-b, positiva si p está por debajo (y mayor). */
function signedOffsetBelowLine(a, b, p) {
  if (Math.abs(b.x - a.x) < 1e-6) return 0;
  const t = (p.x - a.x) / (b.x - a.x);
  const yOnLine = a.y + t * (b.y - a.y);
  return p.y - yOnLine;
}

// ---------------------------------------------------------------------------
// Métricas por ejercicio. Cada métrica devuelve:
//   { ok, value, issues: [codigos], msg? }
// donde `value` es ALTO en la posición de reposo (arriba) y BAJO en el punto
// de máximo esfuerzo (abajo). Así un único contador sirve para todo.
// ---------------------------------------------------------------------------

export const ISSUE_TEXT = {
  hips_sag: 'Cadera hundida: aprieta abdomen',
  hips_high: 'Cadera muy alta: baja el culo',
  lean: 'Pecho arriba, espalda recta',
  shallow: 'Baja más',
  not_visible: 'No te veo bien: ajusta la cámara',
  elbows: 'Codos bajo los hombros',
};

const METRICS = {
  pushups(lm) {
    const { side, v } = bestSide(lm, ['s', 'e', 'w', 'h']);
    if (v < MIN_VIS) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const S = SIDE[side];
    const value = angle(lm[S.s], lm[S.e], lm[S.w]);
    const issues = [];
    // Línea del cuerpo: hombro-cadera-tobillo (o rodilla si no se ve el tobillo)
    const foot = vis(lm[S.a]) >= MIN_VIS ? lm[S.a] : vis(lm[S.k]) >= MIN_VIS ? lm[S.k] : null;
    if (foot) {
      const body = angle(lm[S.s], lm[S.h], foot);
      if (body < 155) {
        const off = signedOffsetBelowLine(lm[S.s], foot, lm[S.h]);
        issues.push(off > 0 ? 'hips_sag' : 'hips_high');
      }
    }
    return { ok: true, value, issues };
  },

  squats(lm) {
    const { side, v } = bestSide(lm, ['h', 'k', 'a', 's']);
    if (v < MIN_VIS) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const S = SIDE[side];
    const value = angle(lm[S.h], lm[S.k], lm[S.a]);
    const issues = [];
    // Inclinación del tronco respecto a la vertical
    const dx = lm[S.s].x - lm[S.h].x;
    const dy = lm[S.h].y - lm[S.s].y;
    const lean = (Math.atan2(Math.abs(dx), Math.max(1e-6, dy)) * 180) / Math.PI;
    if (lean > 55) issues.push('lean');
    return { ok: true, value, issues };
  },

  lunges(lm) {
    // Se usa la rodilla más flexionada (la delantera)
    const l = sideVisibility(lm, 'left', ['h', 'k', 'a']);
    const r = sideVisibility(lm, 'right', ['h', 'k', 'a']);
    if (Math.max(l, r) < MIN_VIS) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const angs = [];
    if (l >= MIN_VIS * 0.8) angs.push(angle(lm[LM.L_HIP], lm[LM.L_KNEE], lm[LM.L_ANKLE]));
    if (r >= MIN_VIS * 0.8) angs.push(angle(lm[LM.R_HIP], lm[LM.R_KNEE], lm[LM.R_ANKLE]));
    const value = Math.min(...angs);
    const S = SIDE[l >= r ? 'left' : 'right'];
    const issues = [];
    const dx = lm[S.s].x - lm[S.h].x;
    const dy = lm[S.h].y - lm[S.s].y;
    const lean = (Math.atan2(Math.abs(dx), Math.max(1e-6, dy)) * 180) / Math.PI;
    if (lean > 35) issues.push('lean');
    return { ok: true, value, issues };
  },

  situps(lm) {
    const { side, v } = bestSide(lm, ['s', 'h', 'k']);
    if (v < MIN_VIS) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const S = SIDE[side];
    const value = angle(lm[S.s], lm[S.h], lm[S.k]);
    return { ok: true, value, issues: [] };
  },

  jacks(lm) {
    const need = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_WRIST, LM.R_WRIST, LM.L_ANKLE, LM.R_ANKLE];
    if (need.some((i) => vis(lm[i]) < MIN_VIS)) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const shoulderW = Math.abs(lm[LM.L_SHOULDER].x - lm[LM.R_SHOULDER].x) || 0.1;
    const shoulderY = (lm[LM.L_SHOULDER].y + lm[LM.R_SHOULDER].y) / 2;
    const wristY = (lm[LM.L_WRIST].y + lm[LM.R_WRIST].y) / 2;
    const hipY = vis(lm[LM.L_HIP]) >= MIN_VIS ? (lm[LM.L_HIP].y + lm[LM.R_HIP].y) / 2 : shoulderY + shoulderW * 2;
    const torso = Math.max(0.05, hipY - shoulderY);
    // Brazos: 0 = manos en cadera, 1 = manos por encima de la cabeza
    const arms = Math.max(0, Math.min(1, (hipY - wristY) / (torso * 1.8)));
    // Piernas: separación de tobillos relativa al ancho de hombros
    const feet = Math.abs(lm[LM.L_ANKLE].x - lm[LM.R_ANKLE].x) / shoulderW;
    const legs = Math.max(0, Math.min(1, (feet - 0.8) / 1.0));
    const open = arms * 0.6 + legs * 0.4;
    return { ok: true, value: 180 * (1 - open), issues: [] };
  },

  plank(lm) {
    const { side, v } = bestSide(lm, ['s', 'h', 'a']);
    if (v < MIN_VIS) return { ok: false, msg: ISSUE_TEXT.not_visible };
    const S = SIDE[side];
    const body = angle(lm[S.s], lm[S.h], lm[S.a]);
    // Cuerpo horizontal (hombro y tobillo a alturas parecidas en relación a la longitud)
    const len = Math.hypot(lm[S.s].x - lm[S.a].x, lm[S.s].y - lm[S.a].y);
    const horizontal = Math.abs(lm[S.s].y - lm[S.a].y) < len * 0.5;
    const issues = [];
    if (body < 160) {
      const off = signedOffsetBelowLine(lm[S.s], lm[S.a], lm[S.h]);
      issues.push(off > 0 ? 'hips_sag' : 'hips_high');
    }
    return { ok: true, value: body, issues, holding: horizontal && issues.length === 0 };
  },
};

// Umbrales: top = se considera arriba/reposo; bottom = profundidad válida.
export const THRESHOLDS = {
  pushups: { top: 150, bottom: 95, partialMargin: 25 },
  squats: { top: 160, bottom: 100, partialMargin: 25 },
  lunges: { top: 155, bottom: 105, partialMargin: 20 },
  situps: { top: 115, bottom: 70, partialMargin: 15 },
  jacks: { top: 120, bottom: 50, partialMargin: 30 },
};

/**
 * Contador de repeticiones basado en fases con histéresis.
 * update() devuelve { reps, phase, value, feedback, event } donde event puede ser
 * { type: 'rep', quality, issues } | { type: 'partial' } | null.
 */
export class RepCounter {
  constructor(exerciseId, opts = {}) {
    if (!METRICS[exerciseId] || exerciseId === 'plank') throw new Error('Ejercicio sin contador de reps: ' + exerciseId);
    this.ex = exerciseId;
    this.metric = METRICS[exerciseId];
    this.th = { ...THRESHOLDS[exerciseId], ...opts };
    this.alpha = opts.alpha ?? 0.55; // suavizado EMA
    this.reset();
  }

  reset() {
    this.reps = 0;
    this.perfect = 0;
    this.partials = 0;
    this.phase = 'top';
    this.armed = false; // hay que empezar desde arriba
    this.smoothed = null;
    this.minInRep = 999;
    this.repIssues = new Set();
    this.qualities = [];
    this.lastFeedback = '';
  }

  update(landmarks) {
    const m = this.metric(landmarks);
    if (!m.ok) {
      return { reps: this.reps, phase: this.phase, value: null, feedback: m.msg, event: null };
    }
    this.smoothed = this.smoothed == null ? m.value : this.alpha * m.value + (1 - this.alpha) * this.smoothed;
    const v = this.smoothed;
    const { top, bottom, partialMargin } = this.th;
    let event = null;
    let feedback = '';

    if (!this.armed) {
      if (v >= top) {
        this.armed = true;
        feedback = '¡Listo! Empieza';
      } else {
        return { reps: this.reps, phase: 'setup', value: v, feedback: 'Colócate en posición inicial', event: null };
      }
    }

    // Durante la repetición acumulamos fallos de técnica
    if (v < top - 10) m.issues.forEach((i) => this.repIssues.add(i));

    if (this.phase === 'top') {
      this.minInRep = Math.min(this.minInRep, v);
      if (v <= bottom) {
        this.phase = 'bottom';
      } else if (v >= top && this.minInRep < top - partialMargin) {
        // Ha bajado algo pero no lo suficiente y ha vuelto arriba
        this.partials++;
        event = { type: 'partial' };
        feedback = ISSUE_TEXT.shallow;
        this.minInRep = 999;
        this.repIssues.clear();
      } else if (v >= top) {
        this.minInRep = 999;
        this.repIssues.clear();
      }
    } else if (this.phase === 'bottom') {
      this.minInRep = Math.min(this.minInRep, v);
      if (v >= top) {
        this.reps++;
        const issues = [...this.repIssues];
        // Calidad: 100 menos penalizaciones, + bonus por profundidad extra
        const depthBonus = Math.max(0, Math.min(10, (bottom - this.minInRep) / 2));
        const quality = Math.max(30, Math.min(100, Math.round(90 + depthBonus - issues.length * 25)));
        if (quality >= 90) this.perfect++;
        this.qualities.push(quality);
        event = { type: 'rep', quality, issues };
        feedback = issues.length ? ISSUE_TEXT[issues[0]] : quality >= 95 ? '¡Perfecta!' : '¡Bien!';
        this.phase = 'top';
        this.minInRep = 999;
        this.repIssues.clear();
      }
    }

    if (!feedback && m.issues.length && v < top - 10) feedback = ISSUE_TEXT[m.issues[0]];
    if (feedback) this.lastFeedback = feedback;
    return { reps: this.reps, phase: this.phase, value: v, feedback, event };
  }

  get avgQuality() {
    if (!this.qualities.length) return 0;
    return Math.round(this.qualities.reduce((a, b) => a + b, 0) / this.qualities.length);
  }
}

/** Contador de tiempo para ejercicios isométricos (plancha). */
export class HoldCounter {
  constructor() {
    this.reset();
  }
  reset() {
    this.seconds = 0;
    this.goodFrames = 0;
    this.totalFrames = 0;
    this.lastT = null;
    this.holding = false;
  }
  /** t en milisegundos. */
  update(landmarks, t) {
    const m = METRICS.plank(landmarks);
    const dt = this.lastT == null ? 0 : Math.min(0.5, (t - this.lastT) / 1000);
    this.lastT = t;
    if (!m.ok) {
      this.holding = false;
      return { seconds: this.seconds, holding: false, feedback: m.msg };
    }
    this.totalFrames++;
    this.holding = !!m.holding;
    if (this.holding) {
      this.goodFrames++;
      this.seconds += dt;
    }
    const feedback = m.issues.length ? ISSUE_TEXT[m.issues[0]] : this.holding ? '¡Aguanta!' : 'Ponte en plancha';
    return { seconds: this.seconds, holding: this.holding, feedback };
  }
  get avgQuality() {
    return this.totalFrames ? Math.round((this.goodFrames / this.totalFrames) * 100) : 0;
  }
}

export function createCounter(exerciseId) {
  return exerciseId === 'plank' ? new HoldCounter() : new RepCounter(exerciseId);
}
