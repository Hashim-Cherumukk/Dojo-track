import React, { useState } from "react";
import { today, iso, rate, counted, belts } from "./data";
import { History, grades, Reports } from "./training";
import { OnDemand } from "./OnDemand";
import { accounts, readMarks } from "./api";
import { ClassHistory, rpc } from "./Classes";
import { KeyRound } from "lucide-react";
import "./night.css";

const media = matchMedia("(prefers-color-scheme: dark)");
function theme() {
  const value = localStorage.getItem("dojo-theme") || "Light";
  document.documentElement.dataset.theme =
    value === "Dark" || (value === "System" && media.matches)
      ? "dark"
      : "light";
}
theme();
media.addEventListener?.("change", theme);
export function Settings({ user, save }) {
  const [edit, E] = useState(false);
  return (
    <>
      <label>
        Appearance
        <select
          defaultValue={localStorage.getItem("dojo-theme") || "Light"}
          onChange={(e) => {
            localStorage.setItem("dojo-theme", e.target.value);
            theme();
          }}
        >
          {["Light", "Dark", "System"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <button onClick={() => E(!edit)} aria-expanded={edit}>
        <KeyRound />
        Username & password
      </button>
      {edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { login, password, current } = Object.fromEntries(
              new FormData(e.currentTarget),
            );
            save("Login updated", async () => {
              await accounts({
                action: "personal",
                kind: "Credential",
                values: { login, current, password: password || undefined },
              });
            });
          }}
        >
          <label>
            Username
            <input
              name="login"
              autoComplete="username"
              required
              minLength={2}
              maxLength={40}
              defaultValue={user.login}
            />
          </label>
          <label>
            Current password
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password (optional)
            <input
              type="password"
              name="password"
              autoComplete="new-password"
            />
          </label>
          <button className="primary">Save login</button>
        </form>
      )}
    </>
  );
}
const percent = (x) =>
  x?.total ? Math.round((100 * x.attended) / x.total) : null;
function Graph({ points, compact = false }) {
  const [selected, S] = useState(null);
  return (
    <section>
      <h2>Attendance trend</h2>
      {points.length ? (
        <>
          <div className={compact ? "graph compactGraph" : "graph"}>
            {points.map((p) => (
              <button
                key={p.label}
                onClick={() => S(p)}
                aria-pressed={selected === p}
              >
                <b>{percent(p) === null ? "—" : percent(p) + "%"}</b>
                <span>
                  <i style={{ height: (percent(p) || 0) + "%" }} />
                </span>
                <small>
                  {compact
                    ? new Date(p.label + "-01T12:00").toLocaleDateString("en", {
                        month: "short",
                      })
                    : p.label}
                </small>
              </button>
            ))}
          </div>
          <p>
            {selected && points.includes(selected)
              ? selected.label +
                " · " +
                selected.attended +
                " of " +
                selected.total +
                " attended"
              : "Select a period to see the class count."}
          </p>
        </>
      ) : (
        <p>No attendance in this period.</p>
      )}
    </section>
  );
}
const monthAt = (i) =>
  iso(new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 + i, 1)).slice(0, 7);
export function Personal({ u, db, attendance }) {
  const rows = attendance
    .filter(counted)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  let streak = 0,
    best = 0;
  const byMonth = new Map();
  for (const x of rows) {
    streak = x.status === "Present" ? streak + 1 : 0;
    best = Math.max(best, streak);
    const k = x.date.slice(0, 7);
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k).push(x);
  }
  const present = (a) => a.filter((x) => x.status === "Present").length;
  const recent = rows.filter((x) =>
    u.graded ? x.date > u.graded : x.date >= u.joined,
  );
  return (
    <>
      <section>
        <h2>My attendance</h2>
        <div className="numbers">
          {[
            ["Overall", rate(rows)],
            [
              u.graded ? "Since grading" : "Since joining",
              present(recent) + " / " + recent.length,
            ],
            ["Current streak", streak],
            ["Best streak", best],
            ["This month", rate(byMonth.get(monthAt(0)) || [])],
            ["Last month", rate(byMonth.get(monthAt(-1)) || [])],
          ].map(([title, n]) => (
            <div key={title}>
              <small>{title}</small>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
        <div className="tools">
          {["Present", "Absent", "Excused"].map((s) => (
            <span className={"pill " + s} key={s}>
              {s} · {rows.filter((x) => x.status === s).length}
            </span>
          ))}
        </div>
        <p>
          Optional classes count only when attended. Cancelled classes are
          excluded.
        </p>
      </section>
      <Graph
        compact
        points={Array.from({ length: 6 }, (_, i) => {
          const label = monthAt(i - 5),
            a = byMonth.get(label) || [];
          return { label, total: a.length, attended: present(a) };
        })}
      />
      <section>
        <History x={u} db={db} />
      </section>
    </>
  );
}
export function Insights({
  students,
  batches,
  branches,
  masters,
  open,
  revision,
}) {
  const [filters, F] = useState({
      campus: "",
      teacher: "",
      team: "",
      period: "month",
      first_day: monthAt(-11) + "-01",
      last_day: today,
    }),
    [exporting, E] = useState(false);
  const { campus, teacher, team, first_day, last_day, period } = filters;
  const within = (x) => !campus || x.branch === campus;
  const groups = batches.filter(
    (b) => within(b) && (!teacher || b.masters.includes(teacher)),
  );
  const roster = students.filter(
    (s) =>
      within(s) &&
      (!teacher || groups.some((b) => b.id === s.batch)) &&
      (!team || s.batch === team),
  );
  function field(k, title, options) {
    const props = {
      value: filters[k],
      onChange: (e) =>
        F({
          ...filters,
          ...(k === "campus"
            ? { team: "", teacher: "" }
            : k === "teacher"
              ? { team: "" }
              : {}),
          [k]: e.target.value,
        }),
    };
    return (
      <label>
        {title}
        {options ? (
          <select {...props}>
            {k !== "period" && <option value="">All</option>}
            {options.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        ) : (
          <input type="date" {...props} />
        )}
      </label>
    );
  }
  const valid = first_day && last_day && first_day <= last_day;
  const options = {
    ...filters,
    campus: campus || null,
    teacher: teacher || null,
    team: team || null,
  };
  return (
    <>
      <section>
        <h2>Training overview</h2>
        <div className="fields">
          {branches.length > 1 && field("campus", "Dojo", branches)}
          {field("teacher", "Master", masters.filter(within))}
          {field("team", "Batch", groups)}
          {field("first_day", "From")}
          {field("last_day", "Through")}
          {field(
            "period",
            "Group by",
            ["Day", "Week", "Month", "Year"].map((name) => ({
              name,
              id: name.toLowerCase(),
            })),
          )}
        </div>
        <p>
          Attendance uses the conducting Master. Student counts use current
          assignments.
        </p>
      </section>
      {valid ? (
        <OnDemand
          resource={JSON.stringify(options) + revision}
          load={(signal) => rpc("class_summary", options, signal)}
        >
          {(summary) => {
            const join = roster.filter(
              (x) => x.joined >= first_day && x.joined <= last_day,
            );
            const risk = roster.filter((s) => summary.risk?.includes(s.id));
            return (
              <>
                <section>
                  <h2>Students · {roster.length}</h2>
                  <div className="numbers">
                    {[
                      ["Active", roster.filter((x) => x.active)],
                      ["Inactive", roster.filter((x) => !x.active)],
                      ["New enrollments", join],
                      ["At risk", risk],
                    ].map(([title, list]) => (
                      <details key={title}>
                        <summary>
                          {title}
                          <strong>{list.length}</strong>
                        </summary>
                        {list.map((x) => (
                          <button
                            key={x.id}
                            onClick={() => open("Student profile", x)}
                          >
                            {x.name}
                          </button>
                        ))}
                      </details>
                    ))}
                  </div>
                  <p>
                    At risk means absent for the last three counted classes in
                    this period.
                  </p>
                  <details>
                    <summary>Enrollment by month</summary>
                    {[...new Set(join.map((s) => s.joined.slice(0, 7)))]
                      .sort()
                      .map((m) => (
                        <p key={m}>
                          {m} ·{" "}
                          {join.filter((s) => s.joined.startsWith(m)).length}{" "}
                          joined
                        </p>
                      ))}
                  </details>
                </section>
                <Graph points={summary.points || []} />
                <div className="split">
                  <section>
                    <h2>Dojo attendance</h2>
                    {branches
                      .filter((x) => !campus || x.id === campus)
                      .map((b) => {
                        const entry = summary.dojos?.find((x) => x.id === b.id);
                        return (
                          <button
                            key={b.id}
                            className="classLine"
                            onClick={() =>
                              F({
                                ...filters,
                                campus: b.id,
                                team: "",
                                teacher: "",
                              })
                            }
                          >
                            {b.name}
                            <b>{entry ? percent(entry) + "%" : "—"}</b>
                          </button>
                        );
                      })}
                  </section>
                  <section>
                    <h2>Classes conducted</h2>
                    {summary.masters?.map((m) => (
                      <div className="classLine" key={m.id || "unknown"}>
                        {masters.find((x) => x.id === m.id)?.name ||
                          "Unrecorded"}
                        <b>{m.total}</b>
                      </div>
                    )) || <p>No completed classes.</p>}
                  </section>
                </div>
                <section>
                  <h2>Belt distribution</h2>
                  <ul className="beltDistribution">
                    {belts.map((belt) => {
                      const grade = grades.find((g) => g.belt === belt),
                        count = roster.filter((s) => s.belt === belt).length;
                      return (
                        <li key={belt} style={{ "--belt": grade.paint }}>
                          <span className="beltSwatch" />
                          <span>
                            {belt.endsWith("Brown") ? grade.name : belt}
                          </span>
                          <div className="meter">
                            <div
                              style={{
                                width:
                                  (100 * count) / (roster.length || 1) + "%",
                              }}
                            />
                          </div>
                          <span className="beltCount">{count}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
                {team && (
                  <ClassHistory batch={team} {...{ masters, revision }} />
                )}
              </>
            );
          }}
        </OnDemand>
      ) : (
        <p>Select a valid date range.</p>
      )}
      <button onClick={() => E(!exporting)}>Monthly reports</button>
      {exporting && (
        <OnDemand
          resource={"reports" + revision}
          load={(signal) => readMarks(undefined, signal)}
        >
          {(attendance) => <Reports {...{ students, batches, attendance }} />}
        </OnDemand>
      )}
    </>
  );
}
