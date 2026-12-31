// Acceso a Supabase: cuentas, retos, envíos, vídeos y votos.
import { SUPABASE_URL, SUPABASE_KEY, VIDEO_RETENTION_DAYS } from './config.js';

// supabase-js se carga como script (vendor/supabase.js) y expone window.supabase
export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const check = ({ data, error }) => {
  if (error) throw new Error(translate(error.message));
  return data;
};

export function translate(msg = '') {
  if (/Invalid login credentials/i.test(msg)) return 'Email o contraseña incorrectos';
  if (/User already registered/i.test(msg)) return 'Ese email ya tiene cuenta: inicia sesión';
  if (/Email not confirmed/i.test(msg)) return 'Confirma tu email (revisa tu correo) y vuelve a entrar';
  if (/Password should be at least/i.test(msg)) return 'La contraseña debe tener al menos 6 caracteres';
  if (/rate limit/i.test(msg)) return 'Demasiados intentos. Espera unos minutos.';
  if (/row-level security|violates/i.test(msg)) return 'No tienes permiso para eso (¿día futuro?)';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sin conexión. Revisa tu internet.';
  return msg;
}

// ------------------------------------------------------------------ Cuenta
export async function session() {
  return (await sb.auth.getSession()).data.session;
}
export async function signUp(email, password, name) {
  const data = check(await sb.auth.signUp({ email, password, options: { data: { name } } }));
  if (data.session) await ensureProfile(name);
  return data;
}
export async function signIn(email, password) {
  return check(await sb.auth.signInWithPassword({ email, password }));
}
export async function signOut() {
  await sb.auth.signOut();
}
export async function myProfile() {
  const s = await session();
  if (!s) return null;
  const p = check(await sb.from('profiles').select('*').eq('id', s.user.id).maybeSingle());
  return p || null;
}
export async function ensureProfile(name) {
  const s = await session();
  const fallback = name || s.user.user_metadata?.name || s.user.email.split('@')[0];
  return check(await sb.from('profiles').upsert({ id: s.user.id, name: fallback.slice(0, 30) }).select().single());
}
export async function renameProfile(name) {
  const s = await session();
  return check(await sb.from('profiles').update({ name: name.slice(0, 30) }).eq('id', s.user.id).select().single());
}

// ------------------------------------------------------------------ Retos
export async function myChallenges() {
  return check(await sb.from('challenges').select('*').order('created_at'));
}
export async function createChallenge({ name, start, exercise, increment }) {
  return check(await sb.rpc('create_challenge', { p_name: name, p_start: start, p_exercise: exercise, p_increment: increment }));
}
export async function joinChallenge(code) {
  return check(await sb.rpc('join_challenge', { p_code: code }));
}
export async function leaveChallenge(challengeId) {
  const s = await session();
  check(await sb.from('members').delete().eq('challenge_id', challengeId).eq('user_id', s.user.id));
}

/** Todo lo de un reto: miembros (con nombre), envíos y votos. */
export async function loadChallenge(challengeId) {
  const [members, subs] = await Promise.all([
    sb.from('members').select('user_id, joined_at').eq('challenge_id', challengeId).then(check),
    sb.from('submissions').select('*').eq('challenge_id', challengeId).order('day', { ascending: false }).then(check),
  ]);
  const ids = members.map((m) => m.user_id);
  const profiles = ids.length ? check(await sb.from('profiles').select('id, name').in('id', ids)) : [];
  const subIds = subs.map((s) => s.id);
  const votes = subIds.length ? check(await sb.from('votes').select('*').in('submission_id', subIds)) : [];
  const names = Object.fromEntries(profiles.map((p) => [p.id, p.name]));
  return { members: members.map((m) => ({ ...m, name: names[m.user_id] || 'Sin nombre' })), subs, votes };
}

// ------------------------------------------------------------------ Envíos y vídeos
export async function uploadSubmission({ challenge, day, repsRequired, repsDone, aiCount, aiQuality, blob, late }) {
  const s = await session();
  let video_path = null;
  if (blob) {
    const ext = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('quicktime') ? 'mov' : 'webm';
    video_path = `${challenge.id}/${s.user.id}/dia-${day}-${Date.now()}.${ext}`;
    check(await sb.storage.from('videos').upload(video_path, blob, { contentType: blob.type || 'video/webm', upsert: false }));
  }
  // Si ya había un envío para ese día (p.ej. repetirlo), se sustituye
  const old = check(await sb.from('submissions').select('id, video_path').eq('challenge_id', challenge.id).eq('user_id', s.user.id).eq('day', day).maybeSingle());
  const row = { challenge_id: challenge.id, user_id: s.user.id, day, reps_required: repsRequired, reps_done: repsDone, ai_count: aiCount, ai_quality: aiQuality, video_path, late };
  const saved = check(await sb.from('submissions').upsert(row, { onConflict: 'challenge_id,user_id,day' }).select().single());
  if (old?.video_path && old.video_path !== video_path) await sb.storage.from('videos').remove([old.video_path]);
  return saved;
}

export async function videoUrl(path) {
  const data = check(await sb.storage.from('videos').createSignedUrl(path, 3600));
  return data.signedUrl;
}

export async function vote(submissionId, value, emoji = null) {
  const s = await session();
  if (value === 0) return check(await sb.from('votes').delete().eq('submission_id', submissionId).eq('user_id', s.user.id));
  return check(await sb.from('votes').upsert({ submission_id: submissionId, user_id: s.user.id, vote: value, emoji }));
}

/** Borra del servidor mis vídeos antiguos para no llenar el espacio gratuito (el registro se queda). */
export async function cleanupOldVideos() {
  const s = await session();
  if (!s) return 0;
  const limit = new Date(Date.now() - VIDEO_RETENTION_DAYS * 86400000).toISOString();
  const old = check(await sb.from('submissions').select('id, video_path').eq('user_id', s.user.id).not('video_path', 'is', null).lt('created_at', limit));
  if (!old.length) return 0;
  await sb.storage.from('videos').remove(old.map((o) => o.video_path));
  await sb.from('submissions').update({ video_path: null }).in('id', old.map((o) => o.id));
  return old.length;
}
