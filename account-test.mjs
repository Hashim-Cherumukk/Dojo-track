import { readFileSync } from "node:fs";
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
  const large = process.argv.includes("--directory");
  for (const role of large
    ? ["branch_admin"]
    : ["main_admin", "branch_admin", "master", "student"]) {
    const p = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    p.on("pageerror", (e) => console.log(e.message));
    p.setDefaultTimeout(30000);
    const id = role === "master" ? "m" : role === "student" ? "s" : "a";
    const user = { id, email: "test@example.invalid", role: "authenticated" };
    const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
    const token =
      encode({ alg: "HS256" }) +
      "." +
      encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }) +
      ".YWJj";
    const tables = {
      class_sessions: [],
      roll_changes: [],
      available_students: [],
      branches: [{ id: "b", name: "North", status: "active" }],
      users: [
        {
          id: "a",
          role: role === "main_admin" ? role : "branch_admin",
          name: "Admin",
          branch_id: "b",
        },
        { id: "m2", role: "master", name: "Other", branch_id: "b" },
        { id: "m", role: "master", name: "Teacher", branch_id: "b" },
        { id: "s", role: "student", name: "Student", branch_id: "b" },
      ].map((x) => ({
        ...x,
        login_id: x.id,
        is_active: true,
        created_at: new Date().toISOString(),
      })),
      master_enrollments: [],
      student_profiles: [
        {
          user_id: "s",
          batch_id: "c",
          current_belt: "White",
          grade: 1,
          join_date: "2025-01-01",
        },
      ],
      batches: [
        {
          id: "c",
          name: "Class",
          master_id: "m2",
          co_masters: ["m"],
          branch_id: "b",
          time_slot: "10:00:00",
          days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        },
      ],
      belt_history:
        role === "student"
          ? [
              {
                id: "h",
                student_id: "s",
                grade: 1,
                reason: "Admission",
                graded_on: "2025-01-01",
                created_at: new Date().toISOString(),
                actor: "Private actor",
                instructors: ["Sensei One", "Sensei Two"],
                branch_name: "North",
                batch_name: "Class",
              },
            ]
          : [],
      activity_log: [],
      messages: [],
      announcements: [],
      attendance:
        role === "student"
          ? Array.from({ length: 16 }, (_, i) => ({
              student_id: "s",
              date: new Date(Date.now() - (15 - i) * 86400000)
                .toISOString()
                .slice(0, 10),
              session_id: "l" + i,
              branch_id: "b",
              batch_id: "c",
              class_sessions: {
                optional: false,
                cancelled: false,
                starts: "10:00",
              },
              status:
                i % 5 === 0 ? "absent" : i % 7 === 0 ? "excused" : "present",
            }))
          : [],
    };
    if (role === "master") {
      tables.belt_history.push({
        id: "legacy",
        student_id: "m",
        grade: 10,
        reason: "Default rank",
        graded_on: "2025-01-01",
        created_at: new Date().toISOString(),
      });
      tables.master_enrollments.push({
        id: "e",
        batch_id: "advanced",
        user_id: "m",
        started: "2025-01-01",
      });
      tables.student_profiles.push({
        user_id: "m",
        grade: 11,
        current_belt: "Black",
        join_date: "2025-01-01",
        batch_id: null,
      });
      tables.batches.push({
        ...tables.batches[0],
        id: "advanced",
        name: "Senior kata",
        co_masters: [],
        masters_class: true,
      });
    }
    if (role === "master")
      tables.batches.push({
        ...tables.batches[0],
        id: "dan",
        name: "Dan group",
        masters_class: true,
      });
    if (role === "student")
      tables.belt_history.push(
        { ...tables.belt_history[0], id: "correction", reason: "Correction" },
        {
          ...tables.belt_history[0],
          id: "reversed",
          reason: "Promotion",
          reversed: true,
        },
      );
    const photoReads = [];
    if (large)
      for (let n = 0; n < 500; n++) {
        tables.users.push({
          ...tables.users[3],
          id: "test" + n,
          name: "Member " + n,
        });
        tables.student_profiles.push({
          ...tables.student_profiles[0],
          user_id: "test" + n,
        });
      }
    const reads = [];
    let promoted = false,
      saved = false,
      changed = false;
    const logouts = [],
      deletions = [],
      nativeDialogs = [];
    p.on("dialog", (d) => {
      nativeDialogs.push(d.type());
      d.dismiss();
    });
    const mockServer = async (route) => {
      const page = route.request().frame().page();
      const accountToken = page === p ? token : token.slice(0, -4) + "YmJi";

      const req = route.request(),
        path = new URL(req.url()).pathname.split("/").pop();
      if (req.method() === "GET" && (path in tables || path === "dojo_home"))
        reads.push(new URL(req.url()));
      if (path === "dojo-avatars" && req.method() === "POST") {
        photoReads.push(req.postDataJSON().search);
        return route.fulfill({
          json: [],
          headers: { "access-control-allow-origin": "*" },
        });
      }
      if (path === "logout")
        logouts.push(new URL(req.url()).searchParams.get("scope"));
      if (path === "logout")
        await new Promise((resolve) => setTimeout(resolve, 500));
      let json =
        path === "accounts"
          ? {
              access_token: accountToken,
              refresh_token: page === p ? "fake" : "second",
            }
          : path === "user"
            ? user
            : tables[path] || {};
      if (path === "users" && req.method() === "GET") {
        assert(
          new URL(req.url()).searchParams
            .get("select")
            .includes("student_profiles("),
        );
        json = tables.users.map((u) => ({
          ...u,
          student_profiles:
            tables.student_profiles.find((p) => p.user_id === u.id) || null,
        }));
      }
      if (path === "dojo_home")
        json = {
          branches: tables.branches,
          batches: tables.batches,
          enrollments: tables.master_enrollments,
          logs: tables.activity_log,
        };
      if (
        (path === "messages" || path === "batches") &&
        req.method() === "POST"
      ) {
        json = [
          {
            ...req.postDataJSON(),
            id: "submitted",
            created_at: new Date().toISOString(),
            status: "unread",
          },
        ];
      }
      if (path === "messages" && Array.isArray(req.postDataJSON()))
        json = req.postDataJSON().map((x, i) => ({
          ...x,
          id: "msg" + i,
          created_at: new Date().toISOString(),
          status: "unread",
        }));
      if (path === "messages" && req.method() === "POST")
        tables.messages.push(...json);
      if (path === "change_message") {
        const { target, operation, content } = req.postDataJSON();
        const sent = tables.messages.find((m) => m.id === target);
        json = tables.messages
          .filter((m) => m.send_id === sent.send_id)
          .map((m) =>
            Object.assign(m, {
              message_text: content || "",
              message_deleted: operation === "delete",
              ...(operation === "delete" && m.id === "msg0"
                ? { status: "replied", reply_deleted: true }
                : {}),
              message_edited: operation === "edit",
            }),
          );
      }
      if (path === "announcements" && req.method() === "POST") {
        const stamp = new Date().toISOString();
        json = req
          .postDataJSON()
          .map((row, i) => ({ ...row, created_at: stamp, id: String(i) }));
        tables.announcements = json;
      }
      if (path === "promote_batch") {
        promoted = req.postDataJSON().selection.s === 1;
        json = "event";
      }
      if (path === "accounts" && req.postDataJSON().action === "manage") {
        json = { ok: true, id: "new" };
      }
      if (path.endsWith(".webp") && req.method() === "GET")
        return route.fulfill({
          status: 404,
          json: { message: "Missing" },
          headers: { "access-control-allow-origin": "*" },
        });
      if (path === "verify")
        json = {
          access_token: token,
          refresh_token: "fake",
          expires_in: 3600,
          token_type: "bearer",
          user,
        };
      if (path === "user" && req.method() === "PUT") changed = true;
      if (path === "delete_class") deletions.push(req.postDataJSON());
      if (path === "training_activity")
        json = {
          sessions: Array.from(
            { length: role === "main_admin" ? 1 : 20 },
            (_, i) => ({
              id: "x" + i,
              version: 1,
              day: new Date(
                Date.now() - (role === "main_admin" ? 0 : 19 - i) * 86400000,
              )
                .toISOString()
                .slice(0, 10),
              branch_id: "b",
              batch_id: "c",
              starts: "10:00",
              origin: null,
              completed: true,
              conductor: "m",
              present: 5 + (i % 7),
              absent: 2,
              excused: i % 3,
            }),
          ),
          risk: [],
        };
      if (path === "schedule_extra") {
        const reqClass = req.postDataJSON();
        tables.class_sessions = [
          {
            id: "extra",
            batch_id: reqClass.target,
            day: reqClass.lesson,
            starts: reqClass.at_time,
            optional: reqClass.elective,
            version: 1,
          },
        ];
        json = "extra";
      }
      if (
        path === "master_enrollments" &&
        req.url().includes("batch_id=eq.dan")
      ) {
        json = [
          {
            id: "new",
            user_id: "trainee",
            started: "2024-01-01",
            users: {
              id: "trainee",
              name: "New Master",
              student_profiles: { grade: 12, current_belt: "Black" },
            },
          },
        ];
      }
      if (path === "mark_class" && req.method() === "POST") {
        saved = req.postDataJSON().marks[0].status === "present";
        json = [{ id: "1" }];
      }
      await route.fulfill({
        json,
        headers: {
          "access-control-allow-origin": "*",
          "content-range": "0-0/" + (json.length || 0),
        },
      });
    };
    await p.route("https://dojo-test.supabase.co/**", mockServer);
    await p.route("http://127.0.0.1:4199/", async (route) => {
      const response = await route.fetch();
      const csp = JSON.parse(
        readFileSync("vercel.json"),
      ).headers[0].headers.find(
        (x) => x.key === "Content-Security-Policy",
      ).value;
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": csp },
      });
    });
    if (role === "master")
      await p.addInitScript(() => {
        const match = window.matchMedia.bind(window);
        window.matchMedia = (query) =>
          query.includes("(display-mode: standalone)")
            ? match("all")
            : match(query);
      });
    await p.goto("http://127.0.0.1:4199", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    if (role === "main_admin") {
      await p.locator(".installBanner").waitFor();
      await p.waitForTimeout(400);
      await p.screenshot({ path: "/tmp/banner-login.png" });
      await p.getByText("Install", { exact: true }).click();
      await p.getByText(/Open your browser menu/).waitFor();
      await p.evaluate(() => {
        const event = new Event("beforeinstallprompt", { cancelable: true });
        event.prompt = () => (window.promptShown = true);
        event.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(event);
      });
      await p.getByText("Install", { exact: true }).click();
      assert(await p.evaluate(() => window.promptShown));
      await p.locator(".installBanner").waitFor({ state: "hidden" });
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
    if (role === "branch_admin") {
      await p.getByLabel("Dismiss install reminder for seven days").click();
      const remaining = await p.evaluate(
        () =>
          Number(localStorage.getItem("dojotrack.installReminder")) -
          Date.now(),
      );
      assert(remaining > 6.99 * 86400000 && remaining <= 7 * 86400000);
      await p.reload();
    }
    assert.equal(await p.title(), "DojoTrack • Shorin Ryu");
    if (role === "master") {
      await p.getByText("Welcome back").waitFor();
      await p.waitForTimeout(2200);
      assert.equal(await p.locator(".installBanner").count(), 0);
    }
    await p.fill("[name=username]", "username");
    await p.fill("[name=password]", "password");
    await p.click("button.primary");
    await p.waitForSelector("article h1");
    assert.equal(await p.locator("article h1").innerText(), "Dashboard");
    assert(
      reads.some(
        (q) =>
          q.pathname.endsWith("/attendance") &&
          q.searchParams.get("or")?.includes("student_id.eq."),
      ),
    );
    assert.equal(
      reads.filter((q) => q.pathname.endsWith("/dojo_home")).length,
      1,
    );
    assert(
      !reads.some((q) =>
        /\/(student_profiles|branches|batches|activity_log|master_enrollments)$/.test(
          q.pathname,
        ),
      ),
    );
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    if (large) {
      const openStudents = () => p.click("footer [title=Students]");
      await openStudents();
      const rows = p.locator(".personRow");
      await rows.nth(29).waitFor();
      assert.equal(await rows.count(), 30);
      await p.getByText(/Show more ·/).scrollIntoViewIfNeeded();
      await rows.nth(59).waitFor();
      await p.getByPlaceholder("Search students").fill("Member 499");
      await p.getByText("Member 499", { exact: true }).waitFor();
      assert.equal(await rows.count(), 1);
      await p.click("footer [title=Dashboard]");
      await openStudents();
      await rows.nth(29).waitFor();
      await p.waitForTimeout(350);
      assert(photoReads.length > 0);
      assert.equal(photoReads.length, new Set(photoReads).size);
      console.log(
        "501 students, scroll, search, photo deduplication passed",
        photoReads.length,
      );
      await p.close();
      continue;
    }
    if (role === "branch_admin") {
      await p.waitForTimeout(2150);
      assert.equal(await p.locator(".installBanner").count(), 0);
      await p.click("header .profile");
      await p.getByText("Install app", { exact: true }).click();
      await p.locator(".installSteps").waitFor();
      await p.click("button[title=Close]");
    }
    if (role === "student") {
      await p.locator(".dashboardInstall").waitFor();
      await p.waitForTimeout(400);
      await p.screenshot({ path: "/tmp/banner-dashboard.png" });
      for (const width of [320, 390, 810, 1300]) {
        await p.setViewportSize({ width, height: 844 });
        assert(
          await p.evaluate(() => {
            const b = document
              .querySelector(".dashboardInstall")
              .getBoundingClientRect();
            return (
              b.right <=
                document
                  .querySelector('header [title="Notifications"]')
                  .getBoundingClientRect().left &&
              b.bottom <=
                document.querySelector(".heading").getBoundingClientRect().top
            );
          }),
        );
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
      await p.locator(".dashboardInstall").waitFor({ state: "hidden" });
    }
    if (role !== "student") {
      if (role === "master") {
        await p.click("footer [title=More]");
        await p.click("[role=dialog] [title=Notices]");
      } else {
        await p.setViewportSize({ width: 1300, height: 930 });
        await p.click("aside [title=Announcements]");
        await p.setViewportSize({ width: 390, height: 844 });
      }
      await p.getByText("New Announcement", { exact: true }).click();
      const options = await p
        .locator("select[name=audience] option")
        .allTextContents();
      assert.deepEqual(
        options,
        role === "master"
          ? ["Batch", "Specify"]
          : role === "main_admin"
            ? ["All dojos", "Dojo", "Masters", "Students", "Specify"]
            : ["Everyone", "Masters", "Students", "Specify"],
      );
      await p.selectOption("[name=audience]", "person");
      assert.equal(await p.locator(".matches").count(), 0);
      await p.fill("[name=title]", "Schedule notice");
      await p.fill("[name=body]", "See you tomorrow.");
      await p.getByText("Post announcement").click();
      await p.getByText("Select at least one recipient.").waitFor();
      await p.locator(".pickerToggle").click();
      if (role === "master")
        assert.equal(await p.locator(".matches input").count(), 1);
      else {
        await p.fill(".lookup input", "Teacher");
        await p.locator(".matches input").check();
      }
      await p.fill(".lookup input", "Student");
      await p.locator(".matches input").check();
      await p.locator(".pickerToggle").click();
      await p.getByText("Post announcement").click();
      await p.getByText("Announcement posted", { exact: true }).waitFor();
      assert.deepEqual(
        tables.announcements.map((x) => x.recipient_id),
        role === "master" ? ["s"] : ["m", "s"],
      );
      assert.equal(
        await p
          .locator("article h3")
          .filter({ hasText: "Schedule notice" })
          .count(),
        1,
      );
      await p.locator(".noticeActions summary").first().click();
      await p.getByText("Delete notice", { exact: true }).first().click();
      await p.locator(".decision").getByText("Cancel").click();
      await p.click("footer [title=Dashboard]");
    }
    if (role === "student" || role === "master") {
      if (role === "student") {
        await p.getByText("View schedule", { exact: true }).click();
        await p.locator(".weekSlots strong").first().waitFor();
        assert.equal(await p.locator(".weekSlots strong").count(), 7);
        await p.click('footer [title="My Training"]');
        await p.getByText(/Sensei One, Sensei Two/).waitFor();
        assert.equal(await p.locator(".timeline .step").count(), 1);
        assert(
          !(await p.locator(".timeline").innerText()).includes("Private actor"),
        );
        assert(
          reads.some(
            (q) =>
              q.pathname.endsWith("/belt_history") &&
              !q.searchParams.get("select").includes("actor"),
          ),
        );
      }
      await p.click("header .profile");
      await p.locator(".profileHero").waitFor();
      await p.waitForTimeout(400);
      assert.equal(await p.locator(".installProfile").count(), 0);
      await p.screenshot({ path: "/tmp/profile-" + role + ".png" });
      await p.setViewportSize({ width: 320, height: 640 });
      assert(
        await p
          .locator(".profileSheet")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      await p.getByLabel("Edit photo").click();
      await p.getByText("Choose photo").waitFor();
      await p.locator(".profileExit").click();
      await p.getByText("Cancel", { exact: true }).click();
      await p.setViewportSize({ width: 390, height: 844 });
    }
    const userReads = () =>
      reads.filter((q) => q.pathname.endsWith("/users")).length;
    if (role === "student") {
      await p.click("footer [title=Analytics]");
      await p.getByText("Best streak").waitFor();
      assert.equal(await p.locator(".timeline").count(), 0);
      await p.click("header .profile");
      await p.getByLabel("Appearance").selectOption("Dark");
      await p.getByText("Username & password").click();
      await p.getByLabel("Current password").waitFor();
      await p
        .getByRole("button", { name: "Change password", exact: true })
        .waitFor();
      await p.click("button[title=Close]");
      await p.waitForTimeout(450);
      await p.screenshot({ path: "/tmp/insights.png" });
      assert(
        await p.evaluate(
          () =>
            document.documentElement.dataset.theme === "dark" &&
            document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.click('header [title="Message Master"]');
      await p.selectOption("[name=recipient]", "m");
      await p.fill("[name=body]", "Class question");
      await p.getByText("Send message", { exact: true }).click();
      await p.getByText("Class question", { exact: true }).waitFor();
      await p.selectOption("[name=recipient]", "all");
      await p.fill("[name=body]", "Question for both");
      await p.getByText("Send message", { exact: true }).click();
      await p.getByText("Question for both", { exact: true }).nth(1).waitFor();
      const firstMsg = p.locator(".messageCard").first();
      await firstMsg.getByLabel("Message actions").click();
      await firstMsg.getByText("Edit message").click();
      await firstMsg.locator("textarea").fill("Revised question");
      await firstMsg.getByText("Save changes").click();
      await p.getByText("Revised question").nth(1).waitFor();
      assert.equal(await p.locator(".messageCard").count(), 3);
      await firstMsg.getByLabel("Message actions").click();
      await firstMsg.getByText("Delete message").click();
      await p.locator(".decisionBtns").getByText("Delete message").click();
      await p.getByText("This message was deleted").nth(1).waitFor();
      await p.getByText("This reply was deleted").waitFor();
      for (const width of [320, 390]) {
        await p.setViewportSize({ width, height: 844 });
        const placeholders = await p
          .locator(".messageCard em")
          .evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect(),
                card = node.closest(".messageCard").getBoundingClientRect();
              return (
                getComputedStyle(node).position === "static" &&
                box.width > 80 &&
                box.left >= card.left &&
                box.right <= card.right &&
                box.bottom <= card.bottom
              );
            }),
          );
        assert.deepEqual(placeholders, [true, true, true]);
      }
      assert.equal(await p.getByLabel("Message actions").count(), 1);
      assert.equal(userReads(), 1);
    }
    if (role === "master") {
      await p.locator(".masterNext button").click();
      await p
        .locator(".step b")
        .filter({ hasText: /^2025-01-01$/ })
        .first()
        .waitFor();
      assert.equal(
        await p.getByLabel("My attendance", { exact: true }).count(),
        0,
      );
      await p.locator(".weekSlots").waitFor();
      await p.getByText("Best streak").waitFor();
      assert(
        await p
          .locator("article")
          .innerText()
          .then((s) => s.includes("Senior kata")),
      );
      await p.screenshot({ path: "/tmp/personal-master.png" });
      await p.click("footer [title=Dashboard]");
      await p.getByText("Take Attendance").click();
      await p.getByRole("button", { name: "Dan group", exact: true }).click();
      await p
        .locator(".mat")
        .getByText(/New Master/)
        .waitFor();
      assert.equal(await p.locator(".mat").count(), 1);
      await p.getByText("Mark All Present").click();
      const posted = p.waitForRequest(
        (req) => req.url().endsWith("/mark_class") && req.method() === "POST",
      );
      await p.getByText("Save Attendance").click();
      const body = (await posted).postDataJSON();
      assert.equal(body.class_id, "dan");
      assert.deepEqual(
        body.marks.map((m) => m.student_id),
        ["trainee"],
      );
      await p.getByText("Attendance marked").waitFor();
      await p.getByRole("button", { name: "Class", exact: true }).click();
      await p.click("header .profile");
      await p.getByLabel("Appearance").selectOption("Dark");
      await p.click("button[title=Close]");
      assert.equal(await p.locator("[placeholder=Remark]").count(), 0);
      await p.getByText("Mark All Present").click();
      await p.locator(".mat .Present").first().hover();
      await p.waitForTimeout(250);
      assert.equal(
        await p
          .locator(".mat .Present")
          .first()
          .evaluate((e) => getComputedStyle(e).backgroundColor),
        "rgb(225, 248, 238)",
      );
      await p.getByText("Save Attendance").click();
      await p.getByText("Attendance marked").waitFor();
      assert(saved);
      await p.getByLabel("Manage batch", { exact: true }).click();
      await p.getByText("Save schedule").waitFor();
      await p.locator(".rosterList button").first().click();
      await p.getByRole("alertdialog").waitFor();
      await p.waitForTimeout(220);
      await p.screenshot({ path: "/tmp/remove-student.png" });
      await p.locator(".decision").getByText("Cancel").click();
      await p.locator(".rosterList").waitFor();
      await p.getByText("Back", { exact: true }).click();
      await p.getByText("Quick Class", { exact: true }).click();
      assert(await p.locator("input[name=optional]").isChecked());
      await p.fill("[name=time]", "17:00");
      await p.locator("[name=notify]").check();
      await p.screenshot({ path: "/tmp/schedule-extra.png" });
      await p.getByText("Schedule class", { exact: true }).click();
      await p.waitForFunction(
        () => document.querySelector('option[value="extra"]')?.selected,
      );
      await p.locator(".mat").first().waitFor();
      await p.waitForTimeout(500);
      await p.screenshot({ path: "/tmp/quick.png" });
      await p.click("footer [title=History]");
      await p.selectOption(".studentReview select", "c");
      const record = p.locator(".studentRecord>button").first();
      assert.match(await record.innerText(), /9th Kyu/);
      await record.click();
      await p.getByText("Best streak").waitFor();
      await record.click();
      await p.locator(".logHeading").first().scrollIntoViewIfNeeded();
      await p.locator(".logHeading").waitFor();
      await p.waitForTimeout(350);
      await p.screenshot({ path: "/tmp/history-mobile.png" });
      await p.locator(".linePlot").first().hover();
      assert.equal(
        await p
          .locator(".guide")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width),
        1,
      );
      await p.locator(".logDelete").first().click();
      assert(await p.locator(".decision .primary").isDisabled());
      await p.locator(".decision input").fill("DELETE");
      await p.locator(".decision .primary").click();
      await p.getByText("Class deleted", { exact: true }).waitFor();
      assert.deepEqual(deletions, [
        { session_key: "x19", revision: 1, confirmation: "DELETE" },
      ]);
      await p.locator(".logHeading").waitFor();

      await p.getByText("Calendar", { exact: true }).click();
      await p.locator(".calendar").waitFor();
      await p.screenshot({ path: "/tmp/class-history.png" });
      await p.getByLabel("Fullscreen", { exact: true }).first().click();
      await p.getByLabel("Exit fullscreen").click();
    }
    if (role === "branch_admin" || role === "master") {
      if (role === "branch_admin") {
        await p.click("footer [title=Attendance]");
        await p.locator(".batchCard").first().waitFor();
        await p.screenshot({ path: "/tmp/branch-roll.png" });
        await p.locator(".batchCard").first().click();
        await p.getByText("Mark All Present").click();
        await p.getByText("Save Attendance").click();
        await p.getByText("Attendance marked").waitFor();
        assert(saved);
      }
      await p.locator("footer button[title=Students]").click();
      if (role === "branch_admin") {
        const beforeAdmission = userReads();
        await p.getByText("Add Student", { exact: true }).click();

        assert.equal(await p.locator("[role=dialog] select").count(), 2);
        await p.fill("[name=name]", "Test Member");
        await p.selectOption("[name=grade]", "4");
        await p.fill("[name=password]", "fixture-password");
        await p.setInputFiles("input[type=file]", "public/icon-512.png");
        assert.equal(await p.inputValue("[name=login]"), "test001");
        await p.getByText("Rotate", { exact: true }).click();
        await p.getByText("Use photo").click();
        await p.getByAltText("Preview").evaluate((img) => img.decode());
        await p.getByText("Save & Add Another").click();
        await p.waitForFunction(
          () => document.querySelector("[name=name]")?.value === "",
        );
        assert.equal(await p.inputValue("[name=grade]"), "4");
        assert.equal(userReads(), beforeAdmission);
        await p.fill("[name=name]", "Test Member");
        assert.equal(await p.inputValue("[name=login]"), "test002");
        await p.click("button[title=Close]");
        await p.getByText("Bulk admission").click();
        await p.getByText("+ Add row").click();
        await p.getByText("+ Add row").click();
        await p.getByText("Student 2").waitFor();
        await p.click("button[title=Close]");
      }
      await p.getByText("Promote batch").click();
      await p.locator(".promotion").getByText("8th Kyu · Yellow").waitFor();
      await p.getByLabel("Promote to").selectOption("5");
      await p
        .locator(".promotion")
        .filter({ hasText: "9th Kyu" })
        .getByText("5th Kyu · Green")
        .waitFor();
      await p.getByLabel("Promote to").selectOption("0");
      await p.getByText(/Review ·/).click();
      await p.getByText(/Confirm ·/).click();
      await p.getByText("Promotions recorded").waitFor();
      assert(promoted);
      await p.locator(".row").first().click();
      await p.locator(".personHero").waitFor();
      await p.screenshot({ path: "/tmp/person-" + role + ".png" });
      await p
        .locator(".personBody")
        .getByText("History", { exact: true })
        .click();
      await p.getByText("Belt history").waitFor();
      await p
        .locator(".personBody")
        .getByText("Overview", { exact: true })
        .click();
      assert.equal(
        await p.getByText("Delete student", { exact: true }).count(),
        role === "master" ? 0 : 1,
      );
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.click("button[title=Close]");
    }
    if (role === "main_admin") {
      await p.setViewportSize({ width: 1300, height: 930 });
      await p.click("aside [title=Masters]");
      await p.getByText("Add Master", { exact: true }).click();
      const dan = p.locator("select[name=grade]");
      assert.equal(await dan.evaluate((el) => el.checkValidity()), false);
      assert.equal(await dan.locator("option:not([disabled])").count(), 10);
      await dan.selectOption("13");
      assert.equal(await dan.evaluate((el) => el.checkValidity()), true);
      await p.click("button[title=Close]");
      assert.equal(await p.getByText("Set Dan", { exact: true }).count(), 0);
      await p.locator(".personRow").first().click();
      await p.getByText("Set Dan", { exact: true }).first().click();
      await p.selectOption("[name=dan]", "11");
      await p.getByText("Save rank", { exact: true }).click();
      await p.locator(".decision").getByText("Cancel").click();
      await p.click("button[title=Close]");
      await p.click("aside [title=Dashboard]");
      await p.getByText("Quick Actions").click();
      await p.getByText("Add Batch", { exact: true }).click();
      await p
        .getByRole("combobox", { name: "Class type" })
        .selectOption("masters");
      await p.getByText("Enrolled Masters · 0").click();
      await p.locator(".matches input").first().check();
      assert.equal(await p.locator("[name^=rank-]").count(), 0);
      await p.getByText("Dan not set", { exact: true }).waitFor();
      await p
        .getByRole("combobox", { name: "Class type" })
        .selectOption("students");
      await p.getByText("Assigned Masters · 0").click();
      await p.fill(".lookup input", "teacher");
      assert.equal(await p.locator(".matches label").count(), 1);
      await p.locator(".matches input").check();
      await p.fill(".lookup input", "Other");
      await p.locator(".matches input").check();
      assert.equal(await p.locator("[name=masters]").count(), 2);
      await p.fill("[name=name]", "New Class");
      await p.fill("[name=time]", "08:00");
      await p.locator("[name=days]").first().check();
      await p.locator("[name=days]").nth(1).check();
      await p.locator("[name=custom]").check();
      assert.equal(await p.inputValue("[name=time-Sun]"), "08:00");
      await p.fill("[name=time-Mon]", "17:30");
      await p.getByText("Add existing students · 0").click();
      assert.equal(await p.locator(".matches label").count(), 1);
      await p.locator(".matches input").check();

      await p.getByText("Create Batch", { exact: true }).click();
      await p.locator(".decision").getByText("Cancel").click();
      await p.getByText("Add existing students · 1").click();
      await p.locator(".matches input").uncheck();
      await p.getByText("Add existing students · 0").click();
      const creation = p.waitForRequest(
        (q) => q.url().includes("/batches") && q.method() === "POST",
      );
      await p.getByText("Create Batch", { exact: true }).click();
      assert.deepEqual((await creation).postDataJSON().day_times, {
        Sun: "08:00",
        Mon: "17:30",
      });
      await p.getByText("Batch added").waitFor();
      assert.equal(userReads(), 1);
      await p.click('aside [title="Sign out"]');
      await p.getByText("Cancel").click();
      await p.click("header .profile");
      assert.equal(await p.locator(".profileInfo dt").count(), 0);
      await p.click("button[title=Close]");
      await p.click("aside [title=Analytics]");
      const chart = p.locator(".beltDistribution");
      await chart.waitFor();
      await p.waitForTimeout(500);
      await p.screenshot({ path: "/tmp/admin-new.png" });
      await p.locator(".linePlot").first().hover();
      await p.locator(".readout").first().waitFor();
      assert.equal(await p.locator(".guide").count(), 0);
      await p.screenshot({ path: "/tmp/one-point.png" });

      assert.equal(await chart.locator(".beltSwatch").count(), 12);
      assert.equal(
        await chart
          .locator(".meter div")
          .first()
          .evaluate((el) => el.style.width),
        "100%",
      );
      const colours = await chart
        .locator(".beltSwatch")
        .evaluateAll((nodes) =>
          nodes.map((el) => getComputedStyle(el).background),
        );
      assert.equal(new Set(colours).size, 12);
      assert.match(colours[10], /gradient/);
      await p.getByText("Monthly reports", { exact: true }).click();
      const file = p.waitForEvent("download");
      await p.getByText("Excel").click();
      assert((await file).suggestedFilename().endsWith(".xlsx"));
      tables.student_profiles = [];
      tables.users = tables.users.filter((x) => x.id !== "s");
      await p.evaluate(() => {
        const now = Date.now();
        Date.now = () => now + 16000;
        window.dispatchEvent(new Event("focus"));
      });
      await p.waitForFunction(
        () => document.querySelector(".beltCount")?.textContent === "0",
      );
      for (const width of [1300, 390, 320]) {
        await p.setViewportSize({ width, height: 844 });
        assert(
          await chart.evaluate((el) => {
            const bars = [...el.querySelectorAll(".meter")];
            return (
              bars.every(
                (bar) =>
                  bar.offsetLeft === bars[0].offsetLeft &&
                  bar.firstChild.style.width === "0%",
              ) &&
              [...el.querySelectorAll(".beltSwatch")].every(
                (s) => s.offsetWidth > 0,
              ) &&
              el.scrollWidth <= el.clientWidth
            );
          }),
        );
      }
    }
    if (role === "main_admin") {
      await p.setViewportSize({ width: 1300, height: 930 });
      const second = await browser.newPage({ serviceWorkers: "block" });
      await second.route("https://dojo-test.supabase.co/**", mockServer);
      await second.goto("http://127.0.0.1:4199/");
      await second.fill("[name=username]", "username");
      await second.fill("[name=password]", "password");
      await second.click("button.primary");
      await second
        .getByRole("heading", { name: "Dashboard", exact: true })
        .waitFor();
      assert.equal(await p.locator("article h1").innerText(), "Analytics");
      await p.click('aside [title="Sign out"]');
      await p.locator('[role="dialog"] .primary').click();
      await p.getByText("Signing out…").waitFor();
      assert.equal(await p.locator("article h1").count(), 0);
      await p.getByText("Welcome back").waitFor();
      assert(logouts.length > 0 && logouts.every((scope) => scope === "local"));
      await second.reload();
      await second
        .getByRole("heading", { name: "Dashboard", exact: true })
        .waitFor();
      await second.close();
    }
    assert.deepEqual(nativeDialogs, []);
    console.log(role, "passed");
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}
