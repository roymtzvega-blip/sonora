// Fuente: servidor de música personal con protocolo Subsonic (Navidrome, Gonic, Airsonic, Ampache…).
// La contraseña no se guarda: sólo una sal aleatoria y su token MD5, como prevé el protocolo.
import { kv } from './db.js';
import { md5 } from './md5.js';

let cfg = null; // { url, user, salt, token, nombre }

export async function cargar() {
  try { cfg = (await kv.get('subsonic')) || null; } catch { cfg = null; }
  return cfg;
}
export const configurada = () => !!cfg;
export const datos = () => (cfg ? { url: cfg.url, user: cfg.user, nombre: cfg.nombre } : null);

function url(metodo, params = {}, c = cfg) {
  const u = new URL(c.url.replace(/\/+$/, '') + '/rest/' + metodo);
  const base = { u: c.user, t: c.token, s: c.salt, v: '1.16.1', c: 'sonora', f: 'json' };
  for (const [k, v] of Object.entries({ ...base, ...params })) if (v != null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}

async function pedir(metodo, params, c = cfg) {
  if (!c) throw new Error('No hay servidor configurado.');
  const r = await fetch(url(metodo, params, c));
  if (!r.ok) throw new Error('El servidor respondió ' + r.status);
  const s = (await r.json())['subsonic-response'];
  if (!s || s.status !== 'ok') throw new Error(s?.error?.message || 'Respuesta inválida del servidor.');
  return s;
}

export async function conectar(direccion, usuario, contrasena) {
  let dir = direccion.trim();
  if (!/^https?:\/\//i.test(dir)) dir = 'https://' + dir;
  const salt = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const nuevo = { url: dir.replace(/\/+$/, ''), user: usuario.trim(), salt, token: md5(contrasena + salt) };
  const s = await pedir('ping', {}, nuevo);
  nuevo.nombre = s.type ? s.type.charAt(0).toUpperCase() + s.type.slice(1) : 'Servidor personal';
  cfg = nuevo;
  await kv.set('subsonic', cfg);
  return nuevo.nombre;
}

export async function desconectar() {
  cfg = null;
  await kv.set('subsonic', null);
}

const portada = (id, tam) => (id ? url('getCoverArt', { id, size: tam }) : '');

function norm(s) {
  return {
    id: 's:' + s.id,
    rid: s.id,
    source: 'subsonic',
    title: s.title,
    artist: s.artist || 'Artista desconocido',
    artistId: null,
    duration: s.duration || 0,
    art: portada(s.coverArt, 480),
    artSmall: portada(s.coverArt, 150),
    artLarge: portada(s.coverArt, 1000),
    album: s.album || '',
    genre: s.genre || '',
  };
}

export const buscar = (q) =>
  pedir('search3', { query: q, songCount: 40, artistCount: 0, albumCount: 0 }).then((s) => (s.searchResult3?.song || []).map(norm));
export const alAzar = (n = 24) => pedir('getRandomSongs', { size: n }).then((s) => (s.randomSongs?.song || []).map(norm));
export const urlAudio = (t) => url('stream', { id: t.rid });
