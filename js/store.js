const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function openStore(name = 'kitakyushu-travel') {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('items', { keyPath: 'id' });
    opening.result.createObjectStore('settings');
  };
  const db = await request(opening);
  db.onversionchange = () => db.close();

  // 트랜잭션이 끝나야 저장된 것으로 본다.
  const write = (table, work) => new Promise((resolve, reject) => {
    const tx = db.transaction(table, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('저장이 취소되었습니다.'));
    work(tx.objectStore(table));
  });

  return {
    all: () => request(db.transaction('items').objectStore('items').getAll()),
    put: (item) => write('items', (t) => t.put(item)),
    putMany: (items) => write('items', (t) => items.forEach((i) => t.put(i))),
    remove: (id) => write('items', (t) => t.delete(id)),
    replaceAll: (items) => write('items', (t) => { t.clear(); items.forEach((i) => t.put(i)); }),
    getSetting: (key) => request(db.transaction('settings').objectStore('settings').get(key)),
    setSetting: (key, value) => write('settings', (t) => t.put(value, key)),
    close: () => db.close(),
  };
}
