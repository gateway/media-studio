const DATABASE = "media-studio:composer-draft";
const STORE = "attachment-files";
const DRAFT_FILE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

type StoredFile = { file: File; expiresAt: number };

function openDraftDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(STORE)
        .createIndex("expiresAt", "expiresAt");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => void,
) {
  const db = await openDraftDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      try {
        run(transaction.objectStore(STORE));
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

function pruneExpiredFiles(store: IDBObjectStore, now: number) {
  // Closing and reloading a tab look alike to the browser. Prune abandoned
  // blobs on the next storage access, instead of guessing during unload.
  const request = store
    .index("expiresAt")
    .openKeyCursor(IDBKeyRange.upperBound(now));
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    store.delete(cursor.primaryKey);
    cursor.continue();
  };
}

function putDraftFile(
  store: IDBObjectStore,
  id: string,
  file: File,
  now: number,
) {
  store.put(
    { file, expiresAt: now + DRAFT_FILE_RETENTION_MS } satisfies StoredFile,
    id,
  );
}

export async function readDraftFiles(ids: string[]) {
  const files = new Map<string, File>();
  const now = Date.now();
  await transact("readonly", (store) => {
    for (const id of ids) {
      const request = store.get(id);
      request.onsuccess = () => {
        const stored = request.result as StoredFile | undefined;
        if (!(stored?.file instanceof File) || stored.expiresAt <= now) return;
        files.set(id, stored.file);
      };
    }
  });
  return files;
}

export function updateDraftFiles(added: Map<string, File>, removed: string[]) {
  const now = Date.now();
  return transact("readwrite", (store) => {
    for (const [id, file] of added) putDraftFile(store, id, file, now);
    for (const id of removed) store.delete(id);
    pruneExpiredFiles(store, now);
  });
}
