import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
let legacy = true;
const server = createServer((req, res) => {
  const path = req.url === "/" ? "/index.html" : req.url;
  res.setHeader(
    "Content-Type",
    {
      html: "text/html",
      js: "application/javascript",
      css: "text/css",
      svg: "image/svg+xml",
    }[path.split(".").pop()] || "application/octet-stream",
  );
  if (legacy && path === "/sw.js")
    return res.end(
      "self.oninstall=e=>e.waitUntil(caches.open('dojotrack-old').then(c=>c.add('/')));self.onfetch=e=>{if(new URL(e.request.url).pathname==='/')e.respondWith(caches.match('/'))}",
    );
  if (legacy && path === "/index.html")
    return res.end(
      '<h1>Old</h1><script>navigator.serviceWorker.register("/sw.js")</script>',
    );
  if (!/^\/[a-zA-Z0-9_\-/.]+$/.test(path) || path.includes(".."))
    return res.writeHead(400).end();
  try {
    res.end(readFileSync("dist" + path));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(6000);
  await p.goto(base);
  await p.evaluate(async () => {
    localStorage.sentinel = "kept";
    await navigator.serviceWorker.ready;
  });
  await p.reload();
  assert.equal(await p.locator("h1").innerText(), "Old");
  legacy = false;
  await p.goto(base + "/dojo.html");
  await p.waitForSelector('.login .logo img[src="/emblem.svg"]');
  await p.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.update();
  });
  await p.waitForFunction(
    async () => !(await caches.keys()).includes("dojotrack-old"),
  );
  await p.goto(base);
  await p.waitForSelector("input[name=username]");
  await p.context().setOffline(true);
  await p.reload();
  await p.waitForSelector("input[name=username]");
  assert.equal(await p.evaluate(() => localStorage.sentinel), "kept");
  console.log("Upgrade, root, offline reload and storage checks passed");
} finally {
  await browser.close();
  server.close();
}
