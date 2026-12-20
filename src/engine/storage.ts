import type { WorldProjectSummary, WorldState } from './types';

const DB_NAME = 'atlas_studio_v2_db';
const DB_VERSION = 1;
const STORE_WORLDS = 'worlds';
const ACTIVE_PROJECT_KEY = 'atlas_studio_active_world_id';
const LEGACY_V6_KEY = 'thrace124_studio_v6';
const LEGACY_V5_KEY = 'thrace124_studio_v5';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORLDS)) {
          db.createObjectStore(STORE_WORLDS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function getActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function setActiveProjectId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } catch {
    // ignore
  }
}

export function readLegacyLocalStorageWorld(): Record<string, unknown> | null {
  try {
    const raw6 = localStorage.getItem(LEGACY_V6_KEY);
    if (raw6) return JSON.parse(raw6) as Record<string, unknown>;
    const raw5 = localStorage.getItem(LEGACY_V5_KEY);
    if (raw5) return JSON.parse(raw5) as Record<string, unknown>;
  } catch {
    // ignore
  }
  return null;
}

export async function saveWorldToDb(world: WorldState): Promise<boolean> {
  const stamped: WorldState = {
    ...world,
    updatedAt: new Date().toISOString(),
  };
  const db = await openDb();
  if (!db) {
    try {
      localStorage.setItem(`atlas_world_${stamped.id}`, JSON.stringify(stamped));
      return true;
    } catch {
      return false;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORLDS, 'readwrite');
      tx.objectStore(STORE_WORLDS).put(stamped);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadWorldFromDb(id: string): Promise<WorldState | null> {
  const db = await openDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(`atlas_world_${id}`);
      return raw ? (JSON.parse(raw) as WorldState) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORLDS, 'readonly');
      const req = tx.objectStore(STORE_WORLDS).get(id);
      req.onsuccess = () => resolve((req.result as WorldState) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteWorldFromDb(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    try {
      localStorage.removeItem(`atlas_world_${id}`);
    } catch {
      // ignore
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORLDS, 'readwrite');
      tx.objectStore(STORE_WORLDS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listWorldProjects(): Promise<WorldProjectSummary[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_WORLDS, 'readonly');
      const req = tx.objectStore(STORE_WORLDS).getAll();
      req.onsuccess = () => {
        const list = ((req.result as WorldState[]) || []).map((w) => ({
          id: w.id,
          title: w.title,
          description: w.description || '',
          preset: w.baseMap?.preset || 'thrace_med',
          ageCount: Array.isArray(w.ages) ? w.ages.length : 1,
          updatedAt: w.updatedAt || new Date().toISOString(),
        }));
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}
