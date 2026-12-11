'use strict';
const CACHE='laporan-keuangan-v11';
const SHELL=['./','./index.html','./manifest.json','./firebase-config.js','./firebase-sync.js','./telegram-ui.js','./icon.svg','./icon-192.svg','./icon-512.svg','./icon-maskable-512.svg','./icon-192.png','./icon-512.png','./icon-maskable-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('laporan-keuangan-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(req.mode==='navigate'||(url.origin===location.origin&&url.pathname.endsWith('.html'))){
    event.respondWith(fetch(req).then(res=>{const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy));return res}).catch(()=>caches.match(req).then(cached=>cached||caches.match('./index.html'))));return;
  }
  if(url.origin===location.origin&&url.pathname.endsWith('/firebase-config.js')){
    event.respondWith(fetch(req).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy))}return res}).catch(()=>caches.match(req)));
    return;
  }
  if(url.origin===location.origin||url.hostname.includes('cdn.jsdelivr.net')||url.hostname.includes('unpkg.com')||url.hostname==='www.gstatic.com'){
    event.respondWith(caches.match(req).then(cached=>{const update=fetch(req).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy))}return res}).catch(()=>cached);return cached||update}));
  }
});
