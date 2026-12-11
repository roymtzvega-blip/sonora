// Almacenamiento local en IndexedDB: preferencias, audio descargado o importado, y letras.
const NOMBRE = 'sonora';
const VERSION = 1;
let conexion;

function abrir() {
  if (conexion) return conexion;
  conexion = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('kv');
      db.createObjectStore('media', { keyPath: 'id' });
      db.createObjectStore('lyrics');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return conexion;
}

async function operar(almacen, modo, fn) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, modo);
    const req = fn(tx.objectStore(almacen));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const kv = {
  get: (k) => operar('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => operar('kv', 'readwrite', (s) => s.put(v, k)),
};

export const media = {
  get: (id) => operar('media', 'readonly', (s) => s.get(id)),
  put: (rec) => operar('media', 'readwrite', (s) => s.put(rec)),
  del: (id) => operar('media', 'readwrite', (s) => s.delete(id)),
  all: () => operar('media', 'readonly', (s) => s.getAll()),
};

export const letras = {
  get: (k) => operar('lyrics', 'readonly', (s) => s.get(k)),
  set: (k, v) => operar('lyrics', 'readwrite', (s) => s.put(v, k)),
};
