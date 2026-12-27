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
  private readonly prefix: string;

  constructor(scope?: string) {
    this.prefix = new URL(import.meta.env.BASE_URL, location.href).pathname + "\0" + (scope ? scope + "\0" : "");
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

  async update<T>(key: string, change: (current: T | undefined) => T): Promise<T> {
    const db = await this.connection;
    const transaction = db.transaction("documents", "readwrite");
    const completed = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const store = transaction.objectStore("documents");
    let updated: T;
    try {
      updated = change(await result(store.get(this.prefix + key)));
      store.put(updated, this.prefix + key);
    } catch (error) {
      transaction.abort();
      await completed.catch(() => undefined);
      throw error;
    }
    await completed;
    return updated;
  }
}
