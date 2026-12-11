// Letras: búsqueda en LRCLIB, lectura de LRC (por línea y por palabra) y caché local.
import { letras } from './db.js';

const LRCLIB = 'https://lrclib.net/api';

const limpiarTitulo = (s) => String(s || '')
  .replace(/\s*[([][^)\]]*(official|video|audio|lyric|letra|visuali[sz]er|remaster|prod\.?|free dl|out now|mv)[^)\]]*[)\]]/gi, '')
  .replace(/\s+(ft\.?|feat\.?|featuring)\s.*$/i, '')
  .replace(/\s*[([](ft\.?|feat\.?)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+.*$/, (m) => (/(remix|edit|version|mix)/i.test(m) ? m : ''))
  .trim();

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Convierte "[mm:ss.xx]" en segundos.
const aSeg = (m, s) => Number(m) * 60 + Number(s);

export function parseLRC(texto) {
  const lineas = [];
  for (const cruda of String(texto).split(/\r?\n/)) {
    const marcas = [...cruda.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!marcas.length) continue;
    let cuerpo = cruda.replace(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g, '').trim();
    // Formato extendido con tiempo por palabra: <mm:ss.xx>palabra
    let palabras = null;
    if (/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/.test(cuerpo)) {
      palabras = [...cuerpo.matchAll(/<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>([^<]*)/g)]
        .map((m) => ({ t: aSeg(m[1], m[2].replace(':', '.')), w: m[3] }))
        .filter((p) => p.w.length);
      cuerpo = palabras.map((p) => p.w).join('').trim();
    }
    for (const m of marcas) lineas.push({ t: aSeg(m[1], m[2].replace(':', '.')), text: cuerpo, words: palabras });
  }
  lineas.sort((a, b) => a.t - b.t);
  return lineas;
}

const tieneMarcas = (s) => /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(s || '');

function resultado(reg) {
  if (!reg) return { status: 'none' };
  if (reg.instrumental) return { status: 'instrumental' };
  if (reg.syncedLyrics && tieneMarcas(reg.syncedLyrics)) {
    const lines = parseLRC(reg.syncedLyrics).filter((l, i, a) => l.text || (a[i + 1] && a[i + 1].t - l.t > 4));
    if (lines.length) return { status: 'synced', lines, plain: reg.plainLyrics || '' };
  }
  if (reg.plainLyrics) return { status: 'plain', plain: reg.plainLyrics };
  return { status: 'none' };
}

async function pedir(ruta, params) {
  const u = new URL(LRCLIB + ruta);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('LRCLIB ' + r.status);
  return r.json();
}

function mejor(lista, track) {
  const titulo = norm(limpiarTitulo(track.title));
  const artista = norm(track.artist);
  let elegido = null;
  let puntos = -Infinity;
  for (const r of lista || []) {
    let p = 0;
    const rt = norm(r.trackName);
    const ra = norm(r.artistName);
    if (rt === titulo) p += 6; else if (rt.includes(titulo) || titulo.includes(rt)) p += 3; else continue;
    if (ra === artista) p += 5; else if (ra.includes(artista) || artista.includes(ra)) p += 2;
    if (track.duration && r.duration) {
      const d = Math.abs(r.duration - track.duration);
      if (d <= 3) p += 4; else if (d <= 10) p += 1; else p -= 4;
    }
    if (r.syncedLyrics) p += 3;
    if (p > puntos) { puntos = p; elegido = r; }
  }
  return puntos >= 6 ? elegido : null;
}

// Letra incrustada (archivos importados) o descargada: tiene prioridad sobre la búsqueda.
export function desdeTexto(texto) {
  if (!texto) return { status: 'none' };
  return tieneMarcas(texto) ? resultado({ syncedLyrics: texto, plainLyrics: '' }) : resultado({ plainLyrics: texto });
}

export async function buscar(track) {
  const clave = track.id;
  try {
    const guardada = await letras.get(clave);
    if (guardada) return guardada;
  } catch { /* sin caché */ }
  if (track.embeddedLyrics) return desdeTexto(track.embeddedLyrics);
  if (!navigator.onLine) return { status: 'offline' };

  const titulo = limpiarTitulo(track.title);
  let reg = null;
  try {
    reg = await pedir('/get', {
      track_name: titulo,
      artist_name: track.artist,
      duration: track.duration ? Math.round(track.duration) : '',
    });
    if (!reg || (!reg.syncedLyrics && !reg.instrumental)) {
      const lista = await pedir('/search', { track_name: titulo, artist_name: track.artist });
      reg = mejor(lista, track) || reg;
    }
    if (!reg) {
      const lista = await pedir('/search', { q: titulo });
      reg = mejor(lista, track);
    }
  } catch {
    return { status: 'error' };
  }
  const res = resultado(reg);
  letras.set(clave, res).catch(() => {});
  return res;
}

// Índice de la línea vigente en el instante t (búsqueda binaria).
export function lineaEn(lines, t) {
  let lo = 0;
  let hi = lines.length - 1;
  let res = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) { res = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return res;
}

// Avance (0 a 1) dentro de la línea, para el relleno del karaoke.
export function avance(lines, i, t, duracion) {
  if (i < 0) return 0;
  const l = lines[i];
  const fin = lines[i + 1]?.t ?? Math.min(l.t + 6, duracion || l.t + 6);
  if (l.words?.length) {
    const ws = l.words;
    let k = -1;
    for (let j = 0; j < ws.length; j++) if (ws[j].t <= t) k = j;
    if (k < 0) return 0;
    const total = ws.reduce((s, w) => s + w.w.length, 0) || 1;
    const hecho = ws.slice(0, k).reduce((s, w) => s + w.w.length, 0);
    const finPal = ws[k + 1]?.t ?? fin;
    const frac = Math.min(1, (t - ws[k].t) / Math.max(0.05, finPal - ws[k].t));
    return Math.min(1, (hecho + ws[k].w.length * frac) / total);
  }
  // Sin tiempos por palabra: la línea se canta en ~85 % del intervalo, como mucho 7 s.
  const dur = Math.max(0.6, Math.min((fin - l.t) * 0.85, 7));
  return Math.max(0, Math.min(1, (t - l.t) / dur));
}
