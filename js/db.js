/* =========================================================================
 * db.js — Persistência local offline-first via IndexedDB.
 * Stores:
 *   - 'vistorias': cada vistoria (com fotos em dataURL) como um registro.
 *   - 'locais': cadastro de locais/empreendimentos (nome, endereço, planta,
 *      mapa), usados no cabeçalho e no relatório. Também offline.
 * ========================================================================= */

const DB = (() => {
  const DB_NAME = 'vistoria_vs';
  const DB_VERSION = 2;
  const STORE = 'vistorias';
  const STORE_LOCAIS = 'locais';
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
        if (!db.objectStoreNames.contains(STORE_LOCAIS)) {
          db.createObjectStore(STORE_LOCAIS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        _db = req.result;
        resolve(_db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(store, mode) {
    return open().then((db) => db.transaction(store, mode).objectStore(store));
  }

  function reqPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /* ----------------------------- vistorias ----------------------------- */
  async function salvar(vistoria) {
    vistoria.atualizadoEm = new Date().toISOString();
    const store = await tx(STORE, 'readwrite');
    await reqPromise(store.put(vistoria));
    return vistoria;
  }

  async function obter(id) {
    const store = await tx(STORE, 'readonly');
    return (await reqPromise(store.get(id))) || null;
  }

  async function listar() {
    const store = await tx(STORE, 'readonly');
    const arr = (await reqPromise(store.getAll())) || [];
    arr.sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || ''));
    return arr;
  }

  async function excluir(id) {
    const store = await tx(STORE, 'readwrite');
    await reqPromise(store.delete(id));
  }

  /* ------------------------------- locais ------------------------------ */
  async function salvarLocal(local) {
    local.atualizadoEm = new Date().toISOString();
    const store = await tx(STORE_LOCAIS, 'readwrite');
    await reqPromise(store.put(local));
    return local;
  }

  async function obterLocal(id) {
    if (!id) return null;
    const store = await tx(STORE_LOCAIS, 'readonly');
    return (await reqPromise(store.get(id))) || null;
  }

  async function listarLocais() {
    const store = await tx(STORE_LOCAIS, 'readonly');
    const arr = (await reqPromise(store.getAll())) || [];
    arr.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
    return arr;
  }

  async function excluirLocal(id) {
    const store = await tx(STORE_LOCAIS, 'readwrite');
    await reqPromise(store.delete(id));
  }

  return {
    salvar,
    obter,
    listar,
    excluir,
    salvarLocal,
    obterLocal,
    listarLocais,
    excluirLocal,
  };
})();
