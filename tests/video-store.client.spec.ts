// @vitest-environment node
/** IndexedDB video store: save/get/delete with the size cap.
 * Node environment on purpose: records store Blobs by reference, and only
 * the global (undici) Blob survives fake-indexeddb's structured clone —
 * a jsdom Blob gets degraded to "[object Object]". Real Chromium handles
 * window Blobs natively, which this suite approximates via undici. */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runBlobTx, VIDEO_STORE } from '../src/client/blob-db.ts'
import { deleteVideo, getVideo, MAX_VIDEO_BYTES, saveVideo } from '../src/client/video-store.ts'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('video store', () => {
  it('does not write a cancelled upload after a legacy database connection closes', async () => {
    const factory = new IDBFactory()
    vi.stubGlobal('indexedDB', factory)
    const oldConnection = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open('dsh-ui-appearance', 1)
      request.onupgradeneeded = () => { request.result.createObjectStore(VIDEO_STORE) }
      request.onsuccess = () => { resolve(request.result) }
      request.onerror = () => { reject(request.error) }
    })
    try {
      const upload = new AbortController()
      const saved = saveVideo(new Blob(['cancelled']), 'video.mp4', upload.signal)
      upload.abort()
      await expect(saved).rejects.toMatchObject({ name: 'AbortError' })
    } finally {
      oldConnection.close()
    }
    await expect(runBlobTx(VIDEO_STORE, 'readonly', store => store.count())).resolves.toBe(0)
  })

  it('round-trips a stored video by key', async () => {
    const blob = new Blob(['fake-video-bytes'], { type: 'video/mp4' })
    const key = await saveVideo(blob, 'demo.mp4')
    expect(key.length).toBeGreaterThan(0)
    const video = await getVideo(key)
    expect(video?.size).toBe(blob.size)
    expect(video?.type).toBe('video/mp4')
  })

  it('returns undefined for an unknown key', async () => {
    expect(await getVideo('nope')).toBeUndefined()
  })

  it('refuses videos above the size cap', async () => {
    const big = new Blob([new Uint8Array(MAX_VIDEO_BYTES + 1)], { type: 'video/mp4' })
    await expect(saveVideo(big, 'huge.mp4')).rejects.toThrow(/limit/)
  })

  it('deletes a stored video', async () => {
    const key = await saveVideo(new Blob(['x'], { type: 'video/webm' }), 'a.webm')
    await deleteVideo(key)
    expect(await getVideo(key)).toBeUndefined()
  })
})
