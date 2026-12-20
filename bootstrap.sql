-- Run once after schema.sql, with public signups disabled.
-- Check Authentication > Users first. The ONLY account must be your own
-- confirmed administrator account, created with your real recovery email.
do $$
declare
  first_id uuid;
begin
  lock table public.users in share row exclusive mode;
  if exists (select from public.users) then
    raise exception 'DojoTrack already has accounts. No changes made.';
  end if;
  if (select count(*) from auth.users) <> 1 then
    raise exception 'Expected exactly one Auth account. Check Authentication > Users. Do not delete other accounts.';
  end if;
  select id into first_id from auth.users
    where email_confirmed_at is not null and email is not null
      and encrypted_password is not null and encrypted_password <> ''
      and deleted_at is null;
  if first_id is null then
    raise exception 'Create and confirm your email and password account first.';
  end if;
  insert into public.users(id,login_id,name,role)
  values(first_id,'shorin-admin','Main Master','main_admin');
end $$;

select login_id, name, role from public.users where role='main_admin';
