// Importación de listas desde CSV o ZIP (Exportify), enlaces públicos de Deezer o texto «Artista - Título».
// Cada canción importada es una referencia (source «pendiente»): al reproducirla se localiza en las fuentes activas.
import * as api from './api.js';
import * as subsonic from './subsonic.js';
import * as youtube from './youtube.js';
import { media } from './db.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\s*[([].*?[)\]]/g, ' ').replace(/\s+-\s+.*(remaster|version|edit|live|en vivo).*$/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const primerArtista = (a) => String(a || '').split(/\s*[,;]\s*|\s+(?:feat\.?|ft\.?)\s+/i)[0].trim();
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };

const pendiente = ({ title, artist, duration = 0, art = '' }) => ({
  id: 'i:' + hash((title + '|' + (artist || '')).toLowerCase()), rid: '', source: 'pendiente',
  title, artist: artist || 'Artista desconocido', artistId: null, duration: Math.round(duration) || 0, art, artSmall: art, artLarge: art, genre: '',
});
const unicas = (l) => [...new Map(l.filter((t) => t.title).map(pendiente).map((t) => [t.id, t])).values()];

/* ---------- Lectura de formatos ---------- */
export function leerCSV(texto) {
  texto = texto.replace(/^\ufeff/, '');
  const cab = texto.slice(0, texto.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].sort((a, b) => cab.split(b).length - cab.split(a).length)[0];
  const filas = [];
  let fila = [], campo = '', dentro = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentro) {
      if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else dentro = false; } else campo += c;
    } else if (c === '"' && !campo) dentro = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo.replace(/\r$/, '')); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo.replace(/\r$/, '')); filas.push(fila); }
  const h = (filas.shift() || []).map((x) => x.trim().toLowerCase());
  const col = (...res) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const iT = col(/^(track name|track title|t[ií]tulo|title|canci[oó]n|song|nombre de la canci[oó]n)$/, /^(track|name|nombre)$/);
  const iA = col(/^artist name/, /^(artist|artista)s?$/, /^(?!album).*artist(?!.*(uri|genre))/);
  const iD = col(/duration|duraci[oó]n/);
  if (iT < 0) return null;
  const dur = (v) => {
    if (!v) return 0;
    if (v.includes(':')) return v.split(':').reduce((s, x) => s * 60 + Number(x), 0) || 0;
    const n = Number(v) || 0;
    return /ms/.test(h[iD]) || n > 20000 ? n / 1000 : n;
  };
  return unicas(filas.map((f) => ({ title: (f[iT] || '').trim(), artist: iA < 0 ? '' : (f[iA] || '').trim().replace(/\s*[;,]\s*/g, ', '), duration: iD < 0 ? 0 : dur(f[iD]) })));
}

export function leerTexto(texto) {
  return unicas(texto.split(/\r?\n/).map((l) => l.replace(/^\s*(\d+[.)]|[-•*])\s+/, '').trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: l };
  }));
}

async function leerZip(buf) {
  const v = new DataView(buf);
  let fin = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('El archivo ZIP no es válido.');
  let p = v.getUint32(fin + 16, true);
  const archivos = [];
  for (let k = v.getUint16(fin + 10, true); k > 0; k--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true), ln = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(new Uint8Array(buf, p + 46, ln));
    p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/\.(csv|txt|m3u8?)$/i.test(nombre) || /(^|\/)(__MACOSX|\.)/.test(nombre) || (metodo !== 0 && metodo !== 8)) continue;
    const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    let flujo = new Blob([new Uint8Array(buf, ini, tam)]).stream();
    if (metodo === 8) flujo = flujo.pipeThrough(new DecompressionStream('deflate-raw'));
    archivos.push({ nombre: nombre.split('/').pop(), texto: await new Response(flujo).text() });
  }
  return archivos;
}

/* ---------- OfflineTune: listas M3U y copia de seguridad ---------- */
export function leerM3U(texto) {
  const out = [];
  let info = null;
  for (const l of texto.replace(/^\ufeff/, '').split(/\r?\n/).map((x) => x.trim())) {
    const m = l.match(/^#EXTINF:\s*(-?[\d.]+)[^,]*,(.*)$/i);
    if (m) { info = { texto: m[2].trim(), duration: Math.max(0, Number(m[1]) || 0) }; continue; }
    if (!l || l.startsWith('#')) continue;
    let nombre = l.split(/[\\/]/).pop();
    try { nombre = decodeURIComponent(nombre); } catch { /* nombre sin codificar */ }
    const [p] = leerTexto(info?.texto || nombre.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' '));
    if (p) out.push({ ...p, duration: info?.duration || 0 });
    info = null;
  }
  return unicas(out);
}

// Objetos de una sección de la copia, esté en el primer nivel o anidada, como lista o como texto JSON.
function seccion(raiz, nombre) {
  const abrir = (v) => {
    if (typeof v === 'string' && /^\s*[[{]/.test(v)) try { return JSON.parse(v); } catch { return null; }
    return v;
  };
  const buscar = (o, nivel) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    for (const [k, bruto] of Object.entries(o)) {
      const v = abrir(bruto);
      if (nombre.test(k) && Array.isArray(v)) {
        const l = v.map(abrir).filter((x) => x && typeof x === 'object');
        if (l.length) return l;
      }
    }
    for (const bruto of Object.values(o)) {
      const l = nivel > 0 && buscar(abrir(bruto), nivel - 1);
      if (l) return l;
    }
    return null;
  };
  return buscar(raiz, 2) || [];
}

// La copia no incluye audio: cada canción conserva su título, su artista y su video de origen.
export function leerRespaldo(texto) {
  let j;
  try { j = JSON.parse(texto.replace(/^\ufeff/, '')); } catch { return null; }
  const clave = (s) => String(s?.videoId ?? s?.songId ?? s?.id ?? '');
  const pista = (s) => {
    const v = clave(s);
    const yt = /^[\w-]{11}$/.test(v) ? v : '';
    const art = /^https:/.test(s.thumbnailUrl || '') ? s.thumbnailUrl : '';
    return { ...pendiente({ title: String(s.title || '').trim(), artist: s.artist, duration: Number(s.durationSec ?? s.duration) || 0, art }), ...(yt ? { yt } : {}) };
  };
  const lista = (x) => (Array.isArray(x) ? x : []);
  const canciones = lista(Array.isArray(j) ? j : j.songs ?? j.library ?? j.tracks).filter((s) => s?.title);
  const porId = new Map(canciones.map((s) => [clave(s), pista(s)]));
  const resolver = (x) => (typeof x === 'object' && x ? (x.title ? pista(x) : porId.get(clave(x))) : porId.get(String(x)));
  const limpia = (l) => [...new Map(l.filter(Boolean).map((t) => [t.id, t])).values()];
  const cruces = lista(j.playlistSongs ?? j.playlist_songs);
  const listas = lista(j.playlists).map((p) => {
    const propias = p.songs ?? p.songIds ?? p.tracks ?? p.entries ?? p.videoIds;
    const items = propias ? lista(propias) : cruces.filter((c) => c.playlistId === p.id);
    const orden = items.every((c) => Number.isFinite(c?.position)) ? [...items].sort((a, b) => a.position - b.position) : items;
    return { nombre: String(p.name || p.title || 'Lista de OfflineTune'), pistas: limpia(orden.map(resolver)) };
  }).filter((l) => l.pistas.length);
  const marcadas = canciones.filter((s) => s.liked === true || s.liked === 1).sort((a, b) => (b.likedAt || 0) - (a.likedAt || 0));
  const favoritas = limpia([...marcadas, ...lista(j.favorites ?? j.liked)].map(resolver));
  const uno = (o, ...ks) => { for (const k of ks) if (typeof o[k] === 'string' && o[k].trim()) return o[k].trim(); return ''; };
  const emisoras = seccion(j, /^(radio_?favorites|radio_?stations|favorite_?stations|stations|radios?|emisoras)$/i).map((e) => ({
    stationuuid: uno(e, 'uuid', 'stationuuid', 'id'), name: uno(e, 'name', 'title'), url_resolved: uno(e, 'url_resolved', 'streamUrl'), url: uno(e, 'url'),
    favicon: uno(e, 'favicon', 'image', 'art', 'logo'), country: uno(e, 'country'), tags: Array.isArray(e.tags) ? e.tags.join(',') : uno(e, 'tags'),
  })).filter((e) => e.stationuuid || (e.name && (e.url || e.url_resolved)));
  const programas = seccion(j, /^(podcasts|podcast_?subscriptions|subscriptions|feeds)$/i)
    .map((p) => ({ feed: uno(p, 'feedUrl', 'feed', 'rssUrl', 'url'), name: uno(p, 'title', 'name'), author: uno(p, 'author', 'artist') }))
    .filter((p) => p.feed || p.name);
  return { canciones: limpia([...porId.values()]), listas, favoritas, emisoras, programas };
}

const titulo = (n) => n.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || 'Lista importada';
const deTexto = (nombre, texto) => ({ nombre: titulo(nombre), pistas: /\.m3u8?$/i.test(nombre) ? leerM3U(texto) : (/\.txt$/i.test(nombre) ? null : leerCSV(texto)) || leerTexto(texto) });

export async function desdeArchivo(f) {
  if (f.size > 30 * 1048576) throw new Error('El archivo es demasiado grande para ser una lista.');
  const listas = /\.zip$/i.test(f.name)
    ? (await leerZip(await f.arrayBuffer())).map((a) => deTexto(a.nombre, a.texto))
    : [deTexto(f.name, await f.text())];
  return listas.filter((l) => l.pistas.length);
}

// Deezer no admite peticiones directas desde el navegador; ofrece JSONP en su API pública.
function deezer(ruta) {
  return new Promise((ok, mal) => {
    const cb = 'sonoraDz' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const fin = (f, x) => { clearTimeout(reloj); delete window[cb]; s.remove(); f(x); };
    const reloj = setTimeout(() => fin(mal, new Error('Deezer no respondió.')), 15000);
    window[cb] = (j) => (j.error ? fin(mal, new Error('La lista de Deezer no existe o no es pública.')) : fin(ok, j));
    s.onerror = () => fin(mal, new Error('No se pudo conectar con Deezer.'));
    s.src = `https://api.deezer.com/${ruta}${ruta.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    document.head.appendChild(s);
  });
}
export async function desdeDeezer(enlace) {
  const m = enlace.match(/deezer\.com\/(?:[a-z-]+\/)?(playlist|album)\/(\d+)/i);
  if (!m) throw new Error('Use el enlace completo de la lista, con la forma deezer.com/playlist/…');
  const tipo = m[1].toLowerCase(), id = m[2];
  const p = await deezer(`${tipo}/${id}`);
  const todas = [];
  for (let i = 0; i < 2000; i += 100) {
    const j = await deezer(`${tipo}/${id}/tracks?limit=100&index=${i}`);
    todas.push(...(j.data || []));
    if (!j.next) break;
  }
  const art = p.cover_medium || p.picture_medium || '';
  return [{ nombre: p.title || 'Lista de Deezer', pistas: unicas(todas.map((t) => ({ title: t.title, artist: t.artist?.name, duration: t.duration, art: t.album?.cover_medium || art }))) }];
}

/* ---------- Localización en las fuentes activas ---------- */
const coincide = (p, x) => {
  if (!norm(p.title) || norm(p.title) !== norm(x.title)) return false;
  const a = norm(primerArtista(p.artist)), b = norm(x.artist);
  return p.artist === 'Artista desconocido' || a === b || (a.length > 3 && b.includes(a)) || (b.length > 3 && a.includes(b));
};
export async function localizar(t) {
  try {
    const r = (await media.all()).find((x) => x.meta.source !== 'podcast' && coincide(t, x.meta));
    if (r) return r.meta;
  } catch { /* sin almacenamiento local */ }
  if (!navigator.onLine) return null;
  const artista = t.artist === 'Artista desconocido' ? '' : primerArtista(t.artist);
  const q = `${artista} ${t.title}`.trim();
  if (subsonic.configurada()) {
    const r = (await subsonic.buscar(q).catch(() => [])).find((x) => coincide(t, x));
    if (r) return r;
  }
  // Las canciones de OfflineTune recuerdan su video: se reproducen con el reproductor oficial.
  if (t.yt) {
    const r = await youtube.desdeEnlace('https://youtu.be/' + t.yt).catch(() => null);
    if (r) return { ...r, title: t.title, artist: t.artist, duration: r.duration || t.duration };
  }
  const r = (await api.searchTracks(q, 20).catch(() => [])).find((x) => coincide(t, x) && (!t.duration || Math.abs(x.duration - t.duration) < 20));
  if (r) return r;
  if (youtube.configurada()) {
    const ys = (await youtube.buscar(q)).slice(0, 8);
    return (t.duration && ys.find((y) => Math.abs(y.duration - t.duration) <= 12)) || ys[0] || null;
  }
  return null;
}
