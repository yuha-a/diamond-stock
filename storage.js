const dbPromise = new Promise((resolve, reject) => {
  const r = indexedDB.open("diamond-stock-v1", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("accounts");
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
export async function load(key) {
  const db = await dbPromise;
  return new Promise((res, rej) => {
    const r = db.transaction("accounts").objectStore("accounts").get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function store(key, value) {
  const db = await dbPromise;
  return new Promise((res, rej) => {
    const t = db.transaction("accounts", "readwrite");
    t.objectStore("accounts").put(value, key);
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export async function remove(key) {
  const db = await dbPromise;
  return new Promise((res, rej) => {
    const t = db.transaction("accounts", "readwrite");
    t.objectStore("accounts").delete(key);
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
