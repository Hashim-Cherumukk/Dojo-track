import React, { useState } from "react";
import { client, list, readMarks } from "./api";
import { days, today, iso, offset, rate } from "./data";
import { Schedule, classTime } from "./Schedule";
import { OnDemand, useQuery } from "./OnDemand";
import { Plus, CalendarClock, ChevronRight } from "lucide-react";

export async function rpc(name, args, signal) {
  const request = client.rpc(name, args);
  const { error, data } = await (signal
    ? request.abortSignal(signal)
    : request);
  if (error)
    throw Error(
      error.code === "23505"
        ? "That time is already booked. Choose another time."
        : error.code === "PT409"
          ? "Attendance changed. Reload and check the latest roll."
          : error.message,
    );
  return data;
}
export function sessionsFor(batch, date, rows) {
  if (!batch || !date) return [];
  const day = days[new Date(date + "T12:00").getDay()];
  const actual = rows.filter((c) => c.batch_id === batch.id && c.day === date);
  if (
    !actual.some(
      (x) => !x.cancelled && x.starts.slice(0, 5) === classTime(batch, day),
    ) &&
    batch.days.includes(day) &&
    !rows.some((c) => c.batch_id === batch.id && c.origin === date)
  ) {
    actual.push({
      batch_id: batch.id,
      origin: date,
      day: date,
      starts: classTime(batch, day),
    });
  }
  return actual.sort((a, b) => a.starts.localeCompare(b.starts));
}
export function upcoming(batch, rows) {
  if (!batch) return;
  const regular = Array.from({ length: 29 }, (_, i) => offset(i)).flatMap((d) =>
    sessionsFor(batch, d, rows),
  );
  return regular.find(
    (c) =>
      !c.cancelled &&
      !c.completed &&
      new Date(c.day + "T" + c.starts) > new Date(),
  );
}
const status = (c) =>
  c.cancelled
    ? "Cancelled"
    : c.completed
      ? "Completed"
      : new Date(c.day + "T" + c.starts) > new Date()
        ? "Upcoming"
        : "Attendance pending";
const label = (c) =>
  c.starts.slice(0, 5) +
  " · " +
  (c.origin ? "Scheduled" : "Extra") +
  (c.optional ? " · Optional" : "") +
  " · " +
  status(c);
export function Today({ batches, sessions, start, marks }) {
  const classes = batches
    .flatMap((b) => sessionsFor(b, today, sessions).map((c) => ({ b, c })))
    .sort((a, b) => a.c.starts.localeCompare(b.c.starts));
  return (
    <section>
      <div className="between">
        <h2>Today’s classes</h2>
        <button
          disabled={!batches.length}
          onClick={() => start({ quick: true })}
        >
          <Plus />
          Quick Class
        </button>
      </div>
      {classes.map(({ b, c }) => (
        <button
          key={c.id || b.id}
          className="classLine"
          onClick={() => start(c)}
        >
          <span>
            <b>{b.name}</b>
            <small>
              {label(c)}{" "}
              {c.completed &&
                !c.cancelled &&
                rate(marks.filter((m) => m.session === c.id))}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {!classes.length && <p>No classes scheduled.</p>}
    </section>
  );
}
function SessionForm({ c, save, done, close }) {
  function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      cancel = e.nativeEvent.submitter.value === "cancel";
    if (
      cancel &&
      !window.confirm(
        "Cancel this class? Existing marks will be preserved and excluded from attendance.",
      )
    )
      return;
    const lesson = form.get("date");
    save(cancel ? "Class cancelled" : "Class saved", async () => {
      const id = await rpc("edit_class", {
        target: c.batch_id,
        session_key: c.id || null,
        original: c.origin || null,
        lesson,
        at_time: form.get("time"),
        elective: form.has("optional"),
        cancel,
        revision: c.version || null,
      });
      done(lesson, id);
    });
  }
  return (
    <form onSubmit={submit}>
      <h3>{c.quick ? "Quick Class" : "Edit class"}</h3>
      <div className="fields">
        <label>
          Class date
          <input
            type="date"
            name="date"
            defaultValue={c.day}
            max={c.completed ? today : undefined}
            required
          />
        </label>
        <label>
          Start time
          <input
            type="time"
            name="time"
            defaultValue={c.starts.slice(0, 5)}
            required
          />
        </label>
      </div>
      <label className="customSchedule">
        <input type="checkbox" name="optional" defaultChecked={c.optional} />
        Optional attendance
      </label>
      <p>Optional classes count only when attended.</p>
      <div className="tools">
        <button className="primary">
          {c.cancelled
            ? "Restore class"
            : c.quick
              ? "Start class"
              : "Save changes"}
        </button>
        {!c.quick && !c.cancelled && (
          <button value="cancel">Cancel class</button>
        )}
        <button type="button" onClick={close}>
          Back
        </button>
      </div>
    </form>
  );
}
export function Classes({
  batches,
  students,
  save,
  initial,
  Mat,
  masters,
  revision,
}) {
  const [batch, B] = useState(initial?.batch_id || batches[0]?.id),
    [date, D] = useState(today),
    [key, K] = useState(initial?.id || ""),
    [mode, M] = useState(initial?.quick ? "quick" : ""),
    [refresh, R] = useState(0);
  const b = batches.find((x) => x.id === batch);
  function choose(day, id) {
    D(day);
    K(id || "");
    M("");
    R((n) => n + 1);
  }
  const resource = batch && date && [batch, date, refresh].join("/");
  const { data: rows, pending } = useQuery(resource, (signal) =>
    list(
      "class_sessions",
      (q) =>
        q.eq("batch_id", batch).or("day.eq." + date + ",origin.eq." + date),
      signal,
    ),
  );
  if (!b) return <section>No assigned batches.</section>;
  const classes = sessionsFor(b, date, rows || []),
    c =
      classes.find((x) => (x.id || "") === key) ||
      classes.find((x) => !x.cancelled) ||
      classes[0];
  return (
    <>
      <section>
        <div className="fields">
          <label>
            Batch
            <select
              value={batch}
              onChange={(e) => {
                B(e.target.value);
                choose(date);
                if (mode === "quick" || mode === "batch") M(mode);
              }}
            >
              {batches.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Class date
            <input
              type="date"
              value={date}
              onChange={(e) => choose(e.target.value)}
            />
          </label>
        </div>
        <div className="tools">
          <button onClick={() => M("quick")} disabled={!date}>
            <Plus />
            Quick Class
          </button>
          <button onClick={() => M("batch")}>
            <CalendarClock />
            Manage batch
          </button>
        </div>
        {mode === "batch" ? (
          <Manage
            key={batch}
            {...{ b, students, batches, save, revision }}
            close={() => M("")}
          />
        ) : (
          pending ||
          (!date ? null : mode === "quick" || (mode === "edit" && c) ? (
            <SessionForm
              key={mode + batch + date}
              c={
                mode === "quick"
                  ? {
                      quick: true,
                      day: date,
                      batch_id: batch,
                      optional: true,
                      starts: new Date().toTimeString(),
                    }
                  : c
              }
              save={save}
              done={choose}
              close={() => M("")}
            />
          ) : c ? (
            <>
              <label>
                Session
                <select value={c.id || ""} onChange={(e) => K(e.target.value)}>
                  {classes.map((x) => (
                    <option key={x.id || "regular"} value={x.id || ""}>
                      {label(x)}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => M("edit")}>
                {c.cancelled ? "Restore class" : "Edit or cancel class"}
              </button>
            </>
          ) : (
            <p>
              No session on this date. Start a Quick Class to take attendance.
            </p>
          ))
        )}
      </section>
      {!mode && !pending && c && !c.cancelled && date <= today && (
        <OnDemand
          resource={resource + "/" + c.id}
          load={(signal) =>
            c.id
              ? readMarks((q) => q.eq("session_id", c.id), signal)
              : Promise.resolve([])
          }
        >
          {(attendance) => (
            <Mat
              key={resource + "/" + c.id}
              {...{ batch, date, students, attendance, save, c }}
              done={() => choose(date, c.id)}
            />
          )}
        </OnDemand>
      )}
      <ClassHistory key={batch} {...{ batch, masters, choose, revision }} />
    </>
  );
}
export function ClassHistory({ batch, masters, choose, revision }) {
  const [month, set] = useState(today.slice(0, 7));
  return (
    <section>
      <h2>Class history</h2>
      <input
        type="month"
        aria-label="History month"
        value={month}
        onChange={(e) => set(e.target.value)}
      />
      {month && (
        <OnDemand
          resource={batch + month + revision}
          load={(signal) =>
            list(
              "class_sessions",
              (q) =>
                q
                  .eq("batch_id", batch)
                  .gte("day", month + "-01")
                  .lt(
                    "day",
                    iso(new Date(+month.slice(0, 4), +month.slice(5), 1)),
                  ),
              signal,
            )
          }
        >
          {(rows) =>
            rows.length ? (
              rows
                .sort((a, b) =>
                  (b.day + b.starts).localeCompare(a.day + a.starts),
                )
                .map((c) => (
                  <details key={c.id}>
                    <summary>
                      {c.day} · {label(c)}
                    </summary>
                    <p>
                      {masters.find((x) => x.id === c.conductor)?.name ||
                        "Master not recorded"}
                    </p>
                    <HistoryDetails c={c} />
                    {choose && (
                      <button
                        onClick={() => {
                          choose(c.day, c.id);
                          window.scrollTo(0, 0);
                        }}
                      >
                        Open class
                      </button>
                    )}
                  </details>
                ))
            ) : (
              <p>No recorded classes this month.</p>
            )
          }
        </OnDemand>
      )}
    </section>
  );
}
function HistoryDetails({ c }) {
  const [show, S] = useState(false);
  return show ? (
    <OnDemand
      resource={c.id + c.version}
      load={(signal) =>
        Promise.all([
          readMarks((q) => q.eq("session_id", c.id), signal),
          list("roll_changes", (q) => q.eq("session_id", c.id), signal),
        ])
      }
    >
      {([marks, changes]) => (
        <>
          <p>
            {marks.filter((x) => x.status === "Present").length} present ·{" "}
            {marks.length} marked
          </p>
          {changes.map((x) => (
            <p key={x.id}>
              {x.student_name} · {x.previous} → {x.status} · {x.actor} ·{" "}
              {new Date(x.changed_at).toLocaleString()}
            </p>
          ))}
          {!changes.length && <p>No corrections</p>}
        </>
      )}
    </OnDemand>
  ) : (
    <button onClick={() => S(true)}>Attendance & corrections</button>
  );
}
function Manage({ b, students, batches, save, close, revision }) {
  const [search, S] = useState("");
  function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      weekdays = f.getAll("days");
    save("Schedule saved", async () => {
      if (!weekdays.length) throw Error("Select training days.");
      await rpc("edit_schedule", {
        target: b.id,
        label: f.get("name"),
        weekdays,
        common_time: f.get("time") || f.get("time-" + weekdays[0]),
        times: f.has("custom")
          ? Object.fromEntries(weekdays.map((d) => [d, f.get("time-" + d)]))
          : null,
      });
      close();
    });
  }
  function move(s, remove) {
    if (
      !confirm(
        remove
          ? "Remove " +
              s.name +
              " from this batch? Their account and records will remain."
          : "Move " + s.name + " to " + b.name + "?",
      )
    )
      return;
    save("Roster updated", () =>
      rpc("change_roster", {
        student: s.id,
        source_batch: s.batch || null,
        destination: remove ? null : b.id,
      }),
    );
  }
  return (
    <>
      <form onSubmit={submit}>
        <label>
          Batch name
          <input name="name" defaultValue={b.name} required />
        </label>
        <Schedule batch={b} />
        <div className="tools">
          <button className="primary">Save schedule</button>
          <button type="button" onClick={close}>
            Back
          </button>
        </div>
      </form>
      <h3>Manage students</h3>
      <input
        placeholder="Search students"
        value={search}
        onChange={(e) => S(e.target.value)}
      />
      <OnDemand
        resource={"roster" + revision}
        load={(signal) => rpc("available_students", {}, signal)}
      >
        {(waiting) => (
          <div className="rosterList">
            {[...students.filter((x) => x.role === 3), ...waiting]
              .filter((x) =>
                x.name.toLowerCase().includes(search.toLowerCase()),
              )
              .map((s) => (
                <div key={s.id} className="between">
                  <span>
                    {s.name}
                    <small>
                      {batches.find((x) => x.id === s.batch)?.name ||
                        "Unassigned"}
                    </small>
                  </span>
                  <button onClick={() => move(s, s.batch === b.id)}>
                    {s.batch === b.id ? "Remove" : "Add"}
                  </button>
                </div>
              ))}
          </div>
        )}
      </OnDemand>
    </>
  );
}
