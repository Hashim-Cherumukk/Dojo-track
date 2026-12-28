import { grades } from "./training";
import { team } from "./controls";
import { useConfirm, discard } from "./Confirm";
import React, { useState } from "react";
import { client, list, readMarks } from "./api";
import { days, today, iso, offset, rate } from "./data";
import { Schedule, classTime } from "./Schedule";
import { OnDemand, useQuery } from "./OnDemand";
import {
  Plus,
  CalendarClock,
  ChevronRight,
  ChevronLeft,
  Clock,
  Trash2,
  X,
  Pencil,
} from "lucide-react";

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
export const label = (c) =>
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
          className="primary"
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
function Sheet({ title, close, children, problem }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="classSheet" onCancel={close}>
      <div className="between">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {problem && (
        <p role="alert" className="loss">
          {problem}
        </p>
      )}
      {children}
    </dialog>
  );
}
export function useDeleteClass(save, batches) {
  const ask = useConfirm();
  return async (c) => {
    const title =
      (batches.find((b) => b.id === c.batch_id)?.name || "Class") +
      " · " +
      c.day +
      " · " +
      c.starts.slice(0, 5);
    const yes = await ask(
      "Delete class?",
      title +
        "\n\nPermanently delete this session, its attendance, corrections and linked notice. The recurring schedule stays in place. To keep the records, cancel the class instead.",
      "Delete class",
      { danger: true, typed: true },
    );
    if (!yes) return false;
    return save("Class deleted", async () => {
      await rpc("delete_class", {
        session_key: c.id,
        revision: c.version,
        confirmation: "DELETE",
      });
    });
  };
}
function SessionForm({ c, batches, save, done, close, busy }) {
  const ask = useConfirm();
  const deleteClass = useDeleteClass(save, batches);
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      action = e.nativeEvent.submitter?.value,
      cancel = action === "cancel",
      now = action === "now";
    if (
      cancel &&
      !(await ask(
        "Cancel this class?",
        "Attendance will be excluded from statistics. You can restore the class and its marks later.",
        "Cancel class",
        { danger: true },
      ))
    )
      return;
    const target = form.get("target") || c.batch_id,
      lesson = now ? iso() : form.get("date");
    const args = {
      target,
      lesson,
      at_time: now ? new Date().toTimeString().slice(0, 5) : form.get("time"),
      elective: form.has("optional"),
    };
    save(
      cancel
        ? "Class cancelled"
        : form.has("notify")
          ? "Class saved and notice sent"
          : "Class saved",
      async () => {
        const id = c.quick
          ? await rpc("schedule_extra", {
              ...args,
              notify_batch: form.has("notify"),
            })
          : await rpc("edit_class", {
              ...args,
              session_key: c.id || null,
              original: c.origin || null,
              cancel,
              revision: c.version || null,
            });
        done(target, lesson, id);
      },
    );
  }
  return (
    <form onSubmit={submit}>
      {c.quick ? (
        <label>
          Batch
          <select name="target" defaultValue={c.batch_id}>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <b>
          {batches.find((b) => b.id === c.batch_id)?.name} · {status(c)}
        </b>
      )}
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
      <p>Only students who attend an optional class have it counted.</p>
      {c.quick && (
        <label className="customSchedule">
          <input type="checkbox" name="notify" />
          Send a notice to this batch
        </label>
      )}
      <button className="primary" disabled={busy}>
        {c.cancelled
          ? "Restore class"
          : c.quick
            ? "Schedule class"
            : "Save changes"}
      </button>
      {c.quick && (
        <button value="now" disabled={busy} formNoValidate>
          <Clock />
          Take now · use current time
        </button>
      )}
      {!c.quick && !c.cancelled && (
        <button value="cancel" disabled={busy}>
          Cancel class
        </button>
      )}
      {c.id && (
        <button
          type="button"
          className="dangerBtn"
          disabled={busy}
          onClick={async () => {
            if (await deleteClass(c)) done(c.batch_id, c.day);
          }}
        >
          <Trash2 />
          Delete class
        </button>
      )}
    </form>
  );
}
// Enrollment may change while an instructor keeps the app open.
async function masterRoster(batch, signal) {
  const entries = await list(
    "master_enrollments",
    (q) => q.eq("batch_id", batch).is("ended", null),
    signal,
    "id,user_id,started,users(id,name,student_profiles(grade,current_belt))",
  );
  return entries
    .map(({ users: person, started, user_id }) => {
      if (!person || person.id !== user_id)
        throw Error("Incomplete enrollment");
      const profile = Array.isArray(person.student_profiles)
        ? person.student_profiles[0]
        : person.student_profiles;
      return {
        id: user_id,
        name: person.name,
        batch,
        started,
        grade: profile?.grade,
        belt: profile?.current_belt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function Classes({
  branchMode = false,
  batches,
  students,
  save,
  initial,
  Mat,
  revision,
  dirty,
  busy,
  userId,
  problem,
  resetError,
}) {
  const storageKey = "dojo.batch." + userId;
  const scheduled = batches.filter((b) =>
    b.days.includes(days[new Date().getDay()]),
  );
  const pool = scheduled.length ? scheduled : batches;
  const [batch, B] = useState(
      initial?.batch_id ||
        pool.find((b) => b.id === localStorage.getItem(storageKey))?.id ||
        pool[0]?.id,
    ),
    [date, D] = useState(initial?.day || today),
    [key, K] = useState(initial?.id || ""),
    [mode, M] = useState(
      initial?.quick ? "quick" : initial?.edit ? "edit" : "",
    ),
    [refresh, R] = useState(0),
    [search, Q] = useState("");
  const b = batches.find((x) => x.id === batch);
  const ask = useConfirm();
  function safe() {
    return !dirty.current || discard(ask);
  }
  function choose(target, day, id) {
    localStorage.setItem(storageKey, target);
    B(target);
    D(day);
    K(id || "");
    M("");
    R((n) => n + 1);
    Q("");
    dirty.current = false;
    resetError();
  }
  async function change(target, day, id) {
    if (await safe()) choose(target, day, id);
  }
  async function open(next) {
    if (await safe()) {
      dirty.current = false;
      resetError();
      M(next);
    }
  }
  function close() {
    M("");
    resetError();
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
  const { data: members, pending: loadingMembers } = useQuery(
    b?.masters_class && resource ? "enrolled/" + resource : null,
    (signal) => masterRoster(batch, signal),
  );
  const roll = b?.masters_class ? members || [] : students;
  const eligible = roll.filter(
    (person) =>
      person.batch === batch && (!person.started || person.started <= date),
  );
  if (!b) return <section>No assigned batches.</section>;
  const classes = sessionsFor(b, date, rows || []),
    c =
      classes.find((x) => (x.id || "") === key) ||
      classes.find((x) => !x.cancelled && x.origin === date) ||
      classes.find((x) => !x.cancelled) ||
      classes[0];
  if (key && !pending && c?.id !== key)
    return (
      <section>
        <p>
          This session was moved or deleted. Reload the date before editing.
        </p>
        <button onClick={() => choose(batch, date)}>Reload sessions</button>
      </section>
    );
  const size = eligible.length;
  function shift(n) {
    const d = new Date(date + "T12:00");
    d.setDate(d.getDate() + n);
    change(batch, iso(d));
  }
  return (
    <>
      <section className="rollHead">
        <div className="daySwitch">
          <button
            aria-label="Previous date"
            disabled={!date}
            onClick={() => shift(-1)}
          >
            <ChevronLeft />
          </button>
          <input
            type="date"
            aria-label="Class date"
            value={date}
            onChange={(e) => change(batch, e.target.value)}
          />
          <button
            aria-label="Next date"
            disabled={!date}
            onClick={() => shift(1)}
          >
            <ChevronRight />
          </button>
          {date !== today && (
            <button onClick={() => change(batch, today)}>Today</button>
          )}
        </div>
        {batches.length > 5 && (
          <input
            placeholder="Find a batch"
            value={search}
            onChange={(e) => Q(e.target.value)}
          />
        )}
        {batches.length > 1 && (
          <div className="batchStrip">
            {batches
              .filter((x) =>
                x.name.toLowerCase().includes(search.toLowerCase()),
              )
              .map((x) => (
                <button
                  key={x.id}
                  aria-pressed={batch === x.id}
                  onClick={() => change(x.id, date)}
                >
                  {x.name}
                </button>
              ))}
          </div>
        )}
        <div className="between">
          <div>
            <h2>{b.name}</h2>
            <p>
              {loadingMembers ? "…" : size}{" "}
              {b?.masters_class
                ? size === 1
                  ? "Master"
                  : "Masters"
                : size === 1
                  ? "student"
                  : "students"}
            </p>
          </div>
          <div className="tools">
            <button
              className="primary"
              disabled={!date || busy}
              onClick={() => open("quick")}
            >
              <Plus />
              Quick Class
            </button>
            {!branchMode && (
              <button aria-label="Manage batch" onClick={() => open("batch")}>
                <CalendarClock />
                Manage
              </button>
            )}
          </div>
        </div>
        {pending ||
          (!date ? null : c ? (
            <div className="sessionSelect">
              <select
                aria-label="Session"
                value={c.id || ""}
                onChange={(e) => change(batch, date, e.target.value)}
              >
                {classes.map((x) => (
                  <option key={x.id || "scheduled"} value={x.id || ""}>
                    {label(x)}
                  </option>
                ))}
              </select>
              <button aria-label="Manage class" onClick={() => open("edit")}>
                <Pencil />
              </button>
            </div>
          ) : (
            <p>
              No session on this date. Start a Quick Class to take attendance.
            </p>
          ))}
        {date && c?.cancelled && (
          <p>This class was cancelled. Restore it to take attendance.</p>
        )}
        {date > today && !c?.cancelled && (
          <p>Attendance opens on the class date.</p>
        )}
        {b.masters_class && date && (
          <div className="mt-3">
            {loadingMembers || (
              <>
                {!members?.length ? (
                  <p>
                    No Masters enrolled. A dojo admin can add Masters from
                    Batches.
                  </p>
                ) : !size ? (
                  <p>
                    Enrollment starts on{" "}
                    {members.map((m) => m.started).sort()[0]}. Choose a later
                    class date.
                  </p>
                ) : null}
                {members?.length > 0 && (
                  <details open={!c || c.cancelled || date > today || !size}>
                    <summary className="cursor-pointer py-2">
                      Enrolled Masters · {members.length}
                    </summary>
                    {members.map((m) => (
                      <div key={m.id} className="between py-2">
                        <b>{m.name}</b>
                        <small>
                          {m.started > date
                            ? "Starts " + m.started
                            : grades[m.grade - 1]?.name || m.belt}
                        </small>
                      </div>
                    ))}
                  </details>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change(batch, date, key)}
                >
                  Refresh roster
                </button>
              </>
            )}
          </div>
        )}
      </section>
      {mode && (mode !== "edit" || (!pending && c)) && (
        <Sheet
          title={
            mode === "quick"
              ? "Quick Class"
              : mode === "batch"
                ? "Manage batch"
                : "Manage class"
          }
          {...{ close, problem }}
        >
          {mode === "batch" ? (
            <Manage {...{ b, students, batches, save, revision, close }} />
          ) : (
            <SessionForm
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
              {...{ batches, save, close, busy }}
              done={choose}
            />
          )}
        </Sheet>
      )}
      {!mode &&
        !pending &&
        !loadingMembers &&
        (!b.masters_class || size > 0) &&
        c &&
        !c.cancelled &&
        date <= today && (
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
                {...{
                  batch,
                  date,
                  students: eligible,
                  attendance,
                  save,
                  c,
                  dirty,
                  busy,
                }}
                mastersClass={b.masters_class}
                done={() => choose(batch, date, c.id)}
              />
            )}
          </OnDemand>
        )}
    </>
  );
}
export function HistoryDetails({ c }) {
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
  const ask = useConfirm();
  async function move(s, remove) {
    const ok = remove
      ? await ask(
          "Remove student?",
          s.name +
            " will leave " +
            b.name +
            ". Their account, grades and attendance will be kept.",
          "Remove student",
          { danger: true },
        )
      : await ask(
          "Add student?",
          s.name +
            " will join " +
            b.name +
            "." +
            (s.batch
              ? " They will leave " +
                batches.find((x) => x.id === s.batch)?.name +
                "."
              : ""),
          "Add student",
        );
    if (!ok) return;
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
      {b.masters_class ? (
        <p>Ask a dojo admin to change Masters Class enrollment.</p>
      ) : (
        <>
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
      )}
    </>
  );
}

export function BranchRoll({ sessions, masters, history, ...props }) {
  const { batches, students, dirty, initial, busy } = props;
  const [selected, pick] = useState(initial?.batch_id ? initial : null),
    [kind, type] = useState(""),
    [query, search] = useState("");
  const ask = useConfirm();
  if (selected)
    return (
      <>
        <div className="between">
          <button
            disabled={busy}
            onClick={async () => {
              if (!dirty.current || (await discard(ask))) {
                dirty.current = false;
                pick(null);
                props.resetError();
              }
            }}
          >
            ‹ All batches
          </button>
        </div>
        <Classes {...props} initial={selected} branchMode />
      </>
    );
  const filtered = batches.filter(
    (b) =>
      (!kind ||
        b.masters_class === (kind === "masters") ||
        (!b.masters_class && kind === "students")) &&
      [b.name, team(b, masters)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const lessons = filtered
    .flatMap((b) =>
      sessionsFor(b, today, sessions)
        .filter((c) => !c.cancelled)
        .map((c) => ({ c, b })),
    )
    .sort((a, b) => a.c.starts.localeCompare(b.c.starts));
  const done = lessons.filter((x) => x.c.completed).length;
  const card = (
    b,
    c,
    count = students.filter((s) => s.batch === b.id).length,
  ) => (
    <button
      className="batchCard"
      key={c?.id || b.id}
      onClick={() => pick(c || { batch_id: b.id, day: today })}
    >
      <span>
        <strong>{b.name}</strong>
        <small>
          {team(b, masters)} · {count} {b.masters_class ? "Master" : "student"}
          {count === 1 ? "" : "s"}
        </small>
        {!c && <small>{b.days.join(" · ")}</small>}
      </span>
      {c && (
        <span>
          <strong>{c.starts.slice(0, 5)}</strong>
          <small className={c.completed ? "pill Present" : "pill"}>
            {c.completed ? "Completed" : "Pending"}
          </small>
        </span>
      )}
      <ChevronRight />
    </button>
  );
  return (
    <>
      <section className="branchFilters">
        <div className="classTypeSwitch">
          {[
            ["", "All"],
            ["students", "Students"],
            ["masters", "Masters"],
          ].map(([value, text]) => (
            <button
              key={value}
              aria-pressed={kind === value}
              onClick={() => type(value)}
            >
              {text}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Search batch or instructor"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </section>
      <section>
        <div className="between">
          <h2>Today’s classes</h2>
          <button onClick={history}>History</button>
        </div>
        {lessons.length ? (
          <>
            <p>
              {done} of {lessons.length} completed
            </p>
            <progress
              className="classProgress"
              value={done}
              max={lessons.length}
              aria-label="Classes completed"
            />
            {lessons.map(({ b, c }) => card(b, c))}
          </>
        ) : (
          <p>No matching classes scheduled today.</p>
        )}
      </section>
      <section>
        <h2>All batches · {filtered.length}</h2>
        <p>Select a batch to mark attendance or start a quick class.</p>
        {filtered.map((b) => card(b))}
      </section>
    </>
  );
}
