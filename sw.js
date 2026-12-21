// =============================================================================
// sw.js : « service worker », petit programme que le navigateur garde en mémoire.
// Il rend la page installable comme une appli (icône sur l'écran d'accueil).
// Choix volontaire : AUCUNE mise en cache, chaque ouverture va chercher la
// dernière version en ligne (pas de vieille page bloquée sur le téléphone).
// =============================================================================
self.addEventListener('install', () => self.skipWaiting());              // active tout de suite la nouvelle version
self.addEventListener('activate', e => e.waitUntil(self.clients.claim())); // prend le contrôle des pages ouvertes
self.addEventListener('fetch', e => e.respondWith(fetch(e.request)));     // chaque demande part directement sur Internet
