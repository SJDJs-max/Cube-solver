// Optional IndexedDB persistence for immutable pattern database buffers.
// Restores previously computed 4-piece PDBs into SharedArrayBuffer in a few ms
// on repeat visits; gracefully no-ops in private browsing or non-browser envs.
const DB_NAME = 'cube-solver-pdb';
const STORE = 'tables';
const VERSION = 1;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function hydrateDistanceBuffer(sab, key) {
  if (!sab) return false;
  const db = await openDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => {
        const saved = req.result;
        if (!saved || !(saved.bytes instanceof Uint8Array) || !(saved.flags instanceof Int32Array) || saved.bytes.byteLength !== sab.byteLength - 80) {
          resolve(false); return;
        }
        const flags = new Int32Array(sab, 0, saved.flags.length);
        const dst = new Uint8Array(sab, 80);
        let restored = 0;
        // Copy only fully computed tables (flag === 2) without clobbering active workers.
        const FOUR = 24 ** 4;
        for (let i = 0; i < saved.flags.length; i++) {
          if (saved.flags[i] !== 2) continue;
          if (Atomics.compareExchange(flags, i, 0, 1) !== 0) continue;
          const off = i === 0 ? 0 : i <= 4 ? FOUR + (i - 1) * 576 : FOUR + 4 * 576 + (i - 5) * FOUR;
          const len = i >= 1 && i <= 4 ? 576 : FOUR;
          dst.set(saved.bytes.subarray(off, off + len), off);
          Atomics.store(flags, i, 2);
          restored++;
        }
        resolve(restored > 0);
      };
      req.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function persistDistanceBuffer(sab, key) {
  if (!sab) return false;
  const db = await openDb();
  if (!db) return false;
  const flags = new Int32Array(sab, 0, 19);
  const ready = Array.from(flags, f => (f === 2 ? 2 : 0));
  if (!ready.some(f => f === 2)) return false;
  // Snapshot into regular non-shared TypedArrays for structured clone into IDB.
  const copyFlags = Int32Array.from(ready);
  const copyBytes = new Uint8Array(sab.byteLength - 80);
  copyBytes.set(new Uint8Array(sab, 80));
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ flags: copyFlags, bytes: copyBytes }, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}
