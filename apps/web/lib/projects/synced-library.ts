import type { EditorProject, ProjectSummary } from '@motionpop/schemas';
import {
  diffCloud,
  fromCloud,
  summaryFromDoc,
  toCloud,
  type CloudSet,
  type CloudWrite,
  type SubCollection,
} from './cloud-docs';
import type { LoadResult } from './repository';
import type { ProjectLibrary, ProjectListing } from './repository';

/**
 * The cloud side, injected so the sync logic is tested without Firestore (the real one is
 * `firestore-cloud.ts`). Reads return raw documents; `fromCloud` parses them.
 */
export interface CloudStore {
  /** The project document and every sub-document, or null when the project isn't in the cloud. */
  readSet(
    id: string,
  ): Promise<{ project: unknown; subs: Record<SubCollection, Map<string, unknown>> } | null>;
  /** Just the project document (summary + updatedAt), or null. */
  readHead(id: string): Promise<unknown>;
  /** Applies writes in order; batches of at most 450 with the project document in the last. */
  commit(id: string, writes: CloudWrite[], opts?: { isNew?: boolean }): Promise<void>;
  /** The owner's project documents (id → raw doc). */
  listOwned(uid: string): Promise<Array<[string, unknown]>>;
  /** Deletes the project with every sub-collection (server route). */
  remove(id: string): Promise<void>;
  /** Sets `lastOpenedAt` only. */
  touch(id: string, atMs: number): Promise<void>;
}

export type CloudSyncState = 'idle' | 'syncing' | 'failing';

export interface SyncDeps {
  local: ProjectLibrary;
  cloud: CloudStore;
  /** The signed-in uid, or null (then this is the local library and nothing more). */
  uid: () => string | null;
  /** Resolves when sign-in state is known, so a first load doesn't miss the cloud copy. */
  ready?: () => Promise<void>;
  /** Remote failures are logged, never thrown into the editor (the local save already worked). */
  warn?: (msg: string, err: unknown) => void;
  /** Optional hook fired after a project syncs to cloud (e.g. ensure media assets uploaded). */
  onSynced?: (project: EditorProject) => void;
}

/**
 * Local first, cloud mirrored (spec 11 R1.1–R1.4): every save lands in IndexedDB at once and is
 * pushed to Firestore in the background, one push at a time per project, writing only the
 * documents that changed. Opening a project takes whichever copy is newer, so a project made on
 * another device opens here and a project made offline uploads on the next save.
 */
export class SyncedLibrary implements ProjectLibrary {
  private readonly known = new Map<string, CloudSet | null>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly pendingPushes = new Map<string, Set<string>>();
  private readonly syncedIds = new Map<string, Set<string>>();
  private readonly failedIds = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly warn: (msg: string, err: unknown) => void;

  constructor(private readonly d: SyncDeps) {
    this.warn = d.warn ?? ((m, e) => console.warn(m, e));
  }

  /** Resolves when every queued push has settled (tests and the autosave flush). */
  async idle(): Promise<void> {
    while (this.queues.size > 0) await Promise.allSettled([...this.queues.values()]);
  }

  /** Subscribe to cloud sync status changes (`'idle' | 'syncing' | 'failing'`). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Current cloud sync state for one project (or across all projects when omitted). */
  syncState(id?: string): CloudSyncState {
    if (id) {
      if (this.queues.has(id)) return 'syncing';
      if (this.failedIds.has(id)) return 'failing';
      return 'idle';
    }
    if (this.queues.size > 0) return 'syncing';
    if (this.failedIds.size > 0) return 'failing';
    return 'idle';
  }

  /** Retries any pending cloud pushes for the signed-in user (e.g. on browser `online`). */
  async retryPending(): Promise<void> {
    await this.d.ready?.();
    const uid = this.d.uid();
    if (!uid) return;
    const pending = this.readSet(this.pendingPushes, pendingStorageKey(uid), uid);
    for (const id of pending) {
      this.enqueueRetry(id, uid);
    }
  }

  async load(id: string): Promise<LoadResult> {
    await this.d.ready?.();
    const local = await this.d.local.load(id);
    const uid = this.d.uid();
    if (!uid) return local;
    // Local project explicitly owned by another account: never hit Firestore for it (avoids
    // permission-denied noise when switching accounts on the same browser).
    if (local.ok && !ownedBy(local.project, uid)) return local;
    let head: unknown;
    try {
      head = await this.d.cloud.readHead(id);
    } catch (err) {
      this.warn('Cloud project head failed; opening the local copy', err);
      return local;
    }
    const remoteUpdated = updatedAtOf(head);
    if (remoteUpdated === null) {
      // Not in the cloud yet: upload what we have (a project made before sign-in or offline).
      if (local.ok && ownedBy(local.project, uid)) {
        const stamped = local.project.ownerId ? local.project : { ...local.project, ownerId: uid };
        if (!local.project.ownerId) await this.d.local.save(stamped).catch(() => undefined);
        this.push(stamped, uid);
        return { ok: true, project: stamped };
      }
      return local;
    }
    if (local.ok && local.project.updatedAt >= remoteUpdated) {
      if (local.project.updatedAt > remoteUpdated && ownedBy(local.project, uid)) {
        const stamped = local.project.ownerId ? local.project : { ...local.project, ownerId: uid };
        if (!local.project.ownerId) await this.d.local.save(stamped).catch(() => undefined);
        this.push(stamped, uid);
        return { ok: true, project: stamped };
      }
      return local;
    }
    try {
      const set = await this.d.cloud.readSet(id);
      if (!set) return local;
      const r = fromCloud(set.project, set.subs);
      if (!r.ok) {
        this.warn('Cloud project did not parse; opening the local copy', r.issues);
        return local;
      }
      this.known.set(id, toCloud(r.project, uid));
      this.markSynced(uid, id);
      await this.d.local.save(r.project);
      return { ok: true, project: r.project };
    } catch (err) {
      this.warn('Cloud project read failed; opening the local copy', err);
      return local;
    }
  }

  async save(project: EditorProject): Promise<void> {
    const uid = this.d.uid();
    const stamped = uid && !project.ownerId ? { ...project, ownerId: uid } : project;
    await this.d.local.save(stamped);
    if (uid && ownedBy(stamped, uid)) {
      this.push(stamped, uid);
      return;
    }
    // Auth may still be hydrating when a save lands: keep the local save instant and mirror once ready.
    if (!uid && this.d.ready) {
      const id = stamped.id;
      const deferred = (this.queues.get(id) ?? Promise.resolve()).then(async () => {
        await this.d.ready?.().catch(() => undefined);
        const settledUid = this.d.uid();
        if (!settledUid) return;
        const latest = await this.d.local.load(id);
        if (!latest.ok || !ownedBy(latest.project, settledUid)) return;
        const owned = latest.project.ownerId
          ? latest.project
          : { ...latest.project, ownerId: settledUid };
        if (!latest.project.ownerId) await this.d.local.save(owned).catch(() => undefined);
        await this.pushOnce(owned, settledUid);
      });
      const tracked = deferred.finally(() => {
        if (this.queues.get(id) === tracked) this.queues.delete(id);
      });
      this.queues.set(id, tracked);
    }
  }

  restoreBackup(id: string): Promise<LoadResult> {
    return this.d.local.restoreBackup(id);
  }

  async list(): Promise<ProjectListing> {
    await this.d.ready?.();
    const local = await this.d.local.list();
    const uid = this.d.uid();
    if (!uid) return local;
    // Keep local drafts (no ownerId) and projects owned by this account; hide another account's
    // local copies so they never trigger cross-account permission errors on open.
    const ownedLocal = local.projects.filter((s) => !s.ownerId || s.ownerId === uid);
    let remote: ProjectSummary[] = [];
    try {
      remote = (await this.d.cloud.listOwned(uid))
        .map(([id, raw]) => summaryFromDoc(id, raw))
        .filter((s): s is ProjectSummary => s !== null);
    } catch (err) {
      this.warn('Cloud project list failed; showing this browser only', err);
      return { projects: ownedLocal, damaged: local.damaged };
    }
    const byId = new Map<string, ProjectSummary>();
    for (const s of [...ownedLocal, ...remote]) {
      const had = byId.get(s.id);
      if (!had || s.updatedAt > had.updatedAt) byId.set(s.id, s);
    }
    // Record every project currently in Firestore as synced, so we can tell projects that never
    // synced yet apart from projects that were later deleted on another device.
    const remoteUpdated = new Map(remote.map((s) => [s.id, s.updatedAt]));
    for (const id of remoteUpdated.keys()) this.markSynced(uid, id);

    // Retry any previously failed/interrupted cloud pushes AND auto-sync local projects explicitly
    // owned by this account that have never reached Firestore yet (never resurrecting projects
    // that were previously synced and then deleted on another device).
    const pending = this.readSet(this.pendingPushes, pendingStorageKey(uid), uid);
    const synced = this.readSet(this.syncedIds, syncedStorageKey(uid), uid);
    const toSync = new Set<string>(pending);
    for (const s of ownedLocal) {
      if (s.ownerId === uid && !remoteUpdated.has(s.id) && !synced.has(s.id)) {
        toSync.add(s.id);
      }
    }
    for (const id of toSync) {
      const localSummary = ownedLocal.find((s) => s.id === id);
      if (!localSummary) {
        this.unmarkPending(uid, id);
        continue;
      }
      const rem = remoteUpdated.get(id);
      if (rem !== undefined && rem >= localSummary.updatedAt) {
        this.unmarkPending(uid, id);
        continue;
      }
      this.enqueueRetry(id, uid);
    }
    const projects = [...byId.values()].sort(
      (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id),
    );
    return { projects, damaged: local.damaged };
  }

  async delete(id: string): Promise<void> {
    const uid = this.d.uid();
    const local = await this.d.local.load(id);
    if (uid && (!local.ok || ownedBy(local.project, uid))) {
      await this.queues.get(id)?.catch(() => undefined);
      await this.d.cloud.remove(id);
      this.known.delete(id);
      this.unmarkPending(uid, id);
      this.failedIds.delete(id);
      this.emit();
    }
    await this.d.local.delete(id);
  }

  async duplicate(id: string, newTitle: string): Promise<string> {
    const r = await this.load(id);
    if (!r.ok) throw new Error(`Can't duplicate project ${id}: ${r.error}`);
    const copyId = await this.d.local.duplicate(id, newTitle);
    const copy = await this.d.local.load(copyId);
    const uid = this.d.uid();
    if (uid && copy.ok) {
      const ownedCopy = copy.project.ownerId === uid ? copy.project : { ...copy.project, ownerId: uid };
      if (ownedCopy !== copy.project) await this.d.local.save(ownedCopy);
      this.push(ownedCopy, uid);
    }
    return copyId;
  }

  async markOpened(id: string, atMs: number): Promise<void> {
    await this.d.local.markOpened(id, atMs);
    const uid = this.d.uid();
    if (uid && this.known.get(id)) {
      await this.d.cloud
        .touch(id, atMs)
        .catch((err: unknown) => this.warn('Cloud touch failed', err));
    }
  }

  async rename(id: string, title: string): Promise<void> {
    await this.d.local.rename(id, title);
    const r = await this.d.local.load(id);
    const uid = this.d.uid();
    if (uid && r.ok && ownedBy(r.project, uid)) this.push(r.project, uid);
  }

  /** Queues a push of `project` behind any running push of the same id. */
  private push(project: EditorProject, uid: string): void {
    const id = project.id;
    // Mark pending BEFORE commit so even a tab close mid-upload retries on next visit.
    this.markPending(uid, id);
    this.failedIds.delete(id);
    const run = (this.queues.get(id) ?? Promise.resolve()).then(() => this.pushOnce(project, uid));
    const tracked = run.finally(() => {
      if (this.queues.get(id) === tracked) this.queues.delete(id);
      this.emit();
    });
    this.queues.set(id, tracked);
    this.emit();
  }

  private enqueueRetry(id: string, uid: string): void {
    this.failedIds.delete(id);
    const retry = (this.queues.get(id) ?? Promise.resolve()).then(async () => {
      const r = await this.d.local.load(id);
      if (!r.ok || !ownedBy(r.project, uid)) return;
      const stamped = r.project.ownerId ? r.project : { ...r.project, ownerId: uid };
      await this.pushOnce(stamped, uid);
    });
    const tracked = retry.finally(() => {
      if (this.queues.get(id) === tracked) this.queues.delete(id);
      this.emit();
    });
    this.queues.set(id, tracked);
    this.emit();
  }

  private async pushOnce(project: EditorProject, uid: string): Promise<void> {
    const id = project.id;
    this.markPending(uid, id);
    try {
      if (!this.known.has(id)) {
        const set = await this.d.cloud.readSet(id);
        const parsed = set ? fromCloud(set.project, set.subs) : null;
        this.known.set(id, parsed?.ok ? toCloud(parsed.project, uid) : null);
        // An unparseable cloud copy: rewrite every doc we hold, and drop the strays we know of.
        if (set && !parsed?.ok) this.known.set(id, strayOnly(set.subs));
      }
      const next = toCloud(project, uid);
      const prev = this.known.get(id) ?? null;
      const writes = diffCloud(prev, next);
      if (writes.length > 0) {
        await this.d.cloud.commit(id, writes, { isNew: prev === null });
        this.known.set(id, next);
      }
      this.unmarkPending(uid, id);
      this.markSynced(uid, id);
      this.failedIds.delete(id);
      this.d.onSynced?.(project);
    } catch (err) {
      // Forget what we thought the cloud held, so the next save diffs from a fresh read.
      this.known.delete(id);
      this.markPending(uid, id);
      this.failedIds.add(id);
      this.warn('Cloud save failed; the project is safe in this browser', err);
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private readSet(cache: Map<string, Set<string>>, storageKey: string, uid: string): Set<string> {
    const set = new Set(cache.get(uid) ?? []);
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            for (const x of parsed) if (typeof x === 'string' && x) set.add(x);
          }
        }
      } catch {
        // Ignore storage errors (private mode / quota).
      }
    }
    cache.set(uid, set);
    return set;
  }

  private writeSet(cache: Map<string, Set<string>>, storageKey: string, uid: string, set: Set<string>): void {
    cache.set(uid, set);
    if (typeof localStorage === 'undefined') return;
    try {
      if (set.size === 0) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify([...set]));
    } catch {
      // Ignore storage errors.
    }
  }

  private markPending(uid: string, id: string): void {
    const key = pendingStorageKey(uid);
    const set = this.readSet(this.pendingPushes, key, uid);
    if (set.has(id)) return;
    set.add(id);
    this.writeSet(this.pendingPushes, key, uid, set);
  }

  private unmarkPending(uid: string, id: string): void {
    const key = pendingStorageKey(uid);
    const set = this.readSet(this.pendingPushes, key, uid);
    if (!set.has(id)) return;
    set.delete(id);
    this.writeSet(this.pendingPushes, key, uid, set);
  }

  private markSynced(uid: string, id: string): void {
    const key = syncedStorageKey(uid);
    const set = this.readSet(this.syncedIds, key, uid);
    if (set.has(id)) return;
    set.add(id);
    this.writeSet(this.syncedIds, key, uid, set);
  }
}

const pendingStorageKey = (uid: string): string => `motionpop:pending-cloud-sync:${uid}`;
const syncedStorageKey = (uid: string): string => `motionpop:cloud-synced:${uid}`;

function updatedAtOf(raw: unknown): number | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const u = (raw as { updatedAt?: unknown }).updatedAt;
  return typeof u === 'number' && Number.isFinite(u) ? u : null;
}

/** A project that names another owner is never pushed under this account. */
function ownedBy(p: EditorProject, uid: string): boolean {
  return !p.ownerId || p.ownerId === uid;
}

/** A diff base that only knows which sub-documents exist, so the next push deletes strays. */
function strayOnly(subs: Record<SubCollection, Map<string, unknown>>): CloudSet {
  const empty = (m: Map<string, unknown>) => new Map([...m.keys()].map((k) => [k, { json: '' }]));
  return {
    project: null as unknown as CloudSet['project'],
    subs: {
      transcript: empty(subs.transcript),
      slots: empty(subs.slots),
      versions: empty(subs.versions),
    },
  };
}
