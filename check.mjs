import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(process.env.APP_URL || "http://localhost:5173");
  await p.waitForSelector("input[name=username]");
  assert.equal(await p.locator("input[name=username]").inputValue(), "");
  assert.equal(await p.locator("input[name=password]").inputValue(), "");
  assert.doesNotMatch(
    await p.locator("body").innerText(),
    /demo|switch role|signup|sign up|register|dashboard/i,
  );
  await p.locator('button[aria-label="Show password"]').click();
  assert.equal(await p.locator("[name=password]").getAttribute("type"), "text");
  await p.screenshot({ path: "/tmp/signin.png" });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.waitForSelector("button.primary");
  assert.deepEqual(errors, []);
  console.log("Login checks passed");
} finally {
  await browser.close();
}
