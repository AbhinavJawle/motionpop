import { authSettled, currentUid, subscribeAuth } from '../auth/auth-store';
import { firebaseEnabled } from '../firebase/client';
import { IdbAudioStore, MemoryAudioStore } from './audio-store';
import { firebaseRemoteAudio } from './firebase-remote-audio';
import {
  HybridAudioStore,
  IdbUploadQueue,
  MemoryUploadQueue,
  type RemoteAudio,
} from './hybrid-audio-store';

let shared: HybridAudioStore | undefined;

/**
 * The app's audio store (spec 11 task 7): IndexedDB first, mirrored to the account's Storage
 * when signed in. Local mode and signed-out use keep `idb:` refs exactly as before.
 */
export function appAudioStore(): HybridAudioStore {
  if (shared) return shared;
  const browser = typeof indexedDB !== 'undefined';
  const enabled = browser && firebaseEnabled();
  let remote: Promise<RemoteAudio> | undefined;
  shared = new HybridAudioStore({
    local: browser ? new IdbAudioStore() : new MemoryAudioStore(),
    queue: browser ? new IdbUploadQueue() : new MemoryUploadQueue(),
    remote: () => (remote ??= firebaseRemoteAudio()),
    uid: () => (enabled ? currentUid() : null),
    ...(enabled ? { ready: () => authSettled() } : {}),
  });
  // Resume queued uploads on boot, whenever the user signs in, and when connectivity returns.
  if (enabled) {
    const store = shared;
    let lastUid: string | null = null;
    const kick = () => {
      const uid = currentUid();
      if (uid && uid !== lastUid) {
        lastUid = uid;
        void store.resume().catch(() => undefined);
      } else if (!uid) {
        lastUid = null;
      }
    };
    void authSettled().then(kick);
    subscribeAuth(kick);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (currentUid()) void store.resume().catch(() => undefined);
      });
    }
  }
  return shared;
}
