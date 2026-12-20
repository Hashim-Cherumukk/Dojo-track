set -eu
mkdir -p dist/setup
cp supabase/schema.sql dist/setup/schema.sql.txt
cp supabase/bootstrap.sql dist/setup/bootstrap.sql.txt
cp supabase/functions/accounts/index.ts dist/setup/accounts.ts.txt
cp README.md dist/setup/instructions.txt
zip -q -r dist/setup/DojoTrack-Supabase.zip supabase README.md .env.example
zip -q -r dist/setup/DojoTrack-source.zip supabase README.md .gitignore vercel.json .env.example package.json package-lock.json *.mjs *.jsx *.js *.css index.html public package-preview.sh
cp dist/setup/DojoTrack-source.zip DojoTrack.zip
cp supabase/account-hardening.sql dist/setup/account-hardening.sql.txt
{
cat <<'INTRO'
Please review and deploy this DojoTrack update to project vivvclvuyxlazecdqsos.
Check that the existing tables match the supplied manage_account function. Apply only the SQL patch below, preserving existing users and data. Do not run any bootstrap or full schema script.
Deploy the TypeScript below to the exact Edge Function slug accounts (plural), entrypoint index.ts. The frontend invokes /functions/v1/accounts. Set verify_jwt=false only for this function because login is public. The handler validates the caller JWT for manage and checks authorization on the server. Keep service credentials in the Supabase environment. Confirm public signups are disabled, keeping password sign-in enabled. Check that an unauthenticated manage request returns HTTP 403. Report the deployed slug and test results.
Do not delete or change hyper-service. Check whether it duplicates this handler or needs separate remediation and report what you find.

--- SQL PATCH ---
INTRO
cat supabase/account-hardening.sql
printf '\n--- END SQL PATCH ---\n\n--- accounts/index.ts ---\n'
cat supabase/functions/accounts/index.ts
printf '\n--- END accounts/index.ts ---\n'
} >dist/setup/supabase-update.txt
