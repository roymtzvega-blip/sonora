// Registro de fuentes de música. Cada fuente aporta catálogo y audio con la misma forma de pista:
// { id, rid, source, title, artist, artistId, duration, art, artSmall, artLarge, album, genre }
//
// Una fuente es un objeto con:
//   id           identificador corto; coincide con track.source
//   nombre       nombre visible
//   descargable  si se permite guardar el audio para escuchar sin conexión
//   video        true si se reproduce con un reproductor de video incrustado en lugar de <audio>
//   activa()     true cuando está lista para usarse
//   buscar(q)    promesa con pistas
//   urlAudio(t)  dirección del audio de una pista
//   alAzar(n)    opcional: pistas para la portada
import * as audius from './api.js';
import * as subsonic from './subsonic.js';
import * as youtube from './youtube.js';

const fuentes = new Map();

export function registrar(f) {
  fuentes.set(f.id, f);
}

registrar({
  id: 'audius',
  nombre: 'Audius',
  descargable: true,
  activa: () => true,
  buscar: (q) => audius.searchTracks(q),
  urlAudio: (t) => audius.streamUrl(t),
});

registrar({
  id: 'subsonic',
  nombre: 'Mi servidor',
  descargable: true,
  activa: subsonic.configurada,
  buscar: subsonic.buscar,
  urlAudio: subsonic.urlAudio,
  alAzar: subsonic.alAzar,
});

registrar({
  id: 'youtube',
  nombre: 'YouTube',
  descargable: false,
  video: true,
  activa: youtube.configurada,
  buscar: youtube.buscar,
  urlAudio: () => null,
});

export const fuente = (t) => (t ? fuentes.get(t.source) || null : null);
export const activas = () => [...fuentes.values()].filter((f) => f.activa());
export const iniciar = () => Promise.all([subsonic.cargar(), youtube.cargar()]);
