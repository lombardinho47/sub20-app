// Sub20 version 24075b82f29a
const CACHE='sub20-shell-24075b82f29a';
const ASSETS=["./index.html","./app.js?v=24075b82f29a","./engine.js?v=24075b82f29a","./style.css?v=24075b82f29a","./update.js?v=24075b82f29a","./manifest.json","./icon-v3.png","./icon-maskable-v3.png","./apple-touch-icon-v3.png","./sync.js?v=24075b82f29a","./garmin.js?v=24075b82f29a"];
const scope=self.registration.scope;
const within=url=>url.origin===self.location.origin&&url.href.startsWith(scope);
self.addEventListener('install',event=>{
  // Only activate a complete release, never a partial download.
  event.waitUntil(caches.open(CACHE).then(async cache=>{
    await cache.addAll(ASSETS.map(a=>new Request(new URL(a,scope),{cache:'reload'})));
    await self.skipWaiting();
  }));
});
self.addEventListener('activate',event=>{
  // Keep data and other applications' caches untouched. Remove only obsolete app shells.
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith('sub20-shell-')&&key!==CACHE)await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request, url=new URL(req.url);
  if(req.method!=='GET'||!within(url))return;
  // Keep each release consistent: the HTML is installed with the corresponding scripts and CSS.
  if(req.mode==='navigate'){
    event.respondWith(caches.open(CACHE).then(async c=>(await c.match(new URL('./index.html',scope)))||fetch(req)));
    return;
  }
  event.respondWith((async()=>{
    const c=await caches.open(CACHE), hit=await c.match(req);
    return hit||fetch(req);
  })());
});
