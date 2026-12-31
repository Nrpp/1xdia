// Puente con Android (Capacitor). En la web todo esto no hace nada.
const cap = () => (typeof window !== 'undefined' ? window.Capacitor : null);
export const isNative = () => !!cap()?.isNativePlatform?.();
const cache = {};
function plugin(name) {
  if (!isNative()) return null;
  return (cache[name] ||= cap().Plugins?.[name] || cap().registerPlugin?.(name) || null);
}

export async function notifPermission() {
  const LN = plugin('LocalNotifications');
  if (!LN) return 'unsupported';
  try { return (await LN.checkPermissions()).display; } catch { return 'unsupported'; }
}
export async function requestNotifPermission() {
  const LN = plugin('LocalNotifications');
  if (!LN) return 'unsupported';
  return (await LN.requestPermissions()).display;
}
/** items: [{ id, at: Date, title, body }] — sustituye todo lo programado. */
export async function schedule(items) {
  const LN = plugin('LocalNotifications');
  if (!LN) return;
  try {
    const pending = await LN.getPending();
    if (pending.notifications?.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    await LN.createChannel?.({ id: 'daily', name: 'Recordatorio diario', importance: 4, vibration: true }).catch(() => {});
    if (items.length) await LN.schedule({ notifications: items.map((n) => ({ id: n.id, title: n.title, body: n.body, channelId: 'daily', smallIcon: 'ic_stat_1xdia', schedule: { at: n.at, allowWhileIdle: true } })) });
  } catch (e) { console.warn('notificaciones', e); }
}
export async function speak(text) {
  const TTS = plugin('TextToSpeech');
  if (TTS) { TTS.stop().catch(() => {}); TTS.speak({ text, lang: 'es-ES', rate: 1.1, category: 'ambient' }).catch(() => {}); return; }
  if ('speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES';
    u.rate = 1.15;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
export async function share({ title, text, url }) {
  const S = plugin('Share');
  if (S) { try { await S.share({ title, text, url }); } catch {} return true; }
  if (navigator.share) { try { await navigator.share({ title, text, url }); } catch {} return true; }
  return false;
}
export function onBack(cb) { plugin('App')?.addListener?.('backButton', cb); }
export function onResume(cb) { plugin('App')?.addListener?.('resume', cb); }
export function exitApp() { plugin('App')?.exitApp?.(); }
