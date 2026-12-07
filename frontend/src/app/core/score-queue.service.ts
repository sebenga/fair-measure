import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { FunnelService } from './funnel.service';

/** Raised when the phone could not store the score. The caller must say so. */
export class ScoreNotSaved extends Error {}

export interface QueuedScore {
  client_uuid: string;
  fixtureId: string;
  body: Record<string, unknown>;
}

const DB_NAME = 'fm.scoreQueue';
const STORE = 'events';

/**
 * Holds score events on the phone and posts each one once the network is back.
 * The server treats client_uuid as idempotent, so a retry cannot double-count.
 */
@Injectable({ providedIn: 'root' })
export class ScoreQueueService {
  private readonly api = inject(ApiService);
  private readonly funnel = inject(FunnelService);
  private readonly delayed = new Set<string>();
  readonly pending = signal<QueuedScore[]>([]);
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private flight: Promise<void> | null = null;
  private readonly failures = new Map<string, unknown>();

  constructor() {
    void this.boot();
    window.addEventListener('online', () => void this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void this.flush();
    });
  }

  /** Store the event first, then try to send it. A dead signal leaves it queued. */
  async submit(fixtureId: string, body: Record<string, unknown>): Promise<'synced' | 'queued'> {
    const client_uuid = newClientUuid();
    const row: QueuedScore = { client_uuid, fixtureId, body: { ...body, client_uuid } };
    try {
      await this.put(row);
    } catch {
      throw new ScoreNotSaved();
    }
    if (!navigator.onLine) {
      this.delayed.add(client_uuid);
      await this.refresh();
      return 'queued';
    }
    await this.flush();
    const failure = this.failures.get(client_uuid);
    if (failure) {
      this.failures.delete(client_uuid);
      throw failure;
    }
    return this.pending().some((item) => item.client_uuid === client_uuid) ? 'queued' : 'synced';
  }

  async flush(): Promise<void> {
    if (this.flight) await this.flight;
    if (!navigator.onLine) return;
    this.flight = this.runFlush().finally(() => {
      this.flight = null;
    });
    await this.flight;
  }

  private async boot(): Promise<void> {
    try {
      await this.refresh();
    } catch {
      return;
    }
    await this.flush();
  }

  private async runFlush(): Promise<void> {
    let rows: QueuedScore[] = [];
    try {
      rows = await this.all();
    } catch {
      return;
    }
    const synced: string[] = [];
    for (const row of rows) {
      const outcome = await this.send(row);
      if (outcome === 'offline') break;
      if (outcome === 'synced') synced.push(row.fixtureId);
    }
    this.funnel.offlineSync(synced);
    try {
      await this.refresh();
    } catch {
      /* the rows are still in IndexedDB; the next flush reads them */
    }
  }

  private async send(row: QueuedScore): Promise<'synced' | 'sent' | 'offline' | 'rejected'> {
    const waiting = this.delayed.has(row.client_uuid);
    try {
      await firstValueFrom(this.api.recordEvent(row.fixtureId, row.body));
    } catch (err) {
      if (keepQueued(err)) {
        this.delayed.add(row.client_uuid);
        return 'offline';
      }
      this.failures.set(row.client_uuid, err);
      try {
        await this.remove(row.client_uuid);
      } catch {
        this.failures.delete(row.client_uuid);
        return 'offline';
      }
      return 'rejected';
    }
    try {
      await this.remove(row.client_uuid);
    } catch {
      /* the next flush posts the same id; the server returns the original */
    }
    if (waiting) {
      this.delayed.delete(row.client_uuid);
      return 'synced';
    }
    return 'sent';
  }

  private open(): Promise<IDBDatabase> {
    if (this.db) return Promise.resolve(this.db);
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'client_uuid' });
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve(req.result);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not open the score queue.'));
    });
    return this.opening.finally(() => {
      this.opening = null;
    });
  }

  private async put(row: QueuedScore): Promise<void> {
    const db = await this.open();
    await transactionDone(db, 'readwrite', (store) => store.put(row));
  }

  private async remove(clientUuid: string): Promise<void> {
    const db = await this.open();
    await transactionDone(db, 'readwrite', (store) => store.delete(clientUuid));
  }

  private async all(): Promise<QueuedScore[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedScore[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  private async refresh(): Promise<void> {
    this.pending.set(await this.all());
  }
}

function keepQueued(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(err instanceof HttpErrorResponse)) return true;
  if (err.status === 0 || err.status === 408 || err.status === 429) return true;
  return err.status >= 500;
}

function newClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const n = Math.floor(Math.random() * 16);
    const v = char === 'x' ? n : (n & 0x3) | 0x8;
    return v.toString(16);
  });
}

function transactionDone(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('The score queue was interrupted.'));
  });
}
