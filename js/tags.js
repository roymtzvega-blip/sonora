// Lectura mínima de etiquetas ID3v2.3/2.4: título, artista, álbum, portada y letra incrustada.
const ss = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
const be = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];

function decodificar(bytes, enc) {
  if (enc === 1) {
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
  if (enc === 3) return new TextDecoder('utf-8').decode(bytes);
  return new TextDecoder('latin1').decode(bytes);
}

const texto = (d) => decodificar(d.subarray(1), d[0]).split('\0').filter(Boolean)[0]?.trim() || '';

// Salta una cadena terminada en nulo según la codificación; devuelve la posición siguiente.
function saltar(d, i, enc) {
  if (enc === 1 || enc === 2) {
    while (i + 1 < d.length && !(d[i] === 0 && d[i + 1] === 0)) i += 2;
    return i + 2;
  }
  while (i < d.length && d[i] !== 0) i++;
  return i + 1;
}

function portada(d) {
  const enc = d[0];
  let i = 1;
  while (i < d.length && d[i] !== 0) i++;
  let tipo = new TextDecoder('latin1').decode(d.subarray(1, i)).toLowerCase() || 'image/jpeg';
  if (!tipo.includes('/')) tipo = 'image/' + (tipo === 'jpg' ? 'jpeg' : tipo);
  i = saltar(d, i + 2, enc); // nulo del tipo + byte de clase de imagen, luego la descripción
  return new Blob([d.slice(i)], { type: tipo });
}

function letra(d) {
  const enc = d[0];
  const i = saltar(d, 4, enc); // codificación + idioma (3) + descriptor
  return decodificar(d.subarray(i), enc).replace(/\0+$/, '').trim();
}

export async function leerEtiquetas(archivo) {
  try {
    const cab = new Uint8Array(await archivo.slice(0, 10).arrayBuffer());
    if (cab[0] !== 0x49 || cab[1] !== 0x44 || cab[2] !== 0x33) return {};
    const ver = cab[3];
    if (ver < 3) return {};
    const tam = ss(cab, 6);
    const b = new Uint8Array(await archivo.slice(0, Math.min(archivo.size, 10 + tam)).arrayBuffer());
    let p = 10;
    if (cab[5] & 0x40) p += ver === 4 ? ss(b, 10) : be(b, 10) + 4;
    const fin = Math.min(10 + tam, b.length);
    const out = {};
    while (p + 10 <= fin) {
      const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const fs = ver === 4 ? ss(b, p + 4) : be(b, p + 4);
      if (fs <= 0 || p + 10 + fs > fin) break;
      const d = b.subarray(p + 10, p + 10 + fs);
      if (id === 'TIT2') out.title = texto(d);
      else if (id === 'TPE1') out.artist = texto(d);
      else if (id === 'TALB') out.album = texto(d);
      else if (id === 'APIC' && !out.pic) out.pic = portada(d);
      else if (id === 'USLT' && !out.lyrics) out.lyrics = letra(d);
      p += 10 + fs;
    }
    return out;
  } catch {
    return {};
  }
}
