// Estado persistente del usuario: me gusta, listas, recientes y ajustes.
import { kv } from './db.js';

const CLAVES = ['liked', 'playlists', 'recent', 'podcasts', 'settings'];

const state = {
  liked: [],
  playlists: [],
  recent: [],
  podcasts: [],
  settings: { theme: 'auto', lyricSize: 'm', motion: 'auto', contrast: false, volume: 0.9, portada: 'caratula', onda: true, acento: 'rojo', cruce: 0, velocidad: 1, velocidadPodcast: 1, colaAuto: true },
};

const bus = new EventTarget();
const emitir = (tipo) => bus.dispatchEvent(new CustomEvent('change', { detail: tipo }));
const guardar = (k) => kv.set(k, state[k]).catch(() => {});

// Sólo los campos necesarios para mostrar y reproducir la pista.
export const limpiar = (t) => ({
  id: t.id, rid: t.rid, source: t.source, title: t.title, artist: t.artist,
  artistId: t.artistId, duration: t.duration, art: t.art, artSmall: t.artSmall,
  artLarge: t.artLarge, genre: t.genre,
  ...(t.url ? { url: t.url } : {}), ...(t.vivo ? { vivo: true } : {}), ...(t.podcastId ? { podcastId: t.podcastId } : {}), ...(t.yt ? { yt: t.yt } : {}),
});

export const store = {
  state,
  on: (fn) => bus.addEventListener('change', (e) => fn(e.detail)),

  async init() {
    for (const k of CLAVES) {
      try {
        const v = await kv.get(k);
        if (v !== undefined) state[k] = k === 'settings' ? { ...state.settings, ...v } : v;
      } catch { /* sin almacenamiento: se usa el estado en memoria */ }
    }
  },

  isLiked: (id) => state.liked.some((t) => t.id === id),
  toggleLike(t) {
    const i = state.liked.findIndex((x) => x.id === t.id);
    if (i >= 0) state.liked.splice(i, 1); else state.liked.unshift(limpiar(t));
    guardar('liked'); emitir('liked');
    return i < 0;
  },

  addRecent(t) {
    state.recent = [limpiar(t), ...state.recent.filter((x) => x.id !== t.id)].slice(0, 40);
    guardar('recent'); emitir('recent');
  },

  createPlaylist(name) {
    const p = { id: 'p' + Date.now().toString(36), name: name.trim() || 'Nueva lista', tracks: [], created: Date.now() };
    state.playlists.unshift(p);
    guardar('playlists'); emitir('playlists');
    return p;
  },
  importarLista(name, tracks) {
    const p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, tracks: tracks.map(limpiar), created: Date.now() };
    state.playlists.unshift(p);
    guardar('playlists'); emitir('playlists');
    return p;
  },
  importarMeGusta(tracks) {
    const ya = new Set(state.liked.map((t) => t.id));
    const nuevas = tracks.filter((t) => !ya.has(t.id)).map(limpiar);
    state.liked.push(...nuevas);
    guardar('liked'); emitir('liked');
    return nuevas.length;
  },
  // Sustituye una referencia importada por la pista que se localizó en una fuente.
  reemplazar(id, t) {
    let en = false;
    for (const p of state.playlists) {
      const i = p.tracks.findIndex((x) => x.id === id);
      if (i >= 0) { p.tracks[i] = limpiar(t); en = true; }
    }
    if (en) { guardar('playlists'); emitir('playlists'); }
    const j = state.liked.findIndex((x) => x.id === id);
    if (j >= 0) { state.liked[j] = limpiar(t); guardar('liked'); emitir('liked'); }
  },
  sigue: (id) => state.podcasts.some((p) => p.id === id),
  alternarPodcast(p) {
    const on = !store.sigue(p.id);
    state.podcasts = on ? [{ id: p.id, name: p.name, author: p.author, art: p.art }, ...state.podcasts] : state.podcasts.filter((x) => x.id !== p.id);
    guardar('podcasts'); emitir('podcasts');
    return on;
  },
  playlist: (id) => state.playlists.find((p) => p.id === id),
  addToPlaylist(id, t) {
    const p = store.playlist(id);
    if (!p) return false;
    if (p.tracks.some((x) => x.id === t.id)) return false;
    p.tracks.push(limpiar(t));
    guardar('playlists'); emitir('playlists');
    return true;
  },
  removeFromPlaylist(id, index) {
    const p = store.playlist(id);
    if (!p) return;
    p.tracks.splice(index, 1);
    guardar('playlists'); emitir('playlists');
  },
  renamePlaylist(id, name) {
    const p = store.playlist(id);
    if (!p || !name.trim()) return;
    p.name = name.trim();
    guardar('playlists'); emitir('playlists');
  },
  deletePlaylist(id) {
    state.playlists = state.playlists.filter((p) => p.id !== id);
    guardar('playlists'); emitir('playlists');
  },

  setSetting(k, v) {
    state.settings[k] = v;
    guardar('settings'); emitir('settings');
  },
};
