// Autosave to IndexedDB so a closed tab never loses work. Assets are stored inline
// (data URLs) inside the project, which keeps a project a single portable record.

const DB = 'cielonline-builder';
const STORE = 'projects';
const META = 'meta';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.result.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const result = fn(t.objectStore(store));
    t.oncomplete = () => {
      db.close();
      resolve(result?.result);
    };
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const saveProject = (project) => tx(STORE, 'readwrite', (s) => s.put({ id: project.id, name: project.name, updated: Date.now(), data: project })).then(() => tx(META, 'readwrite', (s) => s.put(project.id, 'last')));
export const loadProject = (id) => tx(STORE, 'readonly', (s) => s.get(id)).then((row) => row?.data ?? null);
export const lastProjectId = () => tx(META, 'readonly', (s) => s.get('last'));
export const listProjects = () => tx(STORE, 'readonly', (s) => s.getAll()).then((rows) => (rows || []).map(({ id, name, updated }) => ({ id, name, updated })).sort((a, b) => b.updated - a.updated));
export const deleteProject = (id) => tx(STORE, 'readwrite', (s) => s.delete(id));

export async function loadLast() {
  try {
    const id = await lastProjectId();
    return id ? await loadProject(id) : null;
  } catch {
    return null;
  }
}
