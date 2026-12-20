import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(
  "create role service_role;create role anon; create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,encrypted_password text,deleted_at timestamptz);create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;grant usage on schema auth to authenticated",
);
await db.exec(readFileSync("supabase/schema.sql", "utf8"));
const id = (i) =>
  "'00000000-0000-4000-8000-" + String(i).padStart(12, "0") + "'";
const as = (i) => db.exec("set role authenticated;set test.uid=" + id(i));
const setup = readFileSync("supabase/bootstrap.sql", "utf8");
await assert.rejects(db.exec(setup), /exactly one/);
await db.exec("insert into auth.users(id) values(" + id(0) + ")");
await assert.rejects(db.exec(setup), /confirm/);
await db.exec(
  "update auth.users set email='owner@example.org',email_confirmed_at=now(),encrypted_password='fixture'",
);
await db.exec("insert into auth.users(id) values(" + id(1) + ")");
await assert.rejects(db.exec(setup), /exactly one/);
await db.exec("delete from auth.users where id=" + id(1));
await db.exec(setup);
assert.equal(
  (await db.query("select login_id from users where role='main_admin'")).rows[0]
    .login_id,
  "shorin-admin",
);
await assert.rejects(db.exec(setup), /already has/);
for (let i = 1; i < 7; i++)
  await db.exec("insert into auth.users(id) values(" + id(i) + ")");
// Provision test fixtures as owner.
for (let i of [1, 2]) {
  await db.exec(`insert into branches(id,name,location) values(${id(i)},'Campus','Hall');
 insert into users(id,name,login_id,role,branch_id) values
 (${id(i)},'Local','B${i}','branch_admin',${id(i)}),
 (${id(i + 2)},'Master','M${i}','master',${id(i)}),
 (${id(i + 4)},'Student','S${i}','student',${id(i)});
 insert into batches values(${id(i)},${id(i)},'Morning',${id(i + 2)},'{Mon}','06:30');
 insert into student_profiles(user_id,batch_id) values(${id(i + 4)},${id(i)})`);
}
await as(0);
async function count(t, n) {
  assert.equal((await db.query("select * from " + t)).rows.length, n);
}
await count("branches", 2);
await as(1);
await count("branches", 1);
await count("users", 3);
await assert.rejects(
  db.exec(
    "update users set role='main_admin',branch_id=null where role='master'",
  ),
);
await as(3);
await count("batches", 1);
await count("student_profiles", 1);
await assert.rejects(db.exec("update student_profiles set notes='Test'"));
await assert.rejects(db.exec("update student_profiles set join_date=null"));
const mark = (i) =>
  db.exec(
    `insert into attendance(branch_id,batch_id,student_id,date,status,marked_by) values(${id(i)},${id(i)},${id(i + 4)},current_date,'present',${id(3)})`,
  );
await mark(1);
await assert.rejects(mark(2));
await as(5);
await count("attendance", 1);
await count("users", 2);
await assert.rejects(mark(1));
const msg = (i) =>
  db.exec(
    `insert into messages(student_id,master_id,category,message_text) values(${id(5)},${id(i)},'General','Hello')`,
  );
await assert.rejects(msg(4));
await msg(3);
await as(3);
await db.exec("update messages set status='replied',reply_text='OK'");
await as(6);
await count("messages", 0);
await count("attendance", 0);
await as(3);
function manage(a, t, values, kind = "Credential", fresh = false) {
  return db.exec(
    `select manage_account(${id(a)},${id(t)},'${kind}','${JSON.stringify(values)}',${fresh})`,
  );
}
await assert.rejects(manage(0, 5, { login: "spoof" }));
await db.exec("reset role");
await assert.rejects(manage(3, 6, { login: "wrong" }));
await assert.rejects(manage(1, 4, { login: "wrong" }));
await assert.rejects(manage(5, 5, { login: "wrong" }));
await db.exec(readFileSync("supabase/account-hardening.sql", "utf8"));
await db.exec("set role service_role");
await assert.rejects(manage(1, 6, { login: "outside" }));
await assert.rejects(
  manage(1, 5, { login: "moved", branch: id(2).slice(1, -1) }),
);
await assert.rejects(manage(3, 5, { login: "wrongkind" }, "Master"));
await assert.rejects(
  manage(3, 5, { login: "move", batch: id(2).slice(1, -1) }),
);
await manage(1, 3, { login: "teacher" });
await db.exec("reset role");
await manage(0, 0, { login: "owner" });
await manage(3, 5, { login: "student1", active: false });
await db.exec("insert into auth.users values(" + id(7) + ")");
await manage(
  0,
  7,
  { name: "North", location: "Hall", admin: "Alex", login: "north" },
  "Branch",
  true,
);
await as(7);
await count("branches", 1);
await count("users", 1);
await as(5);
await count("attendance", 0);
console.log("RLS and account checks passed");
await db.close();
