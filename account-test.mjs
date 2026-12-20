import { preview } from "vite";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const server = await preview({
  build: { outDir: "/tmp/dojo-test" },
  preview: { host: "127.0.0.1", port: 4199, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (const role of ["main_admin", "branch_admin", "master", "student"]) {
    const p = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    p.on("pageerror", (e) => console.log(e.message));
    p.setDefaultTimeout(5000);
    const id = role === "master" ? "m" : role === "student" ? "s" : "a";
    const user = { id, email: "test@example.invalid", role: "authenticated" };
    const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
    const token =
      encode({ alg: "HS256" }) +
      "." +
      encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }) +
      ".YWJj";
    const tables = {
      branches: [{ id: "b", name: "North", status: "active" }],
      users: [
        {
          id: "a",
          role: role === "main_admin" ? role : "branch_admin",
          name: "Admin",
          branch_id: "b",
        },
        { id: "m", role: "master", name: "Teacher", branch_id: "b" },
        { id: "s", role: "student", name: "Student", branch_id: "b" },
      ].map((x) => ({
        ...x,
        login_id: x.id,
        is_active: true,
        created_at: new Date().toISOString(),
      })),
      student_profiles: [
        { user_id: "s", batch_id: "c", current_belt: "White" },
      ],
      batches: [
        {
          id: "c",
          name: "Class",
          master_id: "m",
          branch_id: "b",
          time_slot: "10:00:00",
          days: ["Sun", "Mon"],
        },
      ],
      messages: [],
      announcements: [],
      attendance: [],
    };
    let saved = false,
      changed = false;
    await p.route("https://dojo-test.supabase.co/**", async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname.split("/").pop();
      let json =
        path === "accounts"
          ? { access_token: token, refresh_token: "fake" }
          : path === "user"
            ? user
            : tables[path] || {};
      if (path === "verify")
        json = {
          access_token: token,
          refresh_token: "fake",
          expires_in: 3600,
          token_type: "bearer",
          user,
        };
      if (path === "user" && req.method() === "PUT") changed = true;
      if (path === "attendance" && req.method() === "POST") {
        saved = true;
        json = [{ id: "1" }];
      }
      await route.fulfill({
        json,
        headers: {
          "access-control-allow-origin": "*",
          "content-range": "0-0/" + (json.length || 0),
        },
      });
    });
    await p.goto("http://127.0.0.1:4199");
    if (role === "main_admin") {
      await p.getByText("Forgot password?").click();
      await p.fill("[type=email]", user.email);
      await p.click("button.primary");
      await p.fill("[name=token]", "123456");
      await p.click("button.primary");
      await p.fill("[name=password]", "fixture-only");
      await p.fill("[name=repeat]", "fixture-only");
      await p.click("button.primary");
      await p.getByText("Password changed").waitFor();
      assert(changed);
      await p.getByText("Back to sign in").click();
    }
    await p.fill("[name=username]", "username");
    await p.fill("[name=password]", "password");
    await p.click("button.primary");
    await p.waitForSelector("article h1");
    assert.equal(await p.locator("article h1").innerText(), "Dashboard");
    if (role === "master") {
      await p.getByText("Take Attendance").click();
      assert.equal(await p.locator("[placeholder=Remark]").count(), 0);
      await p.getByText("Mark All Present").click();
      await p.getByText("Save Attendance").click();
      await p.locator(".toast").waitFor();
      assert(saved);
    }
    console.log(role, "passed");
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}
