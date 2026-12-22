import { createClient } from "@supabase/supabase-js";
import { iso } from "./data";
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const client =
  url && key
    ? createClient(url, key, { auth: { detectSessionInUrl: false } })
    : null;
async function accounts(body) {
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
async function list(table) {
  const rows = [];
  for (;;) {
    const { data, error, count } = await client
      .from(table)
      .select("*", { count: "exact" })
      .order(table === "student_profiles" ? "user_id" : "id")
      .range(rows.length, rows.length + 999);
    if (error) throw error;
    rows.push(...data);
    if (!data.length || rows.length >= count) return rows;
  }
}
export async function readDB(id) {
  const [us, profiles, bs, cs, marks, posts, inbox, history, logs] =
    await Promise.all(
      [
        "users",
        "student_profiles",
        "branches",
        "batches",
        "attendance",
        "announcements",
        "messages",
        "belt_history",
        "activity_log",
      ].map(list),
    );
  const profileMap = new Map(profiles.map((p) => [p.user_id, p]));
  const users = us.map((x) => {
    const p = profileMap.get(x.id) || {};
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
    (me.role === 3 && !cs.some((b) => b.id === me.batch))
  )
    throw Error(
      "This account is inactive or incomplete. Contact your administrator.",
    );
  const branches = bs.map((x) => ({ ...x, active: x.status === "active" }));
  const batches = cs.map((x) => ({
    ...x,
    branch: x.branch_id,
    masters: [x.master_id, ...(x.co_masters || [])],
    time: x.time_slot.slice(0, 5),
  }));
  const attendance = marks.map((x) => ({
    student: x.student_id,
    date: x.date,
    branch: x.branch_id,
    batch: x.batch_id,
    status: cap(x.status),
  }));
  const recent = (a, b) => b.created_at.localeCompare(a.created_at);
  const notices = posts.sort(recent).map((x) => ({
    ...x,
    date: iso(new Date(x.created_at)),
    target: x.target_id,
    scope: cap(x.scope),
  }));
  const messages = inbox.sort(recent).map((x) => ({
    ...x,
    date: iso(new Date(x.created_at)),
    master: x.master_id,
    student: x.student_id,
    body: x.message_text,
    reply: x.reply_text,
    status: cap(x.status),
  }));
  const activity = [
    ...logs.map((l) => ({
      title: l.action,
      body: [l.subject_name, l.actor_name].filter(Boolean).join(" · "),
      at: Date.parse(l.created_at),
      i: 3,
    })),
    ...us.map((x) => ({
      title: "Account created",
      body: x.name,
      at: Date.parse(x.created_at),
      i: 1,
      branch: x.branch_id,
    })),
    ...notices.map((x) => ({
      title: "Announcement posted",
      body: x.title,
      at: Date.parse(x.created_at),
      i: 2,
      branch: x.target,
    })),
  ].sort((a, b) => b.at - a.at);
  return {
    branches,
    batches,
    users,
    attendance,
    notices,
    messages,
    activity,
    history: history.sort(recent),
  };
}
export async function checked(query) {
  const { error, data } = await query;
  if (error) throw Error("Unable to save. Check your access and connection.");
  if (Array.isArray(data) && !data.length)
    throw Error("No records changed. Refresh and try again.");
}
export function record(kind, id, v, actor) {
  if (kind === "Announcement") {
    const table = client.from("announcements");
    const fields = { title: v.title, body: v.body };
    return checked(
      (id
        ? table.update(fields).eq("id", id)
        : table.insert({
            ...fields,
            scope: v.scope.toLowerCase(),
            target_id: v.target || null,
            created_by: actor,
          })
      ).select("id"),
    );
  }
  if (kind === "Batch" || (kind === "Branch" && id)) {
    const q = client.from(kind === "Batch" ? "batches" : "branches");
    const row =
      kind === "Batch"
        ? {
            name: v.name,
            time_slot: v.time,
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
    return checked(
      (id ? q.update(row).eq("id", id) : q.insert(row)).select("id"),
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
