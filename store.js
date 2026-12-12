(function () {
  const DB_NAME = "anniversary-gift";
  const DB_VERSION = 1;
  let connection;

  function openDatabase() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id", autoIncrement: true });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return connection;
  }

  async function request(storeName, mode, action) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const result = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(result?.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  window.MemoryStore = {
    async getSettings() { return (await request("settings", "readonly", (store) => store.get("main"))) || {}; },
    async saveSettings(values) {
      const settings = { ...(await this.getSettings()), ...values, key: "main" };
      await request("settings", "readwrite", (store) => store.put(settings));
      return settings;
    },
    getPhotos() { return request("photos", "readonly", (store) => store.getAll()); },
    addPhoto(photo) { return request("photos", "readwrite", (store) => store.add(photo)); },
    deletePhoto(id) { return request("photos", "readwrite", (store) => store.delete(id)); }
  };
})();
