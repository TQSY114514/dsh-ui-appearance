/**
 * Shared IndexedDB database for the plugin's background blobs (videos and
 * images). One database, one version, one upgrade path: both object stores
 * are created idempotently so either store file can open the database first.
 */

/** Database identity. */
const DB_NAME = 'dsh-ui-appearance'
/**
 * Version bump when the record shape or store set changes. v2 adds the
 * `images` store alongside v1's `videos`. Both store files must open through
 * this module — a lower-version connection cannot open a database that has
 * already been upgraded.
 */
export const BLOB_DB_VERSION = 2

/** Object store holding background video blobs keyed by record id. */
export const VIDEO_STORE = 'videos'
/** Object store holding background image blobs keyed by record id. */
export const IMAGE_STORE = 'images'

/**
 * Open (and create/upgrade) the blob database, resolving once it is ready.
 * @returns the opened database connection.
 */
export function openBlobDb(signal?: AbortSignal): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const request = indexedDB.open(DB_NAME, BLOB_DB_VERSION)
    const abort = (): void => { reject(signal?.reason) }
    signal?.addEventListener('abort', abort, { once: true })
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(VIDEO_STORE)) db.createObjectStore(VIDEO_STORE)
      if (!db.objectStoreNames.contains(IMAGE_STORE)) db.createObjectStore(IMAGE_STORE)
    }
    request.onsuccess = () => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) request.result.close()
      else resolve(request.result)
    }
    request.onerror = () => {
      signal?.removeEventListener('abort', abort)
      reject(request.error ?? new Error('indexeddb open failed'))
    }
  })
}

/**
 * Wrap one IDB transaction in a promise, resolving after the transaction commits.
 * @param storeName - object store the transaction touches.
 * @param mode - transaction mode.
 * @param action - the request to run against the store.
 * @returns the request's result, resolved only after commit.
 */
export async function runBlobTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
  options?: { onSuccess?: (result: T, store: IDBObjectStore) => void; signal?: AbortSignal },
): Promise<T> {
  const signal = options?.signal
  const db = await openBlobDb(signal)
  try {
    signal?.throwIfAborted()
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode)
      const store = transaction.objectStore(storeName)
      const request = action(store)
      const abort = (): void => {
        try { transaction.abort() } catch { /* A committed transaction cannot be aborted. */ }
      }
      signal?.addEventListener('abort', abort, { once: true })
      let result: T
      request.onsuccess = () => {
        result = request.result
        options?.onSuccess?.(result, store)
      }
      // Resolve only on commit: a writer resolving on the request's own
      // success can be read back too early by a fresh connection.
      transaction.oncomplete = () => {
        signal?.removeEventListener('abort', abort)
        resolve(result)
      }
      transaction.onabort = () => {
        signal?.removeEventListener('abort', abort)
        reject(transaction.error ?? signal?.reason ?? new Error('indexeddb transaction aborted'))
      }
    })
  } finally {
    db.close()
  }
}

/** Check current references while holding the store's write transaction. */
export function deleteBlob(storeName: string, key: string, canDelete?: () => boolean): Promise<unknown> {
  if (!canDelete) return runBlobTx(storeName, 'readwrite', store => store.delete(key))
  return runBlobTx(storeName, 'readwrite', store => store.getKey(key), {
    onSuccess: (found, store) => {
      if (found !== undefined && canDelete()) store.delete(key)
    },
  })
}

/** Read media keys together so a queued deletion cannot overtake restoration. */
export async function inspectBackground(
  image: string,
  video: string,
  restore: (imageExists: boolean, videoExists: boolean) => void,
  signal: AbortSignal,
): Promise<void> {
  const db = await openBlobDb(signal)
  if (signal.aborted) {
    db.close()
    return
  }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([IMAGE_STORE, VIDEO_STORE], 'readonly')
    transaction.oncomplete = () => { db.close(); resolve() }
    transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('indexeddb transaction aborted')) }
    const imageRequest = image === '' || image.startsWith('data:') ? undefined : transaction.objectStore(IMAGE_STORE).getKey(image)
    const videoRequest = video === '' ? undefined : transaction.objectStore(VIDEO_STORE).getKey(video)
    const lastRequest = videoRequest ?? imageRequest
    const finish = (): void => {
      if (signal.aborted) return
      restore(!imageRequest || imageRequest.result !== undefined, !videoRequest || videoRequest.result !== undefined)
    }
    if (lastRequest) lastRequest.onsuccess = finish
    else finish()
  })
}

/** Generate one record key (time-ordered prefix + random suffix). */
export function newBlobKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
