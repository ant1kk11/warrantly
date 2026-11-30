// Офлайн-кэш: приложение открывается без интернета
const CACHE='warrantly-v2';
const FILES=['./','./index.html','./manifest.json','./fonts/fonts.css','./icons/icon-192.png','./icons/icon-512.png','./icons/mark.svg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(r=>{
    if(r.ok&&(new URL(e.request.url).origin===location.origin||e.request.url.includes('fonts.'))){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}
    return r}).catch(()=>caches.match('./index.html'))));
});
