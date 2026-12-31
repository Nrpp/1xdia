// "Estudio" de vídeo: cámara o vídeo de la galería → detector de postura →
// lienzo con esqueleto, contador, objetivo y marca de fecha → vídeo comprimido.
// Así los amigos ven en el vídeo cuántas ha contado la IA y cuándo se grabó.
import { loadLandmarker, drawSkeleton } from './pose.js';
import { createCounter, ISSUE_TEXT } from './counters.js';

const MIME_CANDIDATES = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
export const pickMime = () => (typeof MediaRecorder === 'undefined' ? null : MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || '');
const BITRATE = 900_000; // ~6,5 MB por minuto a 480p

function fmtDate(d = new Date()) {
  return d.toLocaleString('es-ES', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export class Studio {
  /**
   * opts: { canvas, exercise, target, label, ai (bool), onRep(count, quality), onFeedback(text, bad), onStatus(text) }
   */
  constructor(opts) {
    this.o = opts;
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.mirror = false;
    this.count = 0;
    this.qualities = [];
    this.feedback = '';
    this.feedbackBad = false;
    this.color = '#39ff88';
    this.recording = false;
    this.running = false;
    this.recStart = 0;
  }

  async initAi() {
    if (!this.o.ai) return false;
    try {
      this.landmarker = await loadLandmarker();
      this.counter = createCounter(this.o.exercise);
      return true;
    } catch (e) {
      console.warn('IA no disponible', e);
      this.o.ai = false;
      return false;
    }
  }

  sizeCanvas() {
    const v = this.video;
    const portrait = v.videoHeight >= v.videoWidth;
    const W = portrait ? 480 : 640, H = portrait ? 640 : 480;
    if (this.canvas.width !== W) { this.canvas.width = W; this.canvas.height = H; }
  }

  // ---------------------------------------------------------- Cámara en directo
  async startCamera(facingMode = 'user') {
    this.stopStream();
    this.facingMode = facingMode;
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    this.video.srcObject = this.stream;
    this.mirror = facingMode === 'user';
    await this.video.play();
    this.running = true;
    this.loop();
  }

  async flipCamera() {
    if (this.recording) return;
    await this.startCamera(this.facingMode === 'user' ? 'environment' : 'user');
  }

  loop() {
    if (!this.running) return;
    this.frame(performance.now());
    this.raf = requestAnimationFrame(() => this.loop());
  }

  // ---------------------------------------------------------- Fotograma
  frame(t) {
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return;
    this.sizeCanvas();
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    // Vídeo a pantalla completa (recorte tipo "cover")
    const s = Math.max(W / v.videoWidth, H / v.videoHeight);
    const dw = v.videoWidth * s, dh = v.videoHeight * s;
    ctx.save();
    if (this.mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();

    let lm = null;
    if (this.o.ai && this.landmarker && t !== this.lastT) {
      this.lastT = t;
      try { lm = this.landmarker.detectForVideo(v, t)?.landmarks?.[0] || null; } catch {}
      if (lm) {
        // Coordenadas del vídeo → coordenadas del lienzo (por el recorte)
        const map = lm.map((p) => ({ ...p, x: ((p.x * v.videoWidth * s) + (W - dw) / 2) / W, y: ((p.y * v.videoHeight * s) + (H - dh) / 2) / H }));
        if (this.recording) this.analyse(lm, t);
        drawSkeleton(ctx, map, W, H, this.color, this.mirror);
      } else if (this.recording) {
        this.setFeedback('No te veo: que se vea todo el cuerpo', true);
      }
    }
    this.hud(W, H);
  }

  analyse(lm, t) {
    if (!this.counter) return;
    const r = this.o.exercise === 'plank' ? this.counter.update(lm, t) : this.counter.update(lm);
    if (r.event?.type === 'rep') {
      this.count = r.reps;
      this.qualities.push(r.event.quality);
      this.color = r.event.issues.length ? '#ff4d6d' : '#39ff88';
      this.o.onRep?.(this.count, r.event.quality, r.event.issues);
      this.setFeedback(r.event.issues.length ? ISSUE_TEXT[r.event.issues[0]] : r.event.quality >= 95 ? '¡Perfecta!' : '¡Bien!', !!r.event.issues.length);
    } else if (r.event?.type === 'partial') {
      this.color = '#ffd166';
      this.setFeedback(ISSUE_TEXT.shallow, true);
      this.o.onPartial?.();
    } else if (r.feedback) {
      this.setFeedback(r.feedback, /Cadera|Pecho|Baja|No te veo|ajusta/.test(r.feedback));
    }
  }

  setFeedback(text, bad = false) {
    if (text === this.feedback) return;
    this.feedback = text;
    this.feedbackBad = bad;
    this.o.onFeedback?.(text, bad);
  }

  hud(W, H) {
    const { ctx } = this;
    const pad = W * 0.03;
    ctx.save();
    // Franja superior: marca + día + persona + fecha (anti-trampas)
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(0, 0, W, H * 0.1);
    ctx.fillStyle = '#39ff88';
    ctx.font = `800 ${Math.round(H * 0.035)}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText('1xDÍA', pad, pad * 0.8);
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${Math.round(H * 0.028)}px system-ui, sans-serif`;
    ctx.fillText(this.o.label || '', pad + H * 0.13, pad * 0.9);
    ctx.fillStyle = '#c9d1e0';
    ctx.font = `500 ${Math.round(H * 0.022)}px system-ui, sans-serif`;
    ctx.fillText(fmtDate(), pad, pad * 0.8 + H * 0.045);
    if (this.recording) {
      const sec = Math.floor((performance.now() - this.recStart) / 1000);
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath();
      ctx.arc(W - pad * 2.2, pad * 2, H * 0.012, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${Math.round(H * 0.026)}px system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, W - pad * 3.3, pad * 1.2);
      ctx.textAlign = 'left';
    }
    // Contador grande abajo
    if (this.o.ai && (this.recording || this.count)) {
      const txt = `${this.count}/${this.o.target}`;
      ctx.font = `900 ${Math.round(H * 0.11)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = H * 0.012;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.strokeText(txt, W / 2, H - pad * 3.2);
      ctx.fillStyle = this.count >= this.o.target ? '#39ff88' : '#fff';
      ctx.fillText(txt, W / 2, H - pad * 3.2);
      if (this.feedback) {
        ctx.font = `700 ${Math.round(H * 0.03)}px system-ui, sans-serif`;
        const w = ctx.measureText(this.feedback).width + pad * 2;
        ctx.fillStyle = this.feedbackBad ? 'rgba(255,77,109,.85)' : 'rgba(57,255,136,.8)';
        ctx.fillRect((W - w) / 2, H - pad * 2.6, w, H * 0.05);
        ctx.fillStyle = this.feedbackBad ? '#fff' : '#04140b';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.feedback, W / 2, H - pad * 2.6 + H * 0.025);
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------- Grabación
  startRecording() {
    const mime = pickMime();
    if (mime === null) throw new Error('Este dispositivo no puede grabar vídeo');
    this.mime = mime || 'video/webm';
    this.chunks = [];
    this.count = 0;
    this.qualities = [];
    this.counter?.reset();
    this.color = '#39ff88';
    const stream = this.canvas.captureStream(24);
    this.recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: BITRATE } : { videoBitsPerSecond: BITRATE });
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.recorder.start(1000);
    this.recording = true;
    this.recStart = performance.now();
  }

  stopRecording() {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') return resolve(null);
      this.recorder.onstop = () => {
        this.recording = false;
        const type = (this.mime || 'video/webm').split(';')[0];
        resolve({ blob: new Blob(this.chunks, { type }), aiCount: this.o.ai ? this.count : null, quality: this.avgQuality(), seconds: Math.round((performance.now() - this.recStart) / 1000) });
      };
      // Un último fotograma con el contador final
      this.frame(performance.now());
      setTimeout(() => this.recorder.stop(), 300);
    });
  }

  avgQuality() {
    if (this.o.exercise === 'plank') return this.counter?.avgQuality ?? null;
    if (!this.qualities.length) return null;
    return Math.round(this.qualities.reduce((a, b) => a + b, 0) / this.qualities.length);
  }

  // ---------------------------------------------------------- Vídeo de la galería
  /** Reprocesa un vídeo: lo comprime y, si hay IA, cuenta las repeticiones. */
  async processFile(file, onProgress) {
    this.stopStream();
    this.mirror = false;
    const url = URL.createObjectURL(file);
    this.video.srcObject = null;
    this.video.src = url;
    await new Promise((res, rej) => { this.video.onloadedmetadata = res; this.video.onerror = () => rej(new Error('No se puede leer ese vídeo')); });
    this.sizeCanvas();
    this.startRecording();
    const v = this.video;
    const useRvfc = 'requestVideoFrameCallback' in v;
    const done = new Promise((res) => (v.onended = res));
    const step = () => {
      if (v.ended) return;
      this.frame(performance.now());
      onProgress?.(v.duration ? v.currentTime / v.duration : 0);
      useRvfc ? v.requestVideoFrameCallback(step) : requestAnimationFrame(step);
    };
    await v.play();
    step();
    await done;
    const out = await this.stopRecording();
    URL.revokeObjectURL(url);
    return out;
  }

  stopStream() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  destroy() {
    this.stopStream();
    try { this.recorder?.state !== 'inactive' && this.recorder?.stop(); } catch {}
    this.video.pause();
    this.video.removeAttribute('src');
  }
}
