// Optional integration test. Requires pg, initdb and pg_ctl. Never connects
// to a supplied database. Each run creates its own private Unix socket.
import pg from "pg";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
const host = mkdtempSync("/tmp/dojo-roll-");
const dir = host + "/data";
const options = { host, port: 5438, database: "postgres", user: "fixture" };
export async function start() {
  execFileSync("initdb", [
    "-D",
    dir,
    "-U",
    "fixture",
    "-A",
    "trust",
    "--no-locale",
    "-E",
    "UTF8",
  ]);
  execFileSync("pg_ctl", [
    "-D",
    dir,
    "-l",
    host + "/server.log",
    "-o",
    "-k " + host + " -c listen_addresses='' -p 5438",
    "start",
  ]);
  process.once("exit", () => {
    execFileSync("pg_ctl", ["-D", dir, "-m", "fast", "stop"]);
    rmSync(host, { recursive: true, force: true });
  });
  const db = new pg.Client(options);
  await db.connect();
  db.exec = db.query.bind(db);
  return db;
}
export async function race({ db, id, as, branchLesson, lessonBatch }) {
  await as(1);
  const concurrentSession = (await branchLesson()).rows[0].id;
  const devices = await Promise.all(
    Array.from({ length: 8 }, async (_, n) => {
      const connection = new pg.Client(options);
      await connection.connect();
      await connection.query(
        "set role authenticated;set test.uid=" + id(n % 2 ? 1 : 3),
      );
      return connection;
    }),
  );
  try {
    const saveAll = async (revision, prior) => {
      const result = await Promise.allSettled(
        devices.map((device, i) =>
          device.query(
            "select mark_class(" + lessonBatch + ",current_date,$1,$2,$3)",
            [
              concurrentSession,
              revision,
              JSON.stringify([
                {
                  student_id: id(8).slice(1, -1),
                  status: i % 2 ? "present" : "absent",
                  prior,
                },
              ]),
            ],
          ),
        ),
      );
      const failures = result.filter((x) => x.status === "rejected");
      console.log(
        "Concurrent saves:",
        result.length - failures.length,
        "success",
        failures.map((x) => x.reason.code),
      );
      assert.equal(failures.length, 7);
      assert(failures.every((x) => x.reason.code === "PT409"));
      const roll = await db.query(
        "select a.status,c.version from attendance a join class_sessions c on c.id=a.session_id where c.id=$1",
        [concurrentSession],
      );
      assert.equal(roll.rows.length, 1);
      assert.equal(roll.rows[0].version, revision + 1);
      return roll.rows[0].status;
    };
    const prior = await saveAll(1, null);
    await saveAll(2, prior);
  } finally {
    await Promise.all(devices.map((c) => c.end()));
    await db.end();
  }
}
