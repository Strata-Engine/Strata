export async function openSaveStore(databaseName, storeName, timeoutMs = 3000) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error('Browser storage did not open.'));
    }, timeoutMs);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error);
    };
  });

  function transaction(mode, run) {
    return new Promise((resolve, reject) => {
      const change = database.transaction(storeName, mode);
      const request = run(change.objectStore(storeName));
      const timer = setTimeout(() => {
        reject(new Error('Browser storage took too long.'));
        try { change.abort(); } catch (error) {
          if (error.name !== 'InvalidStateError') throw error;
        }
      }, timeoutMs);
      change.oncomplete = () => {
        clearTimeout(timer);
        resolve(request.result);
      };
      change.onabort = change.onerror = () => {
        clearTimeout(timer);
        reject(change.error ?? request.error ?? new Error('Browser storage transaction failed.'));
      };
    });
  }

  return {
    has: async key => (await transaction('readonly', store => store.getKey(key))) !== undefined,
    read: key => transaction('readonly', store => store.get(key)),
    add: (key, value) => transaction('readwrite', store => store.add(value, key)),
    write: (key, value) => transaction('readwrite', store => store.put(value, key)),
    close: () => database.close(),
  };
}
