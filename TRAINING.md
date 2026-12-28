# Training update

## Existing DojoTrack installation

1. Take a backup. First use a separate Supabase project for the Vercel preview. For an existing project that already has the original seven tables and hardened accounts RPC, run **only** [training.sql](supabase/training.sql) once in Supabase SQL Editor. The transaction adds grade and history records, an activity log, an archive flag, restricted grading routines and the private dojo-avatars bucket. No legacy photo, attendance or profile fields are deleted. Do not rerun schema, bootstrap or account-hardening on an upgraded project.
2. Run [teams.sql](supabase/teams.sql) once after training.sql. If training.sql has already been applied, skip it and run only teams.sql. Existing Masters keep their assigned batches.
3. Deploy [the updated accounts function](supabase/functions/accounts/index.ts) with the existing slug accounts. Keep verify_jwt disabled for this function only. The management handler verifies sessions and checks role, branch and assignment. This update returns the newly created ID and logs successful managed password resets. Do not put server keys into Vercel.
4. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for the Vercel Preview environment and redeploy the preview. Check login, admission, grading, archive, recovery and photo access using test accounts from two branches. For a completely new test project, follow README first, then apply training.sql and teams.sql. New installs also need the training migration.
5. Schedule a brief maintenance window for production. Keep the previous frontend and function available for recovery. Apply the same migrations and function in production before merging. Avoid admissions and edits from older open tabs during rollout. Reopen the app after deployment. The new UI expects the migration to exist.

## Working with records

- The chart defines 9th through 1st Kyu as White, Yellow, Blue, Purple, Green, Light Brown, Coffee Brown, Dark Brown and Deep Brown. Dan grades 1–6 are Black, 7–8 Red and white, 9–10 Red. Existing ambiguous Brown and Black grades require an administrator's confirmation on the profile. For Orange, choose the correct grade from the chart after checking the original grading record. Existing records start with a snapshot. Earlier promotions cannot be reconstructed automatically.
- In Students use Save & Add Another for photos and individual passwords, or Bulk admission for a shared batch and joining date. Bulk admission saves one account at a time. If an account fails, earlier successes remain and only the unsaved rows are shown. Usernames are suggestions. The database checks global uniqueness. Photo changes are separate from account writes. The browser crops and compresses images to WebP up to 320 pixels and 50 KiB.
- Students → Promote batch shows attendance since the last grading, percentage and current absence streak. Uncheck students as needed, review and confirm. The entire selection is checked in a single transaction. Individual promotion uses the same rules. Next grade is the default. Choose a higher destination to skip grades. Same-day promotions are allowed. Apply supabase/promotion.sql last (it includes the updated undo function). Students see the result in their own timeline. Apply supabase/undo.sql after sessions.sql. Students → student profile → Belt history → Undo promotion reverses the entire selection. Main Admins have global access, branch admins need every affected student in their dojo, and Masters need every student still assigned to the original batch they teach. Later promotions must be reversed first. Reversal cannot demote an approved Master below Black Belt.
- A Black Belt remains a student until the Main or Branch Admin explicitly approves them from Students. They keep their training profile and personal attendance. Assign their teaching batches separately. An instructor cannot promote themselves. Approved Masters cannot be archived using the student archive. Deactivate a Master through Credentials.
- Admins can archive students and restore them from Students → Archive. Restoration re-enables login. The dashboard activity log records new account changes, managed password resets, transfers, grading and attendance status changes. It excludes passwords and direct Auth recovery events.
- Admins use Analytics for the register and Masters use Students → Reports. Filter by month, batch, belt or student. Download Excel or choose Print / PDF and select Save as PDF in the print dialog. Reports use current rosters and include the dates marked P, A and E.

## Shared batches and cleanup

- Open Add Batch, search by name or login and select one or more Masters. Existing assignments are preserved when editing. All assigned Masters can teach, update the shared register, promote students and manage the student logins in their batches. Students choose the recipient for a message. Other Masters do not get a copy. Existing administrative database access remains in place.
- If two Masters change the same mark, the second save is rejected when the previous mark no longer matches. Refresh and review before saving again. Only changed marks are submitted.
- In an existing Student profile or Edit Batch, an administrator can choose Delete and type the exact name. Branch Admins only have this option in their branch. An unused student's initial admission or imported snapshot can be removed with the account. Attendance, messages or later grading history block removal. An empty batch also needs to be free of attendance, promotions and notices. Audit records remain. Deletion cannot be undone. Storage and Auth cleanup run after the database transaction. If cleanup fails, use the ID in the warning to check the private avatar and Auth user in Supabase.
- Student usernames use the first name and the first available three-digit suffix among visible records. Edit the suggestion if another branch already uses that login. The private database still enforces unique usernames across branches.
- Choose a photo, drag to position, zoom or rotate, then choose Use photo. In account forms, save the form to apply it. The Vercel preview toolbar script may be blocked by design. Disable the toolbar in Vercel if it is distracting. The app allows blob images while keeping scripts restricted to its own origin.

## Daily schedules, roster moves and targeted notices

On a project with teams.sql already installed, confirm the backup and apply [schedules.sql](supabase/schedules.sql) once before using this frontend. Existing batches keep their shared time. Existing announcements retain their scope. Do not rerun bootstrap, prior migrations or data-changing tests. Deploy [accounts/index.ts](supabase/functions/accounts/index.ts) to the existing accounts function and verify the signed-out login handler still runs with verify_jwt disabled for accounts. Leave every other function unchanged. Keep public signup disabled.

The app accepts a nonempty password on creation and leaves it unchanged on edit when blank. Supabase Auth still applies the configured minimum and strength requirements. Use a strong unique password for anyone who manages accounts.

- Select training days and one start time, or enable Different times by day. Students see the corresponding time for their next class.
- Add existing students moves the selected people from the same dojo after confirmation. Archives and Master accounts are excluded. The transfer retains attendance and grade records. The former Master loses roster access. A changed assignment cancels the transaction.
- Overall attendance covers every recorded class. Present classes since grading start on the day after the last grading. Grading day counts toward the completed grade.
- Main Admin can broadcast to all dojos, one dojo, Masters, students or selected people. Branch Admin can target their branch, its Masters, its students or selected people there. Masters choose Batch or Specify to post to an assigned batch or selected students. Group audiences follow current membership. Choose Specify, open Recipients and select one or more names. Each receives a separate copy without the other names. The sender and Main Admin can also see the notice. Editing only changes title and text.

## Class sessions and analytics

This release requires the schema through schedules.sql. Use a preview project with a backup before changing production. Schedule a quiet period for the production upgrade. The migration locks attendance while it links existing rows to sessions.

1. If class sessions are already installed, skip this step. Otherwise apply [sessions.sql](supabase/sessions.sql) **once** in Supabase SQL Editor. Use the complete transaction. Do not rerun earlier scripts. Check that the attendance row count matches the backup and that every mark has a session. The migration changes uniqueness from student, batch and day to student and session. It also allows a student to wait for a batch without losing access to their own account.
2. Run [activity.sql](supabase/activity.sql) **once** after sessions.sql. This incremental transaction adds analytics summaries, automatic batch notices and the assigned Master class deletion action. Installing it does not delete any records.
3. If the personal credentials version is already deployed, skip this step. Otherwise deploy [index.ts](supabase/functions/accounts/index.ts) as the existing **accounts** Edge Function. Keep legacy JWT verification off for this function only. The personal action verifies the session and current password and takes the user ID from the verified token. The database enforces unique usernames. Password rules come from Supabase Auth. A failed password update can leave the new username in place. The app reports that outcome.
4. Deploy this frontend against the upgraded project. Verify login, two same-day classes, a correction, a cancellation and student ownership using test accounts in staging. Avoid mixing old clients and new session features. A frontend rollback alone cannot represent multiple sessions on a date. Use the backup for a coordinated rollback if needed, preserving any intervening writes.

### How it works

- Masters open Attendance and select a batch and date. Choose a session, or use Quick Class for another time. Take now uses the device date and time. Send a notice creates an in-app notice for students in the selected batch and keeps it in sync with edits and cancellations. Extra classes start as optional. Uncheck optional for compulsory attendance. Only present marks count for optional sessions. Cancelling a class keeps its marks available for restoration and excludes them from rates and future promotion counts. Already recorded grading snapshots stay fixed.
- Edit or cancel changes one session. Manage batch edits the recurring schedule, name and roster. Masters can move students between their assigned batches or add unassigned students from their own dojo. Removing a student leaves the account, grades and attendance intact. Admins handle moves from unrelated batches. History shows classes for assigned batches in a list or calendar. Open a record to edit it. Delete class requires typing DELETE and permanently removes that session, its marks, corrections and generated notice. It keeps the audit entry, previously awarded grades and recurring batch schedule. The first Master to mark attendance is credited with the class. Corrections retain the editor, time and old and new statuses.
- Legacy rolls use the batch schedule at migration time as an estimated start time. Their conducting Master is unknown. New belt records snapshot assigned Masters at entry time, including for backdated entries. Older records retain their original information.
- Admin Analytics loads grouped counts from PostgreSQL. The Master filter uses the conducting Master for classes and current assignments for the roster. Choose a date range and compare dojos or filter to one dojo to compare batches. The graph displays percentages by day. Changes in percentage points compare against the preceding period of equal length. Monthly reports open separately and load detailed attendance for export.
- Students have separate My Training and Analytics pages. My Training includes belt history. The student trend line shows the rolling attendance rate over up to ten counted classes at the end of each training day. Overall history survives promotions. The since-grading count starts the day after grading. Profile offers personal login, photo and device appearance settings for all roles. Light is the initial theme.
- Run npm test, node edge-test.mjs, npm run test:accounts and npm run build locally. Policy tests use an isolated PGlite instance. Browser tests use Chromium and mock Supabase responses.

## Concurrent sign-ins and class controls

One account can have independent sessions on several devices. A browser profile has one current account shared across its tabs. In Supabase Authentication → Sessions, keep **Single session per user** disabled. This is a hosted Auth setting. The app cannot override it using the publishable key. If the option is unavailable, Supabase normally allows multiple sessions by default. The app requests local sign-out. Security events such as a password reset can still end other sessions.

To check the hosted setting, sign in with a staging account in two independent browser profiles. Keep both signed in through a token refresh, then sign out of the first and refresh the second. The local browser test uses mocked Auth responses and checks that only local sign-out is requested.

Master History shows the newest classes first. Each class has Attendance, Edit and Delete actions. Deleting requires typing DELETE and permanently removes only that class and its linked records. Cancel the class instead to preserve the roll. The chart shows a single marker for one day and a dashed guide when inspecting multiple dates. App actions use DojoTrack confirmation dialogs. A browser can still show its own unsaved changes warning on closing or reloading a tab.

## Masters Classes and notice deletion

Apply [masters.sql](supabase/masters.sql) once in the Supabase SQL Editor after activity.sql and promotion.sql, before publishing this frontend. Back up the database first. This migration adds enrollment history, marks existing batches as regular classes, and replaces the grading and attendance routines. Do not rerun older grading scripts after this migration. No Edge Function changes are needed.

- In Batches choose Add Batch → Masters Class, assign instructors and select Enrolled Masters. Only active Masters from that dojo can join. Apply supabase/master-rank.sql after masters.sql. Then apply supabase/required-dan.sql. Existing Masters without a recorded grade receive 1st Dan. New Masters require a Dan on creation. Enrollment reads the saved rank. Use Masters → Update Dan as a dojo or main admin. A profile rank alone does not unlock My Training. Current and former trainees retain it. Initial entry preserves grading dates. Upgrades use the database date and apply across all enrollments. Existing profiles keep their rank, grade history, original join date and regular training batch.
- Edit the batch to end enrollment. A Master can train with multiple groups but cannot teach their own class. A class type is permanent. Keep the class for history once it has enrollments.
- Instructors use Attendance and History for classes they teach. Open a participant in History for their profile, belt history and promotion options. My Training shows only the signed-in Master's records. The belt timeline covers the entire career across classes.
- The notice menu deletes the whole announcement, including direct recipient copies. The linked class remains scheduled. The sender, the dojo admin for a local notice, or the Main Admin can delete it. A dojo admin cannot delete global announcements.
- Verify with test accounts in a staging project before release. Check that ending enrollment removes future classes, that past marks remain visible, and that a different dojo cannot access or manage them.

## Branch attendance and profiles

After required-dan.sql, run [branch-attendance.sql](supabase/branch-attendance.sql) in the Supabase SQL Editor before releasing this frontend. No Edge Function changes are required. Verify a Branch Admin can record attendance in their own student and Masters batches and can edit, cancel and delete classes. Confirm another dojo's batches remain inaccessible. Main Admin navigation stays unchanged.

Open a person in Masters or Students to manage rank and access. Reversed promotions and corrections remain available for admin review and are excluded from personal timelines.

## Message controls

Apply [message-actions.sql](supabase/message-actions.sql) once after teams.sql, alongside this frontend release. Refresh existing tabs and installed apps after deployment. Older builds cannot reply or resolve once the direct update grant is removed. No Edge Function change is needed.

Student broadcasts use one send ID. For existing records the migration groups identical messages from the same student with the same category and exact timestamp. Once any recipient resolves a conversation the original shared text is locked. Other Masters retain control of their own unresolved replies. Deletion clears the selected text and preserves a placeholder.

## Dashboard performance

Apply [home.sql](supabase/home.sql) once after masters.sql. The stable function uses the signed-in caller's existing table privileges and RLS. Before PostgREST sees the function the frontend falls back to separate reads. No changes to Auth or Edge Functions.

A typical initial snapshot uses seven data requests before additional pagination, authentication, photos or analytics. Users and student profiles share one embedded query. The snapshot still fetches the full visible roster for counts, search, promotions and attendance. The directory renders 30 rows at a time and loads another group near the end. Photos share up to 120 in-memory entries per session for one minute. Focus refreshes wait for a snapshot at least a minute old. Pull down to refresh sooner.

Run npm run test:accounts before node account-test.mjs --directory. The second test reuses the simulated build and checks incremental rendering, search and repeated photo reads.

For an optional multi-connection test, install pg as a development-only test dependency and put PostgreSQL initdb and pg_ctl on PATH. Run node policy-test.mjs --parallel as a non-root user on Linux. It initializes a temporary database with network listening disabled, runs synthetic fixtures, then races eight independent sessions on an initial save and an edit. Each round expects one accepted revision and seven PT409 conflicts. This is a concurrency check, not a production capacity benchmark.
