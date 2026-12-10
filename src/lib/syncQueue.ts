import { supabase } from './supabaseClient';

export interface QueuedMutation {
  id: string;
  ownerUid?: string;
  table: string;
  action: 'upsert' | 'insert' | 'update';
  payload: any;
  matchKey?: string;
  matchValue?: any;
  timestamp: number;
  retries: number;
}

type SyncListener = (isOnline: boolean, pendingCount: number) => void;

class OfflineSyncManager {
  private readonly STORAGE_KEY = 'quantum_offline_mutation_queue';
  private listeners: Set<SyncListener> = new Set();
  private isProcessing = false;
  private onlineStatus = typeof navigator !== 'undefined' ? navigator.onLine : true;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.onlineStatus = true;
        this.notifyListeners();
        this.flushQueue();
      });

      window.addEventListener('offline', () => {
        this.onlineStatus = false;
        this.notifyListeners();
      });

      // Attempt to flush on startup if online
      if (this.onlineStatus) {
        setTimeout(() => this.flushQueue(), 3000);
      }
    }
  }

  public isOnline(): boolean {
    return this.onlineStatus;
  }

  public getPendingCount(): number {
    return this.getQueue().length;
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.onlineStatus, this.getPendingCount());
    return () => this.listeners.delete(listener);
  }

  private notifyListeners() {
    const count = this.getPendingCount();
    this.listeners.forEach(fn => fn(this.onlineStatus, count));
  }

  private getQueue(): QueuedMutation[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  }

  private saveQueue(queue: QueuedMutation[]) {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(queue));
    } catch {}
    this.notifyListeners();
  }

  /**
   * Enqueue a database mutation to be synchronized when online.
   */
  public enqueue(mutation: Omit<QueuedMutation, 'id' | 'timestamp' | 'retries'>): void {
    const inferredOwner =
      mutation.ownerUid ||
      mutation.payload?.user_id ||
      (mutation.table === 'profiles' ? mutation.payload?.id || mutation.matchValue : undefined);

    const item: QueuedMutation = {
      ...mutation,
      ownerUid: inferredOwner ? String(inferredOwner) : undefined,
      id: `mut-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: Date.now(),
      retries: 0,
    };

    const queue = this.getQueue();
    queue.push(item);
    this.saveQueue(queue);

    // If online, attempt immediate flush
    if (this.onlineStatus) {
      this.flushQueue();
    }
  }

  /**
   * Replay pending offline mutations belonging to the active user without overwriting
   * mutations enqueued concurrently while awaiting network responses.
   */
  public async flushQueue(): Promise<number> {
    if (this.isProcessing || !supabase || !this.onlineStatus) return 0;
    const initialQueue = this.getQueue();
    if (initialQueue.length === 0) return 0;

    this.isProcessing = true;
    let successfulCount = 0;
    const succeededIds = new Set<string>();
    const droppedIds = new Set<string>();
    const retryMap = new Map<string, number>();

    let activeUid: string | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      activeUid = session?.user?.id || null;
    } catch {}

    try {
      for (const item of initialQueue) {
        if (item.ownerUid && (!activeUid || item.ownerUid !== activeUid)) {
          // Leave queued for the owning account rather than leaking or dropping
          continue;
        }

        try {
          let error: any = null;

          if (item.action === 'upsert') {
            const res = await supabase.from(item.table).upsert(item.payload);
            error = res.error;
          } else if (item.action === 'insert') {
            const res = await supabase.from(item.table).insert(item.payload);
            error = res.error;
          } else if (item.action === 'update' && item.matchKey && item.matchValue !== undefined) {
            const res = await supabase.from(item.table).update(item.payload).eq(item.matchKey, item.matchValue);
            error = res.error;
          }

          if (error) {
            console.warn(`[OfflineSync] Mutation failed for ${item.table}:`, error.message);
            if (item.retries < 5) {
              retryMap.set(item.id, item.retries + 1);
            } else {
              droppedIds.add(item.id);
              import('./notifications').then(({ notifier }) => {
                notifier.recordEvent('Sync Dropped', `Failed syncing ${item.table} after 5 attempts: ${error.message}`, 'sync-error');
              }).catch(() => {});
            }
          } else {
            succeededIds.add(item.id);
            successfulCount++;
          }
        } catch (err) {
          console.warn(`[OfflineSync] Network error syncing ${item.table}:`, err);
          if (item.retries < 5) {
            retryMap.set(item.id, item.retries + 1);
          } else {
            droppedIds.add(item.id);
            import('./notifications').then(({ notifier }) => {
              notifier.recordEvent('Sync Network Error', `Could not reach server for ${item.table} after 5 retries.`, 'sync-error');
            }).catch(() => {});
          }
        }
      }

      // Merge against the live queue on disk so items added during in-flight awaits are never discarded
      const liveQueue = this.getQueue();
      const mergedRemaining = liveQueue
        .filter(q => !succeededIds.has(q.id) && !droppedIds.has(q.id))
        .map(q => (retryMap.has(q.id) ? { ...q, retries: retryMap.get(q.id)! } : q));
      this.saveQueue(mergedRemaining);
    } finally {
      this.isProcessing = false;
    }

    if (successfulCount > 0) {
      import('react-hot-toast').then(({ default: toast }) => {
        toast.success(`⚡ Synced ${successfulCount} offline update(s) to cloud database!`, {
          icon: '☁️',
          duration: 4000,
        });
      }).catch(() => {});
    }

    return successfulCount;
  }
}

export const syncQueue = new OfflineSyncManager();

