import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const parallel = process.argv.includes("--parallel")
  ? await import("./concurrent-test.mjs")
  : null;
const db = parallel ? await parallel.start() : new PGlite();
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
await db.exec(
  "reset role;create schema storage;create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]); create table storage.objects(bucket_id text,name text)",
);
await db.exec(readFileSync("supabase/training.sql", "utf8"));
await db.exec(readFileSync("supabase/undo.sql", "utf8"));
await as(3);
function promote(grade, day = 0) {
  return db.exec(
    `select promote_batch(${id(1)},current_date-${day},jsonb_build_object(${id(5)}::text,${grade}))`,
  );
}
await promote(1);
await assert.rejects(promote(1));
await assert.rejects(
  db.exec("select student_action(" + id(5) + ",'Approve Master')"),
);
await as(4);
await assert.rejects(promote(2));
const undoEvent = (
  await db
    .query("reset role")
    .then(() =>
      db.query("select event_id from belt_history where reason='Promotion'"),
    )
).rows[0].event_id;
for (const actor of [2, 4, 5]) {
  await as(actor);
  await assert.rejects(db.exec("select undo_grading('" + undoEvent + "')"));
}
for (const actor of [3, 1]) {
  await as(actor);
  await db.exec(
    "select undo_grading(event_id) from belt_history where reason='Promotion' and not reversed",
  );
  assert.equal(
    (
      await db.query(
        "select grade from student_profiles where user_id=" + id(5),
      )
    ).rows[0].grade,
    1,
  );
  await as(3);
  await promote(1);
}
await as(0);
await db.exec(
  "select undo_grading(event_id) from belt_history where reason='Promotion' and not reversed",
);
await db.exec(
  "reset role;update users set is_active=true;update student_profiles set grade=9 where user_id=" +
    id(5),
);
await as(3);
await promote(9);
await as(1);
await db.exec("select student_action(" + id(5) + ",'Approve Master')");
await as(5);
await assert.rejects(promote(10));
await count("attendance", 1);
await as(2);
await db.exec("select student_action(" + id(6) + ",'Archive')");
await as(6);
await count("users", 0);
await as(2);
await db.exec("select student_action(" + id(6) + ",'Restore')");
console.log("Grading, correction, approval and archive passed");
await db.exec("reset role; insert into auth.users(id) values(" + id(8) + ")");
await manage(
  1,
  8,
  {
    login: "trainee",
    name: "Trainee",
    active: true,
    batch: id(1).slice(1, -1),
    branch: id(1).slice(1, -1),
    grade: "3",
  },
  "Student",
  true,
);
await as(3);
await assert.rejects(
  db.exec(
    `select promote_batch(${id(1)},current_date,jsonb_build_object(${id(8)}::text,3,${id(6)}::text,1))`,
  ),
);
assert.equal(
  (await db.query("select grade from student_profiles where user_id=" + id(8)))
    .rows[0].grade,
  3,
);
await as(5);
await count("student_profiles", 1);
await count("users", 2);
await assert.rejects(
  db.exec(
    `select promote_batch(${id(1)},current_date,jsonb_build_object(${id(8)}::text,3))`,
  ),
);
await as(1);
await db.exec(
  `select promote_batch(${id(1)},current_date,jsonb_build_object(${id(8)}::text,3))`,
);
await as(8);
await count("belt_history", 2);
assert.equal(
  (await db.query("select current_belt from student_profiles")).rows[0]
    .current_belt,
  "Purple",
);
await count("activity_log", 0);
await as(4);
await count("belt_history", 1);
console.log("Admission, grade mapping and training roster isolation passed");

await db.exec("reset role");
await db.exec(readFileSync("supabase/teams.sql", "utf8"));
await db.exec(`insert into auth.users(id) values(${id(9)}),(${id(10)})`);
const local = id(1).slice(1, -1);
await manage(
  1,
  9,
  { login: "second", name: "Second", branch: local },
  "Master",
  true,
);
await manage(
  1,
  10,
  { login: "unused", name: "Unused", branch: local, batch: local },
  "Student",
  true,
);
await as(1);
const team = (i) =>
  db.exec(
    `update batches set co_masters=array[${id(i)}::uuid] where id=${id(1)}`,
  );
for (const i of [3, 4, 5, 8]) await assert.rejects(team(i));
await team(9);
await as(9);
await count("student_profiles", 3);
await count("batches", 1);
await count("messages", 0);
await db.exec(
  `insert into attendance(branch_id,batch_id,student_id,date,status,marked_by) values(${id(1)},${id(1)},${id(8)},current_date,'present',${id(9)})`,
);
const roll = (prior, status) =>
  db.exec(
    `select save_roll(${id(1)},current_date,'${JSON.stringify([{ student_id: id(8).slice(1, -1), prior, status }])}')`,
  );
await roll("present", "excused");
await as(3);
await assert.rejects(roll("present", "absent"), { code: "PT409" });
await assert.rejects(roll(null, "absent"), { code: "PT409" });
await roll("excused", "present");
await assert.rejects(db.exec("delete from attendance"));
await as(8);
await count("users", 3);
await db.exec(
  `insert into messages(student_id,master_id,category,message_text) values(${id(8)},${id(9)},'General','Hi')`,
);
await as(9);
await count("messages", 1);
await db.exec("reset role");
await db.exec(readFileSync("supabase/message-actions.sql", "utf8"));
await as(8);
await db.exec(
  `insert into messages(send_id,student_id,master_id,category,message_text) values (${id(42)},${id(8)},${id(3)},'General','One'),(${id(42)},${id(8)},${id(9)},'General','One')`,
);
const msgKey = (
  await db.query(
    `select id from messages where send_id=${id(42)} and master_id=${id(9)}`,
  )
).rows[0].id;
const changeMsg = (op, v) =>
  db.query(`select * from change_message('${msgKey}','${op}','Edited',${v})`);
assert.equal((await changeMsg("edit", 0)).rows.length, 2);
await assert.rejects(changeMsg("delete", 0));
await as(3);
await assert.rejects(changeMsg("edit", 1));
await as(9);
await assert.rejects(db.exec("update messages set message_text='Invalid'"));
await assert.rejects(db.exec("delete from messages"));
await changeMsg("reply", 1);
assert.equal((await changeMsg("edit", 2)).rows[0].reply_edited, true);
assert.equal((await changeMsg("delete", 3)).rows[0].reply_text, null);
await as(8);
assert.equal(
  (await changeMsg("delete", 4)).rows.filter(
    (m) => m.message_deleted && !m.message_text,
  ).length,
  2,
);
await as(9);
await changeMsg("resolve", 5);
await assert.rejects(changeMsg("reply", 6));
await as(8);
await assert.rejects(changeMsg("edit", 6));
await as(9);
console.log("Message ownership, broadcast, revision and reply checks passed");
const remove = (a, t, n, k = "Student") =>
  db.exec(`select remove_unused(${id(a)},'${k}',${id(t)},'${n}')`);
await assert.rejects(remove(1, 10, "Unused"));
await assert.rejects(db.exec("select * from account_identity('second')"));
await db.exec(
  `reset role;insert into batches values(${id(10)},${id(1)},'Empty',${id(3)},'{Mon}','08:00');set role service_role`,
);
await manage(9, 10, { login: "unused2" });
await assert.rejects(remove(2, 10, "Unused"));
await assert.rejects(remove(9, 10, "Unused"));
await assert.rejects(remove(1, 10, "Incorrect"));
await assert.rejects(remove(1, 8, "Trainee"), /foreign key/);
await assert.rejects(remove(0, 1, "Morning", "Batch"), { code: "23503" });
await remove(1, 10, "Unused");
await remove(0, 10, "Empty", "Batch");
await db.exec("reset role");
await count("users where id=" + id(10), 0);
await count("batches where id=" + id(10), 0);
console.log(
  "Shared roster, private recipients and protected admin deletion passed",
);
await db.exec(readFileSync("supabase/schedules.sql", "utf8"));
const sendNotice = (actor, audience, recipient = null, branch = 1) =>
  db.exec(`insert into announcements(title,body,created_by,scope,target_id,audience,recipient_id)
    values('Training','Reminder',${id(actor)},'${branch ? "branch" : "global"}',
      ${branch ? id(branch) : "null"},'${audience}',${recipient ? id(recipient) : "null"})`);
await as(0);
await sendNotice(0, "students", null, null);
await as(1);
await sendNotice(1, "masters");
await assert.rejects(sendNotice(1, "person", 6));
await assert.rejects(sendNotice(1, "students", null, 2));
await as(9);
await sendNotice(9, "assigned");
await sendNotice(9, "person", 8);
await assert.rejects(sendNotice(9, "everyone"));
await assert.rejects(sendNotice(9, "person", 6));
await as(3);
await count("announcements", 1);
await as(8);
await count("announcements", 3);
await assert.rejects(sendNotice(8, "person", 9));
await as(6);
await count("announcements", 1);
const move = (student, times = '{"Mon":"06:00","Wed":"17:30"}') =>
  db.exec(`select save_batch_with_students(null,${id(1)},'Mixed hours',array[${id(3)}::uuid],
    '{Mon,Wed}', '06:00','${times}', jsonb_build_object(${id(student)}::text,${id(1)}::text))`);
await as(3);
await assert.rejects(move(8));
await as(1);
await assert.rejects(move(6));
await assert.rejects(move(8, '{"Mon":"08:00"}'));
await count("batches", 1);
await move(8);
await assert.rejects(move(8));
await count("batches", 2);
await count("batches where day_times->>'Wed'='17:30'", 1);
await as(8);
await count("attendance", 1);
await count("belt_history", 2);
await count("announcements where audience='assigned'", 0);
await as(9);
await count("student_profiles where user_id=" + id(8), 0);
console.log(
  "Notice audiences, schedule validation and transactional roster moves passed",
);
// One multi-row insert must stay private and roll back as a unit.
await as(1);
const publish = (second) =>
  db.query(`
  insert into announcements(title,body,created_by,scope,target_id,audience,recipient_id)
  values ('Class reminder','Hello',${id(1)},'branch',${id(1)},'person',${id(3)}),
         ('Class reminder','Hello',${id(1)},'branch',${id(1)},'person',${id(second)})
  returning id, created_at`);
const reminder = "announcements where title='Class reminder'";
await assert.rejects(publish(6));
await count(reminder, 0);
const sent = await publish(8);
assert.equal(sent.rows.length, 2);
assert.deepEqual(sent.rows[0].created_at, sent.rows[1].created_at);
await as(3);
await count(reminder, 1);
await as(8);
await count(reminder, 1);
await as(9);
await count(reminder, 0);
console.log("Multi-recipient visibility and atomic delivery passed");
await db.exec("reset role");
await db.exec(readFileSync("supabase/sessions.sql", "utf8"));
await as(3);
const lessonBatch = "(select id from batches where name='Mixed hours')";
const quick = (batch) =>
  db.query(
    `select edit_class(${batch},null,null,current_date,'21:30',true,false,null) id`,
  );
await assert.rejects(quick(id(2)));
await assert.rejects(db.exec(`select personal_login(${id(3)},'newlogin')`));
const key = "'" + (await quick(lessonBatch)).rows[0].id + "'";
const sessionMark = (version, prior, status) =>
  db.exec(
    `select mark_class(${lessonBatch},current_date,${key},${version},'${JSON.stringify([{ student_id: id(8).slice(1, -1), prior, status }])}')`,
  );
const another = await db.query(
  `select edit_class(${lessonBatch},null,current_date,current_date,'07:00',false,false,null) id`,
);
const first = "'" + another.rows[0].id + "'";
await db.exec(
  `select mark_class(${lessonBatch},current_date,${first},1,'${JSON.stringify([{ student_id: id(8).slice(1, -1), prior: null, status: "present" }])}')`,
);
const totals = async () =>
  (
    await db.query(
      `select class_summary(current_date,current_date,null,${lessonBatch},null,'day')->'points' as pts`,
    )
  ).rows[0].pts[0];
await sessionMark(1, null, "absent");
await as(1);
assert.equal((await totals()).total, 1);
await as(3);
await assert.rejects(sessionMark(1, "absent", "present"));
await sessionMark(2, "absent", "present");
await count("roll_changes", 1);
await as(8);
await count("attendance", 3);
await count("roll_changes", 0);
await assert.rejects(quick(lessonBatch));
await as(1);
const summary = async () =>
  (
    await db.query(
      "select class_summary(current_date,current_date,null,null,null,'day') s",
    )
  ).rows[0].s;
assert.ok((await summary()).points.length);
assert.equal((await totals()).total, 2);
await as(2);
assert.equal((await summary()).masters, null);
await as(3);
await db.exec(
  `select edit_class(${lessonBatch},${key},null,current_date,'21:30',true,true,3)`,
);
await assert.rejects(sessionMark(4, "present", "absent"));
await as(1);
assert.equal((await totals()).total, 1);
await as(3);
await db.exec(`select change_roster(${id(8)},${lessonBatch},null)`);
await as(8);
await count("student_profiles where batch_id is null", 1);
await count("attendance", 3);
await as(3);
await count("available_students()", 1);
await assert.rejects(db.exec(`select change_roster(${id(8)},null,${id(2)})`));
await db.exec(`select change_roster(${id(8)},null,${lessonBatch})`);
console.log(
  "Class sessions, corrections, scoped access and roster changes passed",
);
await db.exec(
  `select edit_schedule(${lessonBatch},'Mixed hours','{Mon,Tue}','07:00',null)`,
);
await assert.rejects(
  db.exec(`select edit_schedule(${id(2)},'Invalid','{Tue}','07:00',null)`),
);
await as(1);
await db.exec(
  `reset role; update student_profiles set last_grading_date=current_date-1 where user_id=${id(8)}`,
);
await as(1);
await db.exec(
  `select promote_batch(${lessonBatch},current_date,jsonb_build_object(${id(8)}::text,(select grade from student_profiles where user_id=${id(8)})))`,
);
await count(
  "belt_history where instructors is not null and cardinality(instructors)=1",
  1,
);
await db.exec("reset role");
await db.exec(readFileSync("supabase/activity.sql", "utf8"));
await as(3);
const added = await db.query(
  `select schedule_extra(${lessonBatch},current_date,'18:09',false,true) id`,
);
const extra = "'" + added.rows[0].id + "'";
const markExtra = () =>
  db.exec(
    `select mark_class(${lessonBatch},current_date,${extra},1,'${JSON.stringify([{ student_id: id(8).slice(1, -1), prior: null, status: "present" }])}')`,
  );
await markExtra();
const erase = (version) =>
  db.exec(`select delete_class(${extra},${version},'DELETE')`);
const activity = async () =>
  (
    await db.query(
      "select training_activity(current_date,current_date,null,null,null) a",
    )
  ).rows[0].a.sessions;
assert(
  (await activity()).some((c) => c.id === added.rows[0].id && c.present === 1),
);
await as(8);
await count("announcements where body like '%18:09%'", 1);
assert.equal((await activity()).length, 0);
await assert.rejects(erase(2));
await as(6);
await count("announcements where body like '%18:09%'", 0);
await as(4);
await assert.rejects(erase(2));
await assert.rejects(
  db.exec(`select schedule_extra(${id(1)},current_date,'12:00',false,true)`),
);
await as(3);
await assert.rejects(erase(1));
await db.exec(
  `select edit_class(${lessonBatch},${extra},null,current_date,'18:10',false,false,2)`,
);
await count("announcements where body like '%18:10%'", 1);
await erase(3);
await as(8);
await count("announcements where body like '%18:10%'", 0);
await count("attendance where session_id=" + extra, 0);
await count("attendance", 3);
console.log(
  "Scoped session analytics, notices, rescheduling and deletion passed",
);
await db.exec("reset role");
await db.exec(readFileSync("supabase/promotion.sql", "utf8"));
await as(3);
const gradeNow = async () =>
  (await db.query("select grade from student_profiles where user_id=" + id(8)))
    .rows[0].grade;
const before = await gradeNow();
const advance = (from, to) =>
  db.query(
    `select promote_batch(${lessonBatch},current_date,jsonb_build_object(${id(8)}::text,${to === undefined ? from : "jsonb_build_object('from'," + from + ",'to'," + to + ")"})) as event`,
  );
await assert.rejects(advance(before, before));
await assert.rejects(advance(before, 20));
await as(4);
await assert.rejects(advance(before, 19));
await as(3);
const firstStep = (await advance(before)).rows[0].event;
await assert.rejects(advance(before, 19));
const jump = (await advance(before + 1, 19)).rows[0].event;
assert.equal(await gradeNow(), 19);
const reverseStep = (event) => db.query("select undo_grading($1)", [event]);
await assert.rejects(reverseStep(firstStep));
await reverseStep(jump);
assert.equal(await gradeNow(), before + 1);
await reverseStep(firstStep);
assert.equal(await gradeNow(), before);
console.log(
  "Same-day grading, direct rank, permissions and ordered undo passed",
);
// Synthetic bulk run in disposable databases only.
await db.exec(`reset role;
create temporary table sample as select gen_random_uuid() as uid, i from generate_series(1,500) i;
insert into auth.users(id) select uid from sample;
insert into users(id,name,login_id,role,branch_id) select uid,'Student '||i,'sample'||i,'student',${id(1)} from sample;
insert into student_profiles(user_id,batch_id,grade) select uid,${lessonBatch},1 from sample;`);
await as(3);
const bulkGrade = () =>
  db.query(
    `select promote_batch(${lessonBatch},current_date,(select jsonb_object_agg(id::text,1) from users where login_id like 'sample%')) as event`,
  );
const bulkEvent = (await bulkGrade()).rows[0].event;
await count("belt_history where event_id='" + bulkEvent + "'", 500);
await assert.rejects(bulkGrade());
await reverseStep(bulkEvent);
await count(
  "belt_history where reversed and event_id='" + bulkEvent + "'",
  500,
);
console.log("500-student promotion, stale retry and rollback passed");
await db.exec("reset role");
await db.exec(readFileSync("supabase/masters.sql", "utf8"));
await db.exec(readFileSync("supabase/master-rank.sql", "utf8"));
await db.exec(
  `insert into auth.users(id) values(${id(99)});insert into users(id,name,login_id,role,branch_id) values(${id(99)},'Learner','master99','master',${id(1)})`,
);
const enroll = (person) =>
  db.exec(
    `select save_masters_class(null,${id(1)},'Advanced',array[${id(3)}::uuid],'{Mon}','08:00',null,jsonb_build_object(${id(person)}::text,11),'{}')`,
  );
await as(2);
await assert.rejects(enroll(99));
await as(1);
await assert.rejects(enroll(3));
await enroll(99);
await count("student_profiles where grade is null and user_id=" + id(99), 1);
const rank = (from, to) =>
  db.exec("select set_master_rank(" + id(99) + "," + from + "," + to + ")");
await as(2);
await assert.rejects(rank(null, 11));
await as(3);
await assert.rejects(rank(null, 11));
await as(1);
await rank(null, 11);
await assert.rejects(rank(null, 12));
await assert.rejects(rank(11, 10));
await db.exec("select set_master_rank(" + id(3) + ",null,13)");
await count("student_profiles where grade=13 and user_id=" + id(3), 1);
const advanced = "(select id from batches where name='Advanced')";
const markMaster = () =>
  db.exec(
    `select mark_class(${advanced},current_date,null,null,jsonb_build_array(jsonb_build_object('student_id',${id(99)}::text,'status','present')))`,
  );
await as(99);
await count("batches where masters_class", 1);
await assert.rejects(markMaster());
await as(3);
await markMaster();
assert.equal(
  (
    await db.query(
      "select jsonb_array_length(training_by_type(true,current_date,current_date,null,null,null)->'sessions') as n",
    )
  ).rows[0].n,
  1,
);
await db.exec(
  `select promote_batch(${advanced},current_date,jsonb_build_object(${id(99)}::text,11))`,
);
await as(99);
await count("attendance where student_id=" + id(99), 1);
await count("student_profiles where grade=12", 1);
await as(0);
await rank(12, 15);
await as(99);
await count("student_profiles where grade=15", 1);
await count("belt_history where grade=15 and previous=12", 1);
await db.exec(
  `reset role; insert into announcements(id,created_by,title,body,scope,target_id) values(${id(98)},${id(3)},'Practice','Hi','batch',${advanced})`,
);
const removeNotice = () => db.exec("select delete_notice(" + id(98) + ")");
await as(99);
await assert.rejects(removeNotice());
await as(2);
await assert.rejects(removeNotice());
await as(1);
await removeNotice();
await db.exec(
  `select save_masters_class(${advanced},${id(1)},'Advanced',array[${id(3)}::uuid],'{Mon}','08:00',null,'{}',array[${id(99)}::uuid])`,
);
await as(99);
await count("master_enrollments where ended is null", 0);
await count("attendance where student_id=" + id(99), 1);
await db.exec(`reset role;insert into announcements(id,created_by,title,body,scope,target_id,audience,recipient_id) values
(${id(95)},${id(1)},'Group','Testing','branch',${id(1)},'person',${id(99)}),
(${id(96)},${id(1)},'Group','Testing','branch',${id(1)},'person',${id(3)}),
(${id(97)},${id(0)},'Global','Testing','global',null,'everyone',null)`);
await as(1);
await assert.rejects(db.exec("select delete_notice(" + id(97) + ")"));
await db.exec("select delete_notice(" + id(95) + ")");
await as(0);
await count("announcements where title='Group' and body='Testing'", 0);
await db.exec("select delete_notice(" + id(97) + ")");
console.log("Masters training and notice permissions passed");
await db.exec("reset role");
await db.exec(readFileSync("supabase/required-dan.sql", "utf8"));
await count("student_profiles where user_id=" + id(4) + " and grade=10", 1);
await count("student_profiles where user_id=" + id(99) + " and grade=15", 1);
await db.exec("insert into auth.users(id) values(" + id(100) + ")");
const createMaster = (grade) =>
  db.query("select manage_account($1,$2,'Master',$3,true)", [
    id(1).slice(1, -1),
    id(100).slice(1, -1),
    JSON.stringify({
      name: "New instructor",
      login: "newmaster",
      branch: id(1).slice(1, -1),
      grade,
    }),
  ]);
await assert.rejects(createMaster());
await assert.rejects(createMaster(9));
await assert.rejects(createMaster(20));
await createMaster(14);
await count("student_profiles where user_id=" + id(100) + " and grade=14", 1);
await as(1);
await db.exec("select set_master_rank(" + id(100) + ",14,15)");
await count("student_profiles where user_id=" + id(100) + " and grade=15", 1);
console.log("Required Dan, legacy defaults and profile upgrades passed");
await db.exec("reset role");
await db.exec(readFileSync("supabase/branch-attendance.sql", "utf8"));
const branchLesson = () =>
  db.query(
    `select schedule_extra(${lessonBatch},current_date,'16:43',false,true) id`,
  );
for (const actor of [0, 2, 8]) {
  await as(actor);
  await assert.rejects(branchLesson());
}
await as(1);
const session = (await branchLesson()).rows[0].id;
const adminMark = () =>
  db.query(
    `select mark_class(${lessonBatch},current_date,$1,1,jsonb_build_array(jsonb_build_object('student_id',${id(8)}::text,'status','present')))`,
    [session],
  );
await as(2);
await assert.rejects(adminMark());
await as(1);
await adminMark();
await count(
  "attendance where session_id='" + session + "' and marked_by=" + id(1),
  1,
);
await db.query(
  `select edit_class(${lessonBatch},$1,null,current_date,'16:44',false,true,2)`,
  [session],
);
const deleteLesson = () =>
  db.query("select delete_class($1,3,'DELETE')", [session]);
await as(2);
await assert.rejects(deleteLesson());
await as(1);
await deleteLesson();
assert(
  (await db.query("select id from belt_history where reason='Correction'")).rows
    .length,
);
await as(8);
await count("belt_history where reversed or reason='Correction'", 0);
console.log("Local class control and private corrections passed");
await db.exec("reset role");
await db.exec(readFileSync("supabase/home.sql", "utf8"));
await db.exec("set role anon");
await assert.rejects(db.query("select dojo_home()"));
for (const actor of [0, 1, 2, 3, 8]) {
  await as(actor);
  const snapshot = (await db.query("select dojo_home() as home")).rows[0].home;
  for (const [key, table] of Object.entries({
    branches: "branches",
    batches: "batches",
    enrollments: "master_enrollments",
    logs: "activity_log",
  })) {
    const order = key === "logs" ? "created_at desc,id limit 5" : "id";
    const direct = (
      await db.query("select id from " + table + " order by " + order)
    ).rows;
    assert.deepEqual(
      snapshot[key].map((row) => row.id),
      direct.map((row) => row.id),
    );
  }
}
console.log("Home matches RLS for all roles, anonymous access denied");
if (parallel) await parallel.race({ db, id, as, branchLesson, lessonBatch });
else await db.close();
