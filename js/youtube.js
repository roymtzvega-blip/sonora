// Fuente: YouTube mediante sus servicios oficiales.
// · Búsqueda: YouTube Data API v3 con la clave gratuita del propio usuario (cuota diaria de 10 000 unidades;
//   cada búsqueda cuesta 100 y la lista de populares 1). Los resultados se guardan un día para ahorrar cuota.
// · Reproducción: reproductor incrustado oficial (IFrame Player API). El video permanece visible mientras suena,
//   como exigen las condiciones de YouTube; no hay descargas ni procesamiento del audio.
// · Sin clave: un enlace de YouTube pegado en la búsqueda se reproduce igualmente (datos por oEmbed).
import { kv } from './db.js';

const API = 'https://www.googleapis.com/youtube/v3';
const DIA = 24 * 3600 * 1000;
let clave = null;

export async function cargar() {
  try { clave = (await kv.get('youtube'))?.clave || null; } catch { clave = null; }
}
export const configurada = () => !!clave;

async function pedir(ruta, params, k = clave) {
  const u = new URL(API + '/' + ruta);
  for (const [a, b] of Object.entries({ ...params, key: k })) u.searchParams.set(a, b);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const motivo = j.error?.errors?.[0]?.reason || '';
    if (motivo === 'quotaExceeded' || motivo === 'dailyLimitExceeded') throw new Error('Se agotó la cuota diaria de búsquedas de YouTube; se renueva mañana.');
    if (r.status === 400 || r.status === 403) throw new Error('YouTube rechazó la clave: ' + (j.error?.message || 'revise que la API esté habilitada.'));
    throw new Error('YouTube respondió ' + r.status);
  }
  return j;
}

export async function guardarClave(k) {
  k = k.trim();
  await pedir('videos', { part: 'id', id: 'dQw4w9WgXcQ' }, k); // comprobación de 1 unidad
  clave = k;
  await kv.set('youtube', { clave });
}
export async function quitarClave() {
  clave = null;
  await kv.set('youtube', null);
}

/* ---------- Normalización ---------- */
const RUIDO = /\s*[([【]([^)\]】]*\b(official|oficial|video|vídeo|audio|lyrics?|letra|visuali[sz]er|hd|4k|mv|m\/v|clip)\b[^)\]】]*)[)\]】]/gi;

export function limpiarTitulo(titulo, canal) {
  let artista = (canal || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*Official$/i, '').trim();
  let t = titulo.replace(RUIDO, '').replace(/\s*\|.*$/, '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) { artista = m[1].trim(); t = m[2].trim(); }
  t = t.replace(/\s*\b(ft\.?|feat\.?)\s.*$/i, '').trim() || titulo;
  return { title: t, artist: artista || 'YouTube' };
}

function segundos(iso = '') {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

function norm(v) {
  const s = v.snippet || {};
  const th = s.thumbnails || {};
  const { title, artist } = limpiarTitulo(s.title || '', s.channelTitle);
  return {
    id: 'y:' + v.id,
    rid: v.id,
    source: 'youtube',
    title,
    artist,
    artistId: null,
    duration: segundos(v.contentDetails?.duration),
    art: (th.high || th.medium || th.default || {}).url || '',
    artSmall: (th.medium || th.default || {}).url || '',
    artLarge: (th.maxres || th.standard || th.high || {}).url || '',
    album: '',
    genre: '',
    video: true,
  };
}

async function detalles(ids) {
  if (!ids.length) return [];
  const j = await pedir('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') });
  const porId = new Map((j.items || []).filter((v) => v.status?.embeddable !== false).map((v) => [v.id, norm(v)]));
  return ids.map((id) => porId.get(id)).filter(Boolean);
}

async function enCache(llave, vigencia, obtener) {
  try {
    const c = await kv.get(llave);
    if (c && Date.now() - c.en < vigencia) return c.datos;
  } catch { /* sin caché */ }
  const datos = await obtener();
  kv.set(llave, { en: Date.now(), datos }).catch(() => {});
  return datos;
}

/* ---------- Enlaces pegados ---------- */
export function idDeEnlace(texto) {
  const s = (texto || '').trim();
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/i);
  return m ? m[1] : null;
}

export async function desdeEnlace(texto) {
  const id = idDeEnlace(texto);
  if (!id) return null;
  if (clave) {
    const [t] = await detalles([id]);
    if (t) return t;
  }
  const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
  if (!r.ok) throw new Error('Ese video no existe o no permite reproducirse fuera de YouTube.');
  const o = await r.json();
  const { title, artist } = limpiarTitulo(o.title || '', o.author_name);
  const img = `https://i.ytimg.com/vi/${id}/`;
  return { id: 'y:' + id, rid: id, source: 'youtube', title, artist, artistId: null, duration: 0,
    art: img + 'hqdefault.jpg', artSmall: img + 'mqdefault.jpg', artLarge: img + 'maxresdefault.jpg', album: '', genre: '', video: true };
}

/* ---------- Catálogo ---------- */
export function buscar(q) {
  const texto = q.trim().toLowerCase();
  return enCache('yt:b:' + texto, DIA, async () => {
    const j = await pedir('search', {
      part: 'id', type: 'video', q, maxResults: 25, videoEmbeddable: 'true', videoSyndicated: 'true',
      videoCategoryId: '10', safeSearch: 'none', relevanceLanguage: (navigator.language || 'es').slice(0, 2),
    });
    return detalles((j.items || []).map((i) => i.id?.videoId).filter(Boolean));
  });
}

export function populares(n = 20) {
  const region = ((navigator.language || 'es-MX').split('-')[1] || 'MX').toUpperCase();
  return enCache('yt:pop:' + region, 6 * 3600 * 1000, async () => {
    const j = await pedir('videos', { part: 'snippet,contentDetails,status', chart: 'mostPopular', videoCategoryId: '10', regionCode: region, maxResults: n });
    return (j.items || []).filter((v) => v.status?.embeddable !== false).map(norm);
  });
}

/* ---------- Reproductor incrustado ---------- */
let apiLista = null;
function cargarApi() {
  if (apiLista) return apiLista;
  apiLista = new Promise((ok, mal) => {
    if (window.YT?.Player) return ok(window.YT);
    const previo = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previo?.(); ok(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiLista = null; mal(new Error('No se pudo cargar el reproductor de YouTube.')); };
    document.head.appendChild(s);
  });
  return apiLista;
}

// Motor con la misma interfaz básica que el elemento <audio>, para que el reproductor general lo maneje igual.
export class MotorYouTube {
  constructor(contenedor, avisar) {
    this.el = contenedor;
    this.avisar = avisar; // (tipo, dato) → play | pause | ended | time | buffering | error
    this.p = null;
    this.listo = null;
    this.estado = -1;
    this.vol = 90;
    this.mudo = false;
    this.vel = 1;
    this.reloj = 0;
  }

  async preparar() {
    if (this.listo) return this.listo;
    this.listo = cargarApi().then((YT) => new Promise((ok) => {
      const div = document.createElement('div');
      this.el.appendChild(div);
      this.p = new YT.Player(div, {
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { this.p.setVolume(this.vol); if (this.mudo) this.p.mute(); ok(); },
          onStateChange: (e) => this.cambio(e.data),
          onError: (e) => this.avisar('error', e.data),
        },
      });
    }));
    this.listo.catch(() => { this.listo = null; });
    return this.listo;
  }

  cambio(s) {
    this.estado = s;
    if (s === 1) { if (this.p.getPlaybackRate() !== this.vel) this.p.setPlaybackRate(this.vel); this.avisar('buffering', false); this.avisar('play'); this.latir(true); }
    else if (s === 2) { this.avisar('pause'); this.latir(false); }
    else if (s === 0) { this.latir(false); this.avisar('ended'); }
    else if (s === 3) this.avisar('buffering', true);
    else if (s === 5 || s === -1) this.avisar('time');
  }

  latir(on) {
    clearInterval(this.reloj);
    if (on) this.reloj = setInterval(() => this.avisar('time'), 250);
  }

  async cargar(id, reproducir, desde = 0) {
    await this.preparar();
    const op = { videoId: id, startSeconds: desde || 0 };
    if (reproducir) this.p.loadVideoById(op); else this.p.cueVideoById(op);
  }

  detener() {
    this.latir(false);
    try { this.p?.stopVideo(); } catch { /* sin reproductor */ }
    this.estado = -1;
  }

  play() { this.p?.playVideo(); }
  pause() { this.p?.pauseVideo(); }
  get paused() { return this.estado !== 1 && this.estado !== 3; }
  get currentTime() { try { return this.p?.getCurrentTime?.() || 0; } catch { return 0; } }
  set currentTime(s) { this.p?.seekTo(s, true); setTimeout(() => this.avisar('time'), 60); }
  get duration() { try { return this.p?.getDuration?.() || NaN; } catch { return NaN; } }
  setVelocidad(v) {
    this.vel = v;
    this.p?.setPlaybackRate?.(v);
  }
  setVolumen(v, mudo) {
    this.vol = Math.round(v * 100);
    this.mudo = mudo;
    if (!this.p?.setVolume) return;
    this.p.setVolume(this.vol);
    mudo ? this.p.mute() : this.p.unMute();
  }
}
