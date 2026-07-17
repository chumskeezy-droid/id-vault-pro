// ID Vault Pro - Offline Database Engine
// Uses IndexedDB for local storage, syncs when online
// Designed for African schools with intermittent connectivity

const DB_NAME = 'IDVaultProDB';
const DB_VERSION = 3;

const STORES = {
    IDs: 'id_records',
    Payments: 'payments',
    Verifications: 'verifications',
    Attendance: 'attendance',
    Users: 'users',
    Settings: 'settings',
    SyncQueue: 'sync_queue',
    Biometrics: 'biometrics',
    NFCData: 'nfc_data'
};

class IDVaultDB {
    constructor() {
        this.db = null;
        this.isOnline = navigator.onLine;
        this.syncInProgress = false;
    }

    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                console.log('[ID Vault DB] Database initialized v' + DB_VERSION);
                this.setupOnlineListeners();
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // ID Records store
                if (!db.objectStoreNames.contains(STORES.IDs)) {
                    const idStore = db.createObjectStore(STORES.IDs, { keyPath: 'id' });
                    idStore.createIndex('name', 'name', { unique: false });
                    idStore.createIndex('role', 'role', { unique: false });
                    idStore.createIndex('status', 'status', { unique: false });
                    idStore.createIndex('phone', 'phone', { unique: false });
                    idStore.createIndex('synced', 'synced', { unique: false });
                }

                // Payments store
                if (!db.objectStoreNames.contains(STORES.Payments)) {
                    const payStore = db.createObjectStore(STORES.Payments, { keyPath: 'txId' });
                    payStore.createIndex('phone', 'phone', { unique: false });
                    payStore.createIndex('status', 'status', { unique: false });
                    payStore.createIndex('synced', 'synced', { unique: false });
                }

                // Verifications log
                if (!db.objectStoreNames.contains(STORES.Verifications)) {
                    const verStore = db.createObjectStore(STORES.Verifications, { keyPath: 'logId', autoIncrement: true });
                    verStore.createIndex('idNumber', 'idNumber', { unique: false });
                    verStore.createIndex('timestamp', 'timestamp', { unique: false });
                    verStore.createIndex('mode', 'mode', { unique: false });
                }

                // Attendance records
                if (!db.objectStoreNames.contains(STORES.Attendance)) {
                    const attStore = db.createObjectStore(STORES.Attendance, { keyPath: 'attId', autoIncrement: true });
                    attStore.createIndex('idNumber', 'idNumber', { unique: false });
                    attStore.createIndex('date', 'date', { unique: false });
                    attStore.createIndex('status', 'status', { unique: false });
                }

                // Biometric templates (hashed, never raw images)
                if (!db.objectStoreNames.contains(STORES.Biometrics)) {
                    const bioStore = db.createObjectStore(STORES.Biometrics, { keyPath: 'idNumber' });
                    bioStore.createIndex('hash', 'hash', { unique: true });
                }

                // NFC data
                if (!db.objectStoreNames.contains(STORES.NFCData)) {
                    db.createObjectStore(STORES.NFCData, { keyPath: 'idNumber' });
                }

                // Sync queue for offline operations
                if (!db.objectStoreNames.contains(STORES.SyncQueue)) {
                    db.createObjectStore(STORES.SyncQueue, { keyPath: 'queueId', autoIncrement: true });
                }

                // Settings
                if (!db.objectStoreNames.contains(STORES.Settings)) {
                    db.createObjectStore(STORES.Settings, { keyPath: 'key' });
                }
            };
        });
    }

    setupOnlineListeners() {
        window.addEventListener('online', () => {
            this.isOnline = true;
            console.log('[ID Vault DB] Back online. Starting sync...');
            this.showToast('Back online. Syncing data...', 'success');
            this.syncAll();
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            console.log('[ID Vault DB] Gone offline. Operating in local mode.');
            this.showToast('Offline mode active. Data saved locally.', 'warning');
        });
    }

    // ==================== CRUD OPERATIONS ====================

    async addID(record) {
        record.createdAt = new Date().toISOString();
        record.synced = this.isOnline;
        record.localOnly = !this.isOnline;

        const tx = this.db.transaction(STORES.IDs, 'readwrite');
        const store = tx.objectStore(STORES.IDs);
        await store.put(record);

        if (!this.isOnline) {
            await this.queueForSync('CREATE_ID', record);
        }

        return record;
    }

    async getID(idNumber) {
        const tx = this.db.transaction(STORES.IDs, 'readonly');
        const store = tx.objectStore(STORES.IDs);
        return store.get(idNumber);
    }

    async getAllIDs(filters = {}) {
        const tx = this.db.transaction(STORES.IDs, 'readonly');
        const store = tx.objectStore(STORES.IDs);
        const request = store.getAll();

        return new Promise((resolve) => {
            request.onsuccess = () => {
                let results = request.result;
                if (filters.role) results = results.filter(r => r.role === filters.role);
                if (filters.status) results = results.filter(r => r.status === filters.status);
                if (filters.search) {
                    const q = filters.search.toLowerCase();
                    results = results.filter(r => 
                        r.name?.toLowerCase().includes(q) ||
                        r.id?.toLowerCase().includes(q) ||
                        r.phone?.includes(q)
                    );
                }
                resolve(results);
            };
        });
    }

    async updateID(idNumber, updates) {
        const existing = await this.getID(idNumber);
        if (!existing) throw new Error('ID not found');

        const updated = { ...existing, ...updates, updatedAt: new Date().toISOString(), synced: this.isOnline };
        const tx = this.db.transaction(STORES.IDs, 'readwrite');
        await tx.objectStore(STORES.IDs).put(updated);

        if (!this.isOnline) {
            await this.queueForSync('UPDATE_ID', { idNumber, updates });
        }

        return updated;
    }

    async deleteID(idNumber) {
        const tx = this.db.transaction(STORES.IDs, 'readwrite');
        await tx.objectStore(STORES.IDs).delete(idNumber);

        // Also delete biometric and NFC data
        const bioTx = this.db.transaction(STORES.Biometrics, 'readwrite');
        await bioTx.objectStore(STORES.Biometrics).delete(idNumber);

        const nfcTx = this.db.transaction(STORES.NFCData, 'readwrite');
        await nfcTx.objectStore(STORES.NFCData).delete(idNumber);

        if (!this.isOnline) {
            await this.queueForSync('DELETE_ID', { idNumber });
        }
    }

    // ==================== VERIFICATION ====================

    async logVerification(idNumber, mode, success, metadata = {}) {
        const log = {
            idNumber,
            mode,
            success,
            timestamp: new Date().toISOString(),
            device: navigator.userAgent,
            offline: !this.isOnline,
            ...metadata
        };

        const tx = this.db.transaction(STORES.Verifications, 'readwrite');
        await tx.objectStore(STORES.Verifications).add(log);

        // Update attendance if successful
        if (success) {
            await this.markAttendance(idNumber, 'present');
        }

        return log;
    }

    async getVerifications(filters = {}) {
        const tx = this.db.transaction(STORES.Verifications, 'readonly');
        const store = tx.objectStore(STORES.Verifications);
        let results = await store.getAll();

        if (filters.limit) results = results.slice(-filters.limit);
        if (filters.mode) results = results.filter(r => r.mode === filters.mode);

        return results.reverse();
    }

    // ==================== ATTENDANCE ====================

    async markAttendance(idNumber, status = 'present') {
        const today = new Date().toISOString().split('T')[0];
        const attId = `${idNumber}_${today}`;

        const record = {
            attId,
            idNumber,
            date: today,
            status,
            timestamp: new Date().toISOString(),
            synced: this.isOnline
        };

        const tx = this.db.transaction(STORES.Attendance, 'readwrite');
        await tx.objectStore(STORES.Attendance).put(record);
        return record;
    }

    async getAttendance(date = null) {
        const targetDate = date || new Date().toISOString().split('T')[0];
        const tx = this.db.transaction(STORES.Attendance, 'readonly');
        const store = tx.objectStore(STORES.Attendance);
        const index = store.index('date');

        return new Promise((resolve) => {
            const request = index.getAll(targetDate);
            request.onsuccess = () => resolve(request.result);
        });
    }

    async getAttendanceStats(startDate, endDate) {
        const tx = this.db.transaction(STORES.Attendance, 'readonly');
        const store = tx.objectStore(STORES.Attendance);
        const all = await store.getAll();

        const filtered = all.filter(a => a.date >= startDate && a.date <= endDate);
        const present = filtered.filter(a => a.status === 'present').length;
        const absent = filtered.filter(a => a.status === 'absent').length;
        const late = filtered.filter(a => a.status === 'late').length;

        return { present, absent, late, total: filtered.length };
    }

    // ==================== BIOMETRICS ====================

    async storeBiometric(idNumber, templateHash) {
        // NEVER store raw fingerprint images
        // Only store cryptographic hash of template
        const record = {
            idNumber,
            hash: templateHash,
            createdAt: new Date().toISOString(),
            algorithm: 'SHA-256'
        };

        const tx = this.db.transaction(STORES.Biometrics, 'readwrite');
        await tx.objectStore(STORES.Biometrics).put(record);
    }

    async verifyBiometric(idNumber, templateHash) {
        const stored = await this.getBiometric(idNumber);
        if (!stored) return { match: false, reason: 'No biometric enrolled' };

        // In production, use fuzzy matching with tolerance
        // For demo, exact hash comparison
        const match = stored.hash === templateHash;
        return { match, confidence: match ? 0.98 : 0.0, timestamp: new Date().toISOString() };
    }

    async getBiometric(idNumber) {
        const tx = this.db.transaction(STORES.Biometrics, 'readonly');
        return tx.objectStore(STORES.Biometrics).get(idNumber);
    }

    // ==================== NFC ====================

    async storeNFCData(idNumber, nfcPayload) {
        const record = {
            idNumber,
            payload: nfcPayload,
            encrypted: true,
            createdAt: new Date().toISOString()
        };

        const tx = this.db.transaction(STORES.NFCData, 'readwrite');
        await tx.objectStore(STORES.NFCData).put(record);
    }

    async getNFCData(idNumber) {
        const tx = this.db.transaction(STORES.NFCData, 'readonly');
        return tx.objectStore(STORES.NFCData).get(idNumber);
    }

    // ==================== SYNC ENGINE ====================

    async queueForSync(operation, data) {
        const queueItem = {
            operation,
            data,
            timestamp: Date.now(),
            retries: 0,
            priority: operation === 'VERIFY' ? 1 : 2
        };

        const tx = this.db.transaction(STORES.SyncQueue, 'readwrite');
        await tx.objectStore(STORES.SyncQueue).add(queueItem);

        // Register for background sync if available
        if ('serviceWorker' in navigator && 'SyncManager' in window) {
            const registration = await navigator.serviceWorker.ready;
            await registration.sync.register('sync-id-vault');
        }
    }

    async syncAll() {
        if (this.syncInProgress || !this.isOnline) return;
        this.syncInProgress = true;

        try {
            const tx = this.db.transaction(STORES.SyncQueue, 'readonly');
            const queue = await tx.objectStore(STORES.SyncQueue).getAll();

            let synced = 0;
            let failed = 0;

            for (const item of queue) {
                try {
                    const success = await this.processSyncItem(item);
                    if (success) {
                        const deleteTx = this.db.transaction(STORES.SyncQueue, 'readwrite');
                        await deleteTx.objectStore(STORES.SyncQueue).delete(item.queueId);
                        synced++;
                    } else {
                        failed++;
                    }
                } catch (e) {
                    failed++;
                    console.error('[ID Vault DB] Sync failed:', e);
                }
            }

            // Mark local records as synced
            await this.markAllAsSynced();

            if (synced > 0) {
                this.showToast(`Synced ${synced} items successfully`, 'success');
            }
            if (failed > 0) {
                this.showToast(`${failed} items failed to sync. Will retry.`, 'warning');
            }

        } finally {
            this.syncInProgress = false;
        }
    }

    async processSyncItem(item) {
        // In production, this would send to your Node.js backend
        // For now, simulate successful sync
        console.log('[ID Vault DB] Processing sync:', item.operation);
        return true;
    }

    async markAllAsSynced() {
        const tx = this.db.transaction(STORES.IDs, 'readwrite');
        const store = tx.objectStore(STORES.IDs);
        const all = await store.getAll();

        for (const record of all) {
            if (record.localOnly) {
                record.localOnly = false;
                record.synced = true;
                await store.put(record);
            }
        }
    }

    // ==================== EXPORT ====================

    async exportToCSV(storeName) {
        const tx = this.db.transaction(storeName, 'readonly');
        const data = await tx.objectStore(storeName).getAll();

        if (data.length === 0) return null;

        const headers = Object.keys(data[0]).join(',');
        const rows = data.map(row => Object.values(row).map(v => 
            typeof v === 'string' && v.includes(',') ? `"${v}"` : v
        ).join(','));

        return [headers, ...rows].join('\n');
    }

    async exportToJSON(storeName) {
        const tx = this.db.transaction(storeName, 'readonly');
        const data = await tx.objectStore(storeName).getAll();
        return JSON.stringify(data, null, 2);
    }

    // ==================== UTILITIES ====================

    async getStats() {
        const stats = {};
        for (const storeName of Object.values(STORES)) {
            if (this.db.objectStoreNames.contains(storeName)) {
                const tx = this.db.transaction(storeName, 'readonly');
                const count = await tx.objectStore(storeName).count();
                stats[storeName] = count;
            }
        }
        return stats;
    }

    async clearStore(storeName) {
        const tx = this.db.transaction(storeName, 'readwrite');
        await tx.objectStore(storeName).clear();
    }

    showToast(message, type = 'info') {
        // Will be overridden by UI layer
        console.log(`[ID Vault] ${type.toUpperCase()}: ${message}`);
    }
}

// Global instance
const idVaultDB = new IDVaultDB();

// Initialize on load
if (typeof window !== 'undefined') {
    window.idVaultDB = idVaultDB;
    window.IDVaultDB = IDVaultDB;
    window.IDVaultStores = STORES;
}
