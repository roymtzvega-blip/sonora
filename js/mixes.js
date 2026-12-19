// Mixes por ánimo y actividad, formados con el catálogo de Audius. Cambian cada día.
import * as api from './api.js';
import { store } from './store.js';

// [id, nombre, descripción, color, consultas {mood, genre}]
export const MIXES = [
  ['gym', 'Gimnasio', 'Energía para entrenar', '#ff375f', [{ mood: 'Energizing' }, { mood: 'Fiery' }, { genre: 'Trap', mood: 'Aggressive' }]],
  ['cardio', 'Cardio', 'Ritmo constante para correr', '#ff7a1a', [{ mood: 'Upbeat', genre: 'House' }, { mood: 'Energizing', genre: 'Electronic' }, { mood: 'Excited' }]],
  ['fiesta', 'Fiesta', 'Para subir el volumen', '#b23cff', [{ mood: 'Rowdy' }, { mood: 'Excited', genre: 'Electronic' }, { mood: 'Upbeat', genre: 'Latin' }]],
  ['concentracion', 'Concentración', 'Trabajar o estudiar sin distracciones', '#2d7ff9', [{ genre: 'Lo-Fi' }, { mood: 'Peaceful', genre: 'Electronic' }, { genre: 'Ambient' }]],
  ['relajacion', 'Relajación', 'Bajar el ritmo', '#1f9d8a', [{ mood: 'Peaceful' }, { mood: 'Easygoing' }, { genre: 'Acoustic' }]],
  ['viaje', 'En camino', 'Compañía para la carretera', '#b8860b', [{ mood: 'Easygoing', genre: 'Electronic' }, { mood: 'Cool' }, { mood: 'Upbeat', genre: 'Pop' }]],
  ['romantico', 'Romántico', 'Para dos', '#e0436b', [{ mood: 'Romantic' }, { mood: 'Sensual' }, { mood: 'Tender' }]],
  ['nostalgia', 'Melancolía', 'Días grises', '#5b6b8c', [{ mood: 'Melancholy' }, { mood: 'Sentimental' }, { mood: 'Yearning' }]],
  ['dormir', 'Dormir', 'Sonidos suaves para descansar', '#3b3f8f', [{ genre: 'Ambient', mood: 'Peaceful' }, { genre: 'Ambient' }]],
];
export const mixDe = (id) => MIXES.find((m) => m[0] === id);

function aleatorioDelDia(clave) {
  let h = 2166136261;
  for (const c of new Date().toDateString() + clave) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
}
function componer(clave, pistas, n = 50) {
  const r = aleatorioDelDia(clave);
  const b = [...new Map(pistas.filter((t) => t.duration >= 75 && t.duration <= 720).map((t) => [t.id, t])).values()];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  const porArtista = new Map();
  return b.filter((t) => { const v = (porArtista.get(t.artist) || 0) + 1; porArtista.set(t.artist, v); return v <= 2; }).slice(0, n);
}
const juntar = async (promesas) => {
  const rs = await Promise.allSettled(promesas);
  if (rs.every((r) => r.status === 'rejected')) throw rs[0].reason;
  return rs.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
};

const memoria = new Map();
export async function cargarMix(id) {
  const m = mixDe(id);
  if (!m) return [];
  const llave = id + new Date().toDateString();
  if (!memoria.has(llave)) memoria.set(llave, componer(id, await juntar(m[4].map((c) => api.porAnimo(c)))));
  return memoria.get(llave);
}

// Mix del día: los géneros que más escucha el usuario, junto con algunas de sus favoritas.
export async function mixDelDia() {
  const base = [...store.state.liked, ...store.state.recent].filter((t) => t.source === 'audius');
  const cuenta = new Map();
  for (const t of base) if (t.genre) cuenta.set(t.genre, (cuenta.get(t.genre) || 0) + 1);
  const generos = [...cuenta].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
  if (!generos.length) return [];
  const llave = 'dia' + new Date().toDateString() + generos.join();
  if (!memoria.has(llave)) {
    const nuevas = await juntar(generos.map((g) => api.trending(g, 40)));
    memoria.set(llave, componer('dia', [...componer('fav', store.state.liked.filter((t) => t.source === 'audius'), 10), ...nuevas], 40));
  }
  return memoria.get(llave);
}
