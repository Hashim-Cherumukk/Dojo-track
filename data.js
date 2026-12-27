export const roles = ["Main Admin", "Branch Admin", "Master", "Student"],
  belts = [
    "White",
    "Yellow",
    "Blue",
    "Purple",
    "Green",
    "Light Brown",
    "Coffee Brown",
    "Dark Brown",
    "Deep Brown",
    "Black",
    "Red and white",
    "Red",
  ],
  days = "Sun Mon Tue Wed Thu Fri Sat".split(" ");
export function iso(d = new Date()) {
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function offset(n) {
  let d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
}
export const today = iso(),
  counted = (x) => !x.optional || x.status === "Present",
  rate = (rows) => {
    const a = rows.filter(counted);
    return a.length
      ? Math.round(
          (100 * a.filter((x) => x.status === "Present").length) / a.length,
        ) + "%"
      : "—";
  };
export function scope(db, u) {
  const own = (x) => !u.role || u.branch === x.branch;
  const batches = db.batches.filter(
    (x) =>
      own(x) &&
      (u.role < 2 ||
        (u.role === 2 ? x.masters.includes(u.id) : x.id === u.batch)),
  );
  const has = (id) => batches.some((b) => b.id === id);
  return {
    branches: db.branches.filter((x) => !u.role || u.branch === x.id),
    batches,
    masters: db.users.filter(
      (x) =>
        own(x) &&
        x.role === 2 &&
        (u.role < 2 || batches.some((b) => b.masters.includes(x.id))),
    ),
    students: db.users.filter(
      (x) =>
        own(x) &&
        (x.batch || x.role === 3) &&
        !x.archived &&
        (u.role < 2 || (u.role === 2 ? has(x.batch) : x.id === u.id)),
    ),
    attendance: db.attendance.filter((x) =>
      u.role === 3
        ? x.student === u.id
        : own(x) && (u.role < 2 || has(x.batch)),
    ),
    messages: db.messages.filter((x) =>
      u.role === 2 ? x.master === u.id : x.student === u.id,
    ),
    notices: db.notices.filter(
      (x) =>
        !u.role ||
        x.scope === "Global" ||
        x.target === u.branch ||
        has(x.target) ||
        x.created_by === u.id ||
        db.enrollments?.some(
          (e) => e.user_id === u.id && !e.ended && e.batch_id === x.target,
        ),
    ),
    activity: db.activity,
    accounts: db.users.filter(
      (x) =>
        !x.archived &&
        own(x) &&
        (u.role === 0 ? [0, 1, 2, 3] : [2, 3]).includes(x.role),
    ),
  };
}
