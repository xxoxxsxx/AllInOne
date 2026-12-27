// The settings and optional photo library are committed together on library changes.
let db;
export async function openDraft() {
  db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('wpuozod-bvlar-q4', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('draft');
    request.onerror = request.onblocked = reject;
    request.onsuccess = () => resolve(request.result);
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction('draft');
    const store = tx.objectStore('draft');
    const state = store.get('state'), photos = store.get('photos');
    tx.oncomplete = () => resolve({state:state.result, photos:photos.result});
    tx.onabort = reject;
  });
}
export function writeDraft(state, photos) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('draft', 'readwrite');
    const store = tx.objectStore('draft');
    if (!state) store.clear();
    else {
      store.put(state, 'state');
      if (!state.keep) store.delete('photos');
      else if (photos) store.put(photos, 'photos');
    }
    tx.oncomplete = resolve;
    tx.onabort = reject;
  });
}
