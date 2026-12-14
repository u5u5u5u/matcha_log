import type { TasteValues } from "@/lib/taste";
import type { PostPlace } from "@/lib/places";
import type { Category } from "@/types/post";

export type LocalPhoto = { file: File; preview: Blob };
export type DraftPhotos = { urls: string[]; files: LocalPhoto[] };

export type PostDraft = {
  id: string;
  fields: { title: string; category: Category; shop: string; shopLat: string; shopLng: string; comment: string };
  place?: PostPlace | null;
  taste: Partial<TasteValues>;
  photos: DraftPhotos;
};

const storeName = "posts";

function openDrafts() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("matcha-log-drafts", 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Draft storage is blocked"));
    };
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (value: T) => void) => void,
) {
  const db = await openDrafts();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      let result: T;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error("Draft transaction was aborted"));
      run(transaction.objectStore(storeName), value => { result = value; });
    });
  } finally {
    db.close();
  }
}

// Finish earlier saves before replacing or clearing an entry.
let pendingWrite = Promise.resolve();

function writeInOrder(write: () => Promise<void>) {
  const operation = pendingWrite.then(write);
  pendingWrite = operation.catch(() => {});
  return operation;
}

export async function readPostDraft(key: string) {
  await pendingWrite;
  return transact<PostDraft | null>("readonly", (store, setResult) => {
    const request = store.get(key);
    request.onsuccess = () => setResult(request.result ?? null);
  });
}

export function savePostDraft(key: string, draft: PostDraft) {
  return writeInOrder(() => transact<void>("readwrite", store => { store.put(draft, key); }));
}

export function deletePostDraft(key: string, id: string) {
  return writeInOrder(() => transact<void>("readwrite", store => {
    const current = store.get(key);
    current.onsuccess = () => {
      if (current.result?.id === id) store.delete(key);
    };
  }));
}
