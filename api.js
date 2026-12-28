import { createClient } from "@supabase/supabase-js";
import { iso } from "./data";
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const client =
  url && key
    ? createClient(url, key, { auth: { detectSessionInUrl: false } })
    : null;
export async function accounts(body) {
  if (!client)
    throw Error(
      "Sign-in is unavailable until the college connects its Supabase project.",
    );
  const { data, error } = await client.functions.invoke("accounts", { body });
  if (error) {
    const problem = await error.context?.json?.().catch(() => null);
    throw Error(
      problem?.error ||
        "Could not reach the account service. Please try again.",
    );
  }
  return data;
}
export async function login(login, password) {
  const token = await accounts({
    action: "login",
    values: { login, password },
  });
  const { error } = await client.auth.setSession(token);
  if (error) throw error;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const fields = {
  users: "id,name,role,branch_id,phone,is_active,login_id,created_at,archived",
  student_profiles:
    "user_id,batch_id,current_belt,last_grading_date,join_date,grade",
  attendance:
    "student_id,date,branch_id,batch_id,status,session_id,class_sessions!inner(optional,cancelled,starts)",
  activity_log: "id,action,subject_name,actor_name,created_at",
};
export async function list(
  table,
  filter = (q) => q,
  signal,
  columns = fields[table] || "*",
) {
  const rows = [];
  let total;
  do {
    const q = filter(
      client.from(table).select(columns, rows.length ? {} : { count: "exact" }),
    )
      .order(table === "student_profiles" ? "user_id" : "id")
      .range(rows.length, rows.length + 999);
    if (signal) q.abortSignal(signal);
    const { data, error, count } = await q;
    if (error) throw error;
    total ??= count;
    if (!data.length) break;
    rows.push(...data);
  } while (rows.length < total);
  return rows;
}
const mapMark = (x) => ({
  session: x.session_id,
  optional: x.class_sessions?.optional,
  time: x.class_sessions?.starts?.slice(0, 5),
  student: x.student_id,
  date: x.date,
  branch: x.branch_id,
  batch: x.batch_id,
  status: cap(x.status),
});
export async function readMarks(filter, signal) {
  return (await list("attendance", filter, signal))
    .filter((x) => !x.class_sessions?.cancelled)
    .map(mapMark);
}
export async function profileDetails(student, admin, signal) {
  const [attendance, history] = await Promise.all([
    readMarks((q) => q.eq("student_id", student), signal),
    list("belt_history", (q) => q.eq("student_id", student), signal),
  ]);
  history.sort((a, b) => b.created_at.localeCompare(a.created_at));
  // Undo applies to the whole event. Get that event's size without fetching other profiles.
  if (admin) {
    const latest = history.find((h) => h.reason === "Promotion" && !h.reversed);
    if (latest) {
      const { error, count } = await client
        .from("belt_history")
        .select("id", { head: true, count: "exact" })
        .eq("event_id", latest.event_id)
        .abortSignal(signal);
      if (error) throw error;
      latest.groupSize = count;
    }
  }
  return { attendance, history };
}
export const activityRow = (l) => ({
  title: l.action,
  body: [l.subject_name, l.actor_name].filter(Boolean).join(" · "),
  at: Date.parse(l.created_at),
  i: 3,
});
export async function activityPage(start, size, signal) {
  const q = client
    .from("activity_log")
    .select(fields.activity_log)
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (signal) q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data.map(activityRow);
}
const branchRow = (x) => ({ ...x, active: x.status === "active" });
const batchRow = (x) => ({
  ...x,
  branch: x.branch_id,
  masters: [x.master_id, ...(x.co_masters || [])],
  time: x.time_slot.slice(0, 5),
});
const messageRow = (x) => ({
  ...x,
  date: iso(new Date(x.created_at)),
  master: x.master_id,
  student: x.student_id,
  body: x.message_text,
  reply: x.reply_text,
  status: cap(x.status),
});
// A single Postgres insert shares one transaction timestamp. Group only the
// copies returned by RLS, so a recipient never sees the other recipients.
function noticeRows(rows) {
  const groups = new Map();
  for (const x of rows) {
    const direct = x.audience === "person";
    const key = direct
      ? JSON.stringify([
          x.created_by,
          x.created_at,
          x.scope,
          x.target_id,
          x.title,
          x.body,
        ])
      : x.id;
    if (!groups.has(key))
      groups.set(key, {
        ...x,
        date: iso(new Date(x.created_at)),
        target: x.target_id,
        scope: cap(x.scope),
        copies: [],
        recipients: [],
      });
    const group = groups.get(key);
    group.copies.push(x.id);
    if (direct) group.recipients.push(x.recipient_id);
  }
  return [...groups.values()];
}
async function home(signal) {
  const { data, error } = await client
    .rpc("dojo_home", {}, { get: true })
    .abortSignal(signal);
  if (!error) return { ...data, logs: data.logs.map(activityRow) };
  if (error.code !== "PGRST202") throw error;
  // Compatibility during rollout before home.sql is applied.
  const [branches, batches, enrollments, logs] = await Promise.all([
    list("branches", undefined, signal),
    list("batches", undefined, signal),
    list("master_enrollments", undefined, signal),
    activityPage(0, 5, signal),
  ]);
  return { branches, batches, enrollments, logs };
}
export async function readDB(id, signal) {
  const [
    us,
    { branches: bs, batches: cs, enrollments, logs },
    attendance,
    posts,
    inbox,
    history,
    sessions,
  ] = await Promise.all([
    list(
      "users",
      undefined,
      signal,
      fields.users + ",student_profiles(" + fields.student_profiles + ")",
    ),
    home(signal),
    readMarks((q) => q.or("date.eq." + iso() + ",student_id.eq." + id), signal),
    list("announcements", undefined, signal),
    list(
      "messages",
      (q) => q.or("master_id.eq." + id + ",student_id.eq." + id),
      signal,
    ),
    list(
      "belt_history",
      (q) => q.eq("student_id", id),
      signal,
      "id,student_id,batch_id,previous,grade,graded_on,reason,instructors,branch_name,batch_name,attended,reversed,created_at",
    ),

    list(
      "class_sessions",
      (q) => q.or("day.gte." + iso() + ",origin.gte." + iso()),
      signal,
    ),
  ]);
  const users = us.map((x) => {
    const p =
      (Array.isArray(x.student_profiles)
        ? x.student_profiles[0]
        : x.student_profiles) || {};
    return {
      id: x.id,
      name: x.name,
      role: ["main_admin", "branch_admin", "master", "student"].indexOf(x.role),
      branch: x.branch_id,
      phone: x.phone,
      active: x.is_active,
      login: x.login_id,
      batch: p.batch_id,
      belt: p.current_belt,
      graded: p.last_grading_date,
      joined: p.join_date,
      grade: p.grade,
      archived: x.archived,
    };
  });
  const me = users.find((x) => x.id === id);
  if (
    !me ||
    !me.active ||
    (me.role === 3 &&
      (me.batch === undefined ||
        (me.batch && !cs.some((b) => b.id === me.batch))))
  )
    throw Error(
      "This account is inactive or incomplete. Contact your administrator.",
    );
  const branches = bs.map(branchRow);
  const activeMembers = new Map();
  for (const e of enrollments || []) {
    if (e.ended) continue;
    if (!activeMembers.has(e.batch_id)) activeMembers.set(e.batch_id, []);
    activeMembers.get(e.batch_id).push(e.user_id);
  }
  const batches = cs.map(batchRow).map((b) => ({
    ...b,
    participants: activeMembers.get(b.id) || [],
  }));
  const recent = (a, b) => b.created_at.localeCompare(a.created_at);
  const notices = noticeRows(posts.sort(recent));
  const messages = inbox.sort(recent).map(messageRow);
  const events = [
    ...us.map((x) => ({
      title: "Account created",
      body: x.name,
      at: Date.parse(x.created_at),
      i: 1,
      branch: x.branch_id,
    })),
    ...notices.map((x) => ({
      noticeId: x.id,
      title: "Announcement posted",
      body: x.title,
      at: Date.parse(x.created_at),
      i: 2,
      branch: x.target,
    })),
  ].sort((a, b) => b.at - a.at);
  return {
    branches,
    enrollments,
    batches,
    users,
    attendance,
    notices,
    messages,
    events,
    activity: [...logs, ...events.slice(0, 5)].sort((a, b) => b.at - a.at),
    sessions,
    history: history.sort(recent),
  };
}
// Apply the row returned by Postgres after RLS and triggers have run.
export async function saveRow(query, collection) {
  const { error, data } = await query;
  if (error) throw Error("Unable to save. Check your access and connection.");
  if (Array.isArray(data) && !data.length)
    throw Error("No records changed. Refresh and try again.");
  const format = {
    messages: messageRow,
    notices: () => noticeRows(data)[0],
    batches: batchRow,
    branches: branchRow,
  }[collection];
  const saved = format(data[0]);
  if (collection === "notices" && saved.copies.length !== data.length) return;
  return {
    update: (old) => {
      const prev = old[collection];
      if (collection === "messages" && data.length > 1) {
        const changed = new Map(data.map((row) => [row.id, messageRow(row)]));
        const current = new Set(prev.map((row) => row.id));
        return {
          ...old,
          messages: [
            ...[...changed.values()].filter((row) => !current.has(row.id)),
            ...prev.map((row) => changed.get(row.id) ?? row),
          ],
        };
      }
      const rows = prev.some((x) => x.id === saved.id)
        ? prev.map((x) => (x.id === saved.id ? saved : x))
        : [saved, ...prev];
      if (collection !== "notices") return { ...old, [collection]: rows };
      const event = {
        title: "Announcement posted",
        body: saved.title,
        noticeId: saved.id,
        i: 2,
        at: Date.parse(saved.created_at),
        branch: saved.target,
      };
      const merge = (list) =>
        [event, ...list.filter((x) => x.noticeId !== saved.id)].sort(
          (a, b) => b.at - a.at,
        );
      return {
        ...old,
        notices: rows,
        events: merge(old.events),
        activity: merge(old.activity),
      };
    },
  };
}
export function record(kind, id, v, actor) {
  if (kind === "Announcement") {
    const table = client.from("announcements");
    const fields = { title: v.title, body: v.body };
    if (id) {
      const copies = v.copies || [id];
      const query = table.update(fields).in("id", copies).select();
      // Reload after a group edit to reconcile any assignment changes.
      if (copies.length > 1)
        return saveRow(query, "notices").then(() => undefined);
      return saveRow(query, "notices");
    }
    const notice = {
      ...fields,
      scope: v.scope.toLowerCase(),
      target_id: v.target || null,
      created_by: actor,
      audience: v.audience || "everyone",
    };
    if (v.audience === "person") {
      if (!v.recipients?.length) throw Error("Select at least one recipient.");
      const copies = v.recipients.map((recipient_id) => ({
        ...notice,
        recipient_id,
      }));
      return saveRow(table.insert(copies).select(), "notices");
    }
    return saveRow(table.insert(notice).select(), "notices");
  }
  if (kind === "Batch" && v.advanced)
    return client
      .rpc("save_masters_class", {
        target: id || null,
        campus: v.branch,
        class_name: v.name,
        instructors: v.masters,
        weekdays: v.days,
        common_time: v.time,
        times: v.day_times || null,
        members: v.advanced,
        prior: v.prior,
      })
      .then(({ error }) => {
        if (error) throw Error(error.message);
      });
  if (kind === "Batch" || (kind === "Branch" && id)) {
    if (kind === "Batch" && Object.keys(v.moves || {}).length) {
      return client
        .rpc("save_batch_with_students", {
          target: id || null,
          campus: v.branch,
          class_name: v.name,
          instructors: v.masters,
          weekdays: v.days,
          common_time: v.time,
          times: v.day_times,
          moves: v.moves,
        })
        .then(({ error }) => {
          if (error)
            throw Error(
              "Batch not saved. Check the schedule and refresh the student roster.",
            );
          // Refresh both the batch and student lists following the transaction.
        });
    }
    const q = client.from(kind === "Batch" ? "batches" : "branches");
    const row =
      kind === "Batch"
        ? {
            name: v.name,
            time_slot: v.time,
            day_times: v.day_times || null,
            days: v.days,
            master_id: v.masters[0],
            co_masters: v.masters.slice(1),
            branch_id: v.branch,
          }
        : {
            name: v.name,
            location: v.location,
            status: v.active ? "active" : "inactive",
          };
    return saveRow(
      (id ? q.update(row).eq("id", id) : q.insert(row)).select(),
      kind === "Batch" ? "batches" : "branches",
    );
  }
  return accounts({ action: "manage", kind, id, values: v });
}

// Isolate recovery so OTP verification can't open the normal dashboard.
export function recoveryAuth() {
  return (
    client &&
    createClient(url, key, {
      auth: {
        storageKey: "dojo-recovery",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }).auth
  );
}
export async function removeRecord(kind, id, confirmation) {
  const result = await accounts({
    action: "delete",
    kind,
    id,
    values: { confirmation },
  });
  return result.warning;
}
