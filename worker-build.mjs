import { copyFileSync, readdirSync, writeFileSync } from "node:fs";
// A separate entry path lets installed clients bypass the legacy root cache.
copyFileSync("dist/index.html", "dist/dojo.html");
copyFileSync("dist/index.html", "dist/signin.html");
const pages = ["/", "/dojo.html", "/signin.html", "/index.html"];
const files = [
  ...pages,
  "/emblem.svg",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  ...readdirSync("dist/assets").map((file) => "/assets/" + file),
];
writeFileSync(
  "dist/sw.js",
  `
const cacheName='dojotrack-${Date.now()}'
const files=${JSON.stringify(files)}
const pages=${JSON.stringify(pages)}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(files.map(path=>new Request(path,{cache:path.startsWith('/assets/')?'force-cache':'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys()
 await Promise.all(keys.filter(k=>k.startsWith('dojotrack-')&&k!==cacheName).map(k=>caches.delete(k)))
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url)
 if(req.method!=='GET'||url.origin!==self.location.origin||!files.includes(url.pathname))return
 event.respondWith((async()=>{
   const cache=await caches.open(cacheName)
   if(pages.includes(url.pathname)){
     try{
       const live=await fetch(req,{cache:'no-store'})
       if(live.ok||live.status<500)return live
     }catch{}
   }
   return (await cache.match(url.pathname))||fetch(req)
 })())
})
`,
);
