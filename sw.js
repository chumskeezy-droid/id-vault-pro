// ID Vault Pro - Service Worker v2.0
// Offline-first architecture for African schools
const CACHE_NAME = 'id-vault-pro-v2';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/issuer_pro.html',
    '/verifier_pro.html',
    '/dashboard.html',
    '/manifest.json',
    '/css/id-vault.css',
    '/js/id-vault-core.js',
    '/js/id-vault-db.js',
    '/js/id-vault-sync.js',
    '/icons/icon-72x72.png',
    '/icons/icon-192x192.png',
    '/icons/icon-512x512.png'
];

// Install: Cache all static assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            console.log('[ID Vault SW] Caching static assets...');
            return cache.addAll(STATIC_ASSETS);
        }).then(() => self.skipWaiting())
    );
});

// Activate: Clean old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames
                    .filter((name) => name !== CACHE_NAME)
                    .map((name) => caches.delete(name))
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch: Network-first with cache fallback (for API), Cache-first (for static)
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // API requests: Network first, fallback to queue for offline
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    // Clone and cache successful responses
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
                    return response;
                })
                .catch(() => {
                    // Return cached or trigger background sync
                    return caches.match(request).then((cached) => {
                        if (cached) return cached;
                        // Queue for background sync
                        return queueForSync(request);
                    });
                })
        );
        return;
    }

    // Static assets: Cache first, network fallback
    event.respondWith(
        caches.match(request).then((cached) => {
            if (cached) return cached;
            return fetch(request).then((response) => {
                const clone = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
                return response;
            }).catch(() => {
                // Offline fallback page
                if (request.mode === 'navigate') {
                    return caches.match('/index.html');
                }
            });
        })
    );
});

// Background Sync: Queue offline operations
self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-id-vault') {
        event.waitUntil(syncPendingOperations());
    }
});

// Push notifications (for payment confirmations)
self.addEventListener('push', (event) => {
    const data = event.data.json();
    event.waitUntil(
        self.registration.showNotification('ID Vault Pro', {
            body: data.message || 'Payment confirmed! ID activated.',
            icon: '/icons/icon-192x192.png',
            badge: '/icons/icon-72x72.png',
            tag: data.tag || 'id-vault',
            data: data
        })
    );
});

// Helper: Queue request for background sync
async function queueForSync(request) {
    const db = await openSyncDB();
    const tx = db.transaction('syncQueue', 'readwrite');
    const store = tx.objectStore('syncQueue');
    await store.add({
        url: request.url,
        method: request.method,
        headers: Array.from(request.headers.entries()),
        body: await request.text(),
        timestamp: Date.now(),
        retries: 0
    });
    return new Response(JSON.stringify({ queued: true, offline: true }), {
        headers: { 'Content-Type': 'application/json' }
    });
}

// Helper: Process pending sync operations
async function syncPendingOperations() {
    const db = await openSyncDB();
    const tx = db.transaction('syncQueue', 'readonly');
    const store = tx.objectStore('syncQueue');
    const requests = await store.getAll();

    for (const req of requests) {
        try {
            const response = await fetch(req.url, {
                method: req.method,
                headers: new Headers(req.headers),
                body: req.body
            });
            if (response.ok) {
                const deleteTx = db.transaction('syncQueue', 'readwrite');
                await deleteTx.objectStore('syncQueue').delete(req.id);
            }
        } catch (e) {
            console.log('[ID Vault SW] Sync failed, will retry:', req.url);
        }
    }
}

function openSyncDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('IDVaultSyncDB', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('syncQueue')) {
                db.createObjectStore('syncQueue', { keyPath: 'id', autoIncrement: true });
            }
        };
    });
}
