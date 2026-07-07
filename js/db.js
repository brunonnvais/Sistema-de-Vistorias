/* =========================================================================
 * db.js — Persistência local offline-first via IndexedDB.
 * Uma vistoria inteira (com fotos comprimidas em dataURL) é armazenada como
 * um único registro, o que mantém o export/import JSON trivial.
 * ========================================================================= */

const DB = (() => {
  const DB_NAME = 'vistoria_vs';
  const DB_VERSION = 1;
  const STORE = 'vistorias';
  let _db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('atualizadoEm', 'atualizadoEm', { unique: false });
        }
      };
      req.onsuccess = () => {
        _db = req.result;
        resolve(_db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(mode) {
    return open().then((db) => db.transaction(STORE, mode).objectStore(STORE));
  }

  async function salvar(vistoria) {
    vistoria.atualizadoEm = new Date().toISOString();
    const store = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put(vistoria);
      req.onsuccess = () => resolve(vistoria);
      req.onerror = () => reject(req.error);
    });
  }

  async function obter(id) {
    const store = await tx('readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function listar() {
    const store = await tx('readonly');
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const arr = req.result || [];
        arr.sort((a, b) =>
          (b.atualizadoEm || '').localeCompare(a.atualizadoEm || '')
        );
        resolve(arr);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function excluir(id) {
    const store = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  return { salvar, obter, listar, excluir };
})();
