// Sonora — interfaz: navegación, vistas, reproductor, letras, karaoke, descargas y accesibilidad.
import * as api from './api.js';
import { media, kv } from './db.js';
import { player } from './player.js';
import * as Ly from './lyrics.js';
import { store, limpiar } from './store.js';
import { leerEtiquetas } from './tags.js';
import * as fuentes from './fuentes.js';
import * as subsonic from './subsonic.js';
import * as youtube from './youtube.js';
import * as radio from './radio.js';
import * as podcasts from './podcasts.js';
import * as mixes from './mixes.js';
import * as importador from './importar.js';
import * as onda from './onda.js';

/* ---------- Utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { if (!isFinite(s) || s < 0) s = 0; s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const largo = (s) => { s = Math.floor(s || 0); const m = Math.floor(s / 60); return m ? `${m} min ${s % 60} s` : `${s} s`; };
const duracion = (t) => (t.vivo ? 'En vivo' : t.duration ? (t.duration >= 3600 ? `${Math.floor(t.duration / 3600)} h ${Math.floor((t.duration % 3600) / 60)} min` : fmt(t.duration)) : '');
const esHablado = (t) => t?.source === 'radio' || t?.source === 'podcast';
const icon = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const miles = (n) => new Intl.NumberFormat('es-MX', { notation: n >= 10000 ? 'compact' : 'standard' }).format(n || 0);
const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3a46"/><stop offset="1" stop-color="#1c1c24"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M42 66V36l24-5v28" fill="none" stroke="#8a8a99" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="36" cy="66" r="6" fill="#8a8a99"/><circle cx="60" cy="59" r="6" fill="#8a8a99"/></svg>');
const view = $('#view');
const main = $('#main');
const reduceMotion = () => document.documentElement.classList.contains('reduce-motion') || (matchMedia('(prefers-reduced-motion: reduce)').matches);

/* ---------- Medios locales (descargas e importaciones) ---------- */
const downloaded = new Set();
const downloading = new Map();
const artUrls = new Map();

async function cargarMedios() {
  try {
    for (const r of await media.all()) {
      downloaded.add(r.id);
      if (r.art && !artUrls.has(r.id)) artUrls.set(r.id, URL.createObjectURL(r.art));
    }
  } catch { /* sin IndexedDB */ }
}
async function mediosDe(tipo) {
  try { return (await media.all()).filter((r) => r.kind === tipo).sort((a, b) => b.at - a.at); } catch { return []; }
}
function artOf(t, tam = 'm') {
  if (!t) return PH;
  if (artUrls.has(t.id)) return artUrls.get(t.id);
  if (!navigator.onLine) return PH;
  return (tam === 's' ? t.artSmall : tam === 'l' ? t.artLarge : t.art) || t.art || PH;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || img.dataset.fb) return;
  const n = +(img.dataset.try || 0);
  const otro = api.siguienteEspejo(img.src, n);
  if (otro) { img.dataset.try = n + 1; img.src = otro; return; }
  img.dataset.fb = '1';
  img.src = PH;
}, true);

/* ---------- Registro de listas en pantalla ---------- */
const lists = new Map();
let seq = 0;
const reg = (tracks, label) => { const k = 'L' + ++seq; lists.set(k, { tracks, label }); return k; };
const trackDe = (el) => { const l = lists.get(el.dataset.list); return l ? l.tracks[+el.dataset.i] : null; };

/* ---------- Componentes ---------- */
function likeBtn(t, extra = '') {
  const on = store.isLiked(t.id);
  return `<button class="icon-btn" data-action="like" ${extra} data-like-id="${esc(t.id)}" aria-pressed="${on}" aria-label="Me gusta: ${esc(t.title)}">${icon(on ? 'heart-fill' : 'heart')}</button>`;
}
// Botón de descarga de cada fila; sólo en fuentes que permiten guardar el audio.
function dlEstado(t) {
  if (downloading.has(t.id)) return [`<span class="dl-pct">${downloading.get(t.id)}%</span>`, `Descargando ${t.title}`];
  if (downloaded.has(t.id)) return [icon('check'), `Descargada. Eliminar la descarga de ${t.title}`];
  return [icon('download'), `Descargar ${t.title}`];
}
function dlBtn(t, ref) {
  if (!fuentes.fuente(t)?.descargable) return '';
  const [html, txt] = dlEstado(t);
  return `<button class="icon-btn" data-action="dl-row" ${ref} data-dl-id="${esc(t.id)}" aria-label="${esc(txt)}">${html}</button>`;
}
function trackRow(t, i, k, { num = false, pl = '' } = {}) {
  const cur = player.current?.id === t.id;
  const dl = downloaded.has(t.id);
  const ref = `data-list="${k}" data-i="${i}"`;
  return `<li class="row${cur ? ' is-current' : ''}" data-id="${esc(t.id)}">
    <button class="row-play" data-action="play" ${ref} aria-label="Reproducir ${esc(t.title)}, de ${esc(t.artist)}${t.vivo ? ', en vivo' : t.duration ? ', ' + largo(t.duration) : ''}${dl ? ', disponible sin conexión' : ''}">
      ${num ? `<span class="row-num" aria-hidden="true">${i + 1}</span>` : ''}
      <img class="row-art" src="${esc(artOf(t, 's'))}" alt="" loading="lazy">
      <span class="row-meta"><span class="row-title">${esc(t.title)}</span><span class="row-artist">${dl ? icon('download') : ''}${esc(t.artist)}</span></span>
    </button>
    <span class="row-dur" aria-hidden="true">${duracion(t)}</span>
    ${dlBtn(t, ref)}
    ${likeBtn(t, ref)}
    <button class="icon-btn" data-action="menu" ${ref} ${pl ? `data-pl="${esc(pl)}"` : ''} aria-haspopup="menu" aria-label="Más opciones para ${esc(t.title)}">${icon('more')}</button>
  </li>`;
}
const trackList = (tracks, k, opts = {}) => `<ul class="tracks${opts.cols ? ' two-col' : ''}">${tracks.map((t, i) => trackRow(t, i, k, opts)).join('')}</ul>`;

function card(t, i, k) {
  return `<li><button class="card-btn" data-action="play" data-list="${k}" data-i="${i}" aria-label="Reproducir ${esc(t.title)}, de ${esc(t.artist)}">
    <span class="card-art"><img src="${esc(artOf(t))}" alt="" loading="lazy"><span class="card-play" aria-hidden="true">${icon('play')}</span></span>
    <span class="card-title">${esc(t.title)}</span><span class="card-sub">${esc(t.artist)}</span></button></li>`;
}
function linkCard(href, img, title, sub, round = false) {
  return `<li><a class="card-btn" href="${href}">
    <span class="card-art${round ? ' round' : ''}">${img}</span>
    <span class="card-title">${esc(title)}</span><span class="card-sub">${esc(sub)}</span></a></li>`;
}
const imgTag = (src) => `<img src="${esc(src || PH)}" alt="" loading="lazy">`;
function mosaico(tracks) {
  const arts = [...new Set(tracks.map((t) => artOf(t)).filter((a) => a !== PH))].slice(0, 4);
  if (arts.length < 4) return imgTag(arts[0] || PH);
  return `<span class="mosaic">${arts.map(imgTag).join('')}</span>`;
}
function shelf(title, inner, more = '') {
  return `<section class="shelf" aria-labelledby="h-${++seq}"><div class="shelf-h"><h2 id="h-${seq}">${esc(title)}</h2>${more ? `<a class="see-all" href="${more}">Ver todo</a>` : ''}</div>${inner}</section>`;
}
const row = (items) => `<ul class="shelf-row">${items}</ul>`;
const empty = (ic, title, text, extra = '') => `<div class="empty">${icon(ic)}<h2>${esc(title)}</h2><p>${esc(text)}</p>${extra}</div>`;
const skeleton = () => `<div class="skel" style="height:40px;width:220px;margin-bottom:24px"></div><div class="skel" style="height:240px;margin-bottom:28px"></div>${'<div class="skel" style="height:58px;margin-bottom:8px"></div>'.repeat(6)}`;
const collActions = (k, extra = '') => `<div class="coll-actions">
  <button class="btn primary" data-action="play" data-list="${k}" data-i="0">${icon('play')}Reproducir</button>
  <button class="btn" data-action="play-shuffle" data-list="${k}">${icon('shuffle')}Aleatorio</button>${extra}</div>`;

/* ---------- Navegación ---------- */
let routeTok = 0;
let primera = true;
const rutas = [
  [/^#\/?$/, vInicio],
  [/^#\/buscar(?:\?q=(.*))?$/, vBuscar],
  [/^#\/radio(?:\?(.*))?$/, vRadio],
  [/^#\/podcasts(?:\?q=(.*))?$/, vPodcasts],
  [/^#\/podcast\/(\d+)$/, vPodcast],
  [/^#\/mixes$/, vMixes],
  [/^#\/mix\/([\w-]+)$/, vMix],
  [/^#\/tendencias$/, () => vGenero(null)],
  [/^#\/genero\/(.+)$/, (tok, g) => vGenero(decodeURIComponent(g), tok)],
  [/^#\/artista\/([^/]+)$/, vArtista],
  [/^#\/lista\/([^/]+)$/, vLista],
  [/^#\/mi-lista\/([^/]+)$/, vMiLista],
  [/^#\/biblioteca(?:\/(\w+))?$/, vBiblioteca],
];

async function enrutar() {
  const h = location.hash || '#/';
  const tok = ++routeTok;
  lists.clear();
  cerrarMenu();
  marcarNav(h);
  const r = rutas.find(([re]) => re.test(h)) || rutas[0];
  const m = h.match(r[0]) || [];
  view.innerHTML = skeleton();
  main.scrollTop = 0;
  try {
    await r[1](tok, ...m.slice(1));
  } catch (e) {
    if (tok !== routeTok) return;
    view.innerHTML = empty('offline', 'No se pudo cargar esta sección',
      navigator.onLine ? 'El catálogo no respondió. Inténtalo de nuevo en unos segundos.' : 'No hay conexión. Tus descargas siguen disponibles en la Biblioteca.',
      `<button class="btn" data-action="retry">Reintentar</button>`);
    setTitulo('Sin conexión');
  }
  if (tok !== routeTok) return;
  if (!primera) {
    const destino = $('#q', view) || $('h1', view);
    if (destino) { if (destino.tagName === 'H1') destino.tabIndex = -1; destino.focus({ preventScroll: true }); }
  }
  primera = false;
}
const vigente = (tok) => tok === routeTok;
function setTitulo(t) { document.title = t ? `${t} · Sonora` : 'Sonora'; }
function marcarNav(h) {
  const sec = h.startsWith('#/buscar') || h.startsWith('#/genero') ? 'buscar'
    : h.startsWith('#/radio') ? 'radio' : h.startsWith('#/podcast') ? 'podcasts'
    : h.startsWith('#/biblioteca/descargas') ? 'descargas'
    : h.startsWith('#/biblioteca') || h.startsWith('#/mi-lista') ? 'biblioteca'
    : h === '#/' || h === '#' || h === '' ? 'inicio' : '';
  $$('[data-nav]').forEach((a) => (a.dataset.nav.split(' ').includes(sec) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $$('#side-playlists a').forEach((a) => (a.getAttribute('href') === h ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}

/* ---------- Vistas ---------- */
function saludo() {
  const h = new Date().getHours();
  return h < 6 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

// En el teléfono no hay barra lateral: Importar y Ajustes se abren desde la cabecera de Inicio.
const cabInicio = (titulo) => `<div class="cab-inicio"><div><p class="eyebrow">${saludo()}</p><h1 class="page-title">${esc(titulo)}</h1></div>
  <div class="cab-acciones"><button class="icon-btn" data-action="import" aria-label="Importar música de este dispositivo">${icon('upload')}</button>
  <button class="icon-btn" data-action="settings" aria-label="Ajustes">${icon('settings')}</button></div></div>`;
const mixGrid = (n = 99) => `<div class="genre-grid mixes">${mixes.MIXES.slice(0, n).map(([id, nombre, desc, c]) =>
  `<a class="genre-tile" style="background:linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 50%, #000))" href="#/mix/${id}"><span>${esc(nombre)}<small>${esc(desc)}</small></span></a>`).join('')}</div>`;
const podCard = (p) => linkCard(`#/podcast/${p.id}`, imgTag(p.art), p.name, p.author);

async function vInicio(tok) {
  setTitulo('Inicio');
  if (!navigator.onLine) return vInicioSinConexion(tok);
  const propio = subsonic.configurada() ? subsonic.alAzar(16).catch(() => []) : Promise.resolve([]);
  const enYT = youtube.configurada() ? youtube.populares(20).catch(() => []) : Promise.resolve([]);
  const aLoMucho = (p, ms = 4000) => Promise.race([p.catch(() => []), new Promise((ok) => setTimeout(ok, ms, []))]);
  const extras = Promise.all([aLoMucho(mixes.mixDelDia()), aLoMucho(radio.emisoras({ pais: radio.paisLocal(), n: 24 })), aLoMucho(podcasts.populares(16))]);
  const generos = [['Latin', 'Latina en tendencia'], ['Electronic', 'Electrónica'], ['Hip-Hop/Rap', 'Hip-hop y rap'], ['Lo-Fi', 'Lo-fi para concentrarte']];
  const [tr, pls, ...gs] = await Promise.allSettled([
    api.trending(null, 30), api.trendingPlaylists(), ...generos.map(([g]) => api.trending(g, 16)),
  ]);
  const [mias, vistos, [delDia, emis, pods]] = await Promise.all([propio, enYT, extras]);
  if (!vigente(tok)) return;
  if (tr.status === 'rejected') throw tr.reason;
  const top = tr.value;
  const kTop = reg(top, 'Tendencias de la semana');
  const f = top[0];
  let html = cabInicio('Inicio');
  if (f) {
    html += `<section class="hero" aria-label="Destacado">
      <div class="hero-bg" aria-hidden="true"><img src="${esc(artOf(f))}" alt=""></div>
      <img class="hero-art" src="${esc(artOf(f, 'l'))}" alt="">
      <div class="hero-text">
        <span class="eyebrow">Número 1 de la semana</span>
        <h2>${esc(f.title)}</h2>
        <p>${esc(f.artist)}${f.genre ? ' · ' + esc(api.nombreGenero(f.genre)) : ''}</p>
        <div class="hero-actions">
          <button class="btn primary" data-action="play" data-list="${kTop}" data-i="0">${icon('play')}Reproducir</button>
          <button class="btn" data-action="play-shuffle" data-list="${kTop}">${icon('shuffle')}Mezclar las tendencias</button>
        </div>
      </div></section>`;
  }
  html += shelf('Mixes para cada momento', mixGrid(6), '#/mixes');
  if (delDia.length) { const k = reg(delDia, 'Mix del día'); html += shelf('Mix del día, según lo que escuchas', row(delDia.slice(0, 20).map((t, i) => card(t, i, k)).join(''))); }
  if (mias.length) { const k = reg(mias, 'Mi servidor'); html += shelf('De tu colección', row(mias.map((t, i) => card(t, i, k)).join(''))); }
  if (vistos.length) { const k = reg(vistos, 'Lo más visto en YouTube'); html += shelf('Lo más visto en YouTube', row(vistos.map((t, i) => card(t, i, k)).join(''))); }
  const rec = store.state.recent;
  if (rec.length) { const k = reg(rec, 'Escuchado recientemente'); html += shelf('Escuchado recientemente', row(rec.slice(0, 14).map((t, i) => card(t, i, k)).join('')), '#/biblioteca/recientes'); }
  html += shelf('Lo más escuchado esta semana', trackList(top.slice(0, 10), kTop, { num: true, cols: true }), '#/tendencias');
  if (pls.status === 'fulfilled' && pls.value.length) {
    html += shelf('Listas destacadas', row(pls.value.map((p) => linkCard(`#/lista/${encodeURIComponent(p.id)}`, imgTag(p.art), p.name, p.owner)).join('')));
  }
  gs.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !r.value.length) return;
    const [g, titulo] = generos[i];
    const k = reg(r.value, titulo);
    html += shelf(titulo, row(r.value.map((t, j) => card(t, j, k)).join('')), `#/genero/${encodeURIComponent(g)}`);
  });
  if (emis.length) { const k = reg(emis, 'Radio en vivo'); html += shelf('Radio en vivo', row(emis.slice(0, 16).map((t, i) => card(t, i, k)).join('')), '#/radio'); }
  if (pods.length) html += shelf('Podcasts populares', row(pods.map(podCard).join('')), '#/podcasts');
  html += shelf('Explorar por género', genreGrid(8), '#/buscar');
  view.innerHTML = html;
}

async function vInicioSinConexion(tok) {
  const [d, l] = await Promise.all([mediosDe('download'), mediosDe('local')]);
  if (!vigente(tok)) return;
  const pistas = [...d, ...l].map((r) => r.meta);
  let html = cabInicio('Tu música sin conexión');
  if (!pistas.length) {
    html += empty('offline', 'Aún no tienes música sin conexión', 'Cuando haya conexión, descarga canciones desde su menú o importa archivos de tu equipo.');
  } else {
    const k = reg(pistas, 'Sin conexión');
    html += collActions(k) + `<div style="height:18px"></div>` + trackList(pistas, k);
  }
  view.innerHTML = html;
}

const genreGrid = (n = 99) => `<div class="genre-grid">${api.GENEROS.slice(0, n).map(([g, es, c]) =>
  `<a class="genre-tile" style="background:linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 55%, #000))" href="#/genero/${encodeURIComponent(g)}">${esc(es)}</a>`).join('')}</div>`;

let modoBusqueda = 'linea'; // linea | local | videos
let buscarTok = 0;
let buscarTimer = 0;
async function vBuscar(tok, q = '') {
  setTitulo('Buscar');
  q = decodeURIComponent(q || '');
  view.innerHTML = `<h1 class="page-title">Buscar</h1>
    <form class="search-box" role="search" data-form="search">
      ${icon('search')}
      <label class="sr-only" for="q">Buscar canciones y artistas</label>
      <input id="q" type="search" placeholder="Canciones, artistas, estilos…" value="${esc(q)}" autocomplete="off" enterkeyhint="search" spellcheck="false">
    </form>
    <div class="chips modos" role="group" aria-label="Dónde buscar">${[['linea', 'En línea'], ['local', 'Sin datos'], ['videos', 'Videos']].map(([m, n]) => `<button class="chip" data-action="modo-busqueda" data-modo="${m}" aria-pressed="${m === modoBusqueda}">${n}</button>`).join('')}</div>
    <div id="search-results" aria-live="off"></div>`;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(buscarTimer);
    const v = e.target.value;
    buscarTimer = setTimeout(() => {
      history.replaceState(null, '', '#/buscar' + (v.trim() ? '?q=' + encodeURIComponent(v.trim()) : ''));
      buscar(v);
    }, 320);
  });
  await buscar(q);
}

async function buscar(q) {
  const box = $('#search-results');
  if (!box) return;
  const t = ++buscarTok;
  q = q.trim();
  if (!q) { box.innerHTML = `<h2 class="shelf-h" style="font-size:22px;font-weight:750">Explorar por género</h2>` + genreGrid(); return; }
  if (!navigator.onLine || modoBusqueda === 'local') {
    const locales = [...(await mediosDe('download')), ...(await mediosDe('local'))].map((r) => r.meta);
    const llano = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const n = llano(q);
    const res = locales.filter((x) => llano(x.title + ' ' + x.artist).includes(n));
    const k = reg(res, 'Resultados');
    box.innerHTML = res.length ? shelf('En tu música sin conexión', trackList(res, k)) : empty('search', 'Sin resultados sin conexión', 'Aquí sólo aparecen tus descargas y la música importada. Elige «En línea» para buscar en el catálogo.');
    anunciar(`${res.length} resultados`);
    return;
  }
  box.innerHTML = '<div class="skel" style="height:200px;margin-bottom:16px"></div>'.repeat(2);
  if (youtube.idDeEnlace(q)) {
    try {
      const v = await youtube.desdeEnlace(q);
      if (t !== buscarTok) return;
      const kv1 = reg([v], 'YouTube');
      box.innerHTML = shelf('Enlace de YouTube', trackList([v], kv1));
      anunciar('Video de YouTube encontrado');
    } catch (e) {
      if (t !== buscarTok) return;
      box.innerHTML = empty('search', 'No se pudo abrir el enlace', e.message);
    }
    return;
  }
  if (modoBusqueda === 'videos') {
    if (!youtube.configurada()) {
      box.innerHTML = empty('search', 'Activa la búsqueda en YouTube', 'Con una clave gratuita aparecerán aquí los videos de cualquier artista. También puedes pegar un enlace de YouTube.', `<button class="btn primary" data-action="yt-key">Activar la búsqueda en YouTube</button>`);
      return;
    }
    let vs = [], err = '';
    try { vs = await youtube.buscar(q); } catch (e) { err = e.message; }
    if (t !== buscarTok) return;
    box.innerHTML = vs.length ? shelf('Videos de YouTube', trackList(vs, reg(vs, `YouTube: ${q}`))) : empty('search', err ? 'YouTube no respondió' : `Sin videos para «${q}»`, err || 'Prueba con otras palabras.');
    anunciar(`${vs.length} videos`);
    return;
  }
  const [ts, as, ps, ys, pods, emis] = await Promise.allSettled([api.searchTracks(q), api.searchArtists(q),
    subsonic.configurada() ? subsonic.buscar(q) : Promise.resolve([]), youtube.configurada() ? youtube.buscar(q) : Promise.resolve([]),
    q.length > 2 ? podcasts.buscar(q, 12) : Promise.resolve([]), q.length > 2 ? radio.emisoras({ nombre: q, n: 12 }) : Promise.resolve([])]);
  if (t !== buscarTok) return;
  const deYT = ys.status === 'fulfilled' ? ys.value : [];
  const errYT = ys.status === 'rejected' ? ys.reason.message : '';
  const propias = ps.status === 'fulfilled' ? ps.value : [];
  const tracks = ts.status === 'fulfilled' ? ts.value : [];
  const artists = as.status === 'fulfilled' ? as.value : [];
  const dePod = pods.status === 'fulfilled' ? pods.value : [];
  const deRadio = emis.status === 'fulfilled' ? emis.value : [];
  if (!tracks.length && !artists.length && !propias.length && !deYT.length && !dePod.length && !deRadio.length) {
    box.innerHTML = empty('search', `Sin resultados para «${q}»`, 'Revisa la ortografía o prueba con otro artista o canción.');
    anunciar('Sin resultados');
    return;
  }
  const k = reg(tracks, `Búsqueda: ${q}`);
  let html = '';
  if (propias.length) { const kp = reg(propias, 'Mi servidor'); html += shelf('En tu colección', trackList(propias.slice(0, 8), kp)); }
  if (deYT.length) { const ky = reg(deYT, `YouTube: ${q}`); html += shelf('En YouTube', trackList(deYT.slice(0, 10), ky)); }
  else if (errYT) html += `<p class="note-sm" role="status">${esc(errYT)}</p>`;
  if (tracks.length) {
    const f = tracks[0];
    html += `<div class="search-top">
      <section aria-labelledby="h-top"><div class="shelf-h"><h2 id="h-top">Mejor resultado</h2></div>
        <button class="top-card" data-action="play" data-list="${k}" data-i="0" aria-label="Reproducir ${esc(f.title)}, de ${esc(f.artist)}">
          <img src="${esc(artOf(f))}" alt=""><strong>${esc(f.title)}</strong><span>Canción · ${esc(f.artist)}</span>
        </button></section>
      <section aria-labelledby="h-songs"><div class="shelf-h"><h2 id="h-songs">Canciones</h2></div>
        <ul class="tracks">${tracks.slice(0, 5).map((x, i) => trackRow(x, i, k)).join('')}</ul></section>
    </div>`;
  }
  if (artists.length) {
    html += shelf('Artistas', row(artists.map((a) => linkCard(`#/artista/${encodeURIComponent(a.id)}`, imgTag(a.art), a.name, `${miles(a.followers)} seguidores`, true)).join('')));
  }
  if (tracks.length > 5) html += shelf('Más canciones', `<ul class="tracks">${tracks.slice(5).map((x, i) => trackRow(x, i + 5, k)).join('')}</ul>`);
  if (dePod.length) html += shelf('Podcasts', row(dePod.map(podCard).join('')), '#/podcasts?q=' + encodeURIComponent(q));
  if (deRadio.length) { const kr = reg(deRadio, 'Radio'); html += shelf('Emisoras de radio', trackList(deRadio.slice(0, 6), kr, { cols: true }), '#/radio?q=' + encodeURIComponent(q)); }
  box.innerHTML = html;
  anunciar(`${tracks.length + propias.length + deYT.length} canciones y ${artists.length} artistas encontrados`);
}

async function vGenero(g, tok = routeTok) {
  const nombre = g ? api.nombreGenero(g) : 'Tendencias de la semana';
  setTitulo(nombre);
  const tracks = await api.trending(g, 60);
  if (!vigente(tok)) return;
  const color = (api.GENEROS.find((x) => x[0] === g) || [0, 0, '#ff375f'])[2];
  const k = reg(tracks, nombre);
  view.innerHTML = `<header class="coll-head">
      <div class="coll-art gen" style="background:linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 50%, #000))" aria-hidden="true">${icon('note')}</div>
      <div class="coll-info"><p class="eyebrow">${g ? 'Género' : 'Catálogo'}</p><h1>${esc(nombre)}</h1>
        <p>${tracks.length} canciones en tendencia esta semana</p>${collActions(k, `<button class="btn ghost" data-action="download-all" data-list="${k}">${icon('download')}Descargar</button>`)}</div>
    </header>${trackList(tracks, k, { num: true })}`;
}

/* ---------- Radio, podcasts y mixes ---------- */
const pestanasAire = (a) => `<nav aria-label="Radio y podcasts"><ul class="tabs"><li><a class="chip" href="#/radio" ${a === 'radio' ? 'aria-current="page"' : ''}>Radio</a></li><li><a class="chip" href="#/podcasts" ${a === 'podcasts' ? 'aria-current="page"' : ''}>Podcasts</a></li></ul></nav>`;
const buscador = (tipo, valor, texto) => `<form class="search-box" role="search" data-form="aire" data-tipo="${tipo}">${icon('search')}
  <label class="sr-only" for="q-aire">${esc(texto)}</label><input id="q-aire" name="q" type="search" placeholder="${esc(texto)}" value="${esc(valor)}" autocomplete="off" enterkeyhint="search" spellcheck="false"></form>`;

async function vRadio(tok, cadena = '') {
  setTitulo('Radio');
  const p = new URLSearchParams(cadena || '');
  const q = p.get('q') || '', genero = p.get('g') || '';
  const pais = p.has('p') ? p.get('p') : q ? '' : radio.paisLocal();
  const enlace = (g) => '#/radio?' + new URLSearchParams({ p: pais, ...(g ? { g } : {}) });
  const paises = radio.PAISES.some(([c]) => c === pais) || !pais ? radio.PAISES : [[pais, pais], ...radio.PAISES];
  const cab = `<h1 class="page-title">Radio</h1>${pestanasAire('radio')}${buscador('radio', q, 'Buscar una emisora')}
    <div class="filtros"><label class="sr-only" for="radio-pais">País</label><select id="radio-pais" data-genero="${esc(genero)}">
      <option value="">Todo el mundo</option>${paises.map(([c, n]) => `<option value="${esc(c)}" ${c === pais ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <ul class="chips" aria-label="Géneros">${[['', 'Todas'], ...radio.GENEROS].map(([g, n]) => `<li><a class="chip" href="${esc(enlace(g))}" ${g === genero && !q ? 'aria-current="page"' : ''}>${esc(n)}</a></li>`).join('')}</ul></div>`;
  view.innerHTML = cab + '<div class="skel" style="height:58px;margin-bottom:8px"></div>'.repeat(6);
  const l = await radio.emisoras({ nombre: q, pais, genero });
  if (!vigente(tok)) return;
  const k = reg(l, 'Radio');
  const mias = q || genero ? [] : store.state.liked.filter((t) => t.source === 'radio');
  view.innerHTML = cab + (mias.length ? shelf('Mis emisoras', trackList(mias, reg(mias, 'Mis emisoras'), { cols: true })) : '') + (l.length ? (mias.length ? shelf('Explorar', trackList(l, k, { cols: true })) : trackList(l, k, { cols: true })) : empty('radio', 'Sin emisoras', 'Pruebe con otro nombre, género o país.'));
  anunciar(`${l.length} emisoras`);
}

async function vPodcasts(tok, q = '') {
  setTitulo('Podcasts');
  q = decodeURIComponent(q || '');
  const l = await (q ? podcasts.buscar(q) : podcasts.populares(40));
  if (!vigente(tok)) return;
  const sigo = store.state.podcasts;
  const rejilla = (ps) => `<ul class="pl-grid">${ps.map(podCard).join('')}</ul>`;
  view.innerHTML = `<h1 class="page-title">Podcasts</h1>${pestanasAire('podcasts')}${buscador('podcasts', q, 'Buscar un podcast')}`
    + (!q && sigo.length ? shelf('Los que sigues', rejilla(sigo)) : '')
    + (l.length ? shelf(q ? `Resultados para «${q}»` : 'Populares', rejilla(l)) : empty('podcast', `Sin resultados para «${q}»`, 'Revise la ortografía o pruebe con otro nombre.'));
}

let podActual = null;
async function vPodcast(tok, id) {
  const { podcast, lista } = await podcasts.episodios(id);
  if (!vigente(tok)) return;
  podActual = podcast;
  setTitulo(podcast.name);
  const k = reg(lista, podcast.name);
  const fecha = (f) => (f ? new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(f)) : '');
  view.innerHTML = `<header class="coll-head"><img class="coll-art" src="${esc(podcast.art || PH)}" alt="">
      <div class="coll-info"><p class="eyebrow">Podcast</p><h1>${esc(podcast.name)}</h1><p>${esc(podcast.author)}${podcast.genre ? ' · ' + esc(podcast.genre) : ''}</p>
        <div class="coll-actions">${lista.length ? `<button class="btn primary" data-action="play" data-list="${k}" data-i="0">${icon('play')}Último episodio</button>` : ''}
        <button class="btn" data-action="seguir" aria-pressed="${store.sigue(id)}">${store.sigue(id) ? 'Siguiendo' : 'Seguir'}</button></div></div></header>`
    + (lista.length ? shelf('Episodios', `<ul class="tracks">${lista.map((t, i) => {
      const punto = podcasts.puntoDe(t.id);
      const nota = [fecha(t.fecha), punto ? `Continuar en ${fmt(punto)}` : ''].filter(Boolean).join(' · ');
      return trackRow({ ...t, artist: nota || t.artist }, i, k);
    }).join('')}</ul>`) : empty('podcast', 'Sin episodios disponibles', 'Este podcast no ofrece episodios de audio públicos.'));
}

async function vMixes() {
  setTitulo('Mixes');
  view.innerHTML = `<h1 class="page-title">Mixes</h1><p class="note" style="margin-bottom:18px">Se renuevan cada día con música de Audius. Puede descargarlos para escucharlos sin conexión.</p>${mixGrid()}`;
}
async function vMix(tok, id) {
  const m = mixes.mixDe(id);
  if (!m) { location.hash = '#/mixes'; return; }
  const tracks = await mixes.cargarMix(id);
  if (!vigente(tok)) return;
  const [, nombre, desc, color] = m;
  setTitulo(nombre);
  const k = reg(tracks, `Mix: ${nombre}`);
  view.innerHTML = `<header class="coll-head"><div class="coll-art gen" style="background:linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 50%, #000))" aria-hidden="true">${icon('note')}</div>
      <div class="coll-info"><p class="eyebrow">Mix de hoy</p><h1>${esc(nombre)}</h1><p>${esc(desc)} · ${tracks.length} canciones</p>
      ${tracks.length ? collActions(k, `<button class="btn ghost" data-action="download-all" data-list="${k}">${icon('download')}Descargar</button><button class="btn ghost" data-action="save-list" data-list="${k}">${icon('plus')}Guardar en mis listas</button>`) : ''}</div></header>${
    tracks.length ? trackList(tracks, k, { num: true }) : empty('note', 'El mix está vacío', 'Inténtelo de nuevo más tarde.')}`;
}
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-form="aire"]');
  if (!f) return;
  e.preventDefault();
  const q = f.elements.q.value.trim();
  location.hash = `#/${f.dataset.tipo}` + (q ? '?q=' + encodeURIComponent(q) : '');
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'radio-pais') return;
  const g = e.target.dataset.genero;
  location.hash = '#/radio?' + new URLSearchParams({ p: e.target.value, ...(g ? { g } : {}) });
});

async function vArtista(tok, id) {
  const [a, tracks] = await Promise.all([api.artist(decodeURIComponent(id)), api.artistTracks(decodeURIComponent(id))]);
  if (!vigente(tok)) return;
  setTitulo(a.name);
  const k = reg(tracks, a.name);
  view.innerHTML = `<header class="coll-head">
      <img class="coll-art round" src="${esc(a.art || PH)}" alt="">
      <div class="coll-info"><p class="eyebrow">Artista</p><h1>${esc(a.name)}</h1>
        <p>${miles(a.followers)} seguidores · ${a.tracks} canciones</p>
        ${tracks.length ? collActions(k) : ''}</div>
    </header>${tracks.length ? shelf('Canciones', trackList(tracks, k, { num: true })) : empty('note', 'Sin canciones disponibles', 'Este artista aún no tiene canciones abiertas al público.')}`;
}

async function vLista(tok, id) {
  const [p, tracks] = await Promise.all([api.playlist(decodeURIComponent(id)), api.playlistTracks(decodeURIComponent(id))]);
  if (!vigente(tok)) return;
  setTitulo(p.name);
  const k = reg(tracks, p.name);
  const dur = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  view.innerHTML = `<header class="coll-head">
      <img class="coll-art" src="${esc(p.art || artOf(tracks[0]))}" alt="">
      <div class="coll-info"><p class="eyebrow">Lista</p><h1>${esc(p.name)}</h1>
        <p>${esc(p.owner)} · ${tracks.length} canciones · ${Math.round(dur / 60)} min</p>
        ${collActions(k, `<button class="btn ghost" data-action="save-list" data-list="${k}">${icon('plus')}Guardar en mis listas</button>`)}</div>
    </header>${trackList(tracks, k, { num: true })}`;
}

async function vMiLista(tok, id) {
  const p = store.playlist(id);
  if (!p) { view.innerHTML = empty('library', 'Esta lista ya no existe', 'Puede que la hayas eliminado.'); return; }
  setTitulo(p.name);
  const k = reg(p.tracks, p.name);
  const dur = p.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  view.innerHTML = `<header class="coll-head">
      <span class="coll-art" style="overflow:hidden;display:block">${mosaico(p.tracks)}</span>
      <div class="coll-info"><p class="eyebrow">Tu lista</p><h1>${esc(p.name)}</h1>
        <p>${p.tracks.length} canciones${dur ? ' · ' + Math.round(dur / 60) + ' min' : ''}</p>
        <div class="coll-actions">
          ${p.tracks.length ? `<button class="btn primary" data-action="play" data-list="${k}" data-i="0">${icon('play')}Reproducir</button>
          <button class="btn" data-action="play-shuffle" data-list="${k}">${icon('shuffle')}Aleatorio</button>
          <button class="btn ghost" data-action="download-all" data-list="${k}">${icon('download')}Descargar</button>` : ''}
          <button class="btn ghost" data-action="rename-pl" data-pl="${esc(p.id)}">Renombrar</button>
          <button class="btn ghost" data-action="delete-pl" data-pl="${esc(p.id)}">${icon('trash')}Eliminar</button>
        </div></div>
    </header>${p.tracks.length ? trackList(p.tracks, k, { num: true, pl: p.id }) : empty('note', 'Tu lista está vacía', 'Agrega canciones desde el menú «Más opciones» de cualquier canción.', '<a class="btn primary" href="#/buscar">Buscar música</a>')}`;
}

async function vBiblioteca(tok, tab = 'canciones') {
  const tabs = [['canciones', 'Me gusta'], ['listas', 'Listas'], ['descargas', 'Descargas'], ['equipo', 'En este equipo'], ['recientes', 'Recientes']];
  if (!tabs.some(([t]) => t === tab)) tab = 'canciones';
  const nombre = tabs.find(([t]) => t === tab)[1];
  setTitulo(nombre);
  let html = `<h1 class="page-title">Biblioteca</h1><nav aria-label="Secciones de la biblioteca"><ul class="tabs">${tabs.map(([t, n]) =>
    `<li><a class="chip" href="#/biblioteca/${t}" ${t === tab ? 'aria-current="page"' : ''}>${n}</a></li>`).join('')}</ul></nav>`;

  const lista = (tracks, titulo, vacio, extra = '') => {
    if (!tracks.length) return vacio;
    const k = reg(tracks, titulo);
    return `<div class="lib-tools">${collActions(k, extra.replaceAll('{k}', k))}</div>` + trackList(tracks, k);
  };

  if (tab === 'canciones') {
    html += lista(store.state.liked, 'Me gusta',
      empty('heart', 'Aún no tienes canciones favoritas', 'Toca el corazón de cualquier canción para guardarla aquí.', '<a class="btn primary" href="#/">Descubrir música</a>'),
      `<button class="btn ghost" data-action="download-all" data-list="{k}">${icon('download')}Descargar todo</button>`);
  } else if (tab === 'listas') {
    const pls = store.state.playlists;
    html += `<div class="lib-tools"><button class="btn primary" data-action="new-playlist">${icon('plus')}Nueva lista</button><button class="btn ghost" data-action="import-list">${icon('upload')}Importar de Spotify o Deezer</button><button class="btn ghost" data-action="offlinetune">${icon('upload')}Traer de OfflineTune</button></div>`;
    html += pls.length ? `<ul class="pl-grid">${pls.map((p) => linkCard(`#/mi-lista/${p.id}`, mosaico(p.tracks), p.name, `${p.tracks.length} canciones`)).join('')}</ul>`
      : empty('library', 'Crea tu primera lista', 'Reúne tus canciones favoritas para cada momento.');
  } else if (tab === 'descargas') {
    const recs = await mediosDe('download');
    if (!vigente(tok)) return;
    const total = recs.reduce((s, r) => s + (r.size || 0), 0);
    let nota = `${recs.length} canciones · ${(total / 1048576).toFixed(0)} MB`;
    try {
      const est = await navigator.storage?.estimate?.();
      if (est?.quota) nota += ` de ${(est.quota / 1073741824).toFixed(1)} GB disponibles`;
    } catch { /* sin estimación */ }
    html += lista(recs.map((r) => r.meta), 'Descargas',
      empty('download', 'Sin descargas todavía', 'Descarga canciones desde su menú «Más opciones» o desde la pantalla de reproducción para escucharlas sin conexión.'),
      `<span class="note">${esc(nota)}</span>`);
  } else if (tab === 'equipo') {
    const recs = await mediosDe('local');
    if (!vigente(tok)) return;
    html += `<div class="lib-tools"><button class="btn primary" data-action="import">${icon('upload')}Importar archivos de música</button><span class="note">MP3, M4A, FLAC, OGG o WAV. Se guardan sólo en este dispositivo.</span></div>`;
    html += recs.length ? (() => { const k = reg(recs.map((r) => r.meta), 'En este equipo'); return collActions(k) + '<div style="height:16px"></div>' + trackList(recs.map((r) => r.meta), k); })()
      : empty('upload', 'Trae tu propia música', 'Importa tus archivos y escúchalos con letras sincronizadas y modo karaoke, también sin conexión.');
  } else {
    html += lista(store.state.recent, 'Recientes', empty('note', 'Nada reciente', 'Lo que escuches aparecerá aquí.'));
  }
  if (!vigente(tok)) return;
  view.innerHTML = html;
}

/* ---------- Barra lateral ---------- */
function pintarListasLaterales() {
  const ul = $('#side-playlists');
  const pls = store.state.playlists;
  ul.innerHTML = pls.length
    ? pls.map((p) => `<li><a href="#/mi-lista/${p.id}">${esc(p.name)}</a></li>`).join('')
    : '<li class="side-empty">Aún no tienes listas.</li>';
  marcarNav(location.hash || '#/');
}

/* ---------- Sincronía del reproductor ---------- */
const anunciar = (msg) => { const r = $('#sr-live'); r.textContent = ''; setTimeout(() => (r.textContent = msg), 60); };
let arrastrando = false;
let restaurando = false;

function syncTrack() {
  const t = player.current;
  $('.player').toggleAttribute('data-empty', !t);
  $$('.js-title').forEach((e) => (e.textContent = t ? t.title : 'Nada en reproducción'));
  $$('.js-artist').forEach((e) => (e.textContent = t ? t.artist : 'Elige una canción para empezar'));
  $$('.js-artist-link').forEach((a) => (a.href = t?.artistId ? '#/artista/' + encodeURIComponent(t.artistId) : location.hash || '#/'));
  $$('.js-art').forEach((i) => { delete i.dataset.fb; delete i.dataset.try; i.src = t ? artOf(t, 's') : PH; });
  $$('.js-art-large').forEach((i) => { delete i.dataset.fb; delete i.dataset.try; i.src = t ? artOf(t, 'l') : PH; });
  $$('.js-from').forEach((e) => (e.textContent = player.context || 'Sonora'));
  $('.pl-now').setAttribute('aria-label', t ? `Abrir reproducción: ${t.title}, de ${t.artist}` : 'Abrir la canción en reproducción');
  $$('.row').forEach((r) => r.classList.toggle('is-current', r.dataset.id === t?.id));
  const vivo = !!t?.vivo;
  $$('.js-seek').forEach((r) => { r.disabled = vivo; });
  onda.preparar(t, pintarOnda);
  syncVelocidad();
  syncLike();
  syncDescargaActual();
  syncTime();
}
function pintarOnda() {
  if (!$('#np').open || !store.state.settings.onda) return;
  const d = player.duration;
  onda.pintar($('.js-onda'), arrastrando ? $('#np .js-seek').value / 1000 : d ? player.time / d : 0, !!player.current?.vivo);
}
addEventListener('resize', () => requestAnimationFrame(pintarOnda));
function syncState() {
  const on = player.playing;
  $$('.js-play').forEach((b) => {
    b.innerHTML = icon(on ? 'pause' : 'play');
    b.setAttribute('aria-label', on ? 'Pausar' : 'Reproducir');
  });
  $('#np').classList.toggle('is-playing', on);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  if (on) kick();
}
function syncTime() {
  const d = player.duration;
  const c = player.time;
  if (!arrastrando) {
    const v = d ? Math.round((c / d) * 1000) : 0;
    $$('.js-seek').forEach((r) => {
      r.value = v;
      r.style.setProperty('--p', v / 10 + '%');
      r.setAttribute('aria-valuetext', `${largo(c)} de ${largo(d)}`);
    });
    $$('.js-cur').forEach((e) => (e.textContent = fmt(c)));
    $$('.js-remain').forEach((e) => (e.textContent = '-' + fmt(d - c)));
  }
  const vivo = !!player.current?.vivo;
  $$('.js-dur').forEach((e) => (e.textContent = vivo ? 'En vivo' : fmt(d)));
  if (vivo) $$('.js-remain').forEach((e) => (e.textContent = 'En vivo'));
  pintarOnda();
  const f = $('.js-fill');
  if (f) f.style.width = d ? (c / d) * 100 + '%' : '0';
}
function syncMode() {
  $$('.js-shuffle').forEach((b) => b.setAttribute('aria-pressed', player.shuffle));
  const etiquetas = { off: 'Repetir: desactivado', all: 'Repetir: toda la cola', one: 'Repetir: esta canción' };
  $$('.js-repeat').forEach((b) => {
    b.setAttribute('aria-pressed', player.repeat !== 'off');
    b.setAttribute('aria-label', etiquetas[player.repeat]);
    b.innerHTML = icon(player.repeat === 'one' ? 'repeat-one' : 'repeat');
  });
  $$('.js-vocals').forEach((b) => b.setAttribute('aria-pressed', player.vocalReduction));
}
function syncVolume() {
  const a = { muted: player.muted, volume: player.volume };
  const v = a.muted ? 0 : Math.round(a.volume * 100);
  $$('.js-vol').forEach((r) => { r.value = v; r.style.setProperty('--p', v + '%'); r.setAttribute('aria-valuetext', `${v} %`); });
  $$('.js-mute').forEach((b) => {
    b.innerHTML = icon(a.muted || v === 0 ? 'mute' : v < 45 ? 'volume-low' : 'volume');
    b.setAttribute('aria-label', a.muted ? 'Activar sonido' : 'Silenciar');
  });
}
function syncLike() {
  const t = player.current;
  const on = t ? store.isLiked(t.id) : false;
  $$('.js-like').forEach((b) => { b.setAttribute('aria-pressed', on); b.innerHTML = icon(on ? 'heart-fill' : 'heart'); });
  $$('[data-like-id]').forEach((b) => {
    const v = store.isLiked(b.dataset.likeId);
    if (b.getAttribute('aria-pressed') !== String(v)) { b.setAttribute('aria-pressed', v); b.innerHTML = icon(v ? 'heart-fill' : 'heart'); }
  });
}
function syncDescargaActual() {
  $$('[data-dl-id]').forEach((b) => {
    const x = trackDe(b);
    if (!x) return;
    const [html, txt] = dlEstado(x);
    if (b.getAttribute('aria-label') !== txt || downloading.has(x.id)) { b.innerHTML = html; b.setAttribute('aria-label', txt); }
  });
  const t = player.current;
  $$('.js-dl-current').forEach((b) => {
    if (!t) return;
    if (t.source === 'local') { b.innerHTML = icon('check'); b.setAttribute('aria-label', 'Guardada en este dispositivo'); b.disabled = true; return; }
    if (!fuentes.fuente(t)?.descargable) { b.innerHTML = icon('download'); b.setAttribute('aria-label', 'Esta fuente no permite descargas'); b.disabled = true; return; }
    b.disabled = false;
    if (downloading.has(t.id)) {
      b.innerHTML = `<span style="font-size:12px;font-weight:800">${downloading.get(t.id)}%</span>`;
      b.setAttribute('aria-label', `Descargando, ${downloading.get(t.id)} por ciento`);
    } else if (downloaded.has(t.id)) {
      b.innerHTML = icon('check'); b.setAttribute('aria-label', 'Descargada. Eliminar descarga');
    } else {
      b.innerHTML = icon('download'); b.setAttribute('aria-label', 'Descargar para escuchar sin conexión');
    }
  });
}

player.addEventListener('track', () => {
  const t = player.current;
  syncTrack();
  cargarLetra(t);
  if (!restaurando && t.source !== 'pendiente') { store.addRecent(t); anunciar(`Reproduciendo ${t.title}, de ${t.artist}`); }
  pintarCola();
  guardarSesion();
});
player.addEventListener('state', syncState);
player.addEventListener('time', () => { syncTime(); if (!player.playing) kick(); });
player.addEventListener('mode', syncMode);
player.addEventListener('volume', syncVolume);
player.addEventListener('queue', pintarCola);
player.addEventListener('notice', (e) => aviso(e.detail));

/* ---------- Sesión (retomar donde se quedó) ---------- */
let ultimoGuardado = 0;
function guardarSesion(forzar) {
  if (!player.current) return;
  const ahora = Date.now();
  if (!forzar && ahora - ultimoGuardado < 5000) return;
  ultimoGuardado = ahora;
  const desde = Math.max(0, player.pos - 50);
  kv.set('session', {
    q: player.q.slice(desde, desde + 250).map(limpiar),
    pos: player.pos - desde,
    time: player.time,
    context: player.context,
    shuffle: player.shuffle,
    repeat: player.repeat,
  }).catch(() => {});
}
player.addEventListener('time', () => guardarSesion());
addEventListener('pagehide', () => guardarSesion(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) guardarSesion(true); });

async function restaurarSesion(soloCola = false) {
  try {
    const s = await kv.get('session');
    if (!s?.q?.length) return;
    restaurando = true;
    player.q = s.q;
    player.orig = s.q.slice();
    player.pos = Math.min(s.pos, s.q.length - 1);
    player.context = s.context || '';
    player.shuffle = !!s.shuffle;
    player.repeat = s.repeat || 'off';
    if (!soloCola) await player.cargar(false, s.time > 0 ? s.time : 0);
    syncMode();
  } catch { /* sin sesión previa */ } finally { restaurando = false; }
}

/* ---------- Letras ---------- */
let ly = { track: null, status: 'idle', lines: [] };
let lyIdx = -2;
let karIdx = null;
let raf = 0;
let scrollManualHasta = 0;
let panel = 'art';

async function cargarLetra(t) {
  if (!t) return;
  if (esHablado(t)) { ly = { track: t, status: t.source, lines: [] }; pintarLetra(); return; }
  ly = { track: t, status: 'loading', lines: [] };
  pintarLetra();
  let r;
  try { r = await Ly.buscar(t); } catch { r = { status: 'error' }; }
  if (player.current !== t) return;
  ly = { track: t, lines: [], ...r };
  pintarLetra();
}

function pintarLetra() {
  const box = $('#np-lyrics');
  lyIdx = -2;
  karIdx = null;
  const nota = (ic, titulo, texto = '') => `<div class="lyrics-note">${icon(ic)}<strong>${esc(titulo)}</strong>${texto ? `<span>${esc(texto)}</span>` : ''}</div>`;
  switch (ly.status) {
    case 'loading': box.innerHTML = nota('lyrics', 'Buscando la letra…'); break;
    case 'synced':
      box.innerHTML = ly.lines.map((l, i) => l.text
        ? `<button class="ly-line" data-action="ly-seek" data-t="${l.t}" data-i="${i}">${esc(l.text)}</button>`
        : `<div class="ly-line gap" data-i="${i}" aria-hidden="true">• • •</div>`).join('')
        + `<p class="lyrics-src">Letra sincronizada de LRCLIB. Toca una línea para ir a ese momento.</p>`;
      break;
    case 'plain': box.innerHTML = `<div class="lyrics-plain">${esc(ly.plain)}</div><p class="lyrics-src">Letra sin sincronizar.</p>`; break;
    case 'instrumental': box.innerHTML = nota('note', 'Canción instrumental', 'Esta canción no tiene letra.'); break;
    case 'offline': box.innerHTML = nota('offline', 'Sin conexión', 'Conéctate para buscar la letra. Las canciones descargadas guardan la suya.'); break;
    case 'radio': box.innerHTML = nota('radio', 'Radio en vivo', 'Las emisoras no tienen letra sincronizada.'); break;
    case 'podcast': box.innerHTML = nota('podcast', 'Podcast', 'Los episodios no tienen letra.'); break;
    case 'idle': box.innerHTML = nota('lyrics', 'Reproduce una canción para ver su letra.'); break;
    default: box.innerHTML = nota('lyrics', 'No encontramos la letra de esta canción', 'Las letras provienen de una base abierta y no todas las canciones la tienen.');
  }
  $$('.js-lyrics-btn').forEach((b) => b.setAttribute('aria-label', ly.status === 'synced' ? 'Ver letra sincronizada' : 'Ver letra'));
  kick();
}

function tick() {
  raf = 0;
  const npAbierto = $('#np').open;
  const karAbierto = $('#karaoke').open;
  if (!npAbierto && !karAbierto) return;
  const t = player.time + 0.12;
  if (ly.status === 'synced') {
    const i = Ly.lineaEn(ly.lines, t);
    if (npAbierto && panel === 'lyrics' && i !== lyIdx) {
      lyIdx = i;
      const box = $('#np-lyrics');
      $$('.ly-line', box).forEach((el) => {
        const j = +el.dataset.i;
        el.classList.toggle('is-active', j === i);
        el.classList.toggle('is-past', j < i);
        if (j === i) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
      });
      const act = $(`.ly-line[data-i="${i}"]`, box);
      if (act && Date.now() > scrollManualHasta) {
        box.scrollTo({ top: act.offsetTop - box.clientHeight * 0.34, behavior: reduceMotion() ? 'auto' : 'smooth' });
      }
    }
    if (karAbierto) pintarKaraoke(i, t);
  } else if (karAbierto) pintarKaraoke(-1, t);
  if (player.playing) raf = requestAnimationFrame(tick);
}
function kick() { if (!raf) raf = requestAnimationFrame(tick); }

['wheel', 'touchmove', 'keydown'].forEach((ev) => $('#np-lyrics').addEventListener(ev, () => { scrollManualHasta = Date.now() + 4000; }, { passive: true }));

/* ---------- Karaoke ---------- */
function pintarKaraoke(i, t) {
  const st = $('#kar-stage');
  if (ly.status !== 'synced') {
    const clave = 'msg:' + ly.status;
    if (karIdx === clave) return;
    karIdx = clave;
    const msgs = {
      loading: ['Buscando la letra…', ''],
      plain: ['Esta canción sólo tiene letra sin sincronizar', 'El karaoke necesita una letra con tiempos. Puedes leerla en la pantalla de reproducción.'],
      instrumental: ['Canción instrumental', 'No hay letra que cantar: disfruta la música.'],
      offline: ['Sin conexión', 'Descarga la canción con conexión para tener su letra disponible siempre.'],
    };
    const [a, b] = msgs[ly.status] || ['No encontramos la letra de esta canción', 'Prueba con otra canción: muchas de las más populares tienen letra sincronizada.'];
    st.innerHTML = `<div class="kar-msg">${icon('mic')}<span>${esc(a)}</span>${b ? `<p>${esc(b)}</p>` : ''}</div>`;
    return;
  }
  const L = ly.lines;
  if (i !== karIdx) {
    karIdx = i;
    const anterior = (() => { for (let j = i - 1; j >= 0; j--) if (L[j].text) return L[j]; return null; })();
    const siguientes = [];
    for (let j = i + 1; j < L.length && siguientes.length < 2; j++) if (L[j].text) siguientes.push(L[j]);
    const cur = L[i];
    const prevHtml = anterior && cur?.text ? `<div class="k-line prev" aria-hidden="true">${esc(anterior.text)}</div>` : '';
    const centro = cur?.text
      ? `<div class="k-line cur" aria-live="off">${esc(cur.text)}</div>`
      : `<div class="k-wait" aria-hidden="true"><i></i><i></i><i></i></div>`;
    st.innerHTML = prevHtml + centro
      + (siguientes[0] ? `<div class="k-line next">${esc(siguientes[0].text)}</div>` : '')
      + (siguientes[1] && cur?.text ? `<div class="k-line next2">${esc(siguientes[1].text)}</div>` : '');
    if (!cur?.text && !siguientes.length) st.innerHTML = `<div class="kar-msg">${icon('note')}<span>Fin de la letra</span></div>`;
  }
  const cur = $('.k-line.cur', st);
  if (cur) cur.style.setProperty('--p', (Ly.avance(L, i, t, player.duration) * 100).toFixed(1) + '%');
  const espera = $('.k-wait', st);
  if (espera) {
    let prox = null;
    for (let j = i + 1; j < L.length; j++) if (L[j].text) { prox = L[j]; break; }
    const falta = prox ? prox.t - t : 99;
    const encendidos = falta <= 3 ? Math.min(3, 3 - Math.floor(falta)) : 0;
    $$('i', espera).forEach((d, k) => d.classList.toggle('on', k < encendidos));
  }
}

function abrirKaraoke() {
  if (!player.current) return aviso('Elige una canción para cantar.');
  if (esHablado(player.current)) return aviso('El karaoke está disponible con canciones, no con radio ni podcasts.');
  const k = $('#karaoke');
  if (!k.dataset.size) k.dataset.size = 'm';
  if ($('#np').open) $('#np').close();
  k.showModal();
  recolocar();
  karIdx = null;
  kick();
}
$('#karaoke').addEventListener('close', () => { if (player.vocalReduction) player.setVocalReduction(false); });

/* ---------- Video de YouTube ---------- */
// El reproductor de YouTube vive en una capa superior propia; se acomoda sobre la portada de la pantalla
// de reproducción o en una esquina, sin moverlo del documento (moverlo reiniciaría el video).
function colocarVideo() {
  const host = $('#yt-host');
  const activo = !!(player.esVideo && player.current);
  document.body.classList.toggle('con-video', activo);
  const np = $('#np'), kar = $('#karaoke');
  np.classList.toggle('con-video', activo);
  kar.classList.toggle('con-video', activo);
  if (!activo) { if (host.matches(':popover-open')) host.hidePopover(); return; }
  const vw = innerWidth, m = 12;
  const w0 = Math.min(356, vw - 2 * m), h0 = 200;
  let r;
  const arte = $('.np-art', np).getBoundingClientRect();
  if (np.open && arte.width > 120) {
    const h = Math.max(h0, arte.width * 9 / 16);
    r = { x: arte.left, y: arte.top + (arte.height - h) / 2, w: arte.width, h };
  } else if (kar.open || np.open) {
    const cab = $(kar.open ? '.kar-top' : '.np-top', kar.open ? kar : np).getBoundingClientRect();
    r = { x: vw - w0 - m, y: cab.bottom + 8, w: w0, h: h0 };
  } else {
    const barras = [$('.player'), $('.tabbar')].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
    const base = Math.min(innerHeight, ...barras.map((b) => b.top));
    r = { x: vw - w0 - m, y: base - h0 - m, w: w0, h: h0 };
  }
  Object.assign(host.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  // Cada diálogo modal se abre en la capa superior: el video se vuelve a mostrar encima del más reciente.
  const capa = kar.open ? 'karaoke' : np.open ? 'np' : '';
  if (host.matches(':popover-open') && host.dataset.sobre !== capa) host.hidePopover();
  if (!host.matches(':popover-open')) { host.showPopover(); host.dataset.sobre = capa; }
}
let videoPend = 0;
function recolocar() {
  cancelAnimationFrame(videoPend);
  videoPend = requestAnimationFrame(colocarVideo);
  setTimeout(colocarVideo, 520); // tras la transición de la portada
}
player.addEventListener('engine', recolocar);
player.addEventListener('track', recolocar);
player.addEventListener('state', recolocar);
addEventListener('resize', recolocar);
for (const id of ['np', 'karaoke']) $('#' + id).addEventListener('close', recolocar);

/* ---------- Reproducción en curso ---------- */
function abrirNP(p) {
  if (!player.current) return aviso('Elige una canción para empezar.');
  const np = $('#np');
  setPanel(p || (matchMedia('(min-width: 821px)').matches && ly.status === 'synced' ? 'lyrics' : 'art'));
  if (!np.open) np.showModal();
  pintarOnda();
  recolocar();
  lyIdx = -2;
  kick();
}
function setPanel(p) {
  panel = p;
  $('#np').dataset.panel = p;
  $$('.js-panel-lyrics').forEach((b) => b.setAttribute('aria-pressed', p === 'lyrics'));
  $$('.js-panel-queue').forEach((b) => b.setAttribute('aria-pressed', p === 'queue'));
  if (p === 'queue') pintarCola();
  recolocar();
  lyIdx = -2;
  kick();
}
function pintarCola() {
  const box = $('#np-queue');
  if (!$('#np').open || panel !== 'queue') return;
  const cur = player.current;
  if (!cur) { box.innerHTML = ''; return; }
  const sig = player.upNext.slice(0, 150);
  const fila = (t, pos, actual) => `<li class="row${actual ? ' is-current' : ''}">
      <button class="row-play" ${actual ? 'data-action="toggle"' : `data-action="q-jump" data-pos="${pos}"`} aria-label="${actual ? 'Reproducir o pausar' : 'Saltar a'} ${esc(t.title)}, de ${esc(t.artist)}">
        <img class="row-art" src="${esc(artOf(t, 's'))}" alt="" loading="lazy">
        <span class="row-meta"><span class="row-title">${esc(t.title)}</span><span class="row-artist">${esc(t.artist)}</span></span>
      </button><span class="row-dur" aria-hidden="true">${duracion(t)}</span>
      ${actual ? '' : `<button class="icon-btn" data-action="q-remove" data-pos="${pos}" aria-label="Quitar ${esc(t.title)} de la cola">${icon('close')}</button>`}
    </li>`;
  box.innerHTML = `<h3>Reproduciendo</h3><ul class="tracks">${fila(cur, player.pos, true)}</ul>
    <h3>A continuación${player.shuffle ? ' · aleatorio' : ''}</h3>
    ${sig.length ? `<ul class="tracks">${sig.map((t, j) => fila(t, player.pos + 1 + j, false)).join('')}</ul>` : '<p class="lyrics-src" style="padding:8px">No hay más canciones en la cola.</p>'}`;
}

/* ---------- Avisos, menú y diálogos ---------- */
const capa = () => [...document.querySelectorAll('dialog[open]')].pop() || document.body;
function aviso(msg) {
  const cont = $('#toasts');
  if (cont.parentElement !== capa()) capa().appendChild(cont);
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  while (cont.children.length > 1) cont.firstChild.remove(); // nunca más de dos a la vez
  cont.appendChild(el);
  setTimeout(() => el.remove(), Math.max(3600, msg.length * 55));
}

let menuCtx = null;
function abrirMenu(btn, t, opts = {}) {
  if (!t) return;
  const m = $('#menu');
  if (m.parentElement !== capa()) capa().appendChild(m);
  const dl = downloaded.has(t.id);
  const items = [
    ['play-next', 'Reproducir a continuación', 'queue'],
    ['add-queue', 'Agregar a la cola', 'plus'],
    ['add-pl', 'Añadir a una lista…', 'library'],
    ['like', store.isLiked(t.id) ? 'Quitar de Me gusta' : 'Me gusta', store.isLiked(t.id) ? 'heart-fill' : 'heart'],
    t.source === 'local' ? ['del-dl', 'Eliminar de este equipo', 'trash']
      : dl ? ['del-dl', 'Eliminar descarga', 'trash']
      : fuentes.fuente(t)?.descargable ? ['dl', 'Descargar para sin conexión', 'download'] : null,
    t.artistId ? ['artist', 'Ir al artista', 'user'] : null,
    t.podcastId ? ['podcast', 'Ir al podcast', 'podcast'] : null,
    esHablado(t) ? null : ['sing', 'Cantar en karaoke', 'mic'],
    opts.pl ? ['rm-pl', 'Quitar de esta lista', 'close'] : null,
  ].filter(Boolean);
  m.innerHTML = `<div class="menu-title">${esc(t.title)}</div>` + items.map(([id, label, ic]) =>
    `<button role="menuitem" data-mi="${id}">${icon(ic)}${esc(label)}</button>`).join('');
  m.hidden = false;
  menuCtx = { btn, t, opts };
  const r = btn.getBoundingClientRect();
  const w = m.offsetWidth;
  const h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  btn.setAttribute('aria-expanded', 'true');
  $('button', m).focus();
}
function cerrarMenu(devolverFoco) {
  const m = $('#menu');
  if (m.hidden) return;
  m.hidden = true;
  if (menuCtx?.btn) {
    menuCtx.btn.setAttribute('aria-expanded', 'false');
    if (devolverFoco) menuCtx.btn.focus();
  }
  menuCtx = null;
}
$('#menu').addEventListener('keydown', (e) => {
  const items = $$('[role="menuitem"]', $('#menu'));
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarMenu(true); }
  else if (e.key === 'Tab') cerrarMenu(true);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#menu') && !e.target.closest('[data-action="menu"], [data-action="menu-current"]')) cerrarMenu(); });

async function accionMenu(id) {
  const { t, opts } = menuCtx;
  cerrarMenu(true);
  switch (id) {
    case 'play-next': player.playNext(t); aviso('Se reproducirá a continuación.'); break;
    case 'add-queue': player.addToQueue(t); aviso('Agregada a la cola.'); break;
    case 'add-pl': elegirLista([t]); break;
    case 'like': alternarLike(t); break;
    case 'dl': descargar(t); break;
    case 'del-dl': eliminarDescarga(t); break;
    case 'artist': $('#np').open && $('#np').close(); location.hash = '#/artista/' + encodeURIComponent(t.artistId); break;
    case 'podcast': $('#np').open && $('#np').close(); location.hash = '#/podcast/' + t.podcastId; break;
    case 'sing': if (player.current?.id !== t.id) player.playList([t], 0, 'Karaoke'); abrirKaraoke(); break;
    case 'rm-pl': {
      const p = store.playlist(opts.pl);
      const idx = p ? p.tracks.findIndex((x) => x.id === t.id) : -1;
      if (idx >= 0) { store.removeFromPlaylist(opts.pl, idx); aviso('Quitada de la lista.'); enrutar(); }
      break;
    }
  }
}

function dialogo(html) {
  const d = $('#dlg');
  if (d.open) d.close();
  d.innerHTML = html;
  d.returnValue = '';
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue), { once: true }));
}
async function pedirNombre(titulo, valor = '') {
  const r = dialogo(`<form method="dialog"><h2>${esc(titulo)}</h2>
    <div class="field"><label for="dlg-name">Nombre de la lista</label>
    <input id="dlg-name" type="text" value="${esc(valor)}" maxlength="80" required autocomplete="off"></div>
    <div class="actions"><button class="btn ghost" value="cancel" formnovalidate>Cancelar</button><button class="btn primary" value="ok">Guardar</button></div></form>`);
  const inp = $('#dlg-name');
  inp.select();
  return (await r) === 'ok' ? inp.value.trim() : null;
}
async function elegirLista(tracks) {
  const pls = store.state.playlists;
  const r = await dialogo(`<div class="dlg-body"><h2>Añadir a una lista</h2>
    <div class="pick-list">
      <button data-pick="__new">${icon('plus')}Nueva lista…</button>
      ${pls.map((p) => `<button data-pick="${esc(p.id)}">${icon('library')}${esc(p.name)} <span style="color:var(--text-2);font-weight:500">· ${p.tracks.length}</span></button>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-pick="__cancel">Cancelar</button></div></div>`);
  if (!r || r === '__cancel') return;
  let id = r;
  if (r === '__new') {
    const nombre = await pedirNombre('Nueva lista');
    if (!nombre) return;
    id = store.createPlaylist(nombre).id;
  }
  let n = 0;
  for (const t of tracks) if (store.addToPlaylist(id, t)) n++;
  aviso(n ? `${n === 1 ? 'Canción agregada' : n + ' canciones agregadas'} a «${store.playlist(id).name}».` : 'Ya estaba en esa lista.');
}
$('#dlg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]');
  if (b) $('#dlg').close(b.dataset.pick);
});

const ACENTOS = [['rojo', 'Rojo'], ['naranja', 'Naranja'], ['verde', 'Verde'], ['turquesa', 'Turquesa'], ['azul', 'Azul'], ['violeta', 'Violeta']];
function ajustes() {
  const s = store.state.settings;
  const seg = (name, val, opciones) => `<div class="seg" role="radiogroup" aria-labelledby="lbl-${name}">${opciones.map(([v, l]) =>
    `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  dialogo(`<form method="dialog" data-form="settings"><h2>Ajustes</h2>
    <div class="field"><span class="lbl" id="lbl-theme">Apariencia</span>${seg('theme', s.theme, [['auto', 'Automática'], ['dark', 'Oscura'], ['light', 'Clara']])}</div>
    <div class="field"><span class="lbl" id="lbl-acento">Color de acento</span>${seg('acento', s.acento, ACENTOS.map(([v, l]) => [v, `<i class="muestra" data-acento="${v}"></i>${l}`]))}</div>
    <div class="field"><span class="lbl" id="lbl-cruce">Transición entre canciones</span>${seg('cruce', s.cruce, [[0, 'Sin transición'], [3, '3 s'], [6, '6 s'], [9, '9 s'], [12, '12 s']])}
      <p class="note-sm">La siguiente canción entra mientras termina la actual. No se aplica a YouTube, radio ni podcasts.</p></div>
    <div class="field"><span class="lbl" id="lbl-lyricSize">Tamaño de las letras</span>${seg('lyricSize', s.lyricSize, [['s', 'Pequeño'], ['m', 'Mediano'], ['l', 'Grande'], ['xl', 'Muy grande']])}</div>
    <div class="field"><span class="lbl" id="lbl-motion">Animaciones</span>${seg('motion', s.motion, [['auto', 'Según el sistema'], ['reduce', 'Reducidas']])}</div>
    <div class="field"><span class="lbl" id="lbl-portada">Pantalla de reproducción</span>${seg('portada', s.portada, [['caratula', 'Carátula'], ['vinilo', 'Vinilo']])}</div>
    <label class="switch">Cola automática: seguir con canciones parecidas<input type="checkbox" name="colaAuto" ${s.colaAuto ? 'checked' : ''}></label>
    <label class="switch">Mostrar la onda de la canción<input type="checkbox" name="onda" ${s.onda ? 'checked' : ''}></label>
    <label class="switch">Alto contraste<input type="checkbox" name="contrast" ${s.contrast ? 'checked' : ''}></label>
    <div class="field"><span class="lbl">Fuentes de música</span>
      <p class="note-sm">Audius, la radio, los podcasts y la música importada están siempre activos.${subsonic.configurada() ? ` Servidor personal: <strong>${esc(subsonic.datos().nombre)}</strong> en ${esc(subsonic.datos().url)}.` : ''}</p>
      <div><button type="button" class="btn ghost" data-action="server">${subsonic.configurada() ? 'Cambiar o desconectar servidor' : 'Conectar servidor personal'}</button></div>
      <p class="note-sm">YouTube: ${youtube.configurada() ? 'búsqueda activa con su clave.' : 'pegue un enlace en Buscar para reproducirlo; con una clave gratuita también puede buscar.'}</p>
      <div><button type="button" class="btn ghost" data-action="yt-key">${youtube.configurada() ? 'Cambiar o quitar la clave de YouTube' : 'Activar la búsqueda en YouTube'}</button></div></div>
    <div class="actions"><button class="btn primary" value="ok">Listo</button></div></form>`);
}
document.addEventListener('change', (e) => {
  const f = e.target.closest('[data-form="settings"]');
  if (!f) return;
  const el = e.target;
  store.setSetting(el.name, el.type === 'checkbox' ? el.checked : el.name === 'cruce' ? +el.value : el.value);
  aplicarAjustes();
});

async function claveYouTube() {
  const activa = youtube.configurada();
  const r = await dialogo(`<form method="dialog" data-form="yt"><h2>Búsqueda en YouTube</h2>
    <p class="note-sm">YouTube pide una clave gratuita para buscar. Se obtiene en unos minutos:</p>
    <ol class="pasos">
      <li>Entre a <strong>console.cloud.google.com</strong> con su cuenta de Google y cree un proyecto.</li>
      <li>En «APIs y servicios», habilite <strong>YouTube Data API v3</strong>.</li>
      <li>En «Credenciales», elija «Crear credenciales» → «Clave de API» y cópiela aquí.</li>
      <li>Recomendado: restrinja la clave a esa API y a la dirección donde use Sonora.</li>
    </ol>
    <p class="note-sm">Permite unas 100 búsquedas al día; las repetidas no cuentan porque Sonora las recuerda 24 horas. La clave sólo se guarda en este dispositivo.</p>
    <div class="field"><label for="yt-clave">Clave de API</label><input id="yt-clave" type="text" spellcheck="false" autocomplete="off" placeholder="${activa ? 'Clave guardada; escriba otra para reemplazarla' : 'AIza…'}" required></div>
    <div class="actions">${activa ? '<button class="btn ghost" value="off" formnovalidate>Quitar clave</button>' : ''}<button class="btn ghost" value="cancel" formnovalidate>Cancelar</button><button class="btn primary" value="ok">Guardar</button></div></form>`);
  if (r === 'off') { await youtube.quitarClave(); aviso('Clave de YouTube eliminada.'); enrutar(); return; }
  if (r !== 'ok') return;
  aviso('Comprobando la clave…');
  try {
    await youtube.guardarClave($('#yt-clave').value);
    aviso('Listo: YouTube ya aparece en Inicio y en Buscar.');
    enrutar();
  } catch (e) { aviso(e.message); }
}

async function servidor() {
  const d = subsonic.datos();
  const r = await dialogo(`<form method="dialog" data-form="server"><h2>Servidor de música personal</h2>
    <p class="note-sm">Compatible con Navidrome, Gonic, Airsonic, Ampache y otros servidores Subsonic. La contraseña no se guarda: Sonora sólo conserva un token.</p>
    <div class="field"><label for="srv-url">Dirección</label><input id="srv-url" type="text" inputmode="url" placeholder="https://musica.midominio.com" value="${esc(d?.url || '')}" required autocomplete="url"></div>
    <div class="field"><label for="srv-user">Usuario</label><input id="srv-user" type="text" value="${esc(d?.user || '')}" required autocomplete="username"></div>
    <div class="field"><label for="srv-pass">Contraseña</label><input id="srv-pass" type="password" required autocomplete="current-password"></div>
    <p id="srv-msg" class="note-sm" role="status"></p>
    <div class="actions">${d ? '<button class="btn ghost" value="off" formnovalidate>Desconectar</button>' : ''}<button class="btn ghost" value="cancel" formnovalidate>Cancelar</button><button class="btn primary" value="ok">Conectar</button></div></form>`);
  if (r === 'off') { await subsonic.desconectar(); aviso('Servidor desconectado.'); enrutar(); return; }
  if (r !== 'ok') return;
  const dir = $('#srv-url').value, usr = $('#srv-user').value, pas = $('#srv-pass').value;
  aviso('Conectando…');
  try {
    const nombre = await subsonic.conectar(dir, usr, pas);
    aviso(`Conectado a ${nombre}. Tu colección ya aparece en Inicio y en Buscar.`);
    enrutar();
  } catch (e) {
    aviso('No se pudo conectar: ' + (e.message === 'Failed to fetch' ? 'el servidor no respondió o no permite conexiones desde el navegador.' : e.message));
  }
}

function atajos() {
  const filas = [
    ['Espacio', 'Reproducir o pausar'], ['← / →', 'Retroceder o adelantar 5 segundos'], ['Mayús + ← / →', 'Canción anterior o siguiente'],
    ['Mayús + ↑ / ↓', 'Subir o bajar el volumen'], ['M', 'Silenciar'], ['L', 'Mostrar la letra'], ['K', 'Modo karaoke'],
    ['Q', 'Cola de reproducción'], ['S', 'Aleatorio'], ['R', 'Repetir'], ['/', 'Buscar'], ['?', 'Ver estos atajos'], ['Esc', 'Cerrar la ventana abierta'],
  ];
  dialogo(`<div class="dlg-body"><h2>Atajos de teclado</h2><div class="kbd-list">${filas.map(([k, d]) => `<kbd>${k}</kbd><span>${d}</span>`).join('')}</div>
    <div class="actions"><button class="btn primary" data-pick="ok">Entendido</button></div></div>`);
}

function aplicarAjustes() {
  const s = store.state.settings;
  const oscuro = s.theme === 'dark' || (s.theme === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
  const h = document.documentElement;
  h.dataset.theme = oscuro ? 'dark' : 'light';
  h.dataset.lyric = s.lyricSize;
  h.dataset.acento = s.acento;
  player.cruce = s.cruce;
  h.classList.toggle('reduce-motion', s.motion === 'reduce');
  h.classList.toggle('hc', !!s.contrast);
  $('#np').classList.toggle('vinilo', s.portada === 'vinilo');
  $('#np').classList.toggle('con-onda', !!s.onda);
  $$('.js-vinilo').forEach((b) => b.setAttribute('aria-pressed', s.portada === 'vinilo'));
  pintarOnda();
  recolocar();
  $('meta[name="theme-color"]').content = oscuro ? '#0b0b0f' : '#ffffff';
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', aplicarAjustes);

/* ---------- Me gusta, descargas e importación ---------- */
function alternarLike(t) {
  const on = store.toggleLike(t);
  aviso(on ? 'Agregada a Me gusta.' : 'Quitada de Me gusta.');
}
store.on((tipo) => {
  if (tipo === 'liked') syncLike();
  if (tipo === 'playlists') pintarListasLaterales();
});

let persistenciaPedida = false;
async function descargar(t, silencioso = false) {
  const f = fuentes.fuente(t);
  if (!f?.descargable || downloaded.has(t.id) || downloading.has(t.id)) return true;
  if (!navigator.onLine) { aviso('Necesitas conexión para descargar.'); return false; }
  if (!persistenciaPedida) { persistenciaPedida = true; navigator.storage?.persist?.().catch(() => {}); }
  downloading.set(t.id, 0);
  syncDescargaActual();
  try {
    const r = await fetch(f.urlAudio(t));
    if (!r.ok) throw new Error(r.status);
    const total = +r.headers.get('content-length') || 0;
    const partes = [];
    let recibido = 0;
    let ultimo = 0;
    const lector = r.body.getReader();
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      partes.push(value);
      recibido += value.length;
      const pct = total ? Math.floor((recibido / total) * 100) : 0;
      if (pct - ultimo >= 5) { ultimo = pct; downloading.set(t.id, pct); syncDescargaActual(); }
    }
    const audio = new Blob(partes, { type: r.headers.get('content-type') || 'audio/mpeg' });
    let art = null;
    try { const ra = await fetch(t.art || t.artLarge); if (ra.ok) art = await ra.blob(); } catch { /* sin portada */ }
    if (!esHablado(t)) await Ly.buscar(t).catch(() => null);
    await media.put({ id: t.id, kind: 'download', meta: limpiar(t), audio, art, size: audio.size, at: Date.now() });
    downloaded.add(t.id);
    if (art) artUrls.set(t.id, URL.createObjectURL(art));
    if (!silencioso) aviso(`«${t.title}» ya está disponible sin conexión.`);
    return true;
  } catch {
    if (t.source === 'podcast' && !silencioso) ofrecerArchivo(t);
    else aviso(`No se pudo descargar «${t.title}».`);
    return false;
  } finally {
    downloading.delete(t.id);
    syncDescargaActual();
    marcarDescargadas();
  }
}
// Algunos servidores de podcasts no permiten guardar desde otra página: se ofrece abrir el archivo original.
async function ofrecerArchivo(t) {
  await dialogo(`<form method="dialog"><h2>Este podcast no permite guardarse desde Sonora</h2>
    <p>Puede abrir el archivo en otra pestaña, guardarlo en su dispositivo y traerlo con «Importar música».</p>
    <div class="actions"><button class="btn ghost" value="cancel">Cerrar</button><a class="btn primary" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">Abrir el archivo</a></div></form>`);
}
async function descargarTodas(tracks) {
  if (!tracks.some((t) => fuentes.fuente(t)?.descargable || downloaded.has(t.id))) return aviso('Estas canciones proceden de fuentes que no permiten descargas.');
  const pend = tracks.filter((t) => fuentes.fuente(t)?.descargable && !downloaded.has(t.id));
  if (!pend.length) return aviso('Todo ya está descargado.');
  aviso(`Descargando ${pend.length} canciones…`);
  let ok = 0;
  for (const t of pend) if (await descargar(t, true)) ok++;
  aviso(`${ok} de ${pend.length} canciones listas para escuchar sin conexión.`);
}
function marcarDescargadas() {
  $$('.row[data-id]').forEach((r) => {
    const a = $('.row-artist', r);
    const tiene = !!$('.ic', a);
    if (downloaded.has(r.dataset.id) && !tiene) a.insertAdjacentHTML('afterbegin', icon('download'));
    else if (tiene && !downloaded.has(r.dataset.id)) $('.ic', a).remove();
  });
}
async function eliminarDescarga(t) {
  const local = t.source === 'local';
  if (local) {
    const r = await dialogo(`<form method="dialog"><h2>¿Eliminar «${esc(t.title)}» de este equipo?</h2>
      <p>El archivo importado se borrará de Sonora. El original en tu dispositivo no se toca.</p>
      <div class="actions"><button class="btn ghost" value="cancel">Cancelar</button><button class="btn primary" value="ok">Eliminar</button></div></form>`);
    if (r !== 'ok') return;
  }
  await media.del(t.id).catch(() => {});
  downloaded.delete(t.id);
  if (artUrls.has(t.id)) { URL.revokeObjectURL(artUrls.get(t.id)); artUrls.delete(t.id); }
  syncDescargaActual();
  marcarDescargadas();
  aviso(local ? 'Eliminada de este equipo.' : 'Descarga eliminada.');
  if (/^#\/biblioteca\/(descargas|equipo)/.test(location.hash)) enrutar();
}

/* ---------- Listas de otras aplicaciones ---------- */
player.localizar = (t) => importador.localizar(t).then((r) => {
  if (!r && !youtube.configurada()) throw new Error('no está en sus fuentes; con la clave de YouTube (Ajustes) Sonora puede encontrarla');
  return r;
});
const claveVelocidad = (t) => (t?.source === 'podcast' ? 'velocidadPodcast' : 'velocidad');
player.velocidadDe = (t) => store.state.settings[claveVelocidad(t)] || 1;
const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 2];
function syncVelocidad() {
  const t = player.current;
  const v = t?.vivo ? 1 : player.velocidadDe(t);
  $$('.js-vel').forEach((b) => { b.textContent = v + '×'; b.disabled = !!t?.vivo; b.setAttribute('aria-label', `Velocidad de reproducción: ${v}×`); });
}
function elegirVelocidad() {
  const t = player.current;
  if (!t || t.vivo) return;
  const k = claveVelocidad(t), actual = player.velocidadDe(t);
  dialogo(`<form method="dialog" data-form="velocidad" data-clave="${k}"><h2 id="lbl-vel">Velocidad de ${k === 'velocidad' ? 'las canciones' : 'los podcasts'}</h2>
    <div class="seg" role="radiogroup" aria-labelledby="lbl-vel">${VELOCIDADES.map((v) => `<label><input type="radio" name="vel" value="${v}" ${v === actual ? 'checked' : ''}><span>${v === 1 ? 'Normal' : v + '×'}</span></label>`).join('')}</div>
    <p class="note-sm">El tono no cambia. Canciones y podcasts recuerdan su velocidad por separado.</p>
    <div class="actions"><button class="btn primary" value="ok">Listo</button></div></form>`);
}
document.addEventListener('change', (e) => {
  const f = e.target.closest('[data-form="velocidad"]');
  if (!f) return;
  store.setSetting(f.dataset.clave, +e.target.value);
  player.aplicarVelocidad();
  syncVelocidad();
});
/* ---------- Cola automática ---------- */
// Al llegar a la última canción se agregan otras del mismo género para que la música no se detenga.
let extendiendo = false;
async function extenderCola() {
  const t = player.current;
  if (!store.state.settings.colaAuto || extendiendo || restaurando || player.repeat !== 'off' || player.upNext.length || !navigator.onLine) return;
  if (t?.source !== 'audius' && t?.source !== 'subsonic') return;
  extendiendo = true;
  try {
    const l = t.source === 'subsonic' ? await subsonic.alAzar(20) : await api.trending(t.genre || null, 60);
    const ya = new Set(player.q.map((x) => x.id));
    const nuevas = l.filter((x) => !ya.has(x.id)).sort(() => Math.random() - 0.5).slice(0, 15);
    if (player.current === t && !player.upNext.length && nuevas.length) player.extender(nuevas);
  } catch { /* la cola termina donde estaba */ } finally { extendiendo = false; }
}
player.addEventListener('track', extenderCola);

player.puntoInicial = (t) => (t.source === 'podcast' ? podcasts.puntoDe(t.id) : 0);
let ultimoPunto = 0;
player.addEventListener('time', () => {
  const t = player.current;
  if (t?.source !== 'podcast' || player.time < 1 || Date.now() - ultimoPunto < 4000) return;
  ultimoPunto = Date.now();
  podcasts.recordarPunto(t.id, player.time, player.duration);
});
player.addEventListener('resuelta', ({ detail: { de, a } }) => {
  store.reemplazar(de.id, a);
  for (const l of lists.values()) l.tracks.forEach((x, i) => { if (x.id === de.id) l.tracks[i] = a; });
  $$('.row[data-id]').forEach((r) => {
    if (r.dataset.id !== de.id) return;
    r.dataset.id = a.id;
    const c = $('[data-like-id]', r);
    if (c) c.dataset.likeId = a.id;
  });
});

async function importarLista() {
  const r = await dialogo(`<form method="dialog" data-form="lista"><h2>Importar listas</h2>
    <p class="note-sm"><strong>Spotify:</strong> entre a exportify.net, exporte su lista y elija aquí el archivo CSV o ZIP. <strong>Deezer:</strong> pegue el enlace de una lista pública.</p>
    <div class="field"><label for="imp-file">Archivo CSV, ZIP, M3U o TXT</label><input id="imp-file" type="file" accept=".csv,.zip,.txt,.m3u,.m3u8,text/csv,text/plain,application/zip" multiple></div>
    <div class="field"><label for="imp-txt">Enlace de Deezer o texto, una canción por línea</label><textarea id="imp-txt" rows="5" spellcheck="false" placeholder="Artista - Título"></textarea></div>
    <p class="note-sm">Se importan los nombres, no el audio. Al reproducir cada canción, Sonora la busca en su música guardada, su servidor, Audius y, si activó la clave, YouTube.</p>
    <div class="actions"><button class="btn ghost" value="cancel" formnovalidate>Cancelar</button><button class="btn primary" value="ok">Importar</button></div></form>`);
  if (r !== 'ok') return;
  const archivos = [...$('#imp-file').files], texto = $('#imp-txt').value.trim();
  if (!archivos.length && !texto) return aviso('Elija un archivo o escriba la lista.');
  aviso('Importando…');
  try {
    const listas = [];
    for (const f of archivos) listas.push(...await importador.desdeArchivo(f));
    if (/^https?:\/\/\S*deezer\.com\//i.test(texto)) listas.push(...await importador.desdeDeezer(texto));
    else if (/^https?:\/\//i.test(texto)) throw new Error('Ese enlace no se admite. Use uno de Deezer, o exporte la lista de Spotify con Exportify.');
    else if (texto) listas.push({ nombre: 'Lista importada', pistas: importador.leerTexto(texto) });
    const n = listas.reduce((s, l) => s + l.pistas.length, 0);
    if (!n) throw new Error('No se encontraron canciones en el archivo.');
    const creadas = listas.map((l) => store.importarLista(l.nombre, l.pistas));
    aviso(`${n} canciones importadas en ${creadas.length === 1 ? `«${creadas[0].name}»` : creadas.length + ' listas'}.`);
    const destino = creadas.length === 1 ? '#/mi-lista/' + creadas[0].id : '#/biblioteca/listas';
    if (location.hash === destino) enrutar(); else location.hash = destino;
  } catch (e) { aviso(e.message); }
}

async function traerOfflineTune() {
  const r = await dialogo(`<form method="dialog" data-form="offlinetune"><h2>Traer de OfflineTune</h2>
    <p class="note-sm">En OfflineTune, abra Ajustes y exporte la copia de seguridad. Después elija aquí lo que desee traer; puede usar uno o varios campos.</p>
    <div class="field"><label for="ot-copia">Copia de seguridad y listas M3U</label><input id="ot-copia" type="file" multiple></div>
    <div class="field"><label for="ot-audio">Archivos de música</label><input id="ot-audio" type="file" accept="audio/*,.mp3,.m4a,.flac,.ogg,.wav,.opus" multiple></div>
    ${'webkitdirectory' in HTMLInputElement.prototype ? '<div class="field"><label for="ot-carpeta">O la carpeta de música completa</label><input id="ot-carpeta" type="file" webkitdirectory></div>' : ''}
    <p class="note-sm">Los archivos de música se guardan en Sonora y suenan sin conexión. Las canciones de las listas que no traiga como archivo se reproducen en línea.</p>
    <div class="actions"><button class="btn ghost" value="cancel" formnovalidate>Cancelar</button><button class="btn primary" value="ok">Traer</button></div></form>`);
  if (r !== 'ok') return;
  const copias = [...$('#ot-copia').files], musica = [...$('#ot-audio').files, ...($('#ot-carpeta')?.files || [])];
  if (!copias.length && !musica.length) return aviso('Elija al menos un archivo.');
  try {
    const listas = [], favoritas = [], guardadas = [], programas = [];
    for (const f of copias) {
      if (f.size > 60 * 1048576) throw new Error(`«${f.name}» es demasiado grande para ser una copia de seguridad.`);
      const copia = /\.(m3u8?|zip|csv)$/i.test(f.name) ? null : importador.leerRespaldo(await f.text());
      if (copia) {
        listas.push(...copia.listas);
        favoritas.push(...copia.favoritas);
        guardadas.push(...copia.emisoras);
        programas.push(...copia.programas);
        if (copia.canciones.length) listas.push({ nombre: 'Biblioteca de OfflineTune', pistas: copia.canciones });
      } else if (/\.(m3u8?|zip|csv)$/i.test(f.name)) listas.push(...await importador.desdeArchivo(f));
      else throw new Error(`«${f.name}» no es una copia de seguridad que Sonora reconozca.`);
    }
    if (copias.length && !listas.length && !favoritas.length && !guardadas.length && !programas.length) throw new Error('No se encontró contenido en la copia de seguridad.');
    if ((guardadas.length || programas.length) && !navigator.onLine) throw new Error('La copia incluye emisoras o podcasts. Conéctese a internet para traerla.');
    aviso('Trayendo su contenido de OfflineTune…');
    const n = musica.length ? await importar(musica, true) : 0;
    for (const l of [...listas].reverse()) store.importarLista(l.nombre, l.pistas);
    const g = favoritas.length ? store.importarMeGusta(favoritas) : 0;
    const em = await radio.recuperar(guardadas);
    const e = store.importarMeGusta(em.pistas);
    const pod = await podcasts.recuperar(programas);
    const nuevos = pod.hallados.filter((p) => !store.sigue(p.id));
    for (const p of [...nuevos].reverse()) if (!store.sigue(p.id)) store.alternarPodcast(p);
    const cuenta = (x, uno, varios) => (x ? [`${x} ${x === 1 ? uno : varios}`] : []);
    const partes = [...cuenta(n, 'archivo de música', 'archivos de música'), ...cuenta(listas.length, 'lista', 'listas'), ...cuenta(g, 'favorita', 'favoritas'),
      ...cuenta(e, 'emisora', 'emisoras'), ...cuenta(nuevos.length, 'podcast', 'podcasts')];
    aviso(partes.length ? `Traído de OfflineTune: ${partes.join(', ')}.` : 'Todo lo que contiene la copia ya estaba en Sonora.');
    const perdidos = [...em.perdidas, ...pod.perdidos];
    if (perdidos.length) aviso(`No se localizaron: ${perdidos.slice(0, 5).join(', ')}${perdidos.length > 5 ? ` y ${perdidos.length - 5} más` : ''}.`);
    const destino = listas.length ? '#/biblioteca/listas' : n ? '#/biblioteca/equipo' : e ? '#/radio' : nuevos.length ? '#/podcasts' : location.hash;
    if (location.hash === destino) enrutar(); else location.hash = destino;
  } catch (e) { aviso(e.message); }
}

const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
const duracionDe = (f) => new Promise((res) => {
  const a = new Audio();
  const u = URL.createObjectURL(f);
  const fin = (d) => { URL.revokeObjectURL(u); res(d); };
  a.preload = 'metadata';
  a.onloadedmetadata = () => fin(isFinite(a.duration) ? a.duration : 0);
  a.onerror = () => fin(0);
  setTimeout(() => fin(0), 5000);
  a.src = u;
});
async function importar(files, quedarse = false) {
  let n = 0;
  aviso('Importando…');
  for (const f of files) {
    if (!f.type.startsWith('audio') && !/\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|weba)$/i.test(f.name)) continue;
    const tags = await leerEtiquetas(f);
    const base = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    let [artista, titulo] = base.includes(' - ') ? base.split(/ - (.+)/) : ['', base];
    titulo = tags.title || titulo.trim();
    artista = tags.artist || artista.trim() || 'Artista desconocido';
    const id = 'l:' + hash(f.name + f.size);
    const meta = { id, source: 'local', title: titulo, artist: artista, duration: await duracionDe(f), art: '', artSmall: '', artLarge: '', album: tags.album || '', embeddedLyrics: tags.lyrics || '' };
    try {
      await media.put({ id, kind: 'local', meta, audio: f, art: tags.pic || null, size: f.size, at: Date.now() });
      downloaded.add(id);
      if (tags.pic) artUrls.set(id, URL.createObjectURL(tags.pic));
      n++;
    } catch { /* sin espacio */ }
  }
  if (quedarse) return n;
  aviso(n ? `${n} ${n === 1 ? 'canción importada' : 'canciones importadas'}.` : 'No se encontró audio compatible.');
  if (n) { if (location.hash === '#/biblioteca/equipo') enrutar(); else location.hash = '#/biblioteca/equipo'; }
}
$('#file-import').addEventListener('change', (e) => { importar([...e.target.files]); e.target.value = ''; });

/* ---------- Acciones (delegación de clics) ---------- */
document.addEventListener('click', (e) => {
  const mi = e.target.closest('[data-mi]');
  if (mi) return accionMenu(mi.dataset.mi);
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  const t = b.dataset.list ? trackDe(b) : null;
  const lista = b.dataset.list ? lists.get(b.dataset.list) : null;
  switch (a) {
    case 'play':
      if (!t) return;
      if (player.current?.id === t.id) return player.toggle();
      player.playList(lista.tracks, +b.dataset.i, lista.label);
      break;
    case 'play-shuffle':
      if (!lista?.tracks.length) return;
      if (!player.shuffle) player.toggleShuffle();
      player.playList(lista.tracks, Math.floor(Math.random() * lista.tracks.length), lista.label);
      break;
    case 'toggle': player.toggle(); break;
    case 'next': player.next(true); break;
    case 'prev': player.prev(); break;
    case 'back5': player.seekBy(-5); break;
    case 'fwd5': player.seekBy(5); break;
    case 'shuffle': player.toggleShuffle(); aviso(player.shuffle ? 'Aleatorio activado.' : 'Aleatorio desactivado.'); break;
    case 'repeat': player.cycleRepeat(); aviso({ off: 'Repetición desactivada.', all: 'Repetir toda la cola.', one: 'Repetir esta canción.' }[player.repeat]); break;
    case 'mute': player.toggleMute(); break;
    case 'like': if (t) alternarLike(t); break;
    case 'like-current': if (player.current) alternarLike(player.current); break;
    case 'menu': abrirMenu(b, t, { pl: b.dataset.pl }); break;
    case 'menu-current': abrirMenu(b, player.current); break;
    case 'open-np': abrirNP(); break;
    case 'close-np': $('#np').close(); break;
    case 'lyrics': abrirNP('lyrics'); break;
    case 'queue': abrirNP('queue'); break;
    case 'panel': setPanel(panel === b.dataset.panel ? 'art' : b.dataset.panel); break;
    case 'karaoke': abrirKaraoke(); break;
    case 'close-kar': $('#karaoke').close(); break;
    case 'kar-size': {
      const k = $('#karaoke');
      k.dataset.size = { s: 'm', m: 'l', l: 's' }[k.dataset.size || 'm'];
      aviso({ s: 'Texto pequeño.', m: 'Texto mediano.', l: 'Texto grande.' }[k.dataset.size]);
      break;
    }
    case 'vocals': {
      const on = !player.vocalReduction;
      if (on && player.motor !== 'audio') aviso('«Quitar voz» no está disponible con este audio: su fuente no permite procesarlo.');
      else if (!player.setVocalReduction(on)) aviso('Este navegador no permite quitar la voz.');
      else aviso(on ? 'Voz principal atenuada. Funciona mejor con mezclas en estéreo.' : 'Voz restaurada.');
      break;
    }
    case 'ly-seek': player.seek(+b.dataset.t); scrollManualHasta = 0; if (!player.playing) player.play(); break;
    case 'q-jump': player.jumpTo(+b.dataset.pos); break;
    case 'q-remove': player.removeAt(+b.dataset.pos); break;
    case 'download-current': {
      const c = player.current;
      if (!c || downloading.has(c.id)) return;
      downloaded.has(c.id) ? eliminarDescarga(c) : descargar(c);
      break;
    }
    case 'dl-row': if (t && !downloading.has(t.id)) downloaded.has(t.id) ? eliminarDescarga(t) : descargar(t); break;
    case 'modo-busqueda':
      modoBusqueda = b.dataset.modo;
      $$('[data-action="modo-busqueda"]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      buscar($('#q').value);
      break;
    case 'download-all': if (lista) descargarTodas(lista.tracks); break;
    case 'save-list': (async () => {
      const nombre = await pedirNombre('Guardar en mis listas', lista.label);
      if (!nombre) return;
      const p = store.createPlaylist(nombre);
      lista.tracks.forEach((x) => store.addToPlaylist(p.id, x));
      aviso(`Lista «${p.name}» guardada.`);
    })(); break;
    case 'new-playlist': (async () => {
      const nombre = await pedirNombre('Nueva lista');
      if (!nombre) return;
      const p = store.createPlaylist(nombre);
      location.hash = '#/mi-lista/' + p.id;
    })(); break;
    case 'rename-pl': (async () => {
      const p = store.playlist(b.dataset.pl);
      const nombre = await pedirNombre('Renombrar lista', p?.name);
      if (nombre) { store.renamePlaylist(p.id, nombre); enrutar(); }
    })(); break;
    case 'delete-pl': (async () => {
      const p = store.playlist(b.dataset.pl);
      const r = await dialogo(`<form method="dialog"><h2>¿Eliminar la lista «${esc(p?.name)}»?</h2><p>Las canciones no se borran; sólo la lista.</p>
        <div class="actions"><button class="btn ghost" value="cancel">Cancelar</button><button class="btn primary" value="ok">Eliminar</button></div></form>`);
      if (r === 'ok') { store.deletePlaylist(p.id); aviso('Lista eliminada.'); location.hash = '#/biblioteca/listas'; }
    })(); break;
    case 'import-list': importarLista(); break;
    case 'offlinetune': traerOfflineTune(); break;
    case 'seguir': {
      const on = store.alternarPodcast(podActual);
      b.setAttribute('aria-pressed', on);
      b.textContent = on ? 'Siguiendo' : 'Seguir';
      aviso(on ? `Ahora sigues «${podActual.name}».` : 'Dejaste de seguir el podcast.');
      break;
    }
    case 'velocidad': elegirVelocidad(); break;
    case 'vinilo': store.setSetting('portada', store.state.settings.portada === 'vinilo' ? 'caratula' : 'vinilo'); aplicarAjustes(); break;
    case 'import': $('#file-import').click(); break;
    case 'settings': ajustes(); break;
    case 'server': servidor(); break;
    case 'yt-key': claveYouTube(); break;
    case 'shortcuts': atajos(); break;
    case 'retry': enrutar(); break;
  }
});
document.addEventListener('submit', (e) => { if (e.target.matches('[data-form="search"]')) { e.preventDefault(); $('#q')?.blur(); } });
$('#np').addEventListener('close', () => { panel = 'art'; });

/* ---------- Deslizadores ---------- */
document.addEventListener('input', (e) => {
  const r = e.target.closest('[data-range]');
  if (!r) return;
  if (r.dataset.range === 'seek') {
    arrastrando = true;
    const d = player.duration;
    const s = (r.value / 1000) * d;
    r.style.setProperty('--p', r.value / 10 + '%');
    pintarOnda();
    $$('.js-cur').forEach((x) => (x.textContent = fmt(s)));
    $$('.js-remain').forEach((x) => (x.textContent = '-' + fmt(d - s)));
  } else {
    player.setVolume(r.value / 100);
    store.state.settings.volume = r.value / 100;
  }
});
document.addEventListener('change', (e) => {
  const r = e.target.closest('[data-range]');
  if (!r) return;
  if (r.dataset.range === 'seek') {
    arrastrando = false;
    player.seek((r.value / 1000) * player.duration);
  } else store.setSetting('volume', r.value / 100);
});
document.addEventListener('keydown', (e) => {
  const r = e.target.closest?.('[data-range]');
  if (!r) return;
  const paso = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6 }[e.key];
  if (!paso) return;
  e.preventDefault();
  e.stopPropagation();
  if (r.dataset.range === 'seek') player.seekBy(paso * 5);
  else player.setVolume(player.volume + paso * 0.05);
}, true);

/* ---------- Atajos de teclado ---------- */
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const el = e.target;
  const escribiendo = el.matches?.('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]');
  if (escribiendo) return;
  const interactivo = el.matches?.('button, a, input, [role="menuitem"]');
  const k = e.key;
  if (k === ' ' && !interactivo) { e.preventDefault(); player.toggle(); }
  else if (k === 'ArrowRight' && e.shiftKey) { e.preventDefault(); player.next(true); }
  else if (k === 'ArrowLeft' && e.shiftKey) { e.preventDefault(); player.prev(); }
  else if (k === 'ArrowRight' && !interactivo) { e.preventDefault(); player.seekBy(5); }
  else if (k === 'ArrowLeft' && !interactivo) { e.preventDefault(); player.seekBy(-5); }
  else if (k === 'ArrowUp' && e.shiftKey) { e.preventDefault(); player.setVolume(player.volume + 0.05); }
  else if (k === 'ArrowDown' && e.shiftKey) { e.preventDefault(); player.setVolume(player.volume - 0.05); }
  else if (k === 'm' || k === 'M') player.toggleMute();
  else if (k === 'l' || k === 'L') { if ($('#np').open && panel === 'lyrics') setPanel('art'); else abrirNP('lyrics'); }
  else if (k === 'k' || k === 'K') { if ($('#karaoke').open) $('#karaoke').close(); else abrirKaraoke(); }
  else if (k === 'q' || k === 'Q') { if ($('#np').open && panel === 'queue') setPanel('art'); else abrirNP('queue'); }
  else if (k === 's' || k === 'S') $('[data-action="shuffle"]').click();
  else if (k === 'r' || k === 'R') $('[data-action="repeat"]').click();
  else if (k === '/') { e.preventDefault(); if ($('dialog[open]')) return; if ($('#q')) $('#q').focus(); else location.hash = '#/buscar'; }
  else if (k === '?') { e.preventDefault(); atajos(); }
});

/* ---------- Conexión ---------- */
function syncConexion(cambio) {
  $('#offline-banner').hidden = navigator.onLine;
  if (!cambio) return;
  aviso(navigator.onLine ? 'Conexión restablecida.' : 'Sin conexión. Puedes seguir con tu música descargada.');
  if (/^#\/?$|^$/.test(location.hash) || location.hash.startsWith('#/buscar')) enrutar();
}
addEventListener('online', () => syncConexion(true));
addEventListener('offline', () => syncConexion(true));

/* ---------- Recibir desde el menú Compartir del sistema ---------- */
// El manifiesto declara share_target: el sistema abre la app con ?titulo, ?texto y ?enlace.
// Android suele enviar el enlace dentro del texto. Los parámetros se retiran de la dirección
// para que una recarga no repita la acción.
function recibirCompartido() {
  const p = new URLSearchParams(location.search);
  const partes = ['enlace', 'texto', 'titulo'].map((k) => (p.get(k) || '').trim()).filter(Boolean);
  if (!partes.length) return null;
  const id = partes.map(youtube.idDeEnlace).find(Boolean) || null;
  const limpio = partes.map((x) => x.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
  const q = id ? 'https://youtu.be/' + id : limpio.slice(0, 120);
  history.replaceState(null, '', location.pathname + '#/buscar' + (q ? '?q=' + encodeURIComponent(q) : ''));
  return { id, q };
}

async function reproducirCompartido({ id, q }) {
  if (!id) {
    if (!q) aviso('Ese enlace no corresponde a una canción. Comparte un video de YouTube.');
    return;
  }
  if (!navigator.onLine) { aviso('Sin conexión: los videos de YouTube necesitan internet.'); return; }
  try {
    const t = await youtube.desdeEnlace(q);
    const habia = !!player.current;
    player.playNext(t); // conserva la cola anterior y entra a continuación
    if (habia) player.next(true);
  } catch (e) { aviso(e.message); }
}

/* ---------- Arranque ---------- */
async function iniciar() {
  await store.init();
  await fuentes.iniciar();
  aplicarAjustes();
  await cargarMedios();
  pintarListasLaterales();
  player.setVolume(store.state.settings.volume ?? 0.9);
  syncVolume();
  syncMode();
  syncTrack();
  syncState();
  syncConexion(false);
  pintarLetra();
  const compartido = recibirCompartido();
  addEventListener('hashchange', enrutar);
  enrutar();
  const conVideo = !!compartido?.id && navigator.onLine;
  const sesion = restaurarSesion(conVideo);
  if (compartido) sesion.then(() => reproducirCompartido(compartido));
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
iniciar();
