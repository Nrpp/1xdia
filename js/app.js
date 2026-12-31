// 1xdía — reto entre amigos: cada día una flexión más, demostrado en vídeo.
import * as db from './db.js';
import * as L from './logic.js';
import * as native from './native.js';
import { Studio, pickMime } from './studio.js';
import { loadLandmarker } from './pose.js';

const app = document.getElementById('app');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SETTINGS_KEY = '1xdia-settings';
const settings = Object.assign({ reminder: '19:00', lateReminder: true, voice: true, ai: true, challengeId: null }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

let me = null; // perfil
let challenges = [];
let current = null; // reto seleccionado
let data = null; // { members, subs, votes }
let tab = 'today';
let studio = null;

// ====================================================================== Utilidades UI
function toast(text, ms = 2800) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

function modal(html) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'backdrop';
    wrap.innerHTML = `<div class="sheet">${html}</div>`;
    $('#modals').appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('show'));
    const close = (v) => { wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 200); resolve(v); };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-value]');
      if (b) {
        const form = {};
        $$('input,select,textarea', wrap).forEach((i) => (form[i.name || i.id] = i.type === 'checkbox' ? i.checked : i.value));
        return close(b.dataset.value ? { value: b.dataset.value, form } : null);
      }
      if (e.target === wrap) close(null);
    });
  });
}

function busy(text = 'Cargando…') {
  app.innerHTML = `<div class="center-screen"><div class="spinner"></div><p class="muted">${esc(text)}</p></div>`;
}

const today = () => L.dateIn(current?.timezone || 'Europe/Madrid');
const exWord = (n) => L.repsWord(current?.exercise || 'pushups', n);

// ====================================================================== Arranque
async function boot() {
  busy();
  try {
    const s = await db.session();
    if (!s) return authScreen();
    me = (await db.myProfile()) || (await db.ensureProfile());
    await loadChallenges();
    db.cleanupOldVideos().catch(() => {});
  } catch (e) {
    app.innerHTML = `<div class="center-screen"><div class="big">📡</div><p>${esc(db.translate(e.message))}</p><button class="btn primary" id="retry">Reintentar</button></div>`;
    $('#retry').onclick = boot;
  }
}

async function loadChallenges() {
  challenges = await db.myChallenges();
  if (!challenges.length) return noChallengeScreen();
  current = challenges.find((c) => c.id === settings.challengeId) || challenges[0];
  settings.challengeId = current.id;
  saveSettings();
  await refresh();
}

async function refresh(showBusy = false) {
  if (showBusy) busy();
  data = await db.loadChallenge(current.id);
  render();
  scheduleReminders();
}

// ====================================================================== Cuenta
function authScreen(mode = 'signup') {
  app.innerHTML = `
  <div class="auth">
    <div class="logo">1x<span>día</span></div>
    <p class="lead">Cada día, una flexión más.<br>Con tus amigos y demostrado en vídeo.</p>
    <div class="seg">
      <button data-mode="signup" class="${mode === 'signup' ? 'on' : ''}">Crear cuenta</button>
      <button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Entrar</button>
    </div>
    <form id="auth-form">
      ${mode === 'signup' ? '<input class="input" name="name" placeholder="Tu nombre (lo verán tus amigos)" maxlength="30" required>' : ''}
      <input class="input" name="email" type="email" placeholder="Email" autocomplete="email" required>
      <input class="input" name="password" type="password" placeholder="Contraseña (mín. 6)" minlength="6" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required>
      <button class="btn primary block" type="submit">${mode === 'signup' ? 'Crear cuenta' : 'Entrar'}</button>
    </form>
    <p class="muted small">Tu email solo sirve para entrar. Tus amigos solo ven tu nombre.</p>
  </div>`;
  $$('[data-mode]').forEach((b) => (b.onclick = () => authScreen(b.dataset.mode)));
  $('#auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true;
    try {
      if (mode === 'signup') {
        const r = await db.signUp(f.email.trim(), f.password, f.name.trim());
        if (!r.session) {
          toast('Te hemos enviado un email: confírmalo y luego entra', 6000);
          return authScreen('login');
        }
      } else {
        await db.signIn(f.email.trim(), f.password);
      }
      boot();
    } catch (err) {
      toast(err.message, 4000);
      btn.disabled = false;
    }
  };
}

// ====================================================================== Sin reto
function noChallengeScreen() {
  app.innerHTML = `
  <div class="auth">
    <div class="logo">1x<span>día</span></div>
    <h2>¡Hola, ${esc(me.name)}!</h2>
    <p class="lead">Crea el reto y pasa el código a tus amigos, o únete al suyo.</p>
    <button class="btn primary block" id="create">➕ Crear un reto</button>
    <div class="or">o</div>
    <form id="join" class="row">
      <input class="input code" name="code" placeholder="CÓDIGO" maxlength="6" autocapitalize="characters" required>
      <button class="btn" type="submit">Unirme</button>
    </form>
    <button class="link" id="logout">Cerrar sesión</button>
  </div>`;
  $('#create').onclick = createChallengeFlow;
  $('#join').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const c = await db.joinChallenge(new FormData(e.target).get('code'));
      settings.challengeId = c.id;
      saveSettings();
      toast(`¡Dentro de "${c.name}"! 💪`);
      loadChallenges();
    } catch (err) { toast(err.message, 4000); }
  };
  $('#logout').onclick = async () => { await db.signOut(); authScreen('login'); };
}

async function createChallengeFlow() {
  const t = L.dateIn();
  const r = await modal(`
    <h2>Nuevo reto</h2>
    <label class="field">Nombre<input class="input" name="name" value="Reto 1xdía" maxlength="40"></label>
    <label class="field">Ejercicio
      <select class="input" name="exercise">${Object.entries(L.EXERCISES).map(([k, e]) => `<option value="${k}">${e.emoji} ${e.name}</option>`).join('')}</select></label>
    <label class="field">Empieza el día<input class="input" name="start" type="date" value="${t}"></label>
    <label class="field">Cuántas más cada día
      <select class="input" name="increment"><option value="1">+1 (día 1 = 1, día 2 = 2…)</option><option value="2">+2</option><option value="5">+5</option></select></label>
    <button class="btn primary block" data-value="ok">Crear reto</button>
    <button class="btn ghost block" data-value="">Cancelar</button>`);
  if (!r) return;
  try {
    const c = await db.createChallenge({ name: r.form.name.trim() || 'Reto 1xdía', start: r.form.start || t, exercise: r.form.exercise, increment: Number(r.form.increment) || 1 });
    settings.challengeId = c.id;
    saveSettings();
    await loadChallenges();
    shareCode();
  } catch (err) { toast(err.message, 4000); }
}

async function shareCode() {
  const text = `Únete a mi reto "${current.name}" en 1xdía 💪 Cada día una ${L.EXERCISES[current.exercise].one} más. Código: ${current.code}`;
  const shared = await native.share({ title: '1xdía', text });
  if (!shared) {
    try { await navigator.clipboard.writeText(text); toast('Mensaje copiado: pégalo en vuestro grupo'); }
    catch { modal(`<h3>Código del reto</h3><div class="big-code">${current.code}</div><button class="btn primary block" data-value="ok">Vale</button>`); }
  }
}

// ====================================================================== Estado de todos
function statuses() {
  const t = today();
  const votesBySub = {};
  for (const v of data.votes) (votesBySub[v.submission_id] ||= []).push(v);
  return data.members.map((m) => {
    const subs = data.subs.filter((s) => s.user_id === m.user_id);
    const status = L.memberStatus({ challenge: current, subs, votesBySub, today: t, firstDay: L.joinDay(current, m.joined_at) });
    return { ...m, subs, status, isMe: m.user_id === me.id };
  });
}

// ====================================================================== Render
function render() {
  const rows = statuses();
  const mine = rows.find((r) => r.isMe);
  const body = { today: todayView, feed: feedView, ranking: rankingView, settings: settingsView }[tab](rows, mine);
  app.innerHTML = `
    <header class="top">
      <button class="challenge-pick" id="pick">${L.EXERCISES[current.exercise].emoji} ${esc(current.name)} <small>▾</small></button>
      <button class="chip" id="code" title="Invitar">👥 ${current.code}</button>
    </header>
    <main class="view">${body}</main>
    <nav class="tabs">
      ${[['today', '🎯', 'Hoy'], ['feed', '🎬', 'Vídeos'], ['ranking', '🏆', 'Ranking'], ['settings', '⚙️', 'Ajustes']]
        .map(([id, ic, lb]) => `<button data-tab="${id}" class="${tab === id ? 'on' : ''}"><span>${ic}</span>${lb}</button>`).join('')}
    </nav>`;
  $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); scrollTo(0, 0); }));
  $('#code').onclick = shareCode;
  $('#pick').onclick = pickChallenge;
  ({ today: bindToday, feed: bindFeed, ranking: () => {}, settings: bindSettings })[tab]();
}

function todayView(rows, mine) {
  const s = mine.status;
  if (s.todayN < 1) {
    return `<section class="hero"><div class="day-label">Empieza en</div><div class="day-num">${1 - s.todayN}</div><div class="day-label">día${1 - s.todayN === 1 ? '' : 's'}</div>
      <p class="muted">El reto arranca el ${new Date(current.start_date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}. Pasa el código <b>${current.code}</b> a tus amigos.</p></section>
      ${friendsToday(rows)}`;
  }
  const debtDays = s.missed;
  return `
  <section class="hero ${s.doneToday ? 'done' : ''}">
    <div class="day-label">Día</div>
    <div class="day-num">${s.todayN}</div>
    <div class="reps-today">${s.doneToday ? '✅ ¡Hecho hoy!' : `Hoy tocan <b>${s.todayRequired}</b> ${exWord(s.todayRequired)}`}</div>
    ${s.debt ? `<div class="debt">⚠️ Deuda: <b>${s.debt}</b> ${exWord(s.debt)} (día${debtDays.length > 1 ? 's' : ''} ${debtDays.slice(0, 6).join(', ')}${debtDays.length > 6 ? '…' : ''})</div>` : ''}
    <div class="streak">🔥 Racha: ${s.streak} día${s.streak === 1 ? '' : 's'} · Total: ${s.total}</div>
  </section>

  ${s.doneToday && !s.debt ? '' : `
  <section class="actions">
    <button class="btn primary big" id="rec">🎥 Grabar ${s.doneToday ? 'deuda' : 'las de hoy'}</button>
    <button class="btn secondary" id="upload">📁 Subir vídeo de la galería</button>
    <input type="file" id="file" accept="video/*" hidden>
  </section>`}

  ${friendsToday(rows)}

  <section class="card tip">
    <b>📈 Así va el reto</b>
    <p class="muted small">Si cumples hasta hoy llevarás <b>${L.cumulative(s.todayN, current.increment)}</b> ${exWord(2)} en total. Las 1000 acumuladas llegan el día ${L.dayToReach(1000, current.increment)}.</p>
  </section>`;
}

function friendsToday(rows) {
  return `<section class="card">
    <h3>Hoy</h3>
    ${rows.map((r) => {
      const s = r.status;
      const icon = s.todayN < 1 ? '⏳' : s.doneToday ? '✅' : '⏰';
      return `<div class="friend"><span class="av">${esc(r.name[0]?.toUpperCase() || '?')}</span>
        <div class="grow"><b>${esc(r.name)}${r.isMe ? ' (tú)' : ''}</b><div class="muted small">🔥 ${s.streak} · ${s.debt ? `debe ${s.debt}` : 'al día'}</div></div>
        <span class="state">${icon}</span></div>`;
    }).join('')}
    ${rows.length < 2 ? `<p class="muted small">Invita a tus amigos con el código <b>${current.code}</b> (botón 👥 arriba).</p>` : ''}
  </section>`;
}

function bindToday() {
  $('#rec')?.addEventListener('click', () => chooseDay('record'));
  $('#upload')?.addEventListener('click', () => chooseDay('upload'));
}

/** Elige qué día se graba: el de hoy o uno de deuda. */
async function chooseDay(kind) {
  const s = statuses().find((r) => r.isMe).status;
  const options = [];
  if (!s.doneToday && s.todayN >= 1) options.push({ day: s.todayN, late: false });
  for (const d of s.missed) options.push({ day: d, late: true });
  if (!options.length) return toast('¡Estás al día! 🎉');
  let pick = options[0];
  if (options.length > 1) {
    const r = await modal(`<h3>¿Qué día vas a hacer?</h3>
      <div class="list">${options.map((o, i) => `<button class="list-item" data-value="${i}"><b>Día ${o.day}</b><span>${L.required(o.day, current.increment)} ${exWord(2)}${o.late ? ' · recuperar deuda' : ' · hoy'}</span></button>`).join('')}</div>
      <button class="btn ghost block" data-value="">Cancelar</button>`);
    if (!r) return;
    pick = options[Number(r.value)];
  }
  if (kind === 'record') recordScreen(pick);
  else {
    const inp = $('#file');
    inp.onchange = () => inp.files[0] && uploadScreen(pick, inp.files[0]);
    inp.click();
  }
}

// ====================================================================== Grabar
async function recordScreen(pick) {
  const target = L.required(pick.day, current.increment);
  const ai = settings.ai && current.exercise !== 'plank';
  document.body.classList.add('fullscreen');
  app.innerHTML = `
  <div class="rec">
    <canvas id="cv"></canvas>
    <div class="rec-top"><button class="icon-btn" id="close">✕</button><div class="rec-title">Día ${pick.day} · ${target} ${exWord(target)}</div><button class="icon-btn" id="flip">🔄</button></div>
    <div class="rec-hint" id="hint">${ai ? 'Pon el móvil en el suelo, de LADO, a ~1,5 m. Que se te vea entero.' : 'Pon el móvil donde se te vea entero.'}<br><small class="muted" id="loading">${ai ? 'Cargando detector de postura…' : ''}</small></div>
    <div class="rec-bottom">
      <button class="rec-btn" id="go" disabled><i></i></button>
      <div class="muted small" id="rec-status">Preparando cámara…</div>
    </div>
  </div>`;
  const cv = $('#cv');
  let spoken = 0;
  studio = new Studio({
    canvas: cv, exercise: current.exercise, target, ai,
    label: `Día ${pick.day} · ${me.name}`,
    onRep: (n, q, issues) => {
      navigator.vibrate?.(30);
      if (!settings.voice) return;
      if (issues.length) native.speak(issues[0] === 'hips_sag' ? 'Cadera arriba' : issues[0] === 'hips_high' ? 'Baja la cadera' : 'Espalda recta');
      else if (n === target) native.speak(`¡${n}! ¡Objetivo cumplido!`);
      else native.speak(String(n));
      spoken = n;
    },
    onPartial: () => settings.voice && native.speak('Baja más'),
  });
  const close = () => { studio?.destroy(); studio = null; document.body.classList.remove('fullscreen'); render(); };
  $('#close').onclick = close;
  $('#flip').onclick = () => studio.flipCamera().catch(() => {});
  try {
    await studio.startCamera('user');
    $('#rec-status').textContent = 'Pulsa el botón rojo para grabar';
    $('#go').disabled = false;
    if (ai) studio.initAi().then((ok) => { $('#loading').textContent = ok ? '' : 'Sin detector: tus amigos contarán viendo el vídeo'; });
  } catch (e) {
    $('#rec-status').textContent = e?.name === 'NotAllowedError' ? 'Permiso de cámara denegado' : 'No se pudo abrir la cámara';
    return;
  }
  if (pickMime() === null) { $('#rec-status').textContent = 'Este móvil no permite grabar desde la app: usa "Subir vídeo"'; return; }
  let recording = false;
  $('#go').onclick = async () => {
    if (!recording) {
      // Cuenta atrás de 3 s para colocarse
      $('#go').disabled = true;
      $('#hint').hidden = true;
      for (const n of [3, 2, 1]) { $('#rec-status').textContent = `Grabando en ${n}…`; settings.voice && native.speak(String(n)); await new Promise((r) => setTimeout(r, 1000)); }
      studio.startRecording();
      settings.voice && native.speak('¡Ya!');
      recording = true;
      $('#go').disabled = false;
      $('#go').classList.add('on');
      $('#rec-status').textContent = 'Grabando… pulsa para terminar';
    } else {
      $('#go').disabled = true;
      $('#rec-status').textContent = 'Guardando…';
      const out = await studio.stopRecording();
      studio.destroy();
      studio = null;
      reviewScreen(pick, out);
    }
  };
}

async function uploadScreen(pick, file) {
  const target = L.required(pick.day, current.increment);
  document.body.classList.add('fullscreen');
  // Vídeos pequeños se pueden subir tal cual; si no, se recomprimen (y se cuentan con la IA)
  const small = file.size < 45 * 1024 * 1024;
  let analyse = settings.ai;
  if (small) {
    const r = await modal(`<h3>Vídeo de la galería</h3><p class="muted">${(file.size / 1048576).toFixed(1)} MB</p>
      <button class="btn primary block" data-value="ai">🤖 Analizar y contar con la IA</button>
      <button class="btn block" data-value="raw">Subir tal cual (más rápido)</button>
      <button class="btn ghost block" data-value="">Cancelar</button>`);
    if (!r) { document.body.classList.remove('fullscreen'); return render(); }
    if (r.value === 'raw') return reviewScreen(pick, { blob: file, aiCount: null, quality: null });
    analyse = true;
  }
  app.innerHTML = `<div class="rec"><canvas id="cv"></canvas><div class="rec-bottom"><div class="progress"><i id="pg"></i></div><div class="small" id="rec-status">${small ? 'Analizando' : 'El vídeo pesa mucho: comprimiendo'}${analyse ? ' y contando' : ''}… (tarda lo que dura el vídeo)</div></div></div>`;
  studio = new Studio({ canvas: $('#cv'), exercise: current.exercise, target, ai: analyse, label: `Día ${pick.day} · ${me.name}` });
  try {
    if (analyse) await studio.initAi();
    const out = await studio.processFile(file, (p) => ($('#pg').style.width = `${Math.round(p * 100)}%`));
    studio.destroy();
    studio = null;
    reviewScreen(pick, out);
  } catch (e) {
    toast(e.message || 'No se pudo procesar el vídeo', 4000);
    studio?.destroy();
    document.body.classList.remove('fullscreen');
    render();
  }
}

function reviewScreen(pick, out) {
  const target = L.required(pick.day, current.increment);
  const url = URL.createObjectURL(out.blob);
  const ai = out.aiCount;
  const mb = (out.blob.size / 1048576).toFixed(1);
  document.body.classList.add('fullscreen');
  app.innerHTML = `
  <div class="review">
    <video src="${url}" controls playsinline autoplay muted loop></video>
    <div class="review-panel">
      <h2>Día ${pick.day}${pick.late ? ' (recuperando)' : ''}</h2>
      ${ai != null ? `<p>🤖 La IA ha contado <b>${ai}</b> de ${target}${out.quality ? ` · técnica ${out.quality}%` : ''}</p>` : '<p class="muted">Sin conteo automático: tus amigos lo validarán viendo el vídeo.</p>'}
      <label class="field">¿Cuántas has hecho?<input class="input big-num" type="number" id="reps" min="0" max="2000" value="${ai != null ? Math.max(ai, 0) : target}"></label>
      ${ai != null && ai < target ? `<p class="warn small">La IA ha contado menos de las que tocan. Si ha fallado, pon las tuyas: tus amigos pueden marcar 🚩 el vídeo si no cuadra.</p>` : ''}
      <p class="muted small">${mb} MB · los vídeos se borran del servidor a los 21 días</p>
      <button class="btn primary block" id="send">⬆️ Subir</button>
      <button class="btn ghost block" id="discard">Repetir / descartar</button>
    </div>
  </div>`;
  $('#discard').onclick = () => { URL.revokeObjectURL(url); document.body.classList.remove('fullscreen'); render(); };
  $('#send').onclick = async () => {
    const reps = Math.max(0, Number($('#reps').value) || 0);
    if (reps < target && !confirm(`Has puesto ${reps} y tocan ${target}. Así el día no cuenta como cumplido. ¿Subir igualmente?`)) return;
    $('#send').disabled = true;
    $('#send').textContent = 'Subiendo…';
    try {
      await db.uploadSubmission({ challenge: current, day: pick.day, repsRequired: target, repsDone: reps, aiCount: ai, aiQuality: out.quality, blob: out.blob, late: pick.late });
      URL.revokeObjectURL(url);
      document.body.classList.remove('fullscreen');
      settings.voice && native.speak('¡Subido! Buen trabajo');
      toast(reps >= target ? '¡Día cumplido! 🎉' : 'Subido');
      tab = 'today';
      await refresh(true);
    } catch (e) {
      toast(db.translate(e.message), 5000);
      $('#send').disabled = false;
      $('#send').textContent = '⬆️ Reintentar subida';
    }
  };
}

// ====================================================================== Vídeos
function feedView(rows) {
  const names = Object.fromEntries(rows.map((r) => [r.user_id, r.name]));
  const votesBy = {};
  for (const v of data.votes) (votesBy[v.submission_id] ||= []).push(v);
  if (!data.subs.length) return `<div class="empty"><div class="big">🎬</div><p>Aún no hay vídeos. ¡Sé el primero!</p></div>`;
  const byDay = {};
  for (const s of data.subs) (byDay[s.day] ||= []).push(s);
  return Object.keys(byDay).map(Number).sort((a, b) => b - a).map((day) => `
    <section class="card">
      <h3>Día ${day} <small class="muted">· ${L.required(day, current.increment)} ${exWord(2)} · ${new Date(L.dateOfDay(current.start_date, day) + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}</small></h3>
      ${byDay[day].map((s) => {
        const vs = votesBy[s.id] || [];
        const up = vs.filter((v) => v.vote === 1).length, down = vs.filter((v) => v.vote === -1).length;
        const mineVote = vs.find((v) => v.user_id === me.id)?.vote || 0;
        const rejected = L.isRejected(vs);
        const own = s.user_id === me.id;
        return `<div class="sub ${rejected ? 'rejected' : ''}">
          <div class="sub-head"><b>${esc(names[s.user_id] || '¿?')}</b>
            <span class="badge ${s.reps_done >= s.reps_required ? 'ok' : 'ko'}">${s.reps_done}/${s.reps_required}</span>
            ${s.ai_count != null ? `<span class="badge ai" title="Conteo de la IA">🤖 ${s.ai_count}${s.ai_quality ? ` · ${s.ai_quality}%` : ''}</span>` : ''}
            ${s.late ? '<span class="badge late">tarde</span>' : ''}
            ${rejected ? '<span class="badge ko">🚩 no cuenta</span>' : ''}</div>
          ${s.video_path ? `<button class="video-slot" data-play="${esc(s.video_path)}">▶️ Ver vídeo</button>` : '<div class="muted small">Vídeo caducado</div>'}
          <div class="votes">
            ${own ? `<span class="muted small">👍 ${up} · 🚩 ${down}</span>` : `
              <button class="vote ${mineVote === 1 ? 'on' : ''}" data-vote="1" data-sub="${s.id}">👍 Válido ${up || ''}</button>
              <button class="vote bad ${mineVote === -1 ? 'on' : ''}" data-vote="-1" data-sub="${s.id}">🚩 No cuenta ${down || ''}</button>`}
          </div>
        </div>`;
      }).join('')}
    </section>`).join('');
}

function bindFeed() {
  $$('[data-play]').forEach((b) => (b.onclick = async () => {
    b.textContent = 'Cargando…';
    try {
      const url = await db.videoUrl(b.dataset.play);
      const v = document.createElement('video');
      v.src = url; v.controls = true; v.playsInline = true; v.autoplay = true; v.className = 'feed-video';
      b.replaceWith(v);
    } catch (e) { b.textContent = '▶️ Ver vídeo'; toast(db.translate(e.message)); }
  }));
  $$('[data-vote]').forEach((b) => (b.onclick = async () => {
    const value = Number(b.dataset.vote);
    const next = b.classList.contains("on") ? 0 : value;
    try { await db.vote(b.dataset.sub, next); await refresh(); } catch (e) { toast(db.translate(e.message)); }
  }));
}

// ====================================================================== Ranking
function rankingView(rows) {
  const r = L.ranking(rows);
  const medals = ['🥇', '🥈', '🥉'];
  const todayN = r[0]?.status.todayN || 0;
  return `
  <section class="card">
    <h3>Clasificación</h3>
    ${r.map((x, i) => `<div class="rank ${x.isMe ? 'me' : ''}">
      <span class="pos">${medals[i] || i + 1}</span>
      <div class="grow"><b>${esc(x.name)}</b><div class="muted small">🔥 ${x.status.streak} · ${x.status.daysDone} días cumplidos${x.status.debt ? ` · <span class="warn">debe ${x.status.debt}</span>` : ''}</div></div>
      <b class="total">${x.status.total}</b></div>`).join('')}
    <p class="muted small">Ordenado por menos deuda y luego más ${exWord(2)} totales.</p>
  </section>
  ${todayN >= 1 ? `<section class="card">
    <h3>Calendario</h3>
    <div class="cal-legend muted small">✅ hecho · 🕐 tarde · ❌ falta · 🚩 rechazado</div>
    <div class="cal">${rows.map((x) => `<div class="cal-row"><span class="cal-name">${esc(x.name)}</span><div class="cal-days">${Array.from({ length: Math.min(todayN, 60) }, (_, k) => {
      const d = todayN - Math.min(todayN, 60) + k + 1;
      const s = x.subs.find((y) => y.day === d);
      const vs = s ? data.votes.filter((v) => v.submission_id === s.id) : [];
      const st = !s ? (d === todayN ? '·' : '❌') : L.isRejected(vs) ? '🚩' : s.reps_done < s.reps_required ? '❌' : s.late ? '🕐' : '✅';
      return `<i title="Día ${d}">${st}</i>`;
    }).join('')}</div></div>`).join('')}</div>
  </section>` : ''}`;
}

// ====================================================================== Ajustes
function settingsView() {
  return `
  <section class="card">
    <h3>👤 Tú</h3>
    <label class="field">Nombre<input class="input" id="name" value="${esc(me.name)}" maxlength="30"></label>
  </section>
  <section class="card">
    <h3>🔔 Recordatorio diario</h3>
    ${native.isNative() ? `
      <label class="field">Hora<input class="input" type="time" id="rem" value="${settings.reminder}"></label>
      <label class="toggle"><span>Aviso a las 22:00 si aún no has subido</span><input type="checkbox" id="late" ${settings.lateReminder ? 'checked' : ''}></label>
      <button class="btn small" id="perm">Activar / probar notificaciones</button>
      <p class="muted small">Te dice cada día cuántas ${exWord(2)} tocan.</p>`
      : '<p class="muted small">Los recordatorios funcionan en la app Android.</p>'}
  </section>
  <section class="card">
    <h3>🎥 Grabación</h3>
    <label class="toggle"><span>🤖 Contar y corregir postura con IA</span><input type="checkbox" id="ai" ${settings.ai ? 'checked' : ''}></label>
    <label class="toggle"><span>🗣️ Voz que cuenta y corrige</span><input type="checkbox" id="voice" ${settings.voice ? 'checked' : ''}></label>
  </section>
  <section class="card">
    <h3>🏁 Reto</h3>
    <p class="small">Empezó el ${new Date(current.start_date + 'T12:00').toLocaleDateString('es-ES')} · +${current.increment} cada día · código <b>${current.code}</b></p>
    <div class="row wrap">
      <button class="btn small" id="share">👥 Invitar</button>
      <button class="btn small" id="new">➕ Otro reto</button>
      <button class="btn small" id="join">🔑 Unirme a otro</button>
      <button class="btn small danger" id="leave">Salir del reto</button>
    </div>
  </section>
  <button class="btn ghost block" id="logout">Cerrar sesión</button>
  <p class="muted small center">1xdía · gratis · vídeos privados entre los del reto</p>`;
}

function bindSettings() {
  $('#name').onchange = async (e) => { try { me = await db.renameProfile(e.target.value.trim() || me.name); toast('Nombre guardado'); } catch (err) { toast(err.message); } };
  $('#rem')?.addEventListener('change', (e) => { settings.reminder = e.target.value; saveSettings(); scheduleReminders(); });
  $('#late')?.addEventListener('change', (e) => { settings.lateReminder = e.target.checked; saveSettings(); scheduleReminders(); });
  $('#perm')?.addEventListener('click', async () => { const p = await native.requestNotifPermission(); toast(p === 'granted' ? 'Notificaciones activadas ✅' : 'Permiso no concedido'); scheduleReminders(); });
  $('#ai').onchange = (e) => { settings.ai = e.target.checked; saveSettings(); };
  $('#voice').onchange = (e) => { settings.voice = e.target.checked; saveSettings(); };
  $('#share').onclick = shareCode;
  $('#new').onclick = createChallengeFlow;
  $('#join').onclick = async () => {
    const r = await modal(`<h3>Unirme a un reto</h3><input class="input code" name="code" placeholder="CÓDIGO" maxlength="6"><button class="btn primary block" data-value="ok">Unirme</button><button class="btn ghost block" data-value="">Cancelar</button>`);
    if (!r) return;
    try { const c = await db.joinChallenge(r.form.code); settings.challengeId = c.id; saveSettings(); await loadChallenges(); toast(`¡Dentro de "${c.name}"!`); } catch (e) { toast(e.message); }
  };
  $('#leave').onclick = async () => {
    if (!confirm(`¿Salir de "${current.name}"? Tus envíos se quedan.`)) return;
    await db.leaveChallenge(current.id);
    settings.challengeId = null; saveSettings(); tab = 'today'; loadChallenges();
  };
  $('#logout').onclick = async () => { await db.signOut(); authScreen('login'); };
}

async function pickChallenge() {
  if (challenges.length < 2) return;
  const r = await modal(`<h3>Tus retos</h3><div class="list">${challenges.map((c) => `<button class="list-item" data-value="${c.id}"><b>${L.EXERCISES[c.exercise].emoji} ${esc(c.name)}</b><span>${c.code}</span></button>`).join('')}</div>`);
  if (!r) return;
  current = challenges.find((c) => c.id === r.value);
  settings.challengeId = current.id;
  saveSettings();
  refresh(true);
}

// ====================================================================== Recordatorios (Android)
async function scheduleReminders() {
  if (!native.isNative() || !current) return;
  if ((await native.notifPermission()) !== 'granted') return;
  const mine = statuses().find((r) => r.isMe)?.status;
  const items = [];
  const [h, m] = settings.reminder.split(':').map(Number);
  for (let i = 0; i < 7; i++) {
    const at = new Date(); at.setDate(at.getDate() + i); at.setHours(h, m, 0, 0);
    const n = L.dayNumber(current.start_date, L.dateIn(current.timezone, at));
    if (n < 1) continue;
    const doneThatDay = i === 0 && mine?.doneToday;
    if (at > new Date() && !doneThatDay) {
      const reps = L.required(n, current.increment);
      const debt = i === 0 && mine?.debt ? ` (+${mine.debt} de deuda)` : '';
      items.push({ id: 100 + i, at, title: `💪 Día ${n}: tocan ${reps} ${exWord(reps)}`, body: `Graba el vídeo y súbelo para ${current.name}${debt}` });
    }
    if (settings.lateReminder) {
      const late = new Date(at); late.setHours(22, 0, 0, 0);
      if (late > new Date() && !doneThatDay) items.push({ id: 200 + i, at: late, title: `⏰ ¡Aún te faltan las del día ${n}!`, body: 'Quedan 2 horas. Tus amigos te están mirando 👀' });
    }
  }
  native.schedule(items);
}

// ====================================================================== Integración
native.onBack(() => {
  const b = $('.backdrop');
  if (b) return b.click();
  if (document.body.classList.contains('fullscreen')) { studio?.destroy(); studio = null; document.body.classList.remove('fullscreen'); return render(); }
  if (tab !== 'today' && current) { tab = 'today'; return render(); }
  native.exitApp();
});
native.onResume(() => { if (current && !document.body.classList.contains('fullscreen')) refresh().catch(() => {}); });
db.sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { me = null; current = null; } });

// Precarga el detector para que la primera grabación vaya rápida
if (settings.ai) setTimeout(() => loadLandmarker().catch(() => {}), 3000);

boot();
