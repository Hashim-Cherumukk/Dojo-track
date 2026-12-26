import { stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
let handler,
  actor,
  disabled,
  branchActive = true,
  co = [],
  assigned = 3,
  reassign = false,
  failRpc = false;
const writes = [];
const users = [
  "main_admin",
  "branch_admin",
  "branch_admin",
  "master",
  "master",
  "student",
  "student",
  "master",
];
const Deno = {
  env: {
    get: (key) => (key === "SUPABASE_URL" ? "https://test.invalid" : "fixture"),
  },
  serve: (fn) => (handler = fn),
};
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url || input),
    path = url.pathname,
    idx = Number(url.searchParams.get("id")?.slice(-12));
  if (path === "/rest/v1/rpc/account_identity")
    return Response.json([{ uid: id(0), mail: "main@example.invalid" }]);
  if (path === "/auth/v1/logout") return new Response(null, { status: 204 });
  if (path === "/rest/v1/rpc/personal_login") {
    const args = JSON.parse(init.body);
    assert.deepEqual(args, { actor: id(actor), username: "newuser" });
    writes.push("personal");
    return new Response(null, { status: 204 });
  }
  if (path === "/auth/v1/token")
    return Response.json({
      access_token: "test",
      refresh_token: "test",
      expires_in: 3600,
      user: {
        id: id(JSON.parse(init.body).password === "correct" ? actor : 0),
      },
    });
  if (path === "/rest/v1/rpc/remove_unused") {
    const args = JSON.parse(init.body);
    assert.equal(args.actor, id(actor));
    writes.push("delete");
    return failRpc
      ? Response.json({ code: "23503", message: "References" }, { status: 409 })
      : Response.json(id(5));
  }
  if (path.startsWith("/storage/v1/object/") && init.method === "DELETE") {
    writes.push("photo");
    return Response.json([]);
  }
  if (path === "/auth/v1/admin/users/" + id(5) && init.method === "GET")
    return Response.json({ id: id(5) });
  if (path === "/auth/v1/admin/users/" + id(5) && init.method === "DELETE") {
    writes.push("auth");
    return Response.json({ id: id(5) });
  }
  if (path === "/auth/v1/user")
    return Response.json({ id: id(actor), email: "member@example.invalid" });
  if (path === "/rest/v1/users")
    return Response.json({
      role: users[idx],
      branch_id: idx === 0 ? null : id([2, 4, 6].includes(idx) ? 2 : 1),
      is_active: disabled !== idx,
    });
  if (path === "/rest/v1/branches")
    return Response.json({ status: branchActive ? "active" : "inactive" });
  if (path === "/rest/v1/student_profiles")
    return Response.json({ batch_id: id(9) });
  if (path === "/rest/v1/batches")
    return Response.json({
      branch_id: id(1),
      master_id: id(assigned),
      co_masters: co,
    });
  if (path === "/rest/v1/rpc/log_password_reset")
    return new Response(null, { status: 204 });
  if (path === "/rest/v1/rpc/manage_account") {
    const args = JSON.parse(init.body);
    assert.equal(args.actor, id(actor));
    assert(!("password" in args.details));
    writes.push("rpc");
    if (reassign) assigned = 7;
    return failRpc
      ? Response.json({ code: "42501", message: "Denied" }, { status: 403 })
      : new Response(null, { status: 204 });
  }
  if (path.startsWith("/auth/v1/admin/users/") && init.method === "PUT") {
    writes.push("password");
    return Response.json({ id: path.split("/").pop() });
  }
  throw Error("Unexpected route " + path);
};
const source = readFileSync(
  "supabase/functions/accounts/index.ts",
  "utf8",
).replace(/^import .*;\n/, "");
new Function("Deno", "createClient", stripTypeScriptTypes(source))(
  Deno,
  createClient,
);
async function check(a, t, status, expected, auth = true) {
  actor = a;
  writes.length = 0;
  const result = await handler(
    new Request("https://test.invalid", {
      method: "POST",
      headers: auth ? { authorization: "Bearer fixture" } : {},
      body: JSON.stringify({
        action: "manage",
        kind: "Credential",
        id: id(t),
        values: { login: "member", password: "fixture" },
      }),
    }),
  );
  assert.equal(
    result.status,
    status,
    JSON.stringify({ a, t, status, body: await result.text() }),
  );
  assert.deepEqual(writes, expected);
}
try {
  await check(0, 5, 403, [], false);
  for (const [a, t] of [
    [1, 0],
    [1, 2],
    [1, 6],
    [3, 4],
    [3, 6],
    [7, 5],
    [5, 5],
  ])
    await check(a, t, 403, []);
  disabled = 1;
  await check(1, 5, 403, []);
  disabled = null;
  branchActive = false;
  await check(3, 5, 403, []);
  branchActive = true;
  for (const [a, t] of [
    [0, 0],
    [0, 2],
    [1, 3],
    [1, 5],
    [3, 5],
  ])
    await check(a, t, 200, ["rpc", "password"]);
  co = [id(7)];
  await check(7, 5, 200, ["rpc", "password"]);
  co = [];
  const submit = (body) =>
    handler(
      new Request("https://test.invalid", {
        method: "POST",
        headers: { authorization: "Bearer test" },
        body: JSON.stringify(body),
      }),
    );
  const login = await submit({
    action: "login",
    values: { login: "example", password: "test-password" },
  });
  assert.equal(login.status, 200);
  for (const role of [0, 1, 3, 5]) {
    actor = role;
    writes.length = 0;
    const personal = (current, extra = {}) =>
      submit({
        action: "personal",
        kind: "Credential",
        values: { login: "NewUser", current, password: "changed" },
        ...extra,
      });
    assert.equal((await personal("correct", { id: id(6) })).status, 403);
    if (actor) assert.equal((await personal("wrong")).status, 403);
    assert.deepEqual(writes, []);
    assert.equal((await personal("correct")).status, 200);
    assert.deepEqual(writes, ["personal", "password"]);
  }
  console.log("Personal credentials passed for all roles");
  const remove = () =>
    submit({
      action: "delete",
      kind: "Student",
      id: id(5),
      values: { confirmation: "Unused" },
    });
  actor = 3;
  writes.length = 0;
  assert.equal((await remove()).status, 403);
  assert.deepEqual(writes, []);
  actor = 1;
  failRpc = true;
  assert.equal((await remove()).status, 409);
  assert.deepEqual(writes, ["delete"]);
  failRpc = false;
  writes.length = 0;
  assert.equal((await remove()).status, 200);
  assert.deepEqual(writes.sort(), ["auth", "delete", "photo"]);
  failRpc = true;
  await check(3, 5, 400, ["rpc"]);
  failRpc = false;
  reassign = true;
  await check(3, 5, 403, ["rpc"]);
  console.log("Edge authorization and password reset checks passed");
} finally {
  globalThis.fetch = original;
}
