# DojoTrack · Supabase setup

Existing installations through schedules.sql should follow [the class sessions upgrade](TRAINING.md#class-sessions-and-analytics) before deploying this version.

For the training release, see [upgrade and rollout instructions](TRAINING.md). New projects must also apply supabase/training.sql after the base schema.

This is a fresh installation. Do not run the schema on a database that already has the old prototype schema. No browser demo accounts, sample data or passwords are imported.

1. In a fresh Supabase project, open Authentication → Providers. Enable the email/password provider, disable new user signups and anonymous sign-ins, and set a minimum password length of at least 10. Leave public registration off. Members use usernames. Supabase Auth uses a private internal email identifier under the hood.
2. In SQL Editor run supabase/schema.sql once as the database owner. Keep the dojo helper schema out of exposed schemas. Only public is needed for the app.
3. In Authentication → Users → Add user → Create new user, enter a private administrator email and a strong unique password. Select Auto Confirm User. Verify this is the only account listed and that you control its mailbox.
4. Run supabase/bootstrap.sql unchanged. It assigns shorin-admin to the only confirmed account and stops if the database is already populated. For recovery, open Authentication → Email Templates → Reset Password. Include the code {{ .Token }} in the body, for example <p>Your DojoTrack code is {{ .Token }}</p>. Save and test email delivery. Configure custom SMTP for production. Sign in with shorin-admin and the password set in step 3. The private email is needed only for recovery.
5. In Edge Functions create a function named accounts. Paste supabase/functions/accounts/index.ts into index.ts. Disable Verify JWT (legacy JWT verification) for this function only and deploy. The initial username login has no JWT. The management route validates the caller through Auth and checks permissions in PostgreSQL. Keep the built-in SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY secrets on the server. Never put the service role key in Vite, a chat or a browser. If using the CLI instead, deploy with supabase functions deploy accounts --no-verify-jwt --project-ref YOUR_REF.
6. Put the project URL and publishable key in .env.local using .env.example. Run npm ci and npm run build with Node 22.12+ or 24. Host dist at the root of an HTTPS site. The preview link is private to the workspace owner. The app requires a connection for authentication and records. The service worker stores only the interface files.
7. Before admitting users, check sign-in and sign-out, create two branches and verify cross-branch restrictions using separate sessions. Create a Master, batch and student in that order. Test password changes, deactivation, attendance and messaging on the live project. Configure rate limits, monitor Auth and Edge Function logs, set backups and retain a recovery process for the first administrator. Account creation spans Auth and PostgreSQL. Check for orphan Auth users after service interruptions. The app reports partial success if a password update fails after a profile change.

Usernames accept 2–40 letters, numbers, dots, hyphens or underscores and must start with a letter or number. They are stored lowercase. The main administrator can change usernames and passwords in Credentials, including their own. A branch administrator manages Masters and students in their own branch. A Master manages assigned students through Students. Passwords cannot be viewed.

## Checks

npm test runs simulated Auth identities against PostgreSQL using PGlite. After building, node preview-test.mjs and node update-test.mjs test the sign-in shell and cache upgrades with Chromium. For simulated network tests use npm run test:accounts. No test users are bundled in the production app.

## GitHub and Vercel

Push the source directory to a private GitHub repository. In Vercel choose Add New → Project, import the repository and use its root. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the project's Production environment. Use a separate Supabase project for previews containing experimental code. Never expose admin keys to Vite. The Vercel config builds dist without the private workspace setup downloads.

Run npm run readiness with the local variables configured. Confirm public signups are off under Authentication → Sign In / Providers, and deploy the accounts function separately to Supabase. Set the Supabase Auth Site URL to the final HTTPS origin. Test sign-in, recovery and role restrictions before inviting members. Rebuild after changing a VITE_ variable.

## Existing installations

Apply supabase/account-hardening.sql once to the existing database before deploying supabase/functions/accounts/index.ts under the exact slug accounts. Do not rerun the bootstrap. The RPC remains service-role only. Authorization runs before profile changes and again before the separate Auth password update. These operations are not atomic. Check the profile before retrying a partial failure. Run node edge-test.mjs with Node 24 for the mocked handler checks.
