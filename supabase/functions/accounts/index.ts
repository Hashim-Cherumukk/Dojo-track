import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL")!;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(
  url,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  options,
);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store",
};
const respond = (data: unknown, status = 200) =>
  Response.json(data, { status, headers });
const deny = () =>
  respond({ error: "Invalid username, password or access." }, 403);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

// Read authority from PostgreSQL on each check. No client-supplied roles.
async function allowed(
  actorId: string,
  targetId: string | null,
  kind: string,
  details: Record<string, unknown>,
) {
  const { data: actor, error } = await admin
    .from("users")
    .select("role,branch_id,is_active")
    .eq("id", actorId)
    .single();
  if (
    error ||
    !actor?.is_active ||
    !["main_admin", "branch_admin", "master"].includes(actor.role)
  )
    return false;
  const global = actor.role === "main_admin";
  if (!global) {
    if (!uuid(actor.branch_id)) return false;
    const { data: branch, error } = await admin
      .from("branches")
      .select("status")
      .eq("id", actor.branch_id)
      .single();
    if (error || branch?.status !== "active") return false;
    if ("branch" in details && details.branch !== actor.branch_id) return false;
  }
  if (targetId === null) {
    if (kind === "Branch") return global;
    return (
      ["Master", "Student"].includes(kind) &&
      uuid(details.branch) &&
      (global ||
        (actor.role === "branch_admin" && details.branch === actor.branch_id))
    );
  }
  const { data: target, error: targetError } = await admin
    .from("users")
    .select("role,branch_id")
    .eq("id", targetId)
    .single();
  if (targetError || !target) return false;
  if (
    kind !== "Credential" &&
    !(kind === "Student" && target.role === "student") &&
    !(kind === "Master" && target.role === "master")
  )
    return false;
  if (global) return actorId !== targetId || details.active !== false;
  if (actor.branch_id !== target.branch_id) return false;
  if (actor.role === "branch_admin")
    return ["student", "master"].includes(target.role);
  if (
    actor.role !== "master" ||
    target.role !== "student" ||
    "batch" in details
  )
    return false;
  const { data: profile, error: profileError } = await admin
    .from("student_profiles")
    .select("batch_id")
    .eq("user_id", targetId)
    .single();
  if (profileError || !uuid(profile?.batch_id)) return false;
  const { data: batch, error: batchError } = await admin
    .from("batches")
    .select("branch_id,master_id,co_masters")
    .eq("id", profile.batch_id)
    .single();
  return (
    !batchError &&
    batch?.branch_id === actor.branch_id &&
    (batch?.master_id === actorId ||
      batch?.co_masters?.includes(actorId) === true)
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return deny();
  try {
    const { action, kind, id, values } = await req.json();
    if (!values || typeof values !== "object" || Array.isArray(values))
      return deny();
    const { password, ...details } = values;
    const login = String(details.login ?? "")
      .trim()
      .toLowerCase();
    if (action !== "delete" && !/^[a-z0-9][a-z0-9_.-]{1,39}$/.test(login))
      return respond(
        {
          error:
            "Use 2–40 letters, digits, dots, underscores or hyphens. Start with a letter or digit.",
        },
        400,
      );
    details.login = login;
    if (action === "login") {
      const { data: profile, error } = await admin
        .rpc("account_identity", { username: login })
        .maybeSingle<{ uid: string; mail: string }>();
      if (error || !profile?.mail || typeof password !== "string")
        return deny();
      const auth = createClient(
        url,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        options,
      );
      const {
        data: { session },
      } = await auth.auth.signInWithPassword({ email: profile.mail, password });
      if (!session || session.user.id !== profile.uid) return deny();
      return respond({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
    }
    const token = req.headers
      .get("Authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (
      !token ||
      !["manage", "delete", "personal"].includes(action) ||
      typeof kind !== "string"
    )
      return deny();
    const {
      data: { user: actor },
      error: authError,
    } = await admin.auth.getUser(token);
    if (authError || !actor) return deny();
    if (action === "personal") {
      if (
        !actor.email ||
        id ||
        typeof details.current !== "string" ||
        !details.current ||
        (password !== undefined && (typeof password !== "string" || !password))
      )
        return deny();
      const verifier = createClient(
        url,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        options,
      );
      const { data, error } = await verifier.auth.signInWithPassword({
        email: actor.email,
        password: details.current,
      });
      if (error || data.user?.id !== actor.id) return deny();
      await verifier.auth.signOut({ scope: "local" });
      const rename = await admin.rpc("personal_login", {
        actor: actor.id,
        username: login,
      });
      if (rename.error)
        return rename.error.code === "23505"
          ? respond({ error: "That username is taken." }, 409)
          : deny();
      if (password !== undefined) {
        const change = await admin.auth.admin.updateUserById(actor.id, {
          password,
        });
        if (change.error)
          return respond(
            {
              error:
                "Username saved. Password unchanged. Check your password requirements.",
            },
            400,
          );
        await admin.rpc("log_password_reset", {
          actor: actor.id,
          subject: actor.id,
        });
      }
      return respond({ ok: true });
    }
    if (action === "delete") {
      if (
        !uuid(id) ||
        !["Student", "Batch"].includes(kind) ||
        typeof details.confirmation !== "string"
      )
        return deny();
      const { data: owner } = await admin
        .from("users")
        .select("role,is_active,branch_id")
        .eq("id", actor.id)
        .single();
      if (
        !owner?.is_active ||
        !["main_admin", "branch_admin"].includes(owner.role)
      )
        return deny();
      // The locked database rows determine the target's branch and linked history.
      const { data: removed, error } = await admin.rpc("remove_unused", {
        actor: actor.id,
        kind,
        target: id,
        confirmation: details.confirmation,
      });
      if (error)
        return error.code === "23503"
          ? respond(
              {
                error:
                  kind === "Batch"
                    ? "This batch still has students, notices or training history."
                    : "This student has linked records. Archive instead.",
              },
              409,
            )
          : deny();
      if (kind === "Student" && removed === id) {
        // Supabase Auth deletion may be blocked while the user owns a file.
        const photo = await admin.storage
          .from("dojo-avatars")
          .remove([id + ".webp"])
          .catch(() => ({ error: true }));
        const auth = await admin.auth.admin
          .deleteUser(id)
          .catch(() => ({ error: true }));
        if (photo.error || auth.error)
          return respond({
            ok: true,
            warning:
              "Student removed. Check Auth and photo cleanup in Supabase for " +
              id,
          });
      }
      return respond({ ok: true });
    }
    const creating = id === null || id === undefined;
    if (!creating && !uuid(id)) return deny();
    if ("active" in details && typeof details.active !== "boolean")
      return deny();
    if (!(await allowed(actor.id, creating ? null : id, kind, details)))
      return deny();
    if (
      (creating || password !== undefined) &&
      (typeof password !== "string" || password.length === 0)
    )
      return respond({ error: "Enter a password." }, 400);
    let subject = id;
    if (creating) {
      const { data, error } = await admin.auth.admin.createUser({
        email: crypto.randomUUID() + "@accounts.invalid",
        password,
        email_confirm: true,
      });
      if (error)
        return respond(
          {
            error:
              "Unable to create login. Check the Supabase password policy.",
          },
          400,
        );
      subject = data.user.id;
    }
    const { error } = await admin.rpc("manage_account", {
      actor: actor.id,
      subject,
      kind,
      details,
      creating,
    });
    if (error) {
      if (creating && error.code && /^\w{5}$/.test(error.code))
        await admin.auth.admin.deleteUser(subject);
      return respond(
        {
          error:
            error.code === "23505"
              ? "That username is taken."
              : "Unable to save. Check permissions and account details.",
        },
        400,
      );
    }
    if (!creating && password !== undefined) {
      // Auth Admin is a separate service. Recheck current permissions after the SQL transaction.
      const session = await admin.auth.getUser(token);
      if (
        session.error ||
        session.data.user?.id !== actor.id ||
        !(await allowed(actor.id, subject, kind, details))
      )
        return respond(
          {
            error:
              "Profile saved. Password unchanged because access could not be confirmed.",
          },
          403,
        );

      const { error } = await admin.auth.admin.updateUserById(subject, {
        password,
      });
      if (error)
        return respond(
          {
            error:
              "Account saved, but password change failed. Check password requirements and retry.",
          },
          400,
        );
    }
    if (!creating && password !== undefined) {
      const { error: logError } = await admin.rpc("log_password_reset", {
        actor: actor.id,
        subject,
      });
      if (logError)
        return respond(
          {
            error:
              "Password changed but audit entry failed. Contact the Main Admin.",
          },
          500,
        );
    }
    return respond({ ok: true, id: subject });
  } catch {
    return respond({ error: "Account service unavailable." }, 500);
  }
});
