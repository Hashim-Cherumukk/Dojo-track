-- Apply once to a fresh Supabase project. Auth owns password hashes.
begin;
create table public.branches(
 id uuid primary key default gen_random_uuid(), name text not null, location text not null,
 status text not null default 'active' check(status in ('active','inactive')), created_at timestamptz default now());
create table public.users(
 id uuid primary key references auth.users, login_id text unique not null, name text not null,
 role text not null check(role in ('main_admin','branch_admin','master','student')),
 branch_id uuid references branches, phone text, is_active boolean not null default true,
 created_at timestamptz default now(),check((role='main_admin')=(branch_id is null)));
create unique index one_admin on users(branch_id) where role='branch_admin';
create table public.batches(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references branches,
 name text not null, master_id uuid not null references users,days text[] not null,time_slot time not null,
 unique(id,branch_id));
create table public.student_profiles(
 user_id uuid primary key references users,batch_id uuid not null references batches,
 college_dept_year text,current_belt text not null default 'White', join_date date default current_date,
 last_grading_date date, notes text);
create table public.attendance(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,batch_id uuid not null,
 student_id uuid not null references users,date date not null,status text not null check(status in ('present','absent','excused')),
 marked_by uuid not null references users, created_at timestamptz default now(),
 foreign key(batch_id,branch_id) references batches(id,branch_id),unique(student_id,batch_id,date));
create table public.announcements(
 id uuid primary key default gen_random_uuid(),title text not null,body text not null,created_by uuid not null references users,
 scope text not null check(scope in ('global','branch','batch')),target_id uuid,
 created_at timestamptz default now(),check((scope='global')=(target_id is null)));
create table public.messages(
 id uuid primary key default gen_random_uuid(),student_id uuid not null references users,
 master_id uuid not null references users,category text not null check(category in ('Leave Request','Injury/Health','Schedule Doubt','General')),
 message_text text not null,reply_text text,status text not null default 'unread' check(status in ('unread','replied','resolved')),created_at timestamptz default now());

create schema dojo;
revoke all on schema dojo from public;
grant usage on schema dojo to authenticated;
create function dojo.me() returns users language sql stable security definer set search_path=public,pg_temp as $$
 select u from users u left join branches b on b.id=u.branch_id
 where u.id=auth.uid() and u.is_active and (u.role='main_admin' or b.status='active')
$$;
create function dojo.admin(b uuid) returns boolean language sql stable as $$
 select (dojo.me()).role='branch_admin' and (dojo.me()).branch_id=b
$$;
create function dojo.batch(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from batches c where c.id=b and c.branch_id=(dojo.me()).branch_id and
 (dojo.admin(c.branch_id) or c.master_id=(dojo.me()).id or exists(select from student_profiles s where s.user_id=(dojo.me()).id and s.batch_id=b)))
$$;
create function dojo.student(s uuid,b uuid default null) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from student_profiles p join users u on u.id=p.user_id join batches c on c.id=p.batch_id
 where u.id=s and u.role='student' and u.branch_id=c.branch_id and (b is null or p.batch_id=b) and dojo.batch(c.id))
$$;
create function dojo.assigned(m uuid,s uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from student_profiles p join batches c on p.batch_id=c.id where c.master_id=m and p.user_id=s and dojo.student(s,c.id))
$$;
do $$ declare t text;
begin
 foreach t in array array['branches','users','batches','student_profiles','attendance','announcements','messages'] loop
  execute format('alter table %I enable row level security',t);
  execute format('revoke all on %I from anon, authenticated',t);
  execute format('grant select,insert,update,delete on %I to authenticated',t);
  execute format('create policy main on %I to authenticated using ((dojo.me()).role=''main_admin'') with check ((dojo.me()).role=''main_admin'')',t);
 end loop;
end $$;
create policy local on branches for select to authenticated using(id=(dojo.me()).branch_id);
create policy own on users for select to authenticated using(id=(dojo.me()).id);
create policy local on users to authenticated using(dojo.admin(branch_id) and role in ('master','student'))
 with check(dojo.admin(branch_id) and role in ('master','student'));
create policy roster on users for select to authenticated using((dojo.me()).role='master' and dojo.student(id));
create policy teacher on users for select to authenticated using((dojo.me()).role='student' and dojo.assigned(id,auth.uid()));
create policy local on batches to authenticated using(dojo.admin(branch_id))
 with check(dojo.admin(branch_id) and exists(select from users u where u.id=master_id and u.role='master' and u.branch_id=batches.branch_id));
create policy assigned on batches for select to authenticated using(dojo.batch(id));
create policy own on student_profiles for select to authenticated using(user_id=(dojo.me()).id);
create policy local on student_profiles to authenticated using(dojo.admin((dojo.me()).branch_id) and dojo.student(user_id))
 with check(dojo.admin((dojo.me()).branch_id) and dojo.batch(batch_id) and exists(select from users where id=user_id and role='student' and branch_id=(dojo.me()).branch_id));
create policy roster on student_profiles for select to authenticated using((dojo.me()).role='master' and dojo.student(user_id));
create policy progress on student_profiles for update to authenticated using((dojo.me()).role='master' and dojo.student(user_id))
 with check(dojo.student(user_id,batch_id));
create policy local on attendance to authenticated using(dojo.admin(branch_id))
 with check(dojo.admin(branch_id) and dojo.student(student_id,batch_id) and marked_by=auth.uid());
create policy own on attendance for select to authenticated using(student_id=(dojo.me()).id);
create policy roll on attendance to authenticated using((dojo.me()).role='master' and dojo.student(student_id,batch_id))
 with check((dojo.me()).role='master' and dojo.student(student_id,batch_id) and marked_by=auth.uid());
create policy feed on announcements for select to authenticated using((dojo.me()).id is not null and
 (scope='global' or scope='branch' and target_id=(dojo.me()).branch_id or scope='batch' and dojo.batch(target_id)));
create policy local on announcements to authenticated using(scope='branch' and dojo.admin(target_id))
 with check(scope='branch' and dojo.admin(target_id) and created_by=auth.uid());
create policy class on announcements to authenticated using(scope='batch' and (dojo.me()).role='master' and dojo.batch(target_id) and created_by=auth.uid())
 with check(scope='batch' and (dojo.me()).role='master' and dojo.batch(target_id) and created_by=auth.uid());
create policy local on messages to authenticated using(dojo.admin((dojo.me()).branch_id) and dojo.assigned(master_id,student_id))
 with check(dojo.admin((dojo.me()).branch_id) and dojo.assigned(master_id,student_id));
create policy inbox on messages for select to authenticated using(student_id=(dojo.me()).id or master_id=(dojo.me()).id);
create policy send on messages for insert to authenticated with check((dojo.me()).role='student' and student_id=auth.uid()
 and dojo.assigned(master_id,student_id) and status='unread' and reply_text is null);
create policy reply on messages for update to authenticated using((dojo.me()).role='master' and master_id=auth.uid())
 with check(master_id=auth.uid() and status in ('replied','resolved'));
create function dojo.guard() returns trigger language plpgsql as $$
begin
 if (dojo.me()).role='master' and
 (to_jsonb(new)-tg_argv <> to_jsonb(old)-tg_argv) then raise exception 'Restricted fields'; end if;
 return new;
end $$;
create trigger progress before update on student_profiles for each row execute function dojo.guard('current_belt','notes','last_grading_date');
create trigger reply before update on messages for each row execute function dojo.guard('reply_text','status');
-- Identity writes are available only to the accounts function.
revoke insert,update,delete on users,student_profiles from authenticated;
create unique index unique_username on users(lower(login_id));
alter table users add constraint username_format check(login_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$');
create index on attendance(branch_id,date);
create index on attendance(batch_id,date);
create index on student_profiles(batch_id);
create index on batches(master_id);

grant select on public.users,public.branches to service_role;
grant select(user_id,batch_id) on public.student_profiles to service_role;
grant select(id,branch_id,master_id) on public.batches to service_role;

create or replace function public.manage_account(actor uuid,subject uuid,kind text,details jsonb,creating boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
 a users%rowtype; t users%rowtype; b uuid; c uuid; role_name text;
 enabled boolean:=coalesce((details->>'active')::boolean,true);
 username text:=trim(details->>'login');
begin
 if actor is null or subject is null or creating is null or jsonb_typeof(details) is distinct from 'object' or details ? 'password' then raise exception 'Invalid request'; end if;
 if details ? 'active' and jsonb_typeof(details->'active') is distinct from 'boolean' then raise exception 'Invalid status'; end if;
 select * into a from users where id=actor and is_active for update;
 if a.id is null or a.role='student' or (a.role<>'main_admin' and not exists(select from branches where id=a.branch_id and status='active')) then raise exception 'Access denied'; end if;
 if creating then
  role_name:=case kind when 'Branch' then 'branch_admin' when 'Master' then 'master' when 'Student' then 'student' end;
  if role_name is null or a.role='master' then raise exception 'Access denied'; end if;
  if kind='Branch' then
   if a.role<>'main_admin' then raise exception 'Access denied'; end if;
   insert into branches(name,location,status) values(details->>'name',details->>'location',case when enabled then 'active' else 'inactive' end) returning id into b;
   enabled:=true;
  else
   b:=(details->>'branch')::uuid;
   if a.role='branch_admin' and b is distinct from a.branch_id then raise exception 'Access denied'; end if;
  end if;
  insert into users(id,login_id,name,phone,role,branch_id,is_active)
   values(subject,username,case when kind='Branch' then details->>'admin' else details->>'name' end,details->>'phone',role_name,b,enabled);
 else
  select * into t from users where id=subject for update;
  if t.id is null or (a.role='main_admin' or
    (a.role='branch_admin' and t.role in ('student','master') and t.branch_id=a.branch_id) or
    (a.role='master' and t.role='student' and t.branch_id=a.branch_id and exists(select from student_profiles p join batches d on d.id=p.batch_id where p.user_id=subject and d.master_id=actor and d.branch_id=a.branch_id)))
   is not true then raise exception 'Access denied'; end if;
  if (kind='Credential' or (kind='Master' and t.role='master') or (kind='Student' and t.role='student')) is not true then raise exception 'Access denied'; end if;
  if a.role<>'main_admin' and details ? 'branch' and (details->>'branch')::uuid is distinct from a.branch_id then raise exception 'Access denied'; end if;
  if not (details ? 'active') then enabled:=t.is_active; end if;
  role_name:=t.role;
  b:=t.branch_id;
  if a.role='main_admin' and role_name in ('student','master') then b:=coalesce((details->>'branch')::uuid,b); end if;
  if role_name='master' and b<>t.branch_id and exists(select from batches where master_id=subject) then raise exception 'Reassign batches first'; end if;
  if subject=actor and not enabled then raise exception 'Cannot deactivate yourself'; end if;
  update users set login_id=username,is_active=enabled,branch_id=b,
    name=case when a.role='master' then t.name else coalesce(details->>'name',t.name) end,
    phone=case when a.role='master' then t.phone else coalesce(details->>'phone',t.phone) end where id=subject;
 end if;
 if role_name='student' then
  if a.role='master' and details ? 'batch' then raise exception 'Access denied'; end if;
  c:=coalesce((details->>'batch')::uuid,(select batch_id from student_profiles where user_id=subject));
  if not exists(select from batches where id=c and branch_id=b) then raise exception 'Invalid batch'; end if;
  if creating then insert into student_profiles(user_id,batch_id) values(subject,c); end if;
  update student_profiles set batch_id=c,current_belt=coalesce(details->>'belt',current_belt),
   notes=coalesce(details->>'notes',notes),last_grading_date=case when details ? 'graded' then nullif(details->>'graded','')::date else last_grading_date end,
   join_date=case when a.role='master' then join_date else coalesce((details->>'joined')::date,join_date) end,
   college_dept_year=case when a.role='master' then college_dept_year else coalesce(details->>'dept',college_dept_year) end where user_id=subject;
 end if;
end $$;
revoke all on function public.manage_account(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.manage_account(uuid,uuid,text,jsonb,boolean) to service_role;
commit;
