import { loadEnv } from "vite";
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: apikey } =
  loadEnv("production", process.cwd());
if (!url || !apikey)
  throw Error("Configure the two VITE_SUPABASE variables first.");
const headers = { apikey, "Content-Type": "application/json" };
const settings = await fetch(url + "/auth/v1/settings", { headers });
if (!settings.ok)
  throw Error("Supabase did not accept the URL and publishable key");
const auth = await settings.json();
function check(ok, label) {
  console.log(ok ? "PASS" : "BLOCKED", label);
  if (!ok) process.exitCode = 1;
}
check(auth.disable_signup === true, "Public signup disabled");
check(auth.external?.email === true, "Password provider enabled");
// Use the same SDK and publishable key as the signed-out browser. An empty
// username must reach validation without looking up any Supabase user.
const { createClient } = await import("@supabase/supabase-js");
const client = createClient(url, apikey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { error } = await client.functions.invoke("accounts", {
  body: { action: "login", values: { login: "" } },
});
const validation = await error?.context?.json?.();
check(
  error?.context?.status === 400 && validation?.error?.startsWith("Use 2"),
  "Signed-out login reaches username validation (HTTP " +
    (error?.context?.status ?? "unknown") +
    ")",
);
const fn = await fetch(url + "/functions/v1/accounts", {
  method: "POST",
  headers,
  body: JSON.stringify({ action: "manage", values: { login: "status" } }),
});
const result = await fn.json();
check(
  fn.status === 403 && result.error === "Invalid username, password or access.",
  "Unauthenticated management denied by handler (HTTP " + fn.status + ")",
);
if (fn.status === 401)
  console.log("Gateway response:", result.message ?? result.code);
console.log(
  "Also verify Main Admin sign-in and password recovery in the deployed app.",
);
