import { ConfirmProvider, useConfirm, discard } from "./Confirm";
import {
  BranchRoll,
  Classes,
  Today,
  upcoming,
  sessionsFor,
  rpc,
} from "./Classes";
import { Settings } from "./Settings";
import { Activity, OnDemand, useQuery } from "./OnDemand";
import { Schedule, Audience, classTime, scheduleLabel } from "./Schedule";
import { Install } from "./Install";
import { DeleteControl, PeoplePicker, team } from "./controls";
import {
  grades,
  Grade,
  Photo,
  Avatar,
  setPhoto,
  clearPhotos,
  History,
  StudentCard,
  Bulk,
  Promotion,
  Reports,
  suggest,
} from "./training";
import { PageLoad, Count } from "./motion";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Building2,
  Users,
  GraduationCap,
  CalendarDays,
  Megaphone,
  ChartNoAxesCombined,
  KeyRound,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Camera,
  PanelLeft,
  Bell,
  Plus,
  ArrowRight,
  ClipboardCheck,
  UserPlus,
  CalendarClock,
  UserCheck,
  LogOut,
  X,
  Mail,
  Menu,
  Check,
  Pencil,
  Search,
  Clock,
  Medal,
  ShieldCheck,
  Eye,
  EyeOff,
  MapPin,
  Ellipsis,
  BookOpen,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import "./motion.css";
import "./activity.css";
import { scope, iso, offset, today, days, roles, belts, rate } from "./data";
const admin = [
    "Dashboard",
    "Branches",
    "Masters",
    "Batches",
    "Students",
    "Announcements",
    "Analytics",
    "Credentials",
  ],
  teacher = [
    "Dashboard",
    "Attendance",
    "History",
    "Students",
    "Messages",
    "Notices",
  ],
  pupil = [
    "Dashboard",
    "My Training",
    "Class & Attendance",
    "Analytics",
    "Notices",
    "Message Master",
  ];
const icons = {
  Dashboard: LayoutDashboard,
  Branches: Building2,
  Masters: UserCheck,
  Batches: CalendarDays,
  Students: GraduationCap,
  Announcements: Megaphone,
  Analytics: ChartNoAxesCombined,
  Credentials: KeyRound,
  Attendance: ClipboardCheck,
  History: Clock,
  Messages: Mail,
  Notices: Megaphone,
  "Class & Attendance": CalendarDays,
  "Message Master": Mail,
  "My Training": BookOpen,
};
const chartPage = (name) =>
  React.lazy(() => import("./Insights").then((m) => ({ default: m[name] })));
const Personal = chartPage("Personal"),
  Insights = chartPage("Insights"),
  ClassHistory = chartPage("ClassHistory");
const by = (a, id) => a.find((x) => x.id === id),
  name = (a, id) => by(a, id)?.name || "—",
  initials = (s) =>
    s
      .split(" ")
      .map((x) => x[0])
      .slice(0, 2)
      .join(""),
  fmt = (d, opt = { day: "numeric", month: "short" }) =>
    new Date(d + "T12:00").toLocaleDateString("en-US", opt),
  uid = () => crypto.randomUUID();
const colors = ["red", "blue", "amber", "green", "violet"],
  states = ["Present", "Absent", "Excused"];
import {
  recoveryAuth,
  client,
  login,
  readDB,
  profileDetails,
  readMarks,
  record,
  saveRow,
} from "./api";
function Icon({ i, I }) {
  return (
    <span className={"tile " + colors[i]}>
      <I size={20} />
    </span>
  );
}
function Logo() {
  return (
    <div className="logo">
      <img alt="Dojo emblem" width="39" src="/emblem.svg" />
      Dojo<span>Track</span>
    </div>
  );
}
function Trend({ groups, rows, recent = false }) {
  let [range, set] = useState(7);
  const { data, pending } = useQuery(recent ? String(range) : null, (signal) =>
    readMarks(
      (q) => q.gte("date", offset(1 - range)).lt("date", today),
      signal,
    ),
  );
  const dayGroups = React.useMemo(() => {
    const map = new Map();
    const start = offset(1 - range);
    for (const a of [...rows, ...(data || [])]) {
      if (a.date < start) continue;
      for (const key of [a.branch, a.batch]) {
        const k = key + "/" + a.date;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(a);
      }
    }
    return map;
  }, [rows, data, range]);
  const dates = Array.from({ length: range }, (_, i) => offset(i - range + 1));
  return (
    <section className="chart">
      <div className="between">
        <h2>Attendance overview</h2>
        <select value={range} onChange={(e) => set(+e.target.value)}>
          {[7, 14, 30].map((v) => (
            <option key={v} value={v}>
              Last {v} days
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-5 my-5">
        {groups.map((g, i) => (
          <small key={g.id}>
            <i style={{ background: paint(i) }} />
            {g.name}
          </small>
        ))}
      </div>
      {pending || (
        <div className="plot">
          {[100, 75, 50, 25, 0].map((v) => (
            <div className="gridline" key={v} style={{ bottom: v + "%" }}>
              <span>{v}%</span>
            </div>
          ))}
          {dates.map((d, j) => (
            <div key={d} className="bars">
              {groups.map((g, i) => {
                let p = rate(dayGroups.get(g.id + "/" + d) || []);
                return (
                  <div
                    tabIndex={0}
                    aria-label={g.name + " " + d + " " + p}
                    key={i}
                    data-tip={g.name + " · " + p}
                    style={{ background: paint(i), height: p === "—" ? 0 : p }}
                  />
                );
              })}
              <span>
                {range === 7
                  ? fmt(d, { weekday: "short" })
                  : j % Math.ceil(range / 6) === 0
                    ? fmt(d)
                    : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
function paint(i) {
  return ["#cf233b", "#303947", "#e69d28", "#248f81", "#5688df"][i % 5];
}
function Stats({ list }) {
  return (
    <div className="stats">
      {list.map(([label, v, I], i) => (
        <section key={i}>
          <Icon i={[0, 1, 2, 3][i]} I={I} />
          <div>
            <small>{label}</small>
            <Count value={v} />
          </div>
        </section>
      ))}
    </div>
  );
}
function Recovery({ back }) {
  const [auth] = useState(recoveryAuth);
  const [step, next] = useState(0),
    [email, address] = useState(""),
    [busy, pending] = useState(false),
    [error, report] = useState("");
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    report("");
    pending(true);
    try {
      if (!auth)
        throw Error("Recovery is unavailable until Supabase is connected.");
      if (step === 0) {
        const { error } = await auth.resetPasswordForEmail(email.trim());
        if (error) throw error;
      } else if (step === 1) {
        const { error } = await auth.verifyOtp({
          email: email.trim(),
          type: "recovery",
          token: form.get("token").trim(),
        });
        if (error) throw error;
      } else {
        if (form.get("password") !== form.get("repeat"))
          throw Error("Passwords do not match.");
        const { error } = await auth.updateUser({
          password: form.get("password"),
        });
        if (error) throw error;
        await auth.signOut({ scope: "local" });
      }
      next(step + 1);
    } catch (e) {
      report(e.message);
    } finally {
      pending(false);
    }
  }
  return (
    <div className="login">
      <section>
        <Logo />
        <h1>
          {
            [
              "Account recovery",
              "Check your email",
              "New password",
              "Password changed",
            ][step]
          }
        </h1>
        <p>
          {
            [
              "Students and staff should contact their administrator. Main Admins can use their private recovery email below.",
              "Enter the one-time code sent to your recovery address.",
              "Choose a unique password for this account.",
              "Sign in with your username and new password.",
            ][step]
          }
        </p>
        {step < 3 && (
          <form key={step} onSubmit={submit}>
            {step === 0 ? (
              <label>
                Main Admin email
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => address(e.target.value)}
                />
              </label>
            ) : step === 1 ? (
              <label>
                Recovery code
                <input
                  name="token"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  required
                />
              </label>
            ) : (
              <>
                <label>
                  New password
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    maxLength={128}
                    required
                  />
                </label>
                <label>
                  Confirm password
                  <input
                    name="repeat"
                    type="password"
                    autoComplete="new-password"
                    maxLength={128}
                    required
                  />
                </label>
              </>
            )}
            {error && (
              <p className="text-red-700" role="alert">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              {busy
                ? "Please wait…"
                : ["Send recovery code", "Verify code", "Change password"][
                    step
                  ]}
            </button>
          </form>
        )}
        <button
          disabled={busy}
          className="link mt-5 w-full"
          onClick={() => {
            if (step === 2) auth.signOut({ scope: "local" });
            back();
          }}
        >
          Back to sign in
        </button>
      </section>
    </div>
  );
}

function Login() {
  const [busy, setBusy] = useState(false),
    [err, E] = useState(""),
    [show, toggle] = useState(false);
  const [forgot, setForgot] = useState(false);
  if (forgot)
    return (
      <Recovery
        back={() => {
          E("");
          setForgot(false);
        }}
      />
    );
  return (
    <div className="login">
      <section>
        <Logo />
        <h1>Welcome back</h1>
        <p>Sign in to your college dojo</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            E("");
            setBusy(true);
            try {
              await login(fields.get("username"), fields.get("password"));
            } catch (error) {
              E(error.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Username
            <input
              autoComplete="username"
              name="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              placeholder="Enter your username"
            />
          </label>
          <label>
            Password
            <div className="relative">
              <input
                name="password"
                className="w-full"
                style={{ paddingRight: 50 }}
                autoComplete="current-password"
                type={show ? "text" : "password"}
                required
                placeholder="Enter your password"
              />
              <button
                className="bare eye"
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => toggle(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {err && (
            <p role="alert" className="text-red-700">
              {err}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? (
              <>
                <span className="spin" />
                Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight />
              </>
            )}
          </button>
        </form>
        <button
          className="link mt-5 w-full"
          disabled={busy}
          onClick={() => setForgot(true)}
        >
          Forgot password?
        </button>
      </section>
      {!busy && <Install />}
    </div>
  );
}
function Portal() {
  const [id, user] = useState(client ? undefined : null),
    [db, setDB] = useState(null),
    [err, E] = useState("");
  const version = React.useRef(0),
    request = React.useRef(null),
    last = React.useRef(0);
  const [leaving, leave] = useState(false);
  const current = React.useRef(id);
  current.current = id;
  React.useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_, session) =>
      user(session?.user.id || null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  async function reload() {
    if (!id || current.current !== id) return;
    const n = ++version.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const next = await readDB(id, controller.signal);
      if (n === version.current) {
        last.current = Date.now();
        setDB({ ...next, owner: id, revision: n });
        E("");
      }
    } catch (error) {
      if (n === version.current) {
        setDB(null);
        E(error.message || "Could not load records. Please retry.");
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  function commit(update) {
    if (id !== current.current) return;
    setDB((old) => (old?.owner === id ? update(old) : old));
    // A previous request may contain a snapshot from before this save.
    if (request.current) reload();
  }
  React.useEffect(() => {
    E("");
    setDB(null);
    if (!id) return;
    reload();
    const focus = () => {
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        !request.current &&
        Date.now() - last.current > 60000
      )
        reload();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      version.current++;
      request.current?.abort();
      clearPhotos();
      window.removeEventListener("online", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("focus", focus);
    };
  }, [id]);
  const exit = async () => {
    if (leaving) return;
    leave(true);
    version.current++;
    request.current?.abort();
    setDB(null);
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
      user(null);
    } catch {
      E("Sign-out could not be confirmed. Check your connection and retry.");
    } finally {
      leave(false);
    }
  };
  if (leaving)
    return (
      <div className="login">
        <section role="status">
          <Logo />
          <p className="text-center">Signing out…</p>
        </section>
      </div>
    );
  if (id === null) return <Login />;
  if (err)
    return (
      <div className="login">
        <section>
          <Logo />
          <p className="my-5">{err}</p>
          <div className="flex gap-2">
            <button onClick={reload}>Retry</button>
            <button onClick={exit}>Sign out</button>
          </div>
        </section>
      </div>
    );
  if (!db || db.owner !== id)
    return (
      <article>
        <Logo />
        <PageLoad page="Dashboard" />
      </article>
    );
  return (
    <ConfirmProvider key={id}>
      <App {...{ id, db, exit, reload, commit }} />
    </ConfirmProvider>
  );
}
function ProfilePanel({ user, db, save, open, hasTraining }) {
  const [editing, setEditing] = useState(false);
  const batch = by(db.batches, user.batch);
  return (
    <div className="profilePanel">
      <div className="profileHero">
        <Avatar x={user} refresh={db.photoVersion || 0} />
        <div>
          <strong>{user.name}</strong>
          <p>@{user.login}</p>
          <span className="roleTag">{roles[user.role]}</span>
        </div>
        <button
          aria-label="Edit photo"
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          <Camera />
        </button>
      </div>
      {editing && <Photo x={user} hideAvatar save={save} />}
      <dl className="profileInfo">
        {user.role !== 0 && (
          <div>
            <dt>
              <Building2 />
              Dojo
            </dt>
            <dd>{name(db.branches, user.branch)}</dd>
          </div>
        )}
        {batch && (
          <div>
            <dt>
              <CalendarDays />
              Batch
            </dt>
            <dd>{batch.name}</dd>
          </div>
        )}
        {user.grade && (
          <div>
            <dt>
              <Medal />
              Rank
            </dt>
            <dd>
              <Grade value={user.grade} fallback={user.belt} />
            </dd>
          </div>
        )}
      </dl>
      <div className="profileLinks">
        {hasTraining && user.role === 2 && (
          <button onClick={() => open("My training")}>
            <BookOpen />
            My training
            <ChevronRight />
          </button>
        )}
        <Settings {...{ user, save }} />
        <Install profile />
      </div>
      <button className="profileExit" onClick={() => open("Sign out?")}>
        <LogOut />
        Sign out
      </button>
    </div>
  );
}
function App({ id, db, exit, reload, commit }) {
  const [saving, busy] = useState(false),
    [problem, fail] = useState(""),
    [page, pageTo] = useState("Dashboard"),
    [modal, M] = useState(""),
    [mini, collapse] = useState(false),
    [toast, T] = useState(""),
    [rev, R] = useState(0),
    [menu, S] = useState("");
  const dirty = React.useRef(false),
    pull = React.useRef(null);
  const [pullDown, pulled] = useState(false);
  React.useEffect(() => {
    function warn(e) {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const ask = useConfirm();
  async function go(p) {
    if (page !== p && dirty.current && !(await discard(ask))) return;
    if (page !== p) dirty.current = false;
    fail("");
    pageTo(p);
    M("");
    S("");
    window.scrollTo(0, 0);
  }
  let u = by(db.users, id);
  const hasTraining =
    !!u.batch ||
    db.enrollments?.some((e) => e.user_id === id) ||
    db.history.some(
      (h) =>
        h.student_id === id &&
        (h.batch_id ||
          h.reason === "Admission" ||
          h.reason.startsWith("Existing record")),
    ) ||
    db.attendance.some((m) => m.student === id);
  let r = u.role,
    isAdmin = r < 2,
    isMaster = r === 2,
    nav =
      r === 0
        ? admin
        : r === 1
          ? [
              "Dashboard",
              "Attendance",
              "Masters",
              "Students",
              "Batches",
              "History",
              "Announcements",
              "Analytics",
              "Credentials",
            ]
          : isMaster
            ? hasTraining
              ? [...teacher, "My Training"]
              : teacher
            : pupil;
  let {
    branches,
    batches,
    students,
    masters,
    accounts,
    attendance,
    notices,
    messages,
    activity,
  } = scope(db, u);
  const enrollments = db.enrollments || [];
  const personalBatches = db.batches.filter(
    (b) => b.id === u.batch || b.participants?.includes(id),
  );
  const personalMarks = db.attendance.filter((m) => m.student === id);
  const nextLesson = personalBatches
    .map((b) => ({ b, c: upcoming(b, db.sessions) }))
    .filter((x) => x.c)
    .sort((a, b) =>
      (a.c.day + a.c.starts).localeCompare(b.c.day + b.c.starts),
    )[0];
  const people = new Map(db.users.map((p) => [p.id, p]));
  const starts = new Map(
    enrollments
      .filter((e) => !e.ended)
      .map((e) => [e.batch_id + ":" + e.user_id, e.started]),
  );
  const participants = [
    ...students,
    ...batches.flatMap((b) =>
      (b.participants || [])
        .filter((key) => people.has(key))
        .map((key) => ({
          ...people.get(key),
          batch: b.id,
          started: starts.get(b.id + ":" + key),
        })),
    ),
  ];
  const [selectedTraining, setPersonalFilter] = useState("");
  const personalIds = new Set(
    enrollments.filter((e) => e.user_id === id).map((e) => e.batch_id),
  );
  const myClasses = personalBatches.filter((b) => personalIds.has(b.id));
  const hasStudentHistory = personalMarks.some(
    (m) => !personalIds.has(m.batch),
  );
  const pastMasterClass = personalMarks.some(
    (m) => personalIds.has(m.batch) && !myClasses.some((b) => b.id === m.batch),
  );
  const choices = [];
  if (hasStudentHistory && (myClasses.length || pastMasterClass)) {
    choices.push(
      ["students", "When I was a student"],
      ["masters", "As a Master"],
    );
  }
  if (myClasses.length > 1 || (myClasses.length && pastMasterClass)) {
    choices.push(...myClasses.map((b) => [b.id, b.name]));
  }
  const personalFilter = choices.some(([key]) => key === selectedTraining)
    ? selectedTraining
    : "";
  const matchesTraining = (key) =>
    !personalFilter ||
    (personalFilter === "masters"
      ? personalIds.has(key)
      : personalFilter === "students"
        ? !personalIds.has(key)
        : key === personalFilter);
  const trainingRows = personalMarks.filter((m) => matchesTraining(m.batch));
  const recipients = masters.filter((m) => m.active);
  const messageGroups = new Map();
  for (const m of messages) {
    if (!messageGroups.has(m.send_id)) messageGroups.set(m.send_id, []);
    messageGroups.get(m.send_id).push(m);
  }
  const unread = messages.filter((x) => x.status === "Unread").length,
    now = attendance.filter((x) => x.date === today),
    groups = r ? batches : branches;
  async function save(title, write, again) {
    if (saving) return;
    busy(true);
    T("");
    fail("");
    try {
      const result = await write();
      const warning = typeof result === "string" ? result : result?.warning;
      if (result?.update) commit(result.update);
      else reload();
      R((n) => n + 1);
      M(again || "");
      S("");
      T(typeof warning === "string" ? warning : title);
      clearTimeout(window.timer);
      window.timer = setTimeout(() => T(""), 2600);
      return true;
    } catch (error) {
      fail(error.message || "Could not save. Please try again.");
      return false;
    } finally {
      busy(false);
    }
  }
  function open(title, x = {}) {
    M({ title, x });
  }
  function edit(kind, x = {}) {
    S("");
    M({ kind, x });
  }
  const add = (k) => (
    <button className="primary" onClick={() => edit(k)}>
      <Plus /> {k === "Announcement" ? "New Announcement" : "Add " + k}
    </button>
  );
  function navButton(p) {
    const I = icons[p];
    return (
      <button
        key={p}
        title={p}
        className={page === p ? "chosen" : ""}
        onClick={() => go(p)}
      >
        <I />
        <span>{p === "Class & Attendance" ? "Classes" : p}</span>
        {p === "Messages" && unread > 0 && <b>{unread}</b>}
      </button>
    );
  }
  const actions = [
    "Branch",
    "Master",
    "Batch",
    "Student",
    "Announcement",
  ].slice(r);
  const singular =
    page === "Branches"
      ? "Branch"
      : page === "Batches"
        ? "Batch"
        : page.slice(0, -1);
  const action =
    page === "Dashboard" ? (
      isAdmin ? (
        <div className="relative">
          <button className="primary" onClick={() => S(menu ? "" : "actions")}>
            <Plus />
            Quick Actions
            <ChevronDown size={15} />
          </button>
          {menu === "actions" && (
            <section className="popup">
              {actions.map((k) => (
                <button key={k} onClick={() => edit(k)}>
                  <Plus />
                  {k === "Announcement" ? "New" : "Add"} {k}
                </button>
              ))}
            </section>
          )}
        </div>
      ) : isMaster ? (
        <button className="primary" onClick={() => go("Attendance")}>
          <ClipboardCheck />
          Take Attendance
        </button>
      ) : null
    ) : page === "Notices" && isMaster ? (
      add("Announcement")
    ) : isAdmin && actions.includes(singular) ? (
      add(singular)
    ) : null;
  function feed() {
    return (
      <section>
        <h2>Recent activity</h2>
        {!activity.length && <p className="my-5">No activity yet.</p>}
        {activity.slice(0, 5).map(({ title, at, body, i }, j) => {
          let min = Math.floor((Date.now() - at) / 60000);
          return (
            <div key={j} className="event">
              <Icon
                i={[3, 1, 0, 2, 4][i]}
                I={
                  [
                    ClipboardCheck,
                    UserPlus,
                    Megaphone,
                    CalendarClock,
                    UserCheck,
                  ][i]
                }
              />
              <div className="grow min-w-0">
                <div className="between">
                  <b>{title}</b>
                  <small>
                    {min < 1
                      ? "Now"
                      : min < 60
                        ? min + "m ago"
                        : min < 1440
                          ? Math.floor(min / 60) + "h ago"
                          : Math.floor(min / 1440) + "d ago"}
                  </small>
                </div>
                <p className="truncate">{body}</p>
              </div>
            </div>
          );
        })}
        <button className="link w-full" onClick={() => M("Activity")}>
          View all activity <ArrowRight />
        </button>
      </section>
    );
  }
  function overview() {
    return (
      <section className="overview">
        <div className="between">
          <h2>{r ? "Batch" : "Branch"} overview</h2>
          <button
            className="link"
            onClick={() => go(r ? "Batches" : "Branches")}
          >
            View all <ArrowRight />
          </button>
        </div>
        <div className="overflow-auto">
          <table>
            <thead>
              <tr>
                {[
                  r ? "Batch" : "Branch",
                  r ? "Master" : "Masters",
                  r ? "Time" : "Batches",
                  "Students",
                  "Today’s attendance",
                  r ? "Days" : "Status",
                  "",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((x) => {
                let key = r ? "batch" : "branch",
                  v = rate(now.filter((a) => a[key] === x.id));
                return (
                  <tr
                    key={x.id}
                    onClick={() => edit(r ? "Batch" : "Branch", x)}
                  >
                    <td>
                      <b className="flex items-center gap-3">
                        <span className="tile neutral">
                          <Building2 />
                        </span>
                        {x.name}
                      </b>
                    </td>
                    <td>
                      {r
                        ? team(x, masters)
                        : masters.filter((m) => m.branch === x.id).length}
                    </td>
                    <td>
                      {r
                        ? scheduleLabel(x)
                        : batches.filter((m) => m.branch === x.id).length}
                    </td>
                    <td>
                      {
                        (x.masters_class ? participants : students).filter(
                          (m) => m[key] === x.id,
                        ).length
                      }
                    </td>
                    <td>
                      <div className="flex items-center gap-3">
                        <div className="meter">
                          <div style={{ width: v === "—" ? 0 : v }} />
                        </div>
                        {v}
                      </div>
                    </td>
                    <td>{r ? x.days.join(", ") : <Badge x={x} />}</td>
                    <td>
                      <ChevronRight />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
  function progressCard(detail = false, attendanceRows = attendance) {
    const rank = grades[u.grade - 1],
      target = rank && grades[u.grade];
    const attended = attendanceRows.filter((a) => a.status === "Present");
    const recent = attended.filter((a) =>
      u.graded ? a.date > u.graded : a.date >= u.joined,
    );
    return (
      <section className="studentProgress">
        <div className="rankStrip">
          <div>
            <small>Current rank</small>
            <h2>{rank?.rank || "Unconfirmed"}</h2>
            {rank ? rank.belt + " belt" : u.belt}
          </div>
          {rank && (
            <div
              className="tiedBelt"
              aria-hidden="true"
              style={{ "--fabric": rank?.paint || "#eee" }}
            >
              <div />
            </div>
          )}
        </div>
        {detail && (
          <div className="rankDates">
            {target && (
              <div>
                Next rank
                <b>
                  <Grade value={target.id} />
                </b>
              </div>
            )}
            {u.graded && (
              <div>
                Last grading<b>{fmt(u.graded, { dateStyle: "medium" })}</b>
              </div>
            )}
            {u.joined && (
              <div>
                Joined<b>{fmt(u.joined, { dateStyle: "medium" })}</b>
              </div>
            )}
          </div>
        )}
        <div className="practiceNumbers">
          <div>
            Overall attendance<strong>{rate(attendanceRows)}</strong>
          </div>
          <div>
            Since {u.graded ? "grading" : "joining"}
            <strong>
              {recent.length}{" "}
              <small>{recent.length === 1 ? "class" : "classes"}</small>
            </strong>
          </div>
        </div>
        <button
          onClick={() =>
            detail && isMaster
              ? document.getElementById("personalAnalytics")?.scrollIntoView()
              : go(detail ? "Analytics" : "My Training")
          }
        >
          {detail ? <ClipboardCheck /> : <BookOpen />}
          {detail ? "Attendance analytics" : "My Training"}
          <ChevronRight />
        </button>
      </section>
    );
  }
  function dashboard() {
    if (isAdmin)
      return (
        <>
          <Stats
            list={[
              [
                r ? "Total Batches" : "Total Branches",
                groups.length,
                r ? CalendarDays : Building2,
              ],
              [
                "Active Masters",
                masters.filter((x) => x.active).length,
                UserCheck,
              ],
              ["Total Students", students.length, GraduationCap],
              ["Today’s Attendance", rate(now), ClipboardCheck],
            ]}
          />
          <div className="split">
            <Trend groups={groups} rows={now} key={db.revision} recent />
            {feed()}
          </div>
          {overview()}
        </>
      );
    if (isMaster) {
      let list = batches.filter((x) =>
        sessionsFor(x, today, db.sessions).some((c) => !c.cancelled),
      );
      return (
        <>
          <Stats
            list={[
              ["Today’s Batches", list.length, CalendarDays],
              ["Unread Messages", unread, Mail],
              [
                batches.some((b) => b.masters_class)
                  ? "Participants"
                  : "Students",
                new Set(participants.map((s) => s.id)).size,
                GraduationCap,
              ],
              ["Attendance", rate(now), ClipboardCheck],
            ]}
          />
          {nav.includes("My Training") && (
            <section className="nextPractice masterNext">
              <div className="practiceLabel">
                <BookOpen />
                My next training
              </div>
              <h2>
                {nextLesson
                  ? nextLesson.b.name +
                    " · " +
                    fmt(nextLesson.c.day) +
                    " · " +
                    nextLesson.c.starts.slice(0, 5)
                  : "No upcoming training"}
              </h2>
              <div>
                {grades[u.grade - 1]?.name || "Dan not set"} ·{" "}
                {rate(personalMarks)} attendance
              </div>
              <button onClick={() => go("My Training")}>
                My Training <ChevronRight />
              </button>
            </section>
          )}
          <h2>Teaching schedule</h2>
          <Today
            {...{ batches }}
            sessions={db.sessions}
            marks={now}
            start={(c) => {
              go("Attendance");
              S(c);
            }}
          />
          <Trend groups={groups} rows={now} key={db.revision} recent />
        </>
      );
    }
    let b = batches[0],
      next = upcoming(b, db.sessions);
    return (
      <>
        <div className="studentPair">
          <section className="nextPractice">
            <div className="practiceLabel">
              <CalendarDays /> Next class
            </div>
            {next ? (
              <div>
                <h2>
                  {fmt(next.day, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                </h2>
                <strong>{next.starts.slice(0, 5)}</strong>
              </div>
            ) : (
              <h2>
                {b ? "No upcoming classes" : "Waiting for a batch assignment"}
              </h2>
            )}
            {b && (
              <div>
                <b>
                  {b.name} · {branches[0]?.name}
                </b>
                <div>Master {team(b, masters)}</div>
              </div>
            )}
            <button onClick={() => go("Class & Attendance")}>
              View schedule <ChevronRight />
            </button>
          </section>
          {progressCard()}
        </div>
        <h2>Latest notices</h2>
        {posts()}
      </>
    );
  }
  function schedule(b = batches[0]) {
    if (!b) return <section>Waiting for a batch assignment.</section>;
    return (
      <section>
        <div className="between">
          <h2>Weekly schedule</h2>
          <CalendarDays />
        </div>
        <b>
          {b.name} · {branches[0]?.name}
        </b>
        <p>Master {team(b, db.users)}</p>
        <div className="weekSlots">
          {days
            .filter((day) => b.days.includes(day))
            .map((day) => (
              <div key={day}>
                <small>{day}</small>
                <strong>{classTime(b, day)?.slice(0, 5)}</strong>
              </div>
            ))}
        </div>
        {db.sessions
          .filter(
            (c) =>
              c.batch_id === b.id &&
              (!c.origin ||
                c.cancelled ||
                c.day !== c.origin ||
                c.starts.slice(0, 5) !==
                  classTime(b, days[new Date(c.day + "T12:00").getDay()])),
          )
          .map((c) => (
            <p key={c.id}>
              {c.origin && c.origin !== c.day && c.origin + " → "}
              {c.day} · {c.starts.slice(0, 5)} ·{" "}
              {c.cancelled ? "Cancelled" : c.origin ? "Rescheduled" : "Extra"}
              {c.optional ? " · Optional" : ""}
            </p>
          ))}
      </section>
    );
  }
  function posts() {
    return notices.length ? (
      notices.map((x, i) => (
        <section className="noticeCard" key={x.id}>
          <small>
            <i />
            {x.audience === "person"
              ? x.recipients.includes(id)
                ? "For you"
                : x.recipients.length > 1
                  ? x.recipients.length + " recipients"
                  : "To " + name(db.users, x.recipient_id)
              : x.audience === "assigned"
                ? "Students"
                : [
                    x.scope,
                    x.target && name([...branches, ...batches], x.target),
                    x.audience === "masters"
                      ? "Masters"
                      : x.audience === "students"
                        ? "Students"
                        : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}{" "}
            · {fmt(x.date)}
          </small>
          {x.recipients?.length > 1 && (
            <details>
              <summary>View recipients</summary>
              <p>
                {x.recipients
                  .map((person) => name(db.users, person))
                  .join(", ")}
              </p>
            </details>
          )}
          <h3>{x.title}</h3>
          <p>{x.body}</p>
          {(!r ||
            x.created_by === id ||
            (r === 1 &&
              x.scope !== "Global" &&
              (x.target === u.branch ||
                batches.some((b) => b.id === x.target)))) && (
            <details
              className="noticeActions"
              name="notice-menu"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  e.currentTarget.open = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector("summary").focus();
                }
              }}
            >
              <summary aria-label="Notice actions">•••</summary>
              <div
                className="noticeOptions"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.currentTarget.parentElement.open = false;
                }}
              >
                {(!r || x.created_by === id) &&
                  !(x.scope === "Batch" && x.audience === "students") && (
                    <button
                      className="link"
                      onClick={() => edit("Announcement", x)}
                    >
                      Edit notice
                    </button>
                  )}
                <button
                  className="danger"
                  disabled={db.enrollments === null || saving}
                  onClick={async () => {
                    if (
                      await ask(
                        "Delete notice?",
                        "Remove “" +
                          x.title +
                          "” for all recipients? Any linked class stays scheduled.",
                        "Delete notice",
                        { danger: true },
                      )
                    )
                      save("Notice deleted", () =>
                        rpc("delete_notice", { notice: x.id }),
                      );
                  }}
                >
                  Delete notice
                </button>
              </div>
            </details>
          )}
        </section>
      ))
    ) : (
      <section>No notices yet.</section>
    );
  }
  function directory() {
    let kind = singular,
      list = {
        Branches: branches,
        Students: students,
        Masters: masters,
        Batches: batches,
        Credentials: accounts,
      }[page];
    const pending = students.filter((s) => s.grade >= 10 && s.role === 3);
    return (
      <>
        {page === "Students" && (
          <div className="tools">
            {isAdmin && (
              <button onClick={() => M("Bulk admission")}>
                <UserPlus />
                Bulk admission
              </button>
            )}
            <button onClick={() => open("Promote students")}>
              <Medal />
              Promote batch
            </button>
            {isAdmin && (
              <button onClick={() => M("Archived students")}>Archive</button>
            )}
            {isMaster && <button onClick={() => M("Reports")}>Reports</button>}
          </div>
        )}
        {page === "Students" && isAdmin && !!pending.length && (
          <details className="reviewRanks">
            <summary>Eligible for Master approval · {pending.length}</summary>
            {pending.map((s) => (
              <Row
                key={s.id}
                title={s.name}
                body={grades[s.grade - 1].name}
                click={() => open("Student profile", s)}
              />
            ))}
          </details>
        )}
        <Directory
          key={page}
          {...{ list, page, kind, branches, batches, masters, edit, r, open }}
        />
      </>
    );
  }
  function content() {
    switch (page) {
      case "Dashboard":
        return dashboard();
      case "My Training":
        if (isMaster)
          return (
            <>
              {choices.length > 0 && (
                <label className="between trainingFilter mb-4">
                  My attendance
                  <select
                    aria-label="My attendance"
                    value={personalFilter}
                    onChange={(e) => setPersonalFilter(e.target.value)}
                  >
                    <option value="">All my training</option>
                    {choices.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="studentPair trainingPair">
                {progressCard(true, trainingRows)}
                <section>
                  <History x={u} db={db} />
                </section>
              </div>
              {personalBatches
                .filter((b) => matchesTraining(b.id))
                .map((b) => (
                  <React.Fragment key={b.id}>{schedule(b)}</React.Fragment>
                ))}
              <Calendar rows={trainingRows} />
              <h2 id="personalAnalytics">Personal analytics</h2>
              <Personal key={personalFilter} u={u} attendance={trainingRows} />
            </>
          );
        return (
          <>
            <div className="studentPair trainingPair">
              {progressCard(true)}
              <section>
                <History x={u} db={db} />
              </section>
            </div>
            {schedule()}
          </>
        );
      case "History":
        return (
          <ClassHistory
            busy={saving}
            {...{ batches, masters, students: participants, save, open }}
            revision={db.revision}
            start={(c) => {
              go("Attendance");
              S(c);
            }}
          />
        );
      case "Analytics":
        return r === 3 ? (
          <Personal {...{ u, db, attendance }} />
        ) : (
          <Insights
            {...{
              students: participants,
              batches,
              branches,
              masters,
              open,
              hasTypes: db.enrollments !== null,
            }}
            revision={db.revision}
          />
        );
      case "Announcements":
      case "Notices":
        return posts();
      case "Attendance": {
        const Roll = r === 1 ? BranchRoll : Classes;
        return (
          <Roll
            {...(r === 1
              ? { sessions: db.sessions, masters, history: () => go("History") }
              : {})}
            {...{ batches, students: participants, save, Mat, dirty, problem }}
            userId={id}
            busy={saving}
            resetError={() => fail("")}
            initial={menu}
            revision={db.revision}
          />
        );
      }
      case "Class & Attendance":
        return (
          <>
            {schedule()}
            <Calendar rows={attendance} />
          </>
        );
      case "Messages":
      case "Message Master":
        return (
          <>
            {!isMaster && (
              <section>
                <h2>Message a Master</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget,
                      v = Object.fromEntries(new FormData(form));
                    const send_id = crypto.randomUUID();
                    const payload = (master_id) => ({
                      send_id,
                      category: v.category,
                      message_text: v.body.trim(),
                      student_id: id,
                      master_id,
                    });
                    save("Message sent", () =>
                      saveRow(
                        client
                          .from("messages")
                          .insert(
                            v.recipient === "all"
                              ? recipients.map((m) => payload(m.id))
                              : payload(v.recipient),
                          )
                          .select(),
                        "messages",
                      ),
                    ).then((ok) => {
                      if (ok) form.reset();
                    });
                  }}
                >
                  <label>
                    Recipient
                    <select
                      name="recipient"
                      required
                      defaultValue={
                        recipients.length === 1 ? recipients[0].id : ""
                      }
                    >
                      <option value="">Choose a Master</option>
                      {recipients.length > 1 && (
                        <option value="all">
                          {recipients.length === 2
                            ? "Both Masters"
                            : "All Masters"}
                        </option>
                      )}
                      {recipients.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Category
                    <select name="category">
                      {[
                        "Leave Request",
                        "Injury/Health",
                        "Schedule Doubt",
                        "General",
                      ].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <textarea name="body" required placeholder="Your message" />
                  <button
                    disabled={saving || !recipients.length}
                    className="primary"
                  >
                    Send message
                  </button>
                </form>
              </section>
            )}
            {!messages.length && "No messages yet."}
            {messages.map((x) => (
              <Conversation
                key={x.id}
                x={x}
                master={isMaster}
                sender={
                  isMaster ? name(students, x.student) : name(masters, x.master)
                }
                group={
                  isMaster || !x.send_id ? [x] : messageGroups.get(x.send_id)
                }
                save={save}
                busy={saving}
              />
            ))}
          </>
        );
      default:
        return directory();
    }
  }
  const profile = (
    <button className="profile" onClick={() => M("Profile")}>
      <Avatar x={u} refresh={db.photoVersion || 0} />
      <div>
        <b>{u.name}</b>
        <p>{roles[r]}</p>
      </div>
      <ChevronDown size={16} />
    </button>
  );
  return (
    <div className={mini ? "app mini" : "app"}>
      {menu === "actions" && (
        <div className="fixed inset-0 z-10" onClick={() => S("")} />
      )}
      <aside>
        <Logo />
        <nav>
          {nav.map((p, i) => (
            <React.Fragment key={p}>
              {isAdmin && [0, 1, nav.length - 3].includes(i) && (
                <small>
                  {i === 0
                    ? "Overview"
                    : i === 1
                      ? "Management"
                      : "Administration"}
                </small>
              )}
              {navButton(p)}
            </React.Fragment>
          ))}
        </nav>
        <div className="grow" />

        <button
          className="switch"
          title="Sign out"
          onClick={() => M("Sign out?")}
        >
          <LogOut />
          <span>Sign out</span>
        </button>
      </aside>
      {page === "Dashboard" && !menu && !modal && !saving && (
        <Install dashboard />
      )}
      <main>
        <header>
          <button
            className="bare desktop"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!mini)}
          >
            <PanelLeft />
          </button>
          <div className="desktop crumb">
            {r === 0 ? "All Branches" : branches[0].name}{" "}
            <ChevronRight size={15} />
            <b>{page}</b>
          </div>
          <div className="mobile">
            <Logo />
          </div>
          <div className="grow" />
          <button
            className="bare relative"
            title="Notifications"
            onClick={() => M("Notifications")}
          >
            <Bell size={21} />
            {notices.length > 0 && <em />}
          </button>
          {r >= 2 && (
            <button
              className="bare relative"
              title={isMaster ? "Messages" : "Message Master"}
              onClick={() => go(isMaster ? "Messages" : "Message Master")}
            >
              <Mail />
              {isMaster && unread > 0 && <em />}
            </button>
          )}
          {profile}
        </header>
        <article
          key={id + page}
          onTouchStart={(e) => {
            pull.current =
              window.scrollY === 0 && !dirty.current && e.touches.length === 1
                ? e.touches[0]
                : null;
          }}
          onTouchEnd={(e) => {
            const t = pull.current,
              end = e.changedTouches[0];
            pull.current = null;
            if (
              t &&
              end.clientY - t.clientY > 105 &&
              Math.abs(end.clientX - t.clientX) < 45 &&
              !dirty.current &&
              !pullDown &&
              !saving
            ) {
              pulled(true);
              reload().finally(() => pulled(false));
            }
          }}
        >
          <div className="between heading">
            <div>
              <h1>{page}</h1>
              <p className="flex items-center gap-2">
                <CalendarDays size={16} />
                {fmt(today, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
            </div>
            {action}
          </div>

          {page === "Dashboard" &&
            (u.batch || (isMaster && hasTraining)) &&
            db.history.find(
              (h) =>
                h.student_id === u.id &&
                !h.reversed &&
                h.reason !== "Correction",
            )?.reason === "Promotion" && (
              <section className="between">
                <div>
                  <b>Promoted to {grades[u.grade - 1]?.name}</b>
                  <p>{u.graded}</p>
                </div>
                <button onClick={() => go("My Training")}>Belt history</button>
              </section>
            )}
          {pullDown && (
            <div
              className="refreshLine"
              role="status"
              aria-label="Refreshing records"
            />
          )}
          <React.Suspense
            fallback={
              <section className="skeleton">
                <i style={{ height: 250 }} />
              </section>
            }
          >
            {content()}
          </React.Suspense>
        </article>
      </main>
      <footer>
        {nav.slice(0, nav.length > 5 ? 4 : 5).map(navButton)}
        {nav.length > 5 && (
          <button
            title="More"
            className={nav.indexOf(page) >= 4 ? "chosen" : ""}
            onClick={() => M("More")}
          >
            <Menu />
            More{isMaster && unread > 0 && <b>{unread}</b>}
          </button>
        )}
      </footer>
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) M("");
          }}
          onKeyDown={(e) => e.key === "Escape" && M("")}
        >
          <section
            role="dialog"
            className={
              modal === "Profile"
                ? "profileSheet"
                : ["Student profile", "Master profile"].includes(modal.title)
                  ? "personPanel"
                  : undefined
            }
          >
            <div className="between">
              <h2>
                {typeof modal === "string"
                  ? modal
                  : modal.title
                    ? modal.title
                    : modal.kind === "Credential"
                      ? "Manage login"
                      : (modal.x.id ? "Edit " : "Add ") + modal.kind}
              </h2>
              <button className="bare" title="Close" onClick={() => M("")}>
                <X />
              </button>
            </div>
            {modal === "Sign out?" ? (
              <>
                <p className="my-5">
                  Sign out of DojoTrack on this device?
                  {dirty.current && " Unsaved attendance changes will be lost."}
                </p>
                <div className="tools">
                  <button autoFocus onClick={() => M("")}>
                    Cancel
                  </button>
                  <button className="primary" onClick={exit}>
                    Sign out
                  </button>
                </div>
              </>
            ) : modal.title === "Master rank" && isAdmin ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const person = modal.x,
                    destination = Number(
                      new FormData(e.currentTarget).get("dan"),
                    );
                  if (
                    await ask(
                      "Save Master rank?",
                      person.name +
                        " · " +
                        (grades[person.grade - 1]?.name || "Dan not set") +
                        " → " +
                        grades[destination - 1].name +
                        ". This applies to all classes and will be recorded in belt history.",
                      "Save rank",
                    )
                  )
                    save("Master rank updated", () =>
                      rpc("set_master_rank", {
                        person: person.id,
                        expected: person.grade ?? null,
                        destination,
                      }),
                    );
                }}
              >
                <div className="studentIntro">
                  <Avatar x={modal.x} />
                  <div>
                    <h3>{modal.x.name}</h3>
                    <Grade value={modal.x.grade} fallback="Dan not set" />
                  </div>
                </div>
                <label>
                  {modal.x.grade ? "New Dan" : "Current Dan"}
                  <select name="dan" defaultValue="" required>
                    <option value="">Choose rank</option>
                    {grades
                      .slice(9)
                      .filter((g) => g.id > (modal.x.grade || 0))
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button className="primary" disabled={saving}>
                  Save rank
                </button>
              </form>
            ) : ["Student profile", "Master profile"].includes(modal.title) ? (
              <OnDemand
                resource={modal.x.id + "/" + db.revision}
                load={(signal) => profileDetails(modal.x.id, r < 3, signal)}
              >
                {(details) => (
                  <StudentCard
                    Personal={Personal}
                    {...{
                      x: modal.x,
                      u,
                      db: { ...db, ...details },
                      save,
                      edit,
                      open,
                      Calendar,
                    }}
                  />
                )}
              </OnDemand>
            ) : modal.title === "Promote students" ? (
              <Promotion
                {...{ x: modal.x, students: participants, batches, u, save }}
              />
            ) : modal === "Bulk admission" ? (
              <Bulk {...{ branches, batches, db, r, save }} />
            ) : modal === "Reports" ? (
              <OnDemand
                resource="reports"
                load={(signal) => readMarks(undefined, signal)}
              >
                {(marks) => (
                  <Reports
                    students={students}
                    batches={batches}
                    attendance={
                      scope({ ...db, attendance: marks }, u).attendance
                    }
                  />
                )}
              </OnDemand>
            ) : modal === "Archived students" ? (
              <>
                {db.users
                  .filter((x) => x.archived)
                  .map((x) => (
                    <Row
                      key={x.id}
                      title={x.name}
                      body={x.login}
                      click={() => open("Student profile", x)}
                    />
                  ))}
                {!db.users.some((x) => x.archived) && (
                  <p>No archived students.</p>
                )}
              </>
            ) : modal === "My training" ? (
              <>
                <History x={u} db={db} />
                <Calendar
                  rows={db.attendance.filter((m) => m.student === u.id)}
                />
              </>
            ) : modal === "More" ? (
              <nav>{nav.map(navButton)}</nav>
            ) : modal === "Profile" ? (
              <ProfilePanel
                hasTraining={hasTraining}
                user={u}
                db={db}
                save={save}
                open={(value) =>
                  value === "My training" ? go("My Training") : M(value)
                }
              />
            ) : modal === "Activity" ? (
              <Activity
                events={db.events}
                row={(x, i) => (
                  <Row
                    key={i}
                    title={x.title}
                    body={x.body + " · " + new Date(x.at).toLocaleString()}
                  />
                )}
              />
            ) : modal === "Notifications" ? (
              <>
                {u.batch && <History x={u} db={db} />}
                {posts()}
              </>
            ) : (
              <Editor
                key={modal.again || modal.kind}
                {...{ db, ...modal, branches, batches, masters, save, r, u }}
              />
            )}
          </section>
        </div>
      )}
      {saving && (
        <div className="saving">
          <div className="toast" role="status">
            <span className="spin" />
            Saving…
          </div>
        </div>
      )}
      {problem && (
        <button role="alert" className="toast" onClick={() => fail("")}>
          {problem}
          <X />
        </button>
      )}
      {toast && (
        <div className="toast" role="status" key={rev}>
          <Check />
          {toast}
        </div>
      )}
    </div>
  );
}
function Conversation({ x, master, sender, group, save, busy }) {
  const ask = useConfirm();
  const [editing, setEditing] = useState(null);
  const subject = master ? "reply" : "message",
    text = master ? x.reply : x.body;
  const broadcast = !master && group.length > 1;
  const locked =
    x.status === "Resolved" ||
    (!master && group.some((m) => m.status === "Resolved"));
  const editable =
    !locked && (master ? !!x.reply && !x.reply_deleted : !x.message_deleted);
  const write = (operation, content = null) => {
    const title =
      operation === "resolve"
        ? "Message resolved"
        : operation === "reply"
          ? "Reply sent"
          : (master ? "Reply" : "Message") +
            (operation === "delete" ? " deleted" : " updated");
    return save(title, async () => {
      const data = await rpc("change_message", {
        target: x.id,
        operation,
        content,
        expected: editing?.revision ?? x.revision,
      });
      return saveRow({ data }, "messages");
    }).then((ok) => {
      if (ok) setEditing(null);
    });
  };
  return (
    <section className="noticeCard messageCard">
      <div className="between">
        <b>{master ? sender : x.category}</b>
        <span className="pill">{x.status}</span>
      </div>
      <small>
        {master ? x.category : sender} · {fmt(x.date)}
      </small>
      {editable && !editing && (
        <details
          className="noticeActions"
          name="message-actions"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget))
              e.currentTarget.open = false;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary").focus();
            }
          }}
        >
          <summary aria-label={master ? "Reply actions" : "Message actions"}>
            •••
          </summary>
          <div
            className="noticeOptions"
            onMouseDown={(e) => e.preventDefault()}
          >
            <button onClick={() => setEditing({ text, revision: x.revision })}>
              Edit {subject}
            </button>
            <button
              className="danger"
              onClick={async (e) => {
                e.currentTarget.closest("details").open = false;
                if (
                  await ask(
                    "Delete " + subject + "?",
                    broadcast
                      ? "Remove this message for all recipients? Each conversation will keep a deletion notice."
                      : "The text will be removed for both people. A deletion notice will remain.",
                    "Delete " + subject,
                    { danger: true },
                  )
                )
                  write("delete");
              }}
            >
              Delete {subject}
            </button>
          </div>
        </details>
      )}
      <p className="my-3">
        {x.message_deleted ? <em>This message was deleted</em> : x.body}
        {x.message_edited && <small> · Edited</small>}
      </p>
      {(x.reply || x.reply_deleted) && (
        <div className="messageReply">
          <b>Reply</b>
          <p>
            {x.reply_deleted ? <em>This reply was deleted</em> : x.reply}
            {x.reply_edited && <small> · Edited</small>}
          </p>
        </div>
      )}
      {broadcast && (
        <small>
          {locked
            ? "Shared message locked because a conversation was resolved."
            : !x.message_deleted
              ? "Changes apply to all " + group.length + " recipients."
              : null}
        </small>
      )}
      {editable && editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            write("edit", editing.text.trim());
          }}
        >
          <label>
            Edit {subject}
            <textarea
              autoFocus
              required
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              disabled={
                busy || !editing.text.trim() || editing.text.trim() === text
              }
              className="primary"
            >
              Save changes
            </button>
          </div>
        </form>
      )}
      {master && !locked && !editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            write("reply", e.currentTarget.elements.reply.value.trim());
          }}
        >
          {!x.reply && !x.reply_deleted && !x.message_deleted && (
            <textarea name="reply" placeholder="Write a reply" required />
          )}
          <div className="flex gap-2">
            {!x.reply && !x.reply_deleted && !x.message_deleted && (
              <button disabled={busy} className="primary">
                Reply
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => write("resolve")}
            >
              Mark Resolved
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
function Badge({ x }) {
  return (
    <span className={"pill " + (x.active ? "Present" : "Absent")}>
      {x.active ? "● Active" : "Inactive"}
    </span>
  );
}
function Row({ title, body, click, children }) {
  return (
    <div className="row" onClick={click}>
      <div className="grow">
        <b>{title}</b>
        <p>{body}</p>
      </div>
      {children}
      {click && (
        <button className="bare" aria-label={"Open " + title}>
          <ChevronRight />
        </button>
      )}
    </div>
  );
}
function Directory({
  open,
  list,
  page,
  kind,
  branches,
  batches,
  masters,
  edit,
  r,
}) {
  const [limit, more] = useState(30);
  const sentinel = React.useRef(null);
  const [f, setFilters] = useState({});
  const F = (next) => {
    more(30);
    setFilters(next);
  };
  const deferred = React.useDeferredValue(f);
  let student = kind === "Student",
    cred = kind === "Credential";
  const filter = (k, label, options) => (
    <select
      aria-label={label}
      value={f[k] || ""}
      onChange={(e) => F({ ...f, [k]: e.target.value })}
    >
      <option value="">All {label}</option>
      {options.map((o) => (
        <option key={o.id || o} value={o.id || o}>
          {o.name || o}
        </option>
      ))}
    </select>
  );
  const rows = list.filter((x) =>
    Object.entries(deferred).every(
      ([k, v]) =>
        !v ||
        (k === "q"
          ? [x.name, x.login, x.location]
              .join(" ")
              .toLowerCase()
              .includes(v.toLowerCase())
          : k === "active"
            ? x.active === (v === "Active")
            : x[k] === v),
    ),
  );
  React.useEffect(() => {
    if (
      !student ||
      !sentinel.current ||
      limit >= rows.length ||
      !window.IntersectionObserver ||
      f !== deferred
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          more((n) => (n === limit ? n + 30 : n));
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [student, limit, rows.length, f, deferred]);
  return (
    <section>
      <div className="flex flex-wrap gap-2 mb-4">
        <input
          className="grow"
          style={{ width: 160 }}
          placeholder={"Search " + page.toLowerCase()}
          onChange={(e) => F({ ...f, q: e.target.value })}
        />
        {!r && kind !== "Branch" && filter("branch", "branches", branches)}
        {student && (
          <>
            {filter("batch", "batches", batches)}
            {filter("belt", "belts", belts)}
          </>
        )}
        {kind !== "Batch" &&
          filter("active", "statuses", ["Active", "Inactive"])}
      </div>
      {cred && (
        <div className="flex flex-wrap gap-2">
          {(r ? ["Master", "Student"] : ["Branch", "Master", "Student"]).map(
            (k) => (
              <button key={k} onClick={() => edit(k)}>
                + {k === "Branch" ? "Branch & Admin" : k}
              </button>
            ),
          )}
        </div>
      )}
      {!rows.length && <p>No matching records</p>}
      {rows.slice(0, limit).map((x) =>
        student || kind === "Master" ? (
          <button
            key={x.id}
            className="row personRow"
            onClick={() =>
              open(student ? "Student profile" : "Master profile", x)
            }
          >
            <Avatar x={x} />
            <span className="personName">
              <strong>{x.name}</strong>
              <Grade value={x.grade} fallback={x.belt} />
              {(!r || student) && (
                <small>
                  {[
                    student && name(batches, x.batch),
                    !r && name(branches, x.branch),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </span>
            <Badge x={x} />
            <ChevronRight />
          </button>
        ) : (
          <Row
            key={x.id}
            title={x.name}
            body={[
              x.masters_class && "Masters Class",
              kind === "Master" && (grades[x.grade - 1]?.name || "Dan not set"),
              cred && roles[x.role],
              x.login,
              x.location,
              x.branch && name(branches, x.branch),
              student && name(batches, x.batch),
              student && (grades[x.grade - 1]?.name || x.belt),
              x.masters && team(x, masters),
              x.days && scheduleLabel(x),
              !x.day_times && x.days?.join(" "),
            ]
              .filter(Boolean)
              .join(" · ")}
            click={() => (student ? open("Student profile", x) : edit(kind, x))}
          >
            {kind === "Batch" && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  open("Promote students", x);
                }}
              >
                Promote
              </button>
            )}
            {x.login && <Avatar key={x.id} x={x} />}
            {x.active !== undefined && <Badge x={x} />}
          </Row>
        ),
      )}
      {rows.length > limit && (
        <button
          ref={sentinel}
          className="link w-full"
          onClick={() => more((n) => n + 30)}
        >
          Show more · {limit} of {rows.length}
        </button>
      )}
    </section>
  );
}
function Editor({
  db,
  again,
  kind,
  x,
  branches,
  batches,
  masters,
  save,
  r,
  u,
}) {
  let branch = kind === "Branch",
    batch = kind === "Batch",
    student = kind === "Student",
    post = kind === "Announcement",
    cred = kind === "Credential",
    fresh = !x.id;
  const [advanced, setAdvanced] = useState(!!x.masters_class);
  const [picture, pickPhoto] = useState(undefined),
    [fullName, setName] = useState(""),
    [custom, setCustom] = useState(null);
  let [b, B] = useState(r ? u.branch : x.branch || branches[0]?.id),
    [err, E] = useState("");
  let field = (k, label, type = "text", required = true, val = x[k]) => (
    <label>
      {label}
      <input
        name={k}
        onChange={k === "name" ? (e) => setName(e.target.value) : undefined}
        autoFocus={!!again && k === "name"}
        type={type}
        autoComplete={type === "password" ? "new-password" : "off"}
        required={required}
        defaultValue={val}
        pattern={type === "text" && required ? ".*[^ ].*" : undefined}
      />
    </label>
  );
  let pick = (k, label, arr) => (
    <label>
      {label}
      <select required key={b + k} name={k} defaultValue={x[k]}>
        {arr.length ? (
          arr.map((o) => (
            <option key={o.id || o} value={o.id || o}>
              {o.name || o}
            </option>
          ))
        ) : (
          <option value="">Add a {label.toLowerCase()} first</option>
        )}
      </select>
    </label>
  );
  const ask = useConfirm();
  async function submit(e) {
    e.preventDefault();
    if (e.target.dataset.photo)
      return E("Finish cropping or cancel the photo before saving.");
    let form = new FormData(e.target),
      v = Object.fromEntries(form);
    if (v.login) v.login = v.login.trim();
    if (!v.password) delete v.password;
    if (batch) {
      v.masters = form.getAll("masters");
      if (!v.masters.length) return E("Select at least one Master.");
      delete v.search;
      v.days = form.getAll("days");
      if (!v.days.length) return E("Select training days.");
      v.day_times = form.has("custom")
        ? Object.fromEntries(v.days.map((d) => [d, form.get("time-" + d)]))
        : null;
      if (v.day_times) v.time = v.day_times[v.days[0]];
      if (advanced) {
        const ids = form.getAll("learners");
        if (ids.some((person) => v.masters.includes(person)))
          return E("A Master cannot teach and train in the same class.");
        v.prior = x.participants || [];
        v.advanced = Object.fromEntries(ids.map((person) => [person, null]));
        const leaving = v.prior.filter((key) => !ids.includes(key));
        if (
          leaving.length &&
          !(await ask(
            "End enrollment?",
            leaving.map((key) => name(db.users, key)).join(", ") +
              " will leave this class. All records will be kept.",
            "End enrollment",
            { danger: true },
          ))
        )
          return;
      }
      const selected = form.getAll("members").map((key) => by(db.users, key));
      if (
        selected.some(
          (person) =>
            !person || person.branch !== b || person.batch === undefined,
        )
      )
        return E(
          "The roster changed. Reopen the batch and review your selection.",
        );
      v.moves = Object.fromEntries(
        selected.map((person) => [person.id, person.batch]),
      );
      if (selected.length) {
        const summary = selected
          .map(
            (person) =>
              person.name +
              " (" +
              person.login +
              ") · " +
              name(batches, person.batch),
          )
          .join("\n");
        if (
          !(await ask(
            "Move students to " + v.name + "?",
            "These students will leave their current batch. Attendance and grades will be kept.\n\n" +
              summary,
            "Move " +
              selected.length +
              " student" +
              (selected.length === 1 ? "" : "s"),
          ))
        )
          return;
      }
    }
    if (post) {
      if (v.audience === "person") {
        v.recipients = [...new Set(form.getAll("recipient"))];
        if (!v.recipients.length) return E("Select at least one recipient.");
      }
      const scope =
        v.audience === "batch"
          ? "Batch"
          : r || v.audience === "branch"
            ? "Branch"
            : "Global";
      if (scope === "Branch" && r) v.target = u.branch;
      if (["batch", "branch"].includes(v.audience)) v.audience = "everyone";
      return save(fresh ? "Announcement posted" : "Announcement updated", () =>
        record(kind, x.id, { ...v, scope, copies: x.copies }, u.id),
      );
    }
    if (!batch) v.active = x.id === u.id ? true : form.has("active");
    if (!branch && !cred && r < 2) v.branch = b;
    if (
      !fresh &&
      kind === "Master" &&
      b !== x.branch &&
      batches.some((c) => c.masters.includes(x.id))
    )
      return E("Assign this master’s batches to another master first.");
    const more = e.nativeEvent.submitter?.value === "again";
    const next = more
      ? {
          kind: "Student",
          again: crypto.randomUUID(),
          x: { branch: b, batch: v.batch, joined: v.joined, grade: v.grade },
        }
      : null;
    save(
      (cred ? "Login" : kind) + (fresh ? " added" : " updated"),
      async () => {
        const result = await record(kind, x.id, v, u.id);
        let warning;
        if (picture || (!fresh && picture === null)) {
          try {
            let target = x.id || result?.id;
            if (!target) {
              const found = await client
                .from("users")
                .select("id")
                .eq("login_id", v.login.toLowerCase())
                .single();
              target = found.data?.id;
            }
            if (!target) throw Error();
            await setPhoto(target, picture);
          } catch {
            warning = "Account saved. Retry photo from the profile.";
          }
        }
        if (fresh && student && result?.id) {
          // Only store confirmed, displayable fields. Never retain credentials.
          const added = {
            id: result.id,
            role: 3,
            name: v.name,
            login: v.login.toLowerCase(),
            branch: v.branch,
            batch: v.batch,
            grade: +v.grade,
            belt: grades[+v.grade - 1].belt,
            joined: v.joined,
            graded: v.graded || null,
            phone: v.phone,
            active: v.active,
            archived: false,
          };
          const entry = {
            title: "Account created",
            body: added.name,
            i: 1,
            at: Date.now(),
            branch: added.branch,
          };
          return {
            warning,
            update: (old) => ({
              ...old,
              users: [...old.users.filter((x) => x.id !== added.id), added],
              events: [entry, ...old.events],
              activity: [entry, ...old.activity],
            }),
          };
        }
        return result?.update ? result : warning;
      },
      next,
    );
  }
  return (
    <>
      {" "}
      <form onSubmit={submit} onChange={post && err ? () => E("") : undefined}>
        {cred ? (
          <h3>
            {x.name} · {x.login}
          </h3>
        ) : post ? (
          <>
            {fresh && (
              <Audience {...{ u, branches, batches }} users={db.users} />
            )}
            {x.copies?.length > 1 && (
              <p>Changes apply to all {x.copies.length} recipients.</p>
            )}
            {field("title", "Title")}
            <label>
              Notice
              <textarea required name="body" defaultValue={x.body} />
            </label>
          </>
        ) : (
          <>
            {r !== 2 && field("name", "Name")}
            {branch && (
              <>
                {field("location", "Location")}
                {fresh && (
                  <>
                    <h3>Branch Admin</h3>
                    {field("admin", "Admin name")}
                  </>
                )}
              </>
            )}
            {!branch && r === 0 && (
              <label>
                Branch
                <select
                  disabled={batch && !fresh}
                  required
                  value={b}
                  onChange={(e) => B(e.target.value)}
                >
                  {branches.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {batch && (
              <>
                <label>
                  Class type
                  <select
                    value={advanced ? "masters" : "students"}
                    disabled={!fresh}
                    onChange={(e) => setAdvanced(e.target.value === "masters")}
                  >
                    <option value="students">Students Class</option>
                    <option value="masters" disabled={db.enrollments === null}>
                      Masters Class
                    </option>
                  </select>
                </label>
                <PeoplePicker
                  label="Assigned Masters"
                  field="masters"
                  key={b}
                  initial={x.masters}
                  choices={masters.filter(
                    (m) => m.branch === b && (!x.id || m.batch !== x.id),
                  )}
                />
                <Schedule batch={x} />
                {advanced ? (
                  <>
                    <p>
                      Choose Masters who train here. Their other classes and
                      records stay unchanged.
                    </p>
                    <PeoplePicker
                      key={"learners" + b}
                      field="learners"
                      initial={x.participants || []}
                      choices={masters.filter((m) => m.branch === b)}
                      label="Enrolled Masters"
                      renderSelected={(person) =>
                        person && (
                          <small>
                            {grades[person.grade - 1]?.name || "Dan not set"}
                          </small>
                        )
                      }
                    />
                  </>
                ) : (
                  <PeoplePicker
                    key={"members-" + b}
                    field="members"
                    label="Add existing students"
                    includeInactive
                    choices={db.users
                      .filter(
                        (person) =>
                          person.role === 3 &&
                          !person.archived &&
                          person.branch === b &&
                          person.batch !== undefined &&
                          person.batch !== x.id,
                      )
                      .map((person) => ({
                        ...person,
                        detail: person.batch
                          ? name(batches, person.batch)
                          : "Unassigned",
                      }))}
                  />
                )}
              </>
            )}
            {fresh && kind === "Master" && (
              <label>
                Current Dan
                <select name="grade" required defaultValue="">
                  <option disabled value="">
                    Select Dan
                  </option>
                  {grades.slice(9).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!batch &&
              !branch &&
              r < 2 &&
              field("phone", "Phone (optional)", "tel", false)}
            {student && (
              <>
                {r < 2 && (
                  <>
                    {pick(
                      "batch",
                      "Batch",
                      batches.filter((c) => c.branch === b && !c.masters_class),
                    )}

                    {field(
                      "joined",
                      "Join date",
                      "date",
                      true,
                      x.joined || today,
                    )}
                  </>
                )}
                {fresh && (
                  <>
                    {pick("grade", "Initial grade", grades)}
                    {field("graded", "Last grading (optional)", "date", false)}
                  </>
                )}
              </>
            )}
          </>
        )}
        {!post && !batch && (
          <>
            {(fresh || !branch) && (
              <>
                <Photo x={fresh ? undefined : x} onPick={pickPhoto} />
                {student && fresh ? (
                  <label>
                    Username
                    <input
                      name="login"
                      autoComplete="off"
                      required
                      value={custom ?? suggest(db.users, fullName)}
                      placeholder="Suggested from the first name"
                      onChange={(e) => setCustom(e.target.value)}
                    />
                    {custom !== null && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => setCustom(null)}
                      >
                        Use suggestion
                      </button>
                    )}
                  </label>
                ) : (
                  field("login", "Username")
                )}
                {field(
                  "password",
                  fresh ? "Password" : "New password (optional)",
                  "password",
                  fresh,
                  "",
                )}
              </>
            )}
            {x.id !== u.id && (
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  defaultChecked={x.active ?? true}
                  name="active"
                />
                Active {branch ? "branch" : "login"}
              </label>
            )}
          </>
        )}
        {err && <p className="text-red-700">{err}</p>}
        <button className="primary">
          {fresh
            ? post
              ? "Post announcement"
              : branch
                ? "Create branch & admin"
                : "Create " + kind
            : "Save changes"}
        </button>
        {student && fresh && (
          <button type="submit" value="again">
            <UserPlus />
            Save &amp; Add Another
          </button>
        )}
      </form>
      {batch && !fresh && r < 2 && (
        <DeleteControl kind="Batch" x={x} save={save} />
      )}
    </>
  );
}
function Mat({
  mastersClass,
  batch,
  date,
  students,
  attendance,
  save,
  c,
  done,
  dirty,
  busy,
}) {
  const [query, Q] = useState("");
  const [draft, F] = useState({});
  const register = new Map(attendance.map((a) => [a.student, a]));
  let roster = students.filter(
      (x) => x.batch === batch && (!x.started || x.started <= date),
    ),
    exists = (s) => register.get(s.id),
    get = (s) => draft[s.id] || exists(s) || {},
    mark = (s, status) => ({
      status,
      prior: draft[s.id] ? draft[s.id].prior : exists(s)?.status || null,
    }),
    changes = roster.filter(
      (s) => draft[s.id] && draft[s.id].prior !== draft[s.id].status,
    );
  React.useEffect(() => {
    dirty.current = !!changes.length;
    return () => {
      dirty.current = false;
    };
  }, [changes.length]);
  const marked = roster.filter((s) => get(s).status).length;
  const filtered = roster.filter((s) =>
    s.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <section className="roll">
      <div className="counters">
        {states.map((status) => (
          <span key={status} className={status}>
            <strong>
              {roster.filter((s) => get(s).status === status).length}
            </strong>
            {status}
          </span>
        ))}
      </div>
      <div className="markSearch">
        <label>
          <Search />
          <input
            type="search"
            placeholder={mastersClass ? "Search Masters" : "Search students"}
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <button
          onClick={() =>
            F(Object.fromEntries(roster.map((s) => [s.id, mark(s, "Present")])))
          }
        >
          <Check />
          Mark All Present
        </button>
      </div>
      {
        <>
          {" "}
          {!roster.length && <p>No students assigned.</p>}
          {!filtered.length && !!roster.length && (
            <p>
              {mastersClass ? "No matching Masters." : "No matching students."}
            </p>
          )}
          {filtered.map((s) => (
            <div
              className={changes.includes(s) ? "mat changed" : "mat"}
              key={s.id}
            >
              <Avatar x={s} />
              <b>
                {s.name}
                <br />
                <Grade value={s.grade} fallback={s.belt} />
              </b>
              <div className="flex gap-1">
                {states.map((status) => (
                  <button
                    key={status}
                    aria-pressed={get(s).status === status}
                    disabled={busy}
                    className={get(s).status === status ? status : ""}
                    onClick={() => F({ ...draft, [s.id]: mark(s, status) })}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            className="primary saveRoll"
            disabled={
              busy ||
              !date ||
              date > today ||
              !changes.length ||
              roster.some((s) => !get(s).status)
            }
            onClick={() => {
              const marks = changes.map((s) => ({
                student_id: s.id,
                status: draft[s.id].status.toLowerCase(),
                prior: draft[s.id].prior?.toLowerCase() ?? null,
              }));
              save("Attendance marked", async () => {
                await rpc("mark_class", {
                  class_id: batch,
                  lesson: date,
                  session_key: c.id || null,
                  revision: c.version || null,
                  marks,
                });
              }).then((ok) => {
                if (ok) done();
              });
            }}
          >
            {busy ? "Saving…" : "Save Attendance"} · {marked}/{roster.length}
          </button>
        </>
      }
    </section>
  );
}
function Calendar({ rows }) {
  let [m, M] = useState(0),
    n = new Date(),
    date = new Date(n.getFullYear(), n.getMonth() + m, 1),
    len = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const month = iso(date).slice(0, 7),
    byDay = new Map();
  for (const row of rows)
    if (row.date.startsWith(month)) {
      if (!byDay.has(row.date)) byDay.set(row.date, []);
      byDay.get(row.date).push(row);
    }
  return (
    <section>
      <div className="between">
        <button onClick={() => M(m - 1)}>
          <ChevronLeft />
        </button>
        <h2>{fmt(iso(date), { month: "long", year: "numeric" })}</h2>
        <button onClick={() => M(m + 1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="calendar">
        {days.map((d) => (
          <b key={d}>{d}</b>
        ))}
        {Array.from({ length: len }, (_, i) => {
          let d = iso(new Date(date.getFullYear(), date.getMonth(), i + 1)),
            matches = byDay.get(d) || [],
            a = matches[0];
          return (
            <div
              title={matches.map((m) => m.status).join(", ")}
              className={a?.status}
              key={d}
              style={{ gridColumn: i === 0 ? date.getDay() + 1 : "" }}
            >
              {i + 1}
              {matches.length > 1 && " •"}
            </div>
          );
        })}
      </div>
      {[...byDay.values()]
        .filter((group) => group.length > 1 || group[0].optional)
        .flat()
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .map((x) => (
          <p key={x.session}>
            {x.date} · {x.time} · {x.status}
            {x.optional ? " · Optional" : ""}
          </p>
        ))}
      <div className="flex gap-2">
        {states.map((s) => (
          <span key={s} className={"pill " + s}>
            {s}
          </span>
        ))}
      </div>
    </section>
  );
}
createRoot(document.querySelector("#root")).render(<Portal />);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
