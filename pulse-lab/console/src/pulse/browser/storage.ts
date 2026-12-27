function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const database = () => {
  const request = indexedDB.open("cudaq-pulse-lab", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("documents");
  return result(request);
};

export class BrowserStore {
  private readonly connection = database();
  private readonly base: string;
  private readonly prefix: string;
  private readonly scope?: string;

  constructor(scope?: string) {
    this.base = new URL(import.meta.env.BASE_URL, location.href).pathname + "\0";
    this.prefix = this.base + (scope ? scope + "\0" : "");
    this.scope = scope;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const db = await this.connection;
    return result(db.transaction("documents").objectStore("documents").get(this.prefix + key));
  }

  async list<T>(directory: string): Promise<T[]> {
    const db = await this.connection;
    const prefix = this.prefix + directory;
    return result(db.transaction("documents").objectStore("documents").getAll(IDBKeyRange.bound(prefix, prefix + "\uffff")));
  }

  private async write<T>(apply: (store: IDBObjectStore) => Promise<T> | T): Promise<T> {
    const db = await this.connection;
    const transaction = db.transaction("documents", "readwrite");
    const completed = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    try {
      const value = await apply(transaction.objectStore("documents"));
      await completed;
      return value;
    } catch (error) {
      try { transaction.abort(); }
      catch { /* A failed request may already have aborted the transaction. */ }
      await completed.catch(() => undefined);
      throw error;
    }
  }

  private async requireWorkspace(store: IDBObjectStore) {
    if (this.scope?.startsWith("project-") && !await result(store.get(`${this.base}workspace/${this.scope}`))) {
      throw new Error("This browser workspace was removed.");
    }
  }

  update<T>(key: string, change: (current: T | undefined) => T): Promise<T> {
    return this.write(async store => {
      await this.requireWorkspace(store);
      const updated = change(await result(store.get(this.prefix + key)));
      store.put(updated, this.prefix + key);
      return updated;
    });
  }

  writeFiles<T extends { path: string; revision: string }>(
    expected: Array<{ path: string; revision: string | null; conflict: () => never }>, files: T[],
  ) {
    return this.write(async store => {
      await this.requireWorkspace(store);
      const saved = await Promise.all(expected.map(input => result<T | undefined>(store.get(this.prefix + "file/" + input.path))));
      expected.forEach((input, index) => {
        if ((saved[index]?.revision ?? null) !== input.revision) input.conflict();
      });
      for (const file of files) store.put(file, this.prefix + "file/" + file.path);
    });
  }

  createWorkspace(entry: { id: string }, files: Array<{ path: string }>) {
    return this.write(store => {
      store.add(entry, `${this.base}workspace/${entry.id}`);
      for (const file of files) store.add(file, `${this.base}${entry.id}\0file/${file.path}`);
    });
  }

  removeWorkspace(id: string) {
    const key = `${this.base}workspace/${id}`;
    const prefix = `${this.base}${id}\0`;
    return this.write(async store => {
      if (!await result(store.get(key))) return false;
      store.delete(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      store.delete(key);
      return true;
    });
  }
}
