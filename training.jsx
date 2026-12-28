import { useConfirm } from "./Confirm";
import { DeleteControl, Crop } from "./controls";
import React, { useState, useEffect, useRef } from "react";
import { Camera, Medal, ArrowRight, FileDown, Printer, X } from "lucide-react";
import { useQuery } from "./OnDemand";
import { client, record, readMarks } from "./api";
import { belts, rate, today, counted } from "./data";
import "./training.css";

const colour = [
  "#e3e6ec",
  "#f6ce27",
  "#3177d6",
  "#8248ab",
  "#188556",
  "#bd8f62",
  "#916348",
  "#71492f",
  "#492a1f",
  ...Array(6).fill("#101621"),
  ...Array(2).fill(
    "repeating-linear-gradient(90deg,#d21b28 0 6px,#fff 6px 12px)",
  ),
  "#d21b28",
  "#d21b28",
];
const ordinal = (n) => n + (["th", "st", "nd", "rd"][n] || "th");
export const grades = colour.map((paint, i) => {
  const rank = i < 9 ? ordinal(9 - i) + " Kyu" : ordinal(i - 8) + " Dan",
    belt = belts[i < 9 ? i : i < 15 ? 9 : i < 17 ? 10 : 11];
  return { id: i + 1, name: rank + " · " + belt, belt, paint, rank };
});
export function Grade({ value, fallback }) {
  const g = grades[value - 1];
  return (
    <span className="rank">
      <span style={{ background: g?.paint || "#ddd" }} />
      {g?.name || fallback || "Unconfirmed"}
    </span>
  );
}
export function suggest(users, name) {
  if (!name?.trim()) return "";
  const prefix =
    name
      .trim()
      .split(/\s+/)[0]
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 30) || "student";
  const taken = new Set(users.map((x) => x.login?.toLowerCase()));
  let n = 1;
  while (taken.has(prefix + String(n).padStart(3, "0"))) n++;
  return prefix + String(n).padStart(3, "0");
}
async function rpc(name, values) {
  const { error } = await client.rpc(name, values);
  if (error) throw Error(error.message);
}
const bucket = () => client.storage.from("dojo-avatars");
// Session-local, shared in-flight reads. Keep blobs only, never DOM URLs.
const photos = new Map();
export function clearPhotos() {
  photos.clear();
}
function readPhoto(id) {
  const now = Date.now(),
    hit = photos.get(id);
  if (hit && hit.until > now) return hit.promise;
  const file = id + ".webp";
  const entry = { until: now + 60000 };
  entry.promise = (async () => {
    const { data, error } = await bucket().list("", { search: file, limit: 1 });
    if (error) throw error;
    if (!data?.some((item) => item.name === file)) return null;
    const result = await bucket().download(file);
    if (result.error) throw result.error;
    return result.data;
  })().catch(() => {
    if (photos.get(id) === entry) photos.delete(id);
    return null;
  });
  photos.delete(id);
  if (photos.size >= 120) photos.delete(photos.keys().next().value);
  photos.set(id, entry);
  return entry.promise;
}
export async function setPhoto(id, file) {
  const filename = id + ".webp";
  const { error } = file
    ? await bucket().upload(filename, file, {
        contentType: "image/webp",
        upsert: true,
        cacheControl: "0",
      })
    : await bucket().remove([filename]);
  if (error) throw Error("Photo could not be saved. Please retry.");
  photos.delete(id);
}
export function Avatar({ x, refresh = 0 }) {
  const [src, set] = useState(""),
    ref = useRef();
  useEffect(() => {
    let live = true,
      url;
    set("");
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      readPhoto(x.id)
        .then((data) => {
          if (live && data) {
            url = URL.createObjectURL(data);
            set(url);
          }
        })
        .catch(() => {});
    });
    observer.observe(ref.current);
    return () => {
      live = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [x.id, refresh]);
  return (
    <span ref={ref} className="avatar portrait">
      {src ? (
        <img src={src} alt="" />
      ) : (
        x.name
          .split(" ")
          .map((v) => v[0])
          .slice(0, 2)
          .join("")
      )}
    </span>
  );
}
export function Photo({ x, onPick, save, hideAvatar = false }) {
  const ask = useConfirm();
  const [bitmap, load] = useState(null);
  const picker = useRef();
  useEffect(() => () => bitmap?.close(), [bitmap]);
  function cancel() {
    load(null);
    if (picker.current?.form) delete picker.current.form.dataset.photo;
  }
  const [busy, B] = useState(false),
    [err, E] = useState(""),
    [preview, P] = useState(undefined);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  function change(blob) {
    if (onPick) {
      onPick(blob);
      P(blob ? URL.createObjectURL(blob) : "");
    } else
      save(blob ? "Photo saved" : "Photo removed", async () => {
        await setPhoto(x.id, blob);
        return {
          update: (old) => ({
            ...old,
            photoVersion: (old.photoVersion || 0) + 1,
          }),
        };
      });
  }
  return (
    <div>
      <div className="tools">
        {preview ? (
          <img className="portrait" src={preview} alt="Preview" />
        ) : (
          !hideAvatar && x && preview === undefined && <Avatar x={x} />
        )}
        <label className="photoBtn">
          <Camera size={17} />
          {busy ? "Compressing…" : "Choose photo"}
          <input
            type="file"
            ref={picker}
            accept="image/*"
            disabled={busy || !!bitmap}
            onChange={async (e) => {
              const f = e.target.files[0];
              e.target.value = "";
              if (!f) return;
              const form = e.target.form;
              if (form) form.dataset.photo = "busy";
              B(true);
              E("");
              try {
                load(
                  await createImageBitmap(f, {
                    imageOrientation: "from-image",
                  }),
                );
              } catch {
                if (form) delete form.dataset.photo;
                E("Choose a supported photo, such as JPEG or PNG.");
              } finally {
                B(false);
              }
            }}
          />
        </label>
        {!bitmap && (preview || (x && preview === undefined)) && (
          <button
            type="button"
            onClick={async () => {
              if (
                onPick ||
                (await ask(
                  "Remove profile photo?",
                  "Initials will replace the current picture.",
                  "Remove photo",
                  { danger: true },
                ))
              )
                change(null);
            }}
          >
            Remove
          </button>
        )}
      </div>
      {x && onPick && preview !== undefined && (
        <p>
          {preview ? "New photo ready" : "Photo will be removed"} · Save changes
          to apply
        </p>
      )}
      {bitmap && (
        <Crop
          bitmap={bitmap}
          cancel={cancel}
          onApply={(blob) => {
            cancel();
            change(blob);
          }}
        />
      )}
      {err && <p role="alert">{err}</p>}
    </div>
  );
}
function stats(s, marks) {
  const rows = marks
    .filter(
      (m) =>
        counted(m) &&
        m.student === s.id &&
        (!s.graded ? m.date >= s.joined : m.date > s.graded),
    )
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const days = Math.floor(
    (Date.parse(today) - Date.parse(s.graded || s.joined)) / 86400000,
  );
  let streak = 0;
  for (const x of rows) {
    if (x.status !== "Absent") break;
    streak++;
  }
  return [
    rows.filter((m) => m.status === "Present").length + " attended",
    rate(rows),
    days + " days",
    streak + " consecutive absences",
  ].join(" · ");
}
export function History({ x, db, save, canUndo = false, audit = false }) {
  const ask = useConfirm();
  const items = db.history.filter(
    (h) =>
      h.student_id === x.id &&
      (audit || (!h.reversed && h.reason !== "Correction")),
  );
  return (
    <div className="timeline">
      <h3>Belt history</h3>
      {items.map((h, i) => (
        <div className="step" key={h.id}>
          <b>
            {h.graded_on}
            {h.reason && h.reason !== "Default rank" && " · " + h.reason}
            {h.reversed ? " (reversed)" : ""}
          </b>
          <div className="tools">
            {h.previous && (
              <>
                <Grade value={h.previous} />
                <ArrowRight size={14} />
              </>
            )}
            <Grade value={h.grade} />
          </div>
          <p>
            {[
              h.instructors?.length && "Masters · " + h.instructors.join(", "),
              h.branch_name,
              h.batch_name,
              h.reason === "Promotion" && h.attended + " attended",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {canUndo &&
            h.groupSize > 0 &&
            !h.reversed &&
            h.reason === "Promotion" &&
            x.grade === h.grade &&
            x.graded === h.graded_on && (
              <button
                onClick={async () => {
                  const n = h.groupSize;
                  if (
                    await ask(
                      "Undo promotion?",
                      "Restore the previous belt and grading date for " +
                        n +
                        (n === 1
                          ? " student?"
                          : " students? This undoes the whole group.") +
                        " Attendance stays unchanged and the correction is kept in the admin audit record.",
                      "Undo promotion",
                      { danger: true },
                    )
                  )
                    save("Promotion undone", () =>
                      rpc("undo_grading", { event: h.event_id }),
                    );
                }}
              >
                Undo promotion ({h.groupSize})
              </button>
            )}
        </div>
      ))}
      {!items.length && <p>No grades recorded.</p>}
    </div>
  );
}
export function StudentCard({
  x,
  u,
  db,
  edit,
  save,
  Calendar,
  open,
  Personal,
}) {
  const ask = useConfirm();
  const [initial, I] = useState("");
  const admin = u.role < 2,
    approved = x.role === 2;
  const action = async (operation) => {
    const detail = {
      "Approve Master":
        x.name +
        " will receive Master permissions. Their training record will be retained.",
      Archive:
        x.name +
        " will lose access until restored. Their records will be kept.",
      Restore: x.name + " will regain access to their account.",
      "Confirm grade":
        x.name + " will be assigned " + grades[Number(initial) - 1]?.name + ".",
    };
    if (
      await ask(operation + "?", detail[operation], operation, {
        danger: operation === "Archive",
      })
    )
      save(operation + " completed", () =>
        rpc("student_action", {
          target: x.id,
          operation,
          initial_grade: initial ? +initial : null,
        }),
      );
  };
  const [tab, T] = useState("Overview");
  const taught = db.batches.filter((b) => b.masters.includes(x.id));
  const enrolled = db.batches.filter(
    (b) => b.id === x.batch || b.participants?.includes(x.id),
  );
  const marks = db.attendance.filter((m) => m.student === x.id);
  const dojo = db.branches.find((b) => b.id === x.branch)?.name;
  const eligible = admin && x.grade >= 10 && !approved && !x.archived;
  return (
    <div className="personBody">
      <div className="personHero">
        <Avatar x={x} />
        <div>
          <h2>{x.name}</h2>
          <Grade value={x.grade} fallback={x.belt} />
        </div>
        <span className={"pill " + (x.active ? "Present" : "Absent")}>
          {x.active ? "Active" : "Inactive"}
        </span>
      </div>
      <div className="classTypeSwitch">
        {["Overview", "Training", "History"].map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => T(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <>
          <div className="profileBlock">
            <h3>Personal information</h3>
            <dl>
              {[
                ["Username", x.login],
                ["Phone", x.phone || "—"],
                ["Dojo", dojo],
                ["Joined", x.joined],
              ].map(
                ([k, v]) =>
                  v && (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ),
              )}
            </dl>
            {!x.archived && (
              <div className="tools">
                {admin && (
                  <button
                    onClick={() => edit(approved ? "Master" : "Student", x)}
                  >
                    {approved ? "Edit profile" : "Edit / Transfer"}
                  </button>
                )}
                {admin && approved && x.grade !== 19 && (
                  <button onClick={() => open("Master rank", x)}>
                    {x.grade ? "Update Dan" : "Set Dan"}
                  </button>
                )}
                {!approved && x.grade && x.grade < 19 && x.id !== u.id ? (
                  <button
                    className="primary"
                    onClick={() => open("Promote students", x)}
                  >
                    <Medal /> Promote belt
                  </button>
                ) : null}
              </div>
            )}
          </div>
          {eligible && (
            <div className="profileBlock eligible">
              <h3>Eligible for Master approval</h3>
              <p>
                {x.active
                  ? "Teaching access will be added to this account. Training records will stay intact."
                  : "Reactivate this login before approval."}
              </p>
              <button
                disabled={!x.active}
                onClick={() => action("Approve Master")}
              >
                Approve as Master
              </button>
            </div>
          )}
          {approved && (
            <div className="profileBlock">
              <h3>Teaching · {taught.length} batches</h3>
              <p>
                {taught.map((b) => b.name).join(" · ") || "No assigned batches"}
              </p>
            </div>
          )}
          <div className="profileBlock">
            <h3>Personal training</h3>
            <p>
              {enrolled.map((b) => b.name).join(" · ") ||
                "No current enrollment"}
            </p>
            <div className="practiceNumbers">
              <div>
                Attendance<strong>{rate(marks)}</strong>
              </div>
              <div>
                Present
                <strong>
                  {marks.filter((m) => m.status === "Present").length}
                </strong>
              </div>
            </div>
          </div>
          {!x.archived && (!approved || admin) && (
            <>
              <details className="profileBlock photoControls">
                <summary>Profile photo</summary>
                <Photo x={x} save={save} />
              </details>
              <button
                className="loginControl"
                onClick={() => edit(admin ? "Credential" : "Student", x)}
              >
                Manage login <span aria-hidden="true">›</span>
              </button>
            </>
          )}
          {!x.grade && admin && (
            <div className="tools my-4">
              <select value={initial} onChange={(e) => I(e.target.value)}>
                <option value="">Confirm existing grade</option>
                {grades
                  .filter((g) => x.belt === "Orange" || g.belt.includes(x.belt))
                  .map((g) => (
                    <option value={g.id} key={g.id}>
                      {g.name}
                    </option>
                  ))}
              </select>
              <button
                disabled={!initial}
                onClick={() => action("Confirm grade")}
              >
                Confirm
              </button>
            </div>
          )}
          {admin && !approved && (
            <details className="profileBlock">
              <summary>Archive and deletion</summary>
              <div className="tools archiveControls">
                <button
                  onClick={() => action(x.archived ? "Restore" : "Archive")}
                >
                  {x.archived ? "Restore" : "Archive"}
                </button>
                <DeleteControl kind="Student" x={x} save={save} />
              </div>
            </details>
          )}
        </>
      )}
      {tab === "Training" && (
        <>
          <p>{stats(x, marks)}</p>
          <Personal u={x} attendance={marks} instructor />
          <Calendar rows={marks} />
        </>
      )}
      {tab === "History" && (
        <History
          {...{ x, db, save }}
          audit={admin}
          canUndo={admin || (u.role === 2 && u.id !== x.id)}
        />
      )}
    </div>
  );
}
export function Promotion({ x, students, batches, u, save }) {
  const [batch, B] = useState(x?.batch || x?.id || batches[0]?.id),
    [day, D] = useState(today),
    [target, setTarget] = useState(0),
    [skip, S] = useState([]),
    [review, R] = useState(false);
  const roster = students.filter(
    (s) => s.batch === batch && s.id !== u.id && (!x?.batch || s.id === x.id),
  );
  const ids = roster.map((s) => s.id);
  const { pending, data } = useQuery(
    ids.length ? JSON.stringify(ids) : null,
    async (signal) => {
      const byStudent = new Map();
      for (let start = 0; start < ids.length; start += 80) {
        const rows = await readMarks(
          (q) => q.in("student_id", ids.slice(start, start + 80)),
          signal,
        );
        for (const row of rows) {
          if (!byStudent.has(row.student)) byStudent.set(row.student, []);
          byStudent.get(row.student).push(row);
        }
      }
      return byStudent;
    },
  );
  const summaries = React.useMemo(
    () => new Map(roster.map((s) => [s.id, stats(s, data?.get(s.id) || [])])),
    [data, students, batch],
  );
  const valid = (s) =>
    s.grade &&
    s.grade < (target || 19) &&
    day >= s.joined &&
    (!s.started || day >= s.started) &&
    (!s.graded || day >= s.graded);
  const excluded = new Set(skip);
  const selected = roster.filter((s) => valid(s) && !excluded.has(s.id));
  return (
    <div className="grading">
      {!review ? (
        <>
          <label>
            Batch
            <select
              value={batch}
              disabled={!!x?.batch}
              onChange={(e) => {
                B(e.target.value);
                setTarget(0);
                S([]);
              }}
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Promote to
            <select
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
            >
              <option value={0}>Next grade (default)</option>
              {grades.slice(1).map((g) => (
                <option
                  key={g.id}
                  value={g.id}
                  disabled={!roster.some((s) => s.grade && s.grade < g.id)}
                >
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {target > 0 && <p>Only students below this grade can be selected.</p>}
          <label>
            Grading date
            <input
              type="date"
              max={today}
              value={day}
              onChange={(e) => D(e.target.value)}
            />
          </label>
          <div className="between">
            <b>{selected.length} selected</b>
            <button
              onClick={() => S(selected.length ? roster.map((s) => s.id) : [])}
            >
              {selected.length ? "Clear all" : "Select all"}
            </button>
          </div>
          <p>Attendance since last grading or admission</p>
        </>
      ) : (
        <h3>Confirm promotions · {day}</h3>
      )}
      {(review ? selected : roster).map((s) => (
        <label key={s.id} className="promotion">
          {!review && (
            <input
              type="checkbox"
              disabled={!valid(s)}
              checked={!!valid(s) && !excluded.has(s.id)}
              onChange={() =>
                S(
                  skip.includes(s.id)
                    ? skip.filter((v) => v !== s.id)
                    : [...skip, s.id],
                )
              }
            />
          )}
          <div>
            <b>{s.name}</b>
            <div className="tools">
              <Grade value={s.grade} fallback={s.belt} />
              {valid(s) ? (
                <>
                  <ArrowRight size={14} />
                  <Grade value={target || s.grade + 1} />
                </>
              ) : (
                <small>
                  {!s.grade
                    ? "Confirm grade first"
                    : s.grade === 19
                      ? "Highest grade"
                      : target && s.grade >= target
                        ? "Already at or above target"
                        : "Check date"}
                </small>
              )}
            </div>
            {!pending && <p>{summaries.get(s.id)}</p>}
          </div>
        </label>
      ))}
      {pending}
      {!roster.length && <p>No students in this batch.</p>}
      {review && <button onClick={() => R(false)}>Back to selection</button>}
      <button
        className="primary"
        disabled={!!pending || !selected.length || !day || day > today}
        onClick={() =>
          review
            ? save("Promotions recorded", () =>
                rpc("promote_batch", {
                  class_id: batch,
                  grading_date: day,
                  selection: Object.fromEntries(
                    selected.map((s) => [
                      s.id,
                      target ? { from: s.grade, to: target } : s.grade,
                    ]),
                  ),
                }),
              )
            : R(true)
        }
      >
        {review ? "Confirm" : "Review"} · {selected.length} students
      </button>
    </div>
  );
}
export function Bulk({ branches, batches, db, r, save }) {
  const [branch, B] = useState(branches[0]?.id),
    [rows, F] = useState([]),
    [err, E] = useState(""),
    [busy, W] = useState(false);
  function add() {
    F([
      ...rows,
      {
        name: "",
        phone: "",
        grade: 1,
        login: "",
        password: "",
      },
    ]);
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.target);
        W(true);
        E("");
        let n = 0;
        try {
          for (const row of rows) {
            await record("Student", null, {
              ...row,
              branch,
              batch: fields.get("batch"),
              joined: fields.get("joined"),
              active: true,
            });
            n++;
          }
          await save(n + " students admitted", async () => {});
        } catch (error) {
          F(rows.slice(n));
          E(n + " saved. Correct the first remaining row. " + error.message);
        } finally {
          W(false);
        }
      }}
    >
      <fieldset className="grading" disabled={busy}>
        {!r && (
          <label>
            Branch
            <select value={branch} onChange={(e) => B(e.target.value)}>
              {branches.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Batch
          <select name="batch" required>
            <option value="">Choose batch</option>
            {batches
              .filter((b) => b.branch === branch && !b.masters_class)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Joining date
          <input name="joined" type="date" required defaultValue={today} />
        </label>
        {rows.map((row, i) => (
          <section key={i} className="grading">
            <div className="between">
              <b>Student {i + 1}</b>
              <button
                type="button"
                aria-label="Remove row"
                onClick={() => F(rows.filter((x) => x !== row))}
              >
                <X />
              </button>
            </div>
            {Object.entries(row).map(([key, v]) => {
              const props = {
                value: v,
                onChange: (e) =>
                  F(
                    rows.map((x) =>
                      x === row
                        ? {
                            ...x,
                            [key]: e.target.value,
                            ...(key === "name" &&
                            (!x.login ||
                              x.login ===
                                suggest(
                                  [
                                    ...db.users,
                                    ...rows.filter((y) => y !== row),
                                  ],
                                  x.name,
                                ))
                              ? {
                                  login: suggest(
                                    [
                                      ...db.users,
                                      ...rows.filter((y) => y !== row),
                                    ],
                                    e.target.value,
                                  ),
                                }
                              : {}),
                          }
                        : x,
                    ),
                  ),
              };
              return (
                <label key={key}>
                  {
                    {
                      name: "Full name",
                      phone: "Phone (optional)",
                      grade: "Grade",
                      login: "Username",
                      password: "Password",
                    }[key]
                  }
                  {key === "grade" ? (
                    <select {...props}>
                      {grades.map((g) => (
                        <option value={g.id} key={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...props}
                      required={key !== "phone"}
                      type={key === "password" ? "password" : "text"}
                    />
                  )}
                </label>
              );
            })}
          </section>
        ))}
        <button type="button" onClick={add}>
          + Add row
        </button>
        {err && <p role="alert">{err}</p>}
        <button disabled={!rows.length} className="primary">
          {busy ? "Saving…" : "Admit " + rows.length + " students"}
        </button>
      </fieldset>
    </form>
  );
}
export function Reports({ students, batches, attendance }) {
  const [month, M] = useState(today.slice(0, 7)),
    [batch, B] = useState(""),
    [person, P] = useState(""),
    [belt, G] = useState(""),
    [err, E] = useState("");
  const roster = students.filter(
    (x) => (!batch || x.batch === batch) && (!belt || x.belt === belt),
  );
  const selected = roster.filter((s) => !person || s.id === person);
  const byStudent = new Map();
  for (const m of attendance) {
    if (
      !counted(m) ||
      !m.date.startsWith(month) ||
      (batch && batch !== m.batch)
    )
      continue;
    if (!byStudent.has(m.student)) byStudent.set(m.student, []);
    byStudent.get(m.student).push(m);
  }
  const rows = selected.map((s) => {
    const a = (byStudent.get(s.id) || []).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return [
      s.name,
      batches.find((c) => c.id === s.batch)?.name || "",
      grades[s.grade - 1]?.name || s.belt,
      ...["Present", "Absent", "Excused"].map(
        (status) => a.filter((m) => m.status === status).length,
      ),
      rate(a),
      a
        .map((m) => m.date.slice(-2) + " " + (m.time || "") + " " + m.status[0])
        .join(", "),
    ];
  });
  const table = [
    [
      "Student",
      "Batch",
      "Grade",
      "Present",
      "Absent",
      "Excused",
      "Rate",
      "Day · P/A/E",
    ],
    ...rows,
  ];
  async function excel() {
    try {
      const write = (await import("write-excel-file")).default;
      await write(
        table.map((row) =>
          row.map((value) => ({
            value,
            type: typeof value === "number" ? Number : String,
          })),
        ),
        {
          fileName: "DojoTrack-" + month + ".xlsx",
          columns: [24, 22, 28, 12, 12, 12, 12, 70].map((width) => ({ width })),
        },
      );
    } catch {
      E("Could not export this report. Please try again.");
    }
  }
  return (
    <section className="report">
      <h2>Attendance register · {month}</h2>
      <div className="tools my-4">
        <input
          type="month"
          aria-label="Reporting month"
          value={month}
          onChange={(e) => M(e.target.value)}
        />
        <select
          aria-label="Report batch"
          value={batch}
          onChange={(e) => {
            B(e.target.value);
            P("");
          }}
        >
          <option value="">All batches</option>
          {batches.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Report belt"
          value={belt}
          onChange={(e) => {
            G(e.target.value);
            P("");
          }}
        >
          <option value="">All belts</option>
          {belts.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <select
          aria-label="Report student"
          value={person}
          onChange={(e) => P(e.target.value)}
        >
          <option value="">All students</option>
          {roster.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button onClick={excel} disabled={!rows.length || !month}>
          <FileDown />
          Excel
        </button>
        <button
          disabled={!rows.length || !month}
          onClick={() => window.print()}
        >
          <Printer />
          Print / PDF
        </button>
      </div>
      {err && <p role="alert">{err}</p>}
      <div className="overflow-auto">
        <table>
          <tbody>
            {table.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) =>
                  i ? <td key={j}>{v}</td> : <th key={j}>{v}</th>,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
