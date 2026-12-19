// Catálogo: API abierta de Audius (millones de pistas con licencia para transmitirse).
const HOST = 'https://api.audius.co/v1';
const APP = 'sonora';

async function pedir(ruta, params = {}) {
  const u = new URL(HOST + ruta);
  u.searchParams.set('app_name', APP);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error('El catálogo respondió ' + r.status);
  return (await r.json()).data;
}

// Réplicas de cada portada: si un nodo no responde, la imagen se pide a otro.
export const espejos = new Map();
const cidDe = (u) => (String(u).match(/\/content\/([^/]+)\//) || [])[1];
function anotar(img) {
  const cid = cidDe(img['150x150'] || img['480x480'] || '');
  if (cid && img.mirrors?.length) espejos.set(cid, img.mirrors);
}
export function siguienteEspejo(src, intento) {
  const cid = cidDe(src);
  const lista = espejos.get(cid) || [];
  if (intento >= lista.length) return null;
  return src.replace(/^https?:\/\/[^/]+/, lista[intento]);
}

const disponible = (t) => t && t.is_available !== false && !t.is_stream_gated && !t.is_delete;

export function normTrack(t) {
  const a = t.artwork || {};
  anotar(a);
  return {
    id: 'a:' + t.id,
    rid: t.id,
    source: 'audius',
    title: t.title,
    artist: t.user?.name || 'Artista desconocido',
    artistId: t.user?.id,
    duration: t.duration,
    art: a['480x480'] || a['150x150'] || '',
    artSmall: a['150x150'] || a['480x480'] || '',
    artLarge: a['1000x1000'] || a['480x480'] || '',
    genre: t.genre || '',
  };
}

function normUser(u) {
  const p = u.profile_picture || {};
  anotar(p);
  return {
    id: u.id,
    name: u.name,
    handle: u.handle,
    followers: u.follower_count || 0,
    tracks: u.track_count || 0,
    art: p['480x480'] || p['150x150'] || '',
    artSmall: p['150x150'] || p['480x480'] || '',
    bio: u.bio || '',
  };
}

function normPlaylist(p) {
  const a = p.artwork || {};
  anotar(a);
  return {
    id: p.id,
    name: p.playlist_name,
    owner: p.user?.name || '',
    description: p.description || '',
    art: a['480x480'] || a['150x150'] || '',
    count: p.track_count ?? p.total_play_count ?? 0,
  };
}

const pistas = (lista) => (lista || []).filter(disponible).map(normTrack);

export const trending = (genre, limit = 30) => pedir('/tracks/trending', { genre, time: 'week', limit }).then(pistas);
export const searchTracks = (q, limit = 40) => pedir('/tracks/search', { query: q, limit }).then(pistas);
export const porAnimo = ({ mood, genre, limit = 40 }) => pedir('/tracks/search', { mood, genre, sort_method: 'popular', limit }).then(pistas);
export const searchArtists = (q) => pedir('/users/search', { query: q, limit: 12 }).then((a) => a.map(normUser));
export const artist = (id) => pedir('/users/' + encodeURIComponent(id)).then(normUser);
export const artistTracks = (id) => pedir(`/users/${encodeURIComponent(id)}/tracks`, { limit: 50 }).then(pistas);
export const trendingPlaylists = () =>
  pedir('/playlists/trending', { time: 'week', limit: 14 }).then((a) => a.map(normPlaylist));
export const playlist = (id) => pedir('/playlists/' + encodeURIComponent(id)).then((a) => normPlaylist(Array.isArray(a) ? a[0] : a));
export const playlistTracks = (id) => pedir(`/playlists/${encodeURIComponent(id)}/tracks`).then(pistas);
export const streamUrl = (t) => `${HOST}/tracks/${encodeURIComponent(t.rid)}/stream?app_name=${APP}`;

// Géneros del catálogo con su nombre en español y un color para las tarjetas.
export const GENEROS = [
  ['Electronic', 'Electrónica', '#5b5bf7'], ['Hip-Hop/Rap', 'Hip-Hop y rap', '#f2994a'],
  ['Pop', 'Pop', '#ff4f8b'], ['Latin', 'Latina', '#e0436b'], ['Rock', 'Rock', '#c0392b'],
  ['R&B/Soul', 'R&B y soul', '#8e44ad'], ['Lo-Fi', 'Lo-fi', '#3d8c7a'], ['Alternative', 'Alternativa', '#2d9cdb'],
  ['House', 'House', '#16a085'], ['Techno', 'Techno', '#34495e'], ['Jazz', 'Jazz', '#b7791f'],
  ['Ambient', 'Ambiental', '#4a7fa7'], ['Acoustic', 'Acústica', '#9c6b3f'], ['Classical', 'Clásica', '#7f6a93'],
  ['Reggae', 'Reggae', '#27ae60'], ['Trap', 'Trap', '#6d4c41'], ['Dubstep', 'Dubstep', '#5e35b1'],
  ['Folk', 'Folk', '#8d6e63'], ['Funk', 'Funk', '#d35400'], ['Soundtrack', 'Bandas sonoras', '#455a64'],
];
export const nombreGenero = (g) => (GENEROS.find((x) => x[0] === g) || [g, g])[1];
