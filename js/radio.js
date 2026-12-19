// Radio del mundo: directorio abierto Radio Browser (https://www.radio-browser.info).
const HOSTS = ['https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];

async function pedir(ruta, params) {
  let ultimo;
  for (const h of HOSTS) {
    const u = new URL(h + '/json/' + ruta);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
    try {
      const r = await fetch(u);
      if (!r.ok) throw new Error('El directorio de radio respondió ' + r.status);
      return await r.json();
    } catch (e) { ultimo = e; }
  }
  throw ultimo;
}

const https = (u) => (/^https:\/\//i.test(u || '') ? u : '');

function norm(e) {
  const art = https(e.favicon);
  const url = https(e.url_resolved) || https(e.url);
  if (!url || e.hls) return null;
  const tag = (e.tags || '').split(',').map((x) => x.trim()).filter(Boolean)[0] || '';
  return {
    id: 'r:' + e.stationuuid, rid: e.stationuuid, source: 'radio', url, vivo: true,
    title: (e.name || 'Emisora').trim().replace(/\s+/g, ' ').slice(0, 90),
    artist: ['Radio', e.country, tag].filter(Boolean).join(' · ').slice(0, 80),
    artistId: null, duration: 0, art, artSmall: art, artLarge: art, genre: '',
  };
}

// Emisoras activas, de la más escuchada a la menos; sólo HTTPS, que es lo que admite la app publicada.
export async function emisoras({ nombre = '', pais = '', genero = '', n = 60 } = {}) {
  const j = await pedir('stations/search', {
    name: nombre, countrycode: pais, tag: genero, limit: n, order: 'clickcount', reverse: 'true', hidebroken: 'true', is_https: 'true',
  });
  const vistas = new Set();
  return j.map(norm).filter((t) => {
    if (!t) return false;
    const k = t.title.toLowerCase();
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

// Emisoras guardadas en otra aplicación: el directorio aporta la dirección vigente; si falta, se usa la guardada.
export async function recuperar(guardadas) {
  const ids = guardadas.map((e) => e.stationuuid).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const vigentes = new Map();
  for (let i = 0; i < ids.length; i += 40) {
    const l = await pedir('stations/byuuid', { uuids: ids.slice(i, i + 40).join(',') }).catch(() => []);
    for (const e of l) vigentes.set(e.stationuuid, e);
  }
  const pistas = [], perdidas = [];
  for (const g of guardadas) {
    const v = vigentes.get(g.stationuuid);
    const t = (v && norm(v)) || norm({ ...g, stationuuid: g.stationuuid || g.url_resolved || g.url });
    if (t) pistas.push(t); else perdidas.push(g.name || 'Emisora sin nombre');
  }
  return { pistas, perdidas };
}

export const paisLocal = () => ((navigator.language || 'es-MX').split('-').find((x, i) => i && /^[a-z]{2}$/i.test(x)) || 'MX').toUpperCase();

export const PAISES = [
  ['MX', 'México'], ['US', 'Estados Unidos'], ['ES', 'España'], ['AR', 'Argentina'], ['CO', 'Colombia'], ['CL', 'Chile'],
  ['PE', 'Perú'], ['VE', 'Venezuela'], ['EC', 'Ecuador'], ['GT', 'Guatemala'], ['CU', 'Cuba'], ['DO', 'República Dominicana'],
  ['PR', 'Puerto Rico'], ['BR', 'Brasil'], ['GB', 'Reino Unido'], ['FR', 'Francia'], ['IT', 'Italia'], ['DE', 'Alemania'],
  ['PT', 'Portugal'], ['CA', 'Canadá'], ['JP', 'Japón'], ['KR', 'Corea del Sur'],
];
export const GENEROS = [
  ['pop', 'Pop'], ['rock', 'Rock'], ['regional mexican', 'Regional mexicana'], ['latin', 'Latina'], ['salsa', 'Salsa'],
  ['reggaeton', 'Reguetón'], ['80s', 'Años 80'], ['90s', 'Años 90'], ['electronic', 'Electrónica'], ['jazz', 'Jazz'],
  ['classical', 'Clásica'], ['lofi', 'Lo-fi'], ['news', 'Noticias'], ['sports', 'Deportes'],
];
