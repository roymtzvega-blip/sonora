// Motor de reproducción: cola, aleatorio, repetición, controles del sistema y reducción de voz.
import { fuente } from './fuentes.js';
import { media } from './db.js';
import { MotorYouTube } from './youtube.js';

const barajar = (a) => {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

class Reproductor extends EventTarget {
  constructor() {
    super();
    // Dos elementos que se alternan: durante la transición gradual suenan a la vez.
    this.audios = [new Audio(), new Audio()];
    for (const a of this.audios) a.crossOrigin = 'anonymous';
    this.audio = this.audios[0];
    this.vol = 0.9;
    this.mudo = false;
    this.cruce = 0;       // segundos de transición entre canciones; 0 la desactiva
    this.fundido = null;  // { sale, inicio, dur, reloj } mientras dura la transición
    this.velocidadDe = () => 1; // (pista) → velocidad elegida; la aporta la interfaz
    this.directo = new Audio(); // radio y podcasts: muchos servidores no conceden CORS
    this.q = [];      // orden de reproducción actual
    this.orig = [];   // orden original (para desactivar el aleatorio)
    this.pos = -1;
    this.shuffle = false;
    this.repeat = 'off'; // off | all | one
    this.context = '';
    this.errores = 0;
    this.vocalReduction = false;
    this.motor = 'audio'; // audio | directo | youtube
    this.localizar = null; // (pista importada) → pista reproducible; lo aporta la interfaz
    this.puntoInicial = null; // (pista) → segundo donde retomar
    this.yt = null;

    for (const [motor, a] of [['audio', this.audios[0]], ['audio', this.audios[1]], ['directo', this.directo]]) {
      a.preload = 'auto';
      const oir = (ev, fn) => a.addEventListener(ev, () => { if (this.motor === motor && this.eng === a) fn(); });
      oir('ended', () => {
        if (!this.current?.vivo) return this.next(false);
        this.emit('state');
        this.emit('notice', 'La emisora interrumpió la transmisión.');
      });
      oir('timeupdate', () => { this.emit('time'); this.posicionSistema(); this.quizaFundir(); });
      oir('loadedmetadata', () => this.emit('time'));
      oir('durationchange', () => this.emit('time'));
      oir('play', () => this.emit('state'));
      oir('pause', () => this.emit('state'));
      oir('waiting', () => this.emit('buffering', true));
      oir('playing', () => { this.errores = 0; this.emit('buffering', false); });
      oir('error', () => this.alFallar());
    }
    this.controlesSistema();
  }

  emit(tipo, detail) { this.dispatchEvent(new CustomEvent(tipo, { detail })); }
  get current() { return this.q[this.pos] || null; }
  get playing() { return this.motor === 'youtube' ? !!this.yt && !this.yt.paused : !this.eng.paused && !this.eng.ended; }
  get eng() { return this.motor === 'youtube' && this.yt ? this.yt : this.motor === 'directo' ? this.directo : this.audio; }
  get time() { return this.eng.currentTime || 0; }
  get duration() { const d = this.eng.duration; return isFinite(d) && d > 0 ? d : (this.current?.duration || 0); }
  get volume() { return this.vol; }
  get muted() { return this.mudo; }
  get esVideo() { return this.motor === 'youtube'; }

  // El contenedor del video lo aporta la interfaz; el motor se crea al primer uso.
  motorVideo() {
    if (!this.yt) {
      this.yt = new MotorYouTube(document.getElementById('yt-frame'), (tipo, dato) => {
        if (this.motor !== 'youtube') return;
        if (tipo === 'play') { this.errores = 0; this.emit('state'); }
        else if (tipo === 'pause') this.emit('state');
        else if (tipo === 'ended') this.next(false);
        else if (tipo === 'time') { this.emit('time'); this.posicionSistema(); }
        else if (tipo === 'buffering') this.emit('buffering', dato);
        else if (tipo === 'error') this.alFallar(dato === 101 || dato === 150 ? 'el autor no permite reproducirlo fuera de YouTube' : '');
      });
      this.yt.setVolumen(this.vol, this.mudo);
    }
    return this.yt;
  }
  get upNext() { return this.q.slice(this.pos + 1); }

  playList(tracks, index = 0, context = '') {
    if (!tracks.length) return;
    this.orig = tracks.slice();
    this.context = context;
    if (this.shuffle) {
      const primero = tracks[index];
      this.q = [primero, ...barajar(tracks.filter((_, i) => i !== index))];
      this.pos = 0;
    } else {
      this.q = tracks.slice();
      this.pos = index;
    }
    this.cargar(true);
  }

  playNext(t) {
    if (!this.current) return this.playList([t], 0);
    this.q.splice(this.pos + 1, 0, t);
    const i = this.orig.indexOf(this.current);
    this.orig.splice(i + 1, 0, t);
    this.emit('queue');
  }

  addToQueue(t) {
    if (!this.current) return this.playList([t], 0);
    this.q.push(t);
    this.orig.push(t);
    this.emit('queue');
  }

  // Agrega varias pistas al final sin interrumpir (cola automática).
  extender(ts) {
    this.q.push(...ts);
    this.orig.push(...ts);
    this.emit('queue');
  }

  jumpTo(posicion) {
    if (posicion < 0 || posicion >= this.q.length) return;
    this.pos = posicion;
    this.cargar(true);
  }

  removeAt(posicion) {
    if (posicion <= this.pos || posicion >= this.q.length) return;
    const [t] = this.q.splice(posicion, 1);
    const i = this.orig.indexOf(t);
    if (i >= 0) this.orig.splice(i, 1);
    this.emit('queue');
  }

  vaciar(a) {
    a.pause();
    if (a.getAttribute('src')) { a.removeAttribute('src'); a.load(); }
    this.soltarUrl(a);
  }
  soltarUrl(a) {
    if (a.urlLocal) { URL.revokeObjectURL(a.urlLocal); a.urlLocal = null; }
  }

  /* Transición gradual: la canción que termina baja mientras la siguiente sube. */
  siguientePos() {
    if (this.pos + 1 < this.q.length) return this.pos + 1;
    return this.repeat === 'all' && this.q.length > 1 ? 0 : -1;
  }
  quizaFundir() {
    if (!this.cruce || this.fundido || this.motor !== 'audio' || this.vocalReduction || this.repeat === 'one' || !this.playing) return;
    const d = this.audio.duration;
    if (!isFinite(d) || d < this.cruce * 4) return;
    const resta = (d - this.audio.currentTime) / this.audio.playbackRate;
    const i = this.siguientePos();
    const n = this.q[i];
    if (resta > this.cruce || resta < 0.4 || !n) return;
    const apta = (t) => { const f = fuente(t); return t.source !== 'podcast' && t.source !== 'pendiente' && !f?.video && !f?.directo; };
    if (!apta(n) || !apta(this.current)) return;
    const sale = this.audio;
    this.audio = this.audios.find((a) => a !== sale);
    this.fundido = { sale, inicio: performance.now(), dur: resta, reloj: setInterval(() => this.pasoFundido(), 60) };
    this.aplicarVolumen();
    this.pos = i;
    this.cargar(true, 0, true);
  }
  pasoFundido() {
    const f = this.fundido;
    if (!f) return;
    this.aplicarVolumen();
    const salio = performance.now() - f.inicio >= f.dur * 1000;
    if (salio && this.audio.currentTime >= f.dur * this.audio.playbackRate) this.cortarFundido();
    else if (salio && f.sale.getAttribute('src')) this.vaciar(f.sale);
  }
  cortarFundido() {
    const f = this.fundido;
    if (!f) return;
    clearInterval(f.reloj);
    this.fundido = null;
    this.vaciar(f.sale);
    this.aplicarVolumen();
  }
  aplicarVolumen() {
    const f = this.fundido;
    for (const a of [...this.audios, this.directo]) {
      let g = 1;
      if (f && a === f.sale) g = Math.cos(Math.min(1, (performance.now() - f.inicio) / (f.dur * 1000)) * Math.PI / 2);
      else if (f && a === this.audio) g = Math.sin(Math.min(1, a.currentTime / (f.dur * a.playbackRate)) * Math.PI / 2);
      a.volume = Math.max(0, Math.min(1, this.vol * g));
      a.muted = this.mudo;
    }
  }

  aplicarVelocidad() {
    const t = this.current;
    const v = !t || t.vivo ? 1 : this.velocidadDe(t) || 1;
    // defaultPlaybackRate conserva la velocidad cuando el elemento carga otra dirección.
    this.eng.defaultPlaybackRate = v;
    this.eng.playbackRate = v;
    this.yt?.setVelocidad(v);
    this.ultimaPos = 0;
  }

  // Una canción importada se busca en las fuentes activas y ocupa su lugar en la cola.
  async resolver(t, desde) {
    this.eng.pause();
    this.emit('track', t);
    this.emit('queue');
    this.emit('notice', `Buscando «${t.title}»…`);
    let r = null, motivo = '';
    try { r = await this.localizar?.(t); } catch (e) { motivo = e.message; }
    if (t !== this.current) return;
    if (!r) return this.alFallar(motivo || 'no está en sus fuentes activas', true);
    for (const l of [this.q, this.orig]) l.forEach((x, i) => { if (x === t) l[i] = r; });
    this.emit('resuelta', { de: t, a: r });
    return this.cargar(true, desde);
  }

  async cargar(reproducir, desde = 0, fundiendo = false) {
    if (!fundiendo) this.cortarFundido();
    const t = this.current;
    if (!t) return;
    if (t.source === 'pendiente') {
      if (reproducir) return this.resolver(t, desde);
      this.emit('track', t);
      this.emit('queue');
      return;
    }
    const f0 = fuente(t);
    if (f0?.video) {
      if (!navigator.onLine) {
        this.emit('notice', 'Sin conexión: los videos de YouTube necesitan internet.');
        if (this.upNext.length) { this.pos++; return this.cargar(reproducir); }
        return;
      }
      this.vaciar(this.audio);
      this.vaciar(this.directo);
      if (this.vocalReduction) this.setVocalReduction(false);
      this.motor = 'youtube';
      const yt = this.motorVideo();
      yt.setVelocidad(this.velocidadDe(t) || 1);
      this.metadatosSistema(t);
      this.emit('track', t);
      this.emit('queue');
      this.emit('engine');
      try { await yt.cargar(t.rid, reproducir, desde); }
      catch (e) { this.emit('notice', e.message); }
      return;
    }
    if (this.motor === 'youtube') { this.yt?.detener(); this.motor = 'audio'; this.emit('engine'); }
    let src = null;
    let local = null;
    let directo = false;
    try {
      const rec = await media.get(t.id);
      local = rec?.audio || null;
    } catch { /* sin almacenamiento local */ }
    if (!local) {
      const f = fuente(t);
      if (!f || !navigator.onLine) {
        this.emit('notice', 'Sin conexión: esta canción no está descargada.');
        if (this.upNext.length) { this.pos++; return this.cargar(reproducir); }
        this.eng.pause();
        return;
      }
      src = f.urlAudio(t);
      directo = !!f.directo;
    }
    if (t !== this.current) return; // otra pista se pidió mientras tanto
    this.motor = directo ? 'directo' : 'audio';
    this.vaciar(directo ? this.audio : this.directo);
    if (directo && this.vocalReduction) this.setVocalReduction(false);
    const a = this.eng;
    a.preload = t.vivo && !reproducir ? 'none' : 'auto';
    this.soltarUrl(a);
    if (local) src = a.urlLocal = URL.createObjectURL(local);
    a.src = src;
    this.aplicarVelocidad();
    const ini = t.vivo ? 0 : desde || this.puntoInicial?.(t) || 0;
    if (ini > 0) a.addEventListener('loadedmetadata', () => { if (t === this.current) a.currentTime = ini; }, { once: true });
    this.metadatosSistema(t);
    this.emit('track', t);
    this.emit('queue');
    if (reproducir) this.play();
  }

  play() {
    if (!this.current) return;
    if (this.current.source === 'pendiente') return this.cargar(true);
    if (this.motor === 'youtube') return this.yt.play();
    if (this.ctx?.state === 'suspended') this.ctx.resume();
    // Una emisora en pausa se reanuda en el momento actual de la transmisión, no en el que se detuvo.
    if (this.current.vivo && this.directo.paused && this.directo.currentTime > 0) this.directo.src = this.current.url;
    this.eng.play().catch((e) => {
      if (e.name === 'NotAllowedError') this.emit('state');
    });
  }
  pause() { this.cortarFundido(); this.eng.pause(); }
  toggle() { this.playing ? this.pause() : this.play(); }

  next(manual = true) {
    if (!manual && this.repeat === 'one') { this.eng.currentTime = 0; return this.play(); }
    if (this.pos + 1 < this.q.length) { this.pos++; return this.cargar(true); }
    if (this.repeat === 'all' && this.q.length) { this.pos = 0; return this.cargar(true); }
    this.eng.pause();
    this.eng.currentTime = 0;
    this.emit('state');
  }

  prev() {
    const vivo = this.current?.vivo;
    if (vivo && this.pos <= 0) return;
    if (!vivo && (this.time > 3 || this.pos <= 0)) { this.eng.currentTime = 0; return; }
    this.pos--;
    this.cargar(true);
  }

  seek(seg) {
    const d = this.duration;
    if (!d || this.current?.vivo) return;
    this.eng.currentTime = Math.max(0, Math.min(d - 0.1, seg));
    this.emit('time');
  }
  seekBy(delta) { this.seek(this.time + delta); }

  setVolume(v) {
    this.vol = Math.max(0, Math.min(1, v));
    this.mudo = false;
    this.aplicarVolumen();
    this.yt?.setVolumen(this.vol, false);
    this.emit('volume');
  }
  toggleMute() {
    this.mudo = !this.mudo;
    this.aplicarVolumen();
    this.yt?.setVolumen(this.vol, this.mudo);
    this.emit('volume');
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    const cur = this.current;
    if (cur) {
      if (this.shuffle) {
        this.q = [...this.q.slice(0, this.pos + 1), ...barajar(this.q.slice(this.pos + 1))];
      } else {
        this.q = this.orig.slice();
        this.pos = Math.max(0, this.q.indexOf(cur));
      }
    }
    this.emit('mode');
    this.emit('queue');
  }

  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    this.emit('mode');
  }

  alFallar(motivo = '', forzar = false) {
    if (!this.current || (!forzar && this.motor !== 'youtube' && !this.eng.getAttribute('src'))) return;
    this.errores++;
    this.emit('notice', 'No se pudo reproducir «' + this.current.title + '»' + (motivo ? ': ' + motivo : '') + '.');
    if (this.errores < 4 && this.upNext.length) setTimeout(() => this.next(true), 800);
  }

  // Reducción de voz por cancelación del canal central, conservando los graves.
  grafo() {
    if (this.ctx) { this.conectar(); return true; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return false;
    try {
      const ctx = (this.ctx = new C());
      const src = (this.entrada = ctx.createGain());
      this.conectados = new WeakSet();
      this.conectar();
      this.dry = ctx.createGain();
      src.connect(this.dry).connect(ctx.destination);

      const div = ctx.createChannelSplitter(2);
      const inv = ctx.createGain();
      inv.gain.value = -1;
      const lado = ctx.createGain();
      src.connect(div);
      div.connect(lado, 0);
      div.connect(inv, 1);
      inv.connect(lado);
      const agudos = ctx.createBiquadFilter();
      agudos.type = 'highpass';
      agudos.frequency.value = 140;
      lado.connect(agudos);
      const graves = ctx.createBiquadFilter();
      graves.type = 'lowpass';
      graves.frequency.value = 140;
      src.connect(graves);
      this.wet = ctx.createGain();
      this.wet.gain.value = 0;
      agudos.connect(this.wet);
      graves.connect(this.wet);
      this.wet.connect(ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  // Cada elemento de audio se conecta una sola vez, cuando se necesita.
  conectar() {
    if (this.conectados.has(this.audio)) return;
    this.ctx.createMediaElementSource(this.audio).connect(this.entrada);
    this.conectados.add(this.audio);
  }

  setVocalReduction(on) {
    if (on && this.motor !== 'audio') return false;
    if (on && !this.grafo()) return false;
    if (!this.ctx) return false;
    if (on) this.cortarFundido();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const t = this.ctx.currentTime;
    this.dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.08);
    this.wet.gain.setTargetAtTime(on ? 1.15 : 0, t, 0.08);
    this.vocalReduction = on;
    this.emit('mode');
    return true;
  }

  // Controles de la pantalla de bloqueo, auriculares y teclas multimedia.
  controlesSistema() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const h = {
      play: () => this.play(),
      pause: () => this.pause(),
      previoustrack: () => this.prev(),
      nexttrack: () => this.next(true),
      seekbackward: (d) => this.seekBy(-(d.seekOffset || 10)),
      seekforward: (d) => this.seekBy(d.seekOffset || 10),
      seekto: (d) => this.seek(d.seekTime),
    };
    for (const [k, fn] of Object.entries(h)) {
      try { ms.setActionHandler(k, fn); } catch { /* acción no admitida */ }
    }
  }

  metadatosSistema(t) {
    if (!('mediaSession' in navigator)) return;
    const arte = [];
    if (t.artSmall) arte.push({ src: t.artSmall, sizes: '150x150', type: 'image/jpeg' });
    if (t.art) arte.push({ src: t.art, sizes: '480x480', type: 'image/jpeg' });
    if (t.artLarge) arte.push({ src: t.artLarge, sizes: '1000x1000', type: 'image/jpeg' });
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || 'Sonora', artwork: arte });
  }

  posicionSistema() {
    const d = this.duration;
    if (!('mediaSession' in navigator) || !d || !navigator.mediaSession.setPositionState) return;
    const ahora = Date.now();
    if (ahora - (this.ultimaPos || 0) < 4000) return;
    this.ultimaPos = ahora;
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(this.time, d), playbackRate: this.eng.playbackRate || 1 }); } catch { /* valores fuera de rango */ }
  }
}

export const player = new Reproductor();
