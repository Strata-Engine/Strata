const databaseName = 'ur-browser';
const storeName = 'cities';
const saveKey = 'current';
const timeoutMs = 3000;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error('Browser storage did not open.'));
    }, timeoutMs);
    request.onupgradeneeded = () => { request.result.createObjectStore(storeName); };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
}

async function transaction(mode, run) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const change = database.transaction(storeName, mode);
      const request = run(change.objectStore(storeName));
      const timer = setTimeout(() => {
        reject(new Error('Browser storage took too long.'));
        try { change.abort(); } catch (error) {
          if (error.name !== 'InvalidStateError') throw error;
        }
      }, timeoutMs);
      change.oncomplete = () => { clearTimeout(timer); resolve(request.result); };
      change.onabort = change.onerror = () => {
        clearTimeout(timer);
        reject(change.error ?? request.error ?? new Error('Browser storage transaction failed.'));
      };
    });
  } finally {
    database.close();
  }
}

export async function readSavedCity() {
  return transaction('readonly', store => store.get(saveKey));
}

export async function writeSavedCity(bytes) {
  await transaction('readwrite', store => store.put(bytes, saveKey));
}
