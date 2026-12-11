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
    const a = (this.audio = new Audio());
    a.preload = 'auto';
    a.crossOrigin = 'anonymous';
    this.q = [];      // orden de reproducción actual
    this.orig = [];   // orden original (para desactivar el aleatorio)
    this.pos = -1;
    this.shuffle = false;
    this.repeat = 'off'; // off | all | one
    this.context = '';
    this.objUrl = null;
    this.errores = 0;
    this.vocalReduction = false;
    this.motor = 'audio'; // audio | youtube
    this.yt = null;

    a.addEventListener('ended', () => this.next(false));
    a.addEventListener('timeupdate', () => { this.emit('time'); this.posicionSistema(); });
    a.addEventListener('loadedmetadata', () => this.emit('time'));
    a.addEventListener('durationchange', () => this.emit('time'));
    a.addEventListener('play', () => { this.errores = 0; this.emit('state'); });
    a.addEventListener('pause', () => this.emit('state'));
    a.addEventListener('waiting', () => this.emit('buffering', true));
    a.addEventListener('playing', () => this.emit('buffering', false));
    a.addEventListener('volumechange', () => this.emit('volume'));
    a.addEventListener('error', () => { if (this.motor === 'audio') this.alFallar(); });
    this.controlesSistema();
  }

  emit(tipo, detail) { this.dispatchEvent(new CustomEvent(tipo, { detail })); }
  get current() { return this.q[this.pos] || null; }
  get playing() { return this.motor === 'youtube' ? !!this.yt && !this.yt.paused : !this.audio.paused && !this.audio.ended; }
  get eng() { return this.motor === 'youtube' && this.yt ? this.yt : this.audio; }
  get time() { return this.eng.currentTime || 0; }
  get duration() { const d = this.eng.duration; return isFinite(d) && d > 0 ? d : (this.current?.duration || 0); }
  get volume() { return this.audio.volume; }
  get muted() { return this.audio.muted; }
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
      this.yt.setVolumen(this.audio.volume, this.audio.muted);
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

  async cargar(reproducir, desde = 0) {
    const t = this.current;
    if (!t) return;
    const f0 = fuente(t);
    if (f0?.video) {
      if (!navigator.onLine) {
        this.emit('notice', 'Sin conexión: los videos de YouTube necesitan internet.');
        if (this.upNext.length) { this.pos++; return this.cargar(reproducir); }
        return;
      }
      this.audio.pause();
      if (this.audio.getAttribute('src')) { this.audio.removeAttribute('src'); this.audio.load(); }
      if (this.vocalReduction) this.setVocalReduction(false);
      this.motor = 'youtube';
      const yt = this.motorVideo();
      this.metadatosSistema(t);
      this.emit('track', t);
      this.emit('queue');
      this.emit('engine');
      try { await yt.cargar(t.rid, reproducir, desde); }
      catch (e) { this.emit('notice', e.message); }
      return;
    }
    if (this.motor === 'youtube') { this.yt?.detener(); this.motor = 'audio'; this.emit('engine'); }
    if (this.objUrl) { URL.revokeObjectURL(this.objUrl); this.objUrl = null; }
    let src = null;
    try {
      const rec = await media.get(t.id);
      if (rec?.audio) src = this.objUrl = URL.createObjectURL(rec.audio);
    } catch { /* sin almacenamiento local */ }
    if (!src) {
      const f = fuente(t);
      if (!f || !navigator.onLine) {
        this.emit('notice', 'Sin conexión: esta canción no está descargada.');
        if (this.upNext.length) { this.pos++; return this.cargar(reproducir); }
        this.audio.pause();
        return;
      }
      src = f.urlAudio(t);
    }
    if (t !== this.current) return; // otra pista se pidió mientras tanto
    this.audio.src = src;
    if (desde > 0) this.audio.addEventListener('loadedmetadata', () => { this.audio.currentTime = desde; }, { once: true });
    this.metadatosSistema(t);
    this.emit('track', t);
    this.emit('queue');
    if (reproducir) this.play();
  }

  play() {
    if (!this.current) return;
    if (this.motor === 'youtube') return this.yt.play();
    if (this.ctx?.state === 'suspended') this.ctx.resume();
    this.audio.play().catch((e) => {
      if (e.name === 'NotAllowedError') this.emit('state');
    });
  }
  pause() { this.eng.pause(); }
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
    if (this.time > 3 || this.pos <= 0) { this.eng.currentTime = 0; return; }
    this.pos--;
    this.cargar(true);
  }

  seek(seg) {
    const d = this.duration;
    if (!d) return;
    this.eng.currentTime = Math.max(0, Math.min(d - 0.1, seg));
    this.emit('time');
  }
  seekBy(delta) { this.seek(this.time + delta); }

  setVolume(v) {
    this.audio.volume = Math.max(0, Math.min(1, v));
    this.audio.muted = false;
    this.yt?.setVolumen(this.audio.volume, false);
  }
  toggleMute() {
    this.audio.muted = !this.audio.muted;
    this.yt?.setVolumen(this.audio.volume, this.audio.muted);
    if (this.motor === 'youtube') this.emit('volume');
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

  alFallar(motivo = '') {
    if (!this.current || (this.motor === 'audio' && !this.audio.getAttribute('src'))) return;
    this.errores++;
    this.emit('notice', 'No se pudo reproducir «' + this.current.title + '»' + (motivo ? ': ' + motivo : '') + '.');
    if (this.errores < 4 && this.upNext.length) setTimeout(() => this.next(true), 800);
  }

  // Reducción de voz por cancelación del canal central, conservando los graves.
  grafo() {
    if (this.ctx) return true;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return false;
    try {
      const ctx = (this.ctx = new C());
      const src = ctx.createMediaElementSource(this.audio);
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

  setVocalReduction(on) {
    if (on && this.motor === 'youtube') return false;
    if (on && !this.grafo()) return false;
    if (!this.ctx) return false;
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
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(this.time, d), playbackRate: 1 }); } catch { /* valores fuera de rango */ }
  }
}

export const player = new Reproductor();
