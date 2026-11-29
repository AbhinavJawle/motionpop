import { mediaHashOf, mediaRef, mediaStoragePath } from '@motionpop/schemas';
import { IdbAudioStore, MemoryAudioStore, type KeyedBlobs } from '../audio/audio-store';
import { authSettled, currentUid } from '../auth/auth-store';
import { firebaseEnabled, getStorageClient } from '../firebase/client';

/**
 * Where images live (spec 07 R4): the bytes in this browser's IndexedDB (the app's blob store,
 * shared with audio), mirrored to `users/{uid}/media/{hash}.webp` when signed in, so the export
 * job and other devices can read them. Refs are `media:{hash}.webp`; the hash is the asset's
 * identity, so the same picture is stored once however many slots use it.
 */
let local: KeyedBlobs | undefined;
const blobs = (): KeyedBlobs =>
  (local ??= typeof indexedDB !== 'undefined' ? new IdbAudioStore() : new MemoryAudioStore());
const keyOf = (hash: string) => `media-${hash}`;

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const imageContentType = (blob: Blob): string => {
  const base = (blob.type.split(';')[0] ?? '').trim().toLowerCase();
  return ALLOWED_IMAGE_TYPES.has(base) ? base : 'image/webp';
};

async function resolvedUid(): Promise<string | null> {
  if (!firebaseEnabled()) return null;
  const immediate = currentUid();
  if (immediate) return immediate;
  await authSettled().catch(() => undefined);
  return currentUid();
}

async function storage() {
  const s = await getStorageClient();
  const api = await import('firebase/storage');
  return { s, ...api };
}

const IMAGE_UPLOAD_RETRY_MS = [1_000, 3_000, 8_000] as const;

async function uploadImageWithRetry(uid: string, hash: string, blob: Blob): Promise<void> {
  const path = mediaStoragePath(uid, hash);
  const contentType = imageContentType(blob);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= IMAGE_UPLOAD_RETRY_MS.length; attempt++) {
    try {
      const { s, ref, uploadBytes } = await storage();
      await uploadBytes(ref(s, path), blob, { contentType });
      return;
    } catch (err) {
      lastErr = err;
      const delay = IMAGE_UPLOAD_RETRY_MS[attempt];
      if (delay === undefined) break;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  console.warn('Image upload failed after retries; it stays in this browser', lastErr);
}

/** Store the bytes; resolves once local, uploads with retries in the background when signed in. */
export async function putImage(hash: string, blob: Blob): Promise<string> {
  await blobs().putKey(keyOf(hash), blob);
  urls.delete(mediaRef(hash));
  if (firebaseEnabled()) {
    void resolvedUid().then((uid) => {
      if (uid) return uploadImageWithRetry(uid, hash, blob);
    });
  }
  return mediaRef(hash);
}

/** Make sure the account has the bytes (the export and cross-device sync read them from Storage). */
export async function ensureUploaded(ref: string): Promise<boolean> {
  const hash = mediaHashOf(ref);
  const uid = await resolvedUid();
  if (!hash || !uid) return false;
  const { s, ref: sref, getMetadata, uploadBytes } = await storage();
  const path = mediaStoragePath(uid, hash);
  try {
    await getMetadata(sref(s, path));
    return true;
  } catch {
    const blob = await blobs().getKey(keyOf(hash));
    if (!blob) return false;
    await uploadBytes(sref(s, path), blob, { contentType: imageContentType(blob) });
    return true;
  }
}

export async function getImage(ref: string): Promise<Blob | null> {
  const hash = mediaHashOf(ref);
  if (!hash) return null;
  const hit = await blobs().getKey(keyOf(hash));
  if (hit) return hit;
  const uid = await resolvedUid();
  if (!uid) return null;
  const path = mediaStoragePath(uid, hash);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { s, ref: sref, getBlob } = await storage();
      const blob = await getBlob(sref(s, path));
      await blobs().putKey(keyOf(hash), blob);
      return blob;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
    }
  }
  return null;
}

const urls = new Map<string, Promise<string | null>>();

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });
}

/**
 * A data URL for the preview: the composition runs in a sandboxed iframe that can't read the
 * app's blob URLs, so the bytes go inline. Cached per ref (never caches a transient null).
 */
export function imageDataUrl(ref: string): Promise<string | null> {
  let p = urls.get(ref);
  if (!p) {
    p = getImage(ref)
      .then((b) => (b ? toDataUrl(b) : null))
      .then((url) => {
        if (!url) urls.delete(ref);
        return url;
      })
      .catch(() => {
        urls.delete(ref);
        return null;
      });
    urls.set(ref, p);
  }
  return p;
}
