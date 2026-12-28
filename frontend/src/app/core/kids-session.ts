/** Child-mode session kept on this device, plus the offline tick queue. */

const DEVICE_KEY = 'fm.kids.device';
const SESSION_KEY = 'fm.kids.session';
const QUEUE_KEY = 'fm.kids.queue';

export interface KidsSession {
  boardId: string;
  childId: string;
  name: string;
  token: string;
  deviceLock: boolean;
  expiresAt: number;
}

export interface QueuedTick {
  boardId: string;
  childId: string;
  category_id: string;
  note: string;
  client_ref: string;
  token: string | null;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function kidsRef(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function kidsDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = kidsRef();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function childHeaders(token?: string | null): Record<string, string> {
  if (!token) return {};
  return { 'X-Child-Token': token, 'X-Child-Device': kidsDeviceId() };
}

export function saveKidsSession(session: KidsSession): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function loadKidsSession(boardId: string): KidsSession | null {
  const session = read<KidsSession | null>(SESSION_KEY, null);
  if (!session || session.boardId !== boardId) return null;
  if (session.expiresAt <= Date.now()) {
    clearKidsSession();
    return null;
  }
  return session;
}

export function clearKidsSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

export function queuedTicks(boardId: string, childId: string): QueuedTick[] {
  return read<QueuedTick[]>(QUEUE_KEY, []).filter(
    (row) => row.boardId === boardId && row.childId === childId,
  );
}

export function queueTick(tick: QueuedTick): void {
  localStorage.setItem(QUEUE_KEY, JSON.stringify([...read<QueuedTick[]>(QUEUE_KEY, []), tick]));
}

export function dropQueuedTick(ref: string): void {
  const rest = read<QueuedTick[]>(QUEUE_KEY, []).filter((row) => row.client_ref !== ref);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(rest));
}
