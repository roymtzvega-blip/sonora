// Podcasts: directorio público de Apple (búsqueda, populares y episodios). El audio procede del servidor de cada podcast.
import { paisLocal } from './radio.js';

const HOST = 'https://itunes.apple.com';
const segura = (u) => String(u || '').replace(/^http:/i, 'https:');
const imagen = (u, n) => segura(u).replace(/\/\d+x\d+bb(-\d+)?\.(jpg|png|webp)$/i, `/${n}x${n}bb.$2`);

async function pedir(ruta, params = {}) {
  const u = new URL(HOST + ruta);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error('El directorio de podcasts respondió ' + r.status);
  return JSON.parse(await r.text());
}

const normPodcast = (p) => ({
  id: String(p.collectionId), name: p.collectionName || 'Podcast', author: p.artistName || '',
  art: imagen(p.artworkUrl600 || p.artworkUrl100, 600), genre: p.primaryGenreName || '',
});

export async function buscar(q, n = 24) {
  const j = await pedir('/search', { media: 'podcast', term: q, country: paisLocal(), limit: n });
  return (j.results || []).filter((p) => p.collectionId).map(normPodcast);
}

// Podcasts seguidos en otra aplicación: se localizan en el directorio por su RSS o por su nombre y autor exactos.
const claveRss = (u) => String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
const llano = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '');
export async function recuperar(guardados) {
  const hallados = [], perdidos = [];
  for (const g of guardados) {
    let r = null;
    try {
      const j = g.name ? await pedir('/search', { media: 'podcast', entity: 'podcast', term: `${g.name} ${g.author}`.trim().slice(0, 120), country: paisLocal(), limit: 50 }) : {};
      const l = (j.results || []).filter((p) => p.collectionId);
      r = l.find((p) => g.feed && claveRss(p.feedUrl) === claveRss(g.feed))
        || l.find((p) => llano(p.collectionName) === llano(g.name) && (!g.author || llano(p.artistName) === llano(g.author)));
    } catch { /* se informa como no localizado */ }
    if (r) hallados.push(normPodcast(r)); else perdidos.push(g.name || g.feed);
  }
  return { hallados, perdidos };
}

export async function populares(n = 30) {
  const j = await pedir(`/${paisLocal().toLowerCase()}/rss/toppodcasts/limit=${n}/json`);
  const e = j.feed?.entry || [];
  return (Array.isArray(e) ? e : [e]).map((p) => ({
    id: p.id?.attributes?.['im:id'], name: p['im:name']?.label || 'Podcast', author: p['im:artist']?.label || '',
    art: imagen(p['im:image']?.at(-1)?.label, 600), genre: p.category?.attributes?.label || '',
  })).filter((p) => p.id);
}

// Devuelve el podcast y sus episodios recientes con la forma de pista de Sonora.
export async function episodios(id, n = 100) {
  const j = await pedir('/lookup', { id, entity: 'podcastEpisode', limit: n, country: paisLocal() });
  const r = j.results || [];
  const cab = r.find((x) => x.kind === 'podcast');
  if (!cab) throw new Error('El podcast no está disponible.');
  const podcast = normPodcast(cab);
  const lista = r.filter((x) => x.kind === 'podcast-episode' && x.episodeUrl && !/^video/i.test(x.episodeContentType || ''))
    .sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate))
    .map((x) => ({
      id: 'e:' + x.trackId, rid: String(x.trackId), source: 'podcast', url: segura(x.episodeUrl), podcastId: podcast.id,
      title: x.trackName || 'Episodio', artist: podcast.name, artistId: null, duration: Math.round((x.trackTimeMillis || 0) / 1000),
      art: podcast.art, artSmall: imagen(podcast.art, 160), artLarge: podcast.art, genre: '', fecha: x.releaseDate || '',
    }));
  return { podcast, lista };
}

/* ---------- Punto donde se dejó cada episodio ---------- */
const CLAVE = 'sonora-episodios';
let puntos = {};
try { puntos = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { /* sin almacenamiento */ }
export const puntoDe = (id) => puntos[id] || 0;
export function recordarPunto(id, seg, total) {
  delete puntos[id];
  if (seg > 15 && (!total || total - seg > 30)) puntos[id] = Math.floor(seg);
  const ks = Object.keys(puntos);
  for (const k of ks.slice(0, Math.max(0, ks.length - 200))) delete puntos[k];
  try { localStorage.setItem(CLAVE, JSON.stringify(puntos)); } catch { /* sin almacenamiento */ }
}
