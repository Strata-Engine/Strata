const databaseName = 'ur-browser';
const storeName = 'cities';
const saveKey = 'current';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(storeName); };
    request.onsuccess = () => { resolve(request.result); };
    request.onerror = () => { reject(request.error); };
  });
}

async function transaction(mode, run) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const change = database.transaction(storeName, mode);
      const request = run(change.objectStore(storeName));
      change.oncomplete = () => { resolve(request.result); };
      change.onabort = () => { reject(change.error ?? request.error ?? new Error('Browser storage transaction failed.')); };
      change.onerror = () => { reject(change.error ?? request.error ?? new Error('Browser storage transaction failed.')); };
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
