// Service worker : garde une copie de l'appli sur le téléphone pour qu'elle s'ouvre sans réseau.
// ⚠️ Change VERSION à chaque mise à jour des fichiers : le téléphone téléchargera alors la nouvelle version
// dès qu'il aura du réseau (les journées enregistrées ne sont jamais touchées).
const VERSION = "prestapointage-v1.2.2";
const FICHIERS = [
    "./", "index.html", "style.css", "logique.js", "app.js", "manifest.webmanifest",
    "icones/icone-192.png", "icones/icone-512.png", "icones/icone-maskable-512.png"
];

self.addEventListener("install", event => {
    // cache: "reload" = toujours télécharger la version en ligne, jamais une copie gardée par le navigateur
    // (GitHub Pages laisse le navigateur garder les fichiers 10 minutes, ce qui bloquait les mises à jour).
    event.waitUntil(
        caches.open(VERSION)
            .then(cache => cache.addAll(FICHIERS.map(f => new Request(f, { cache: "reload" }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(cles => Promise.all(cles.filter(cle => cle !== VERSION).map(cle => caches.delete(cle))))
            .then(() => self.clients.claim())
    );
});

// Toujours la copie locale d'abord : l'appli s'ouvre instantanément, avec ou sans réseau.
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
    event.respondWith(
        caches.match(event.request, { ignoreSearch: true }).then(copie => copie || fetch(event.request))
    );
});
