/* オフラインでも起動できるように、アプリのファイルを端末に保存しておく。
   起動時は端末に保存した版をすぐ使い、裏で新しい版を取りに行く（更新は次回の起動から反映）。
   ファイルを更新したら、下の CACHE の番号を1つ増やすと、確実に入れ替わる。
   同じアドレス（github.io）の別のアプリ（Hongaki・Kousei・Bunpitu・Tebikae）の保存分は消さないよう、消すのはこのアプリの古い保存分だけにする。 */
const CACHE='writer-v36';
const FILES=['./','index.html','firebase-config.js','firebase.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','favicon-16.png','favicon-32.png','favicon-48.png'];
self.addEventListener('install',e=>{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&/^writer-v\d+$/.test(k)).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch',e=>{
  const req=e.request; if(req.method!=='GET') return;
  const url=new URL(req.url); if(url.origin!==self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c=>{
    const key=req.mode==='navigate'?'index.html':req;
    const hit=await c.match(key,{ignoreSearch:true});
    const net=fetch(req).then(res=>{ if(res&&res.ok&&res.type==='basic') c.put(key,res.clone()); return res; }).catch(()=>null);
    if(hit){ e.waitUntil(net); return hit; }
    const res=await net; return res||new Response('オフラインのため開けません',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }));
});
