import React, { useState } from "react";
import { today, iso, counted, belts, rate } from "./data";
import { Grade, grades, Reports } from "./training";
import { rpc, HistoryDetails, useDeleteClass } from "./Classes";
import { readMarks } from "./api";
import { OnDemand, useQuery } from "./OnDemand";
import {
  usePeriod,
  Filters,
  Line,
  Breakdown,
  Ring,
  Heat,
  pct,
  sum,
  Delta,
  dayName,
  dateOf,
} from "./Charts";
import {
  Printer,
  CalendarDays,
  List,
  Trash2,
  Pencil,
  ChevronDown,
  ClipboardCheck,
  RotateCcw,
} from "lucide-react";

const find = (items, id) => items.find((x) => x.id === id)?.name || "—";
function Loading() {
  return (
    <section className="skeleton" role="status" aria-label="Loading charts">
      <i style={{ height: 240 }} />
    </section>
  );
}
function PeriodActivity({
  category,
  period,
  team,
  campus,
  teacher,
  revision,
  children,
}) {
  const args = {
    ...(category ? { advanced: category === "masters" } : {}),
    first_day: period.previous || period.from,
    last_day: period.to,
    team: team || null,
    campus: campus || null,
    teacher: teacher || null,
  };
  const { pending, data } = useQuery(
    period.valid ? JSON.stringify(args) + revision : null,
    (signal) =>
      rpc(category ? "training_by_type" : "training_activity", args, signal),
  );
  if (!period.valid) return null;
  if (pending) return pending.type === "p" ? <Loading /> : pending;
  const sessions = data?.sessions || [];
  return children({
    current: sessions.filter((x) => x.day >= period.from),
    previous: sessions.filter((x) => x.day < period.from),
    risk: data?.risk || [],
  });
}
const finished = (c) => c.completed && !c.cancelled;
export function Personal({ u, attendance, instructor = false }) {
  const period = usePeriod();
  const rows = attendance
    .filter(counted)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  let streak = 0,
    best = 0;
  const data = rows.map((x) => {
    streak = x.status === "Present" ? streak + 1 : 0;
    best = Math.max(best, streak);
    return {
      day: x.date,
      present: +(x.status === "Present"),
      absent: +(x.status === "Absent"),
      excused: +(x.status === "Excused"),
    };
  });
  const now = data.filter((x) => x.day >= period.from && x.day <= period.to);
  const history = data.filter((x) => x.day < period.from);
  const month = (n) =>
    iso(new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 + n, 1)).slice(
      0,
      7,
    );
  const monthly = (n) => rate(rows.filter((x) => x.date.startsWith(month(n))));
  return (
    <>
      <Filters period={period} />
      {period.valid && (
        <>
          <Line
            rows={now}
            history={history}
            prior={history.filter((x) => x.day >= period.previous)}
            rolling
          />
          <div className="split">
            <Breakdown rows={now} />
            <Heat rows={now} period={period} />
          </div>
        </>
      )}
      <section>
        <h2>{instructor ? u.name + " · Attendance record" : "My record"}</h2>
        <div className="numbers">
          {[
            ["Overall", rate(rows)],
            [
              u.graded ? "Since grading" : "Since joining",
              rate(
                rows.filter((x) =>
                  u.graded ? x.date > u.graded : x.date >= u.joined,
                ),
              ),
            ],
            ["Current streak", streak],
            ["Current streak", streak],
            ["Best streak", best],
            ["This month", monthly(0)],
            ["Last month", monthly(-1)],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
function Select({ name, value, set, items }) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">All</option>
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function Belts({ roster }) {
  const items = belts.map((b) => {
    const g = grades.find((x) => x.belt === b);
    return {
      name: b.endsWith("Brown") ? g.name : b,
      value: roster.filter((x) => x.belt === b).length,
      paint: g.paint,
      color: g.paint.startsWith("repeating") ? "#ff8796" : g.paint,
    };
  });
  return (
    <section>
      <h2>Belt distribution</h2>
      <Ring items={items} label="Students" />
      <ul className="beltDistribution">
        {items.map((x) => (
          <li key={x.name} style={{ "--belt": x.paint }}>
            <span className="beltSwatch" />
            <span>{x.name}</span>
            <div className="meter">
              <div
                style={{ width: (100 * x.value) / (roster.length || 1) + "%" }}
              />
            </div>
            <span className="beltCount">{x.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Performance({ groups, rows, prior }) {
  return (
    <section>
      <h2>Batch performance</h2>
      {groups.map((g) => {
        const match = (x) => x.batch_id === g.id,
          a = rows.filter(match);
        return (
          <div className="perf" key={g.id}>
            <div>
              <b>{g.name}</b>
              <small>{a.length} classes</small>
            </div>
            <Delta rows={a} prior={prior.filter(match)} />
            <b>{pct(sum(a))}</b>
          </div>
        );
      })}
    </section>
  );
}
function Activity({ masters, current }) {
  const groups = new Map();
  for (const c of current) {
    if (!c.completed && !c.cancelled) continue;
    const id = c.conductor;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(c);
  }
  return (
    <section>
      <h2>Master activity</h2>
      {[...groups].map(([id, items]) => {
        const a = items.filter(finished),
          extra = a.filter((c) => !c.origin).length;
        return (
          <div className="perf" key={id || "unknown"}>
            <div>
              <b>{id ? find(masters, id) : "Unrecorded"}</b>
              <small>
                {a.length - extra} scheduled · {extra} extra ·{" "}
                {items.length - a.length} cancelled
              </small>
            </div>
            <b>{pct(sum(a))}</b>
          </div>
        );
      })}
      {!groups.size && <p>No classes recorded.</p>}
    </section>
  );
}
export function Insights({
  hasTypes,
  students,
  batches,
  branches,
  masters,
  open,
  revision,
}) {
  const period = usePeriod(),
    [category, categoryTo] = useState(""),
    [campus, D] = useState(""),
    [team, B] = useState(""),
    [teacher, M] = useState(""),
    [report, R] = useState(false);
  const within = (x) => !campus || x.branch === campus;
  const groups = batches.filter(
    (b) =>
      within(b) &&
      (!category || !!b.masters_class === (category === "masters")),
  );
  const filtered = groups.filter((x) => !team || x.id === team);
  const roster = [
    ...new Map(
      students
        .filter(
          (x) =>
            within(x) &&
            (!category || groups.some((b) => b.id === x.batch)) &&
            (!team || x.batch === team) &&
            (!teacher ||
              groups.some(
                (b) => b.id === x.batch && b.masters.includes(teacher),
              )),
        )
        .map((x) => [x.id, x]),
    ).values(),
  ];
  const dojos = branches.filter((x) => !campus || x.id === campus);
  return (
    <>
      {hasTypes && (
        <div className="classTypeSwitch">
          {[
            ["", "All classes"],
            ["regular", "Students"],
            ["masters", "Masters"],
          ].map(([key, title]) => (
            <button
              key={key}
              aria-pressed={category === key}
              onClick={() => {
                categoryTo(key);
                B("");
                R(false);
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
      <Filters period={period}>
        {branches.length > 1 && (
          <Select
            name="Dojo"
            value={campus}
            set={(v) => {
              D(v);
              B("");
              M("");
            }}
            items={branches}
          />
        )}
        <Select name="Batch" value={team} set={B} items={groups} />
        <Select
          name="Master"
          value={teacher}
          set={M}
          items={masters.filter(within)}
        />
      </Filters>
      {(team || campus || teacher) && (
        <small>
          {[
            campus && find(branches, campus),
            team && find(groups, team),
            teacher && find(masters, teacher),
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      )}
      <PeriodActivity
        {...{ category, period, team, campus, teacher, revision }}
      >
        {({ current, previous, risk }) => {
          const rows = current.filter(finished),
            prior = previous.filter(finished),
            compare = dojos.length > 1 && !team;
          const alerts = risk
            .map((a) => ({
              ...a,
              s: roster.find((x) => x.id === a.student_id),
            }))
            .filter((x) => x.s);
          return (
            <>
              <Line title="Overall attendance" {...{ rows, prior }} />
              {(compare || filtered.length > 1) && (
                <Line
                  title={compare ? "Dojo comparison" : "Batch comparison"}
                  rows={rows}
                  groups={compare ? dojos : filtered}
                  groupBy={compare ? "branch_id" : "batch_id"}
                />
              )}
              <div className="split">
                <div className="stack">
                  <Breakdown rows={rows} />
                  <Heat rows={rows} period={period} />
                </div>
                <Belts roster={roster} />
              </div>
              <div className="split">
                <Performance groups={filtered} {...{ rows, prior }} />
                <Activity {...{ masters, current }} />
              </div>
              <section>
                <h2>
                  {category === "masters"
                    ? "At-risk Masters"
                    : "At-risk students"}
                </h2>
                <p>
                  Three consecutive absences or more across the selected and
                  previous periods.
                </p>
                {alerts.map(({ s, missed, last_seen }) => (
                  <button
                    className="classLine"
                    key={s.id}
                    onClick={() => open("Student profile", s)}
                  >
                    <span>
                      <b>{s.name}</b>
                      <small>
                        {find(batches, s.batch)} · Last attended{" "}
                        {last_seen ? dayName(last_seen) : "unknown"}
                      </small>
                    </span>
                    <b>{missed} missed</b>
                  </button>
                ))}
                {!alerts.length && <p>No alerts.</p>}
              </section>
            </>
          );
        }}
      </PeriodActivity>
      <div className="tools">
        <button onClick={() => R(!report)}>Monthly reports</button>
        {!report && (
          <button onClick={() => window.print()}>
            <Printer />
            Print / PDF
          </button>
        )}
      </div>
      {report && (
        <OnDemand
          resource={"reports" + revision}
          load={(signal) => readMarks(undefined, signal)}
        >
          {(attendance) => (
            <Reports
              students={roster}
              batches={filtered}
              attendance={attendance.filter((a) =>
                filtered.some((b) => b.id === a.batch),
              )}
            />
          )}
        </OnDemand>
      )}
    </>
  );
}
function ClassEntry({ c, batches, masters, start, remove, busy }) {
  const title = find(batches, c.batch_id),
    date = dateOf(c.day);
  const count = c.present + c.absent + c.excused;
  const state = c.cancelled
    ? "Cancelled"
    : c.completed
      ? "Completed"
      : new Date(c.day + "T" + c.starts) > new Date()
        ? "Upcoming"
        : "Pending";
  const [expanded, expand] = useState(false);
  return (
    <section className="classEntry">
      <div className="logTitle">
        <time dateTime={c.day} title={dayName(c.day)}>
          <strong>{date.getDate()}</strong>
          {date.toLocaleDateString("en", { month: "short" })}
        </time>
        <div>
          <h3>{title}</h3>
          <small>
            {date.toLocaleDateString("en", {
              weekday: "short",
              year: "numeric",
            })}{" "}
            · {c.starts.slice(0, 5)} · {c.origin ? "Scheduled" : "Extra"}
            {c.optional ? " · Optional" : ""}
          </small>
        </div>
        <span className={"sessionState " + state}>{state}</span>
      </div>
      {finished(c) && (
        <div className="logMarks">
          <div className="between">
            <span>
              {c.present} present · {c.absent} absent · {c.excused} excused
            </span>
            <b>{pct(c)}</b>
          </div>
          <div className="logBar" aria-hidden="true">
            {[c.present, c.absent, c.excused].map((n, i) => (
              <span key={i} style={{ width: (n * 100) / (count || 1) + "%" }} />
            ))}
          </div>
        </div>
      )}
      <div className="logButtons">
        <button
          disabled={busy}
          onClick={() => start({ ...c, edit: !!c.cancelled })}
        >
          {c.cancelled ? (
            <>
              <RotateCcw />
              Restore
            </>
          ) : (
            <>
              <ClipboardCheck />
              Attendance
            </>
          )}
        </button>
        <button disabled={busy} onClick={() => start({ ...c, edit: true })}>
          <Pencil />
          Edit
        </button>
        <button disabled={busy} className="logDelete" onClick={() => remove(c)}>
          <Trash2 />
          Delete
        </button>
        <button
          aria-label="Class details"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <ChevronDown />
        </button>
      </div>
      {expanded && (
        <div className="logDetails">
          <p>
            {dayName(c.day)} ·{" "}
            {c.conductor
              ? "Conducted by " + find(masters, c.conductor)
              : "No instructor recorded"}
          </p>
          {c.optional && (
            <p>Only present marks count toward optional attendance.</p>
          )}
          {c.completed && <HistoryDetails c={c} />}
        </div>
      )}
    </section>
  );
}

export function ClassHistory({
  open,
  students,
  batches,
  masters,
  revision,
  start,
  save,
  busy,
}) {
  const remove = useDeleteClass(save, batches);
  const [compare, toggle] = useState(false);

  const period = usePeriod(),
    [team, B] = useState(""),
    [type, T] = useState(""),
    [calendar, C] = useState(false),
    [day, D] = useState(""),
    [month, M] = useState(today.slice(0, 7));
  const groups = batches.filter((x) => !team || team === x.id);
  React.useEffect(() => {
    if (period.valid) {
      M(period.to.slice(0, 7));
      D("");
    }
  }, [period.from, period.to, team, type]);
  return (
    <>
      <Filters period={period}>
        <Select
          name="Class type"
          value={type}
          set={T}
          items={["Scheduled", "Extra", "Cancelled"].map((name) => ({
            name,
            id: name,
          }))}
        />
      </Filters>
      <div className="historyScope">
        {" "}
        <select
          aria-label="Batch"
          value={team}
          onChange={(e) => B(e.target.value)}
        >
          <option value="">All batches</option>
          {batches.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {groups.length > 1 && (
          <button aria-pressed={compare} onClick={() => toggle(!compare)}>
            {compare ? "Overall" : "Compare batches"}
          </button>
        )}
      </div>
      <PeriodActivity {...{ period, team, revision }}>
        {({ current, previous }) => {
          const match = (c) =>
            !type ||
            (type === "Cancelled"
              ? c.cancelled
              : type === "Extra"
                ? !c.origin
                : !!c.origin);
          const items = current.filter(match),
            rows = items.filter(finished),
            prior = previous.filter(match).filter(finished);
          const list = items
            .filter(
              (c) =>
                !calendar ||
                (c.day.startsWith(month) && (!day || day === c.day)),
            )
            .reverse();
          return (
            <>
              <div className="historyOverview">
                {compare && groups.length > 1 ? (
                  <Line
                    title="Batch comparison"
                    groups={groups}
                    groupBy="batch_id"
                    rows={rows}
                  />
                ) : (
                  <Line {...{ rows, prior }} />
                )}
                <div className="historyTotals">
                  {[
                    ["Completed", rows.length],
                    ["Extra", rows.filter((x) => !x.origin).length],
                    ["Cancelled", items.filter((x) => x.cancelled).length],
                  ].map(([k, n]) => (
                    <div key={k}>
                      <b>{n}</b>
                      <span>{k}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="between logHeading">
                <h2>
                  Class history <small>{list.length}</small>
                </h2>
                <button
                  aria-pressed={calendar}
                  onClick={() => {
                    C(!calendar);
                    D("");
                    M(period.to.slice(0, 7));
                  }}
                >
                  {calendar ? (
                    <>
                      <List />
                      List
                    </>
                  ) : (
                    <>
                      <CalendarDays />
                      Calendar
                    </>
                  )}
                </button>
              </div>
              {calendar && (
                <section className="historyCalendar">
                  <input
                    aria-label="Month"
                    type="month"
                    value={month}
                    min={period.from.slice(0, 7)}
                    max={period.to.slice(0, 7)}
                    onChange={(e) => {
                      M(e.target.value);
                      D("");
                    }}
                  />
                  {month && (
                    <div className="calendar">
                      {"Mon Tue Wed Thu Fri Sat Sun".split(" ").map((k) => (
                        <b key={k}>{k}</b>
                      ))}
                      {Array.from(
                        {
                          length: new Date(
                            +month.slice(0, 4),
                            +month.slice(5),
                            0,
                          ).getDate(),
                        },
                        (_, i) => {
                          const date =
                            month + "-" + String(i + 1).padStart(2, "0");
                          return (
                            <button
                              className={date === day ? "chosen" : ""}
                              key={i}
                              style={{
                                gridColumn:
                                  i === 0
                                    ? ((dateOf(date).getDay() + 6) % 7) + 1
                                    : undefined,
                              }}
                              disabled={!items.some((x) => x.day === date)}
                              onClick={() => D(day === date ? "" : date)}
                            >
                              {i + 1}
                            </button>
                          );
                        },
                      )}
                    </div>
                  )}
                </section>
              )}
              {!list.length && (
                <section className="emptyLog">
                  <CalendarDays />
                  <h3>No classes here yet</h3>
                  <p>Choose another batch or date range to see more classes.</p>
                </section>
              )}
              <div className="historyFeed">
                {list.map((c) => (
                  <ClassEntry
                    key={c.id}
                    {...{ c, batches, masters, start, remove, busy }}
                  />
                ))}
              </div>
            </>
          );
        }}
      </PeriodActivity>
      <StudentRoster {...{ students, batches, revision, open }} />
    </>
  );
}

function StudentRoster({ students, batches, revision, open }) {
  const [batch, setBatch] = useState(""),
    [query, search] = useState("");
  const ids = batches.map((b) => b.id);
  const roster = students
    .filter(
      (s) =>
        ids.includes(s.batch) &&
        (!batch || batch === s.batch) &&
        s.name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className="studentReview">
      <h2>
        {batches.some((b) => b.masters_class) ? "Participants" : "Students"} ·{" "}
        {roster.length}
      </h2>
      <p>All-time attendance by batch</p>
      <div className="rosterFilters">
        <select
          aria-label="Student batch"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
        >
          <option value="">All batches</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <input
          type="search"
          aria-label="Search students"
          placeholder="Search students"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {!roster.length ? (
        <p>No matching students.</p>
      ) : (
        <OnDemand
          resource={"roster:" + ids.join(",") + ":" + revision}
          load={(signal) => readMarks((q) => q.in("batch_id", ids), signal)}
        >
          {(marks) => <RosterRows {...{ roster, marks, batches, open }} />}
        </OnDemand>
      )}
    </section>
  );
}
function RosterRows({ roster, marks, batches, open }) {
  const records = React.useMemo(() => {
    const map = new Map();
    for (const row of marks
      .filter(counted)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))) {
      if (!map.has(row.student)) map.set(row.student, []);
      map.get(row.student).push(row);
    }
    return map;
  }, [marks]);
  return roster.map((s) => {
    const rows = (records.get(s.id) || []).filter(
      (row) => row.batch === s.batch,
    );
    let streak = 0;
    for (let i = rows.length - 1; i >= 0 && rows[i].status === "Present"; i--)
      streak++;
    return (
      <StudentRow
        key={s.id + s.batch}
        view={() => open("Student profile", s)}
        student={s}
        batch={find(batches, s.batch)}
        rows={rows}
        streak={streak}
      />
    );
  });
}
function StudentRow({ view, student, batch, rows, streak }) {
  const [open, toggle] = useState(false);
  return (
    <div className="studentRecord">
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        <span>
          <strong>{student.name}</strong>
          <small>{batch}</small>
        </span>
        <Grade value={student.grade} fallback={student.belt} />
        <span className="recordMetrics">
          <span>
            <strong>{rate(rows)}</strong>
            <small>Attendance</small>
          </span>
          <span>
            <strong>{streak}</strong>
            <small>Current streak</small>
          </span>
          <span>
            <strong>
              {rows.filter((r) => r.status === "Present").length}/{rows.length}
            </strong>
            <small>Attended</small>
          </span>
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className="recordCharts">
          <button onClick={view}>View profile and belt history</button>
          <Personal u={student} attendance={rows} instructor />
        </div>
      )}
    </div>
  );
}
