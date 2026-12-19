// Onda de la canción: volumen real cuando el audio está guardado en el dispositivo; trazo decorativo en los demás casos.
import { kv, media } from './db.js';

const N = 96;

function decorativa(id) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const f1 = 3 + r() * 4, f2 = 9 + r() * 8, d = r() * 6;
  return Array.from({ length: N }, (_, i) => {
    const x = i / N;
    const borde = Math.min(1, x * 12, (1 - x) * 10);
    return Math.min(1, Math.max(0.1, borde * (0.42 + 0.2 * Math.sin(f1 * x * 6.28 + d) + 0.12 * Math.sin(f2 * x * 6.28) + 0.3 * r())));
  });
}

async function real(id) {
  const guardada = await kv.get('onda:' + id).catch(() => null);
  if (guardada) return guardada;
  const rec = await media.get(id).catch(() => null);
  if (!rec?.audio || rec.audio.size > 25 * 1048576 || !window.OfflineAudioContext) return null;
  const buf = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await rec.audio.arrayBuffer());
  const d = buf.getChannelData(0);
  const paso = Math.max(1, Math.floor(d.length / N));
  const p = [];
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let j = i * paso; j < (i + 1) * paso; j += 4) s += (d[j] || 0) ** 2;
    p.push(Math.sqrt(s / (paso / 4)));
  }
  const max = Math.max(...p) || 1;
  const picos = p.map((x) => Math.max(0.06, x / max));
  kv.set('onda:' + id, picos).catch(() => {});
  return picos;
}

let picos = decorativa('');
let turno = 0;
export async function preparar(t, alListo) {
  const n = ++turno;
  picos = decorativa(t?.id || '');
  if (!t || t.vivo || t.source === 'podcast') return;
  const r = await real(t.id).catch(() => null);
  if (r && n === turno) { picos = r; alListo(); }
}

export function pintar(cv, p, vivo = false) {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const e = Math.min(3, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * e)) cv.width = Math.round(w * e);
  if (cv.height !== Math.round(h * e)) cv.height = Math.round(h * e);
  const c = cv.getContext('2d');
  c.setTransform(e, 0, 0, e, 0, 0);
  c.clearRect(0, 0, w, h);
  c.fillStyle = getComputedStyle(cv).color;
  const paso = w / N, ancho = Math.max(1.6, paso * 0.58);
  for (let i = 0; i < N; i++) {
    const alto = Math.max(2, picos[i] * h);
    c.globalAlpha = vivo || (i + 0.5) / N <= p ? 1 : 0.28;
    c.fillRect(i * paso, (h - alto) / 2, ancho, alto);
  }
}
