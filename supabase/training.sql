-- Existing installations: apply once after account-hardening.sql. No bootstrap.
begin;
create table public.grades(id int primary key, label text unique not null, colour text not null);
insert into public.grades values
(1,'9th Kyu','White'),(2,'8th Kyu','Yellow'),(3,'7th Kyu','Blue'),(4,'6th Kyu','Purple'),(5,'5th Kyu','Green'),(6,'4th Kyu','Light Brown'),(7,'3rd Kyu','Coffee Brown'),(8,'2nd Kyu','Dark Brown'),(9,'1st Kyu','Deep Brown'),
(10,'1st Dan','Black'),(11,'2nd Dan','Black'),(12,'3rd Dan','Black'),(13,'4th Dan','Black'),(14,'5th Dan','Black'),(15,'6th Dan','Black'),(16,'7th Dan','Red and white'),(17,'8th Dan','Red and white'),(18,'9th Dan','Red'),(19,'10th Dan','Red');
alter table public.student_profiles add column grade int references public.grades;
-- Ambiguous legacy colours must be confirmed before grading or instructor approval.
update public.student_profiles s set grade=g.id from public.grades g where s.current_belt=g.colour and g.id<=9;
alter table public.users add column archived boolean not null default false, add constraint archive_disabled check(not archived or not is_active);
create table public.belt_history(
 id uuid primary key default gen_random_uuid(),event_id uuid not null,student_id uuid not null references users,
 previous int references grades,grade int references grades, prior_date date,graded_on date not null,
 branch_id uuid not null,batch_id uuid not null,branch_name text,batch_name text,actor text,
 attended int not null default 0,reason text not null,created_at timestamptz default clock_timestamp(),reversed boolean default false);
create index belt_student on belt_history(student_id,created_at);
create index belt_event on belt_history(event_id);
create table public.activity_log(id uuid primary key default gen_random_uuid(),branch_id uuid,actor_id uuid,actor_name text,action text not null,subject_name text,created_at timestamptz default clock_timestamp());
create index activity_branch on activity_log(branch_id,created_at);
alter table grades enable row level security;
alter table belt_history enable row level security;
alter table activity_log enable row level security;
revoke all on grades,belt_history,activity_log from public,anon,authenticated;
grant select on grades,belt_history,activity_log to authenticated;
create policy grades_read on grades for select to authenticated using ((dojo.me()).id is not null);
create policy activity_read on activity_log for select to authenticated using ((dojo.me()).role='main_admin' or dojo.admin(branch_id));
-- A teaching Master attending another class can see that class but cannot manage its roster.
create or replace function dojo.student(s uuid,b uuid default null) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from student_profiles p join users u on u.id=p.user_id join batches c on c.id=p.batch_id
 where u.id=s and u.branch_id=c.branch_id and (b is null or p.batch_id=b) and c.branch_id=(dojo.me()).branch_id
 and (dojo.admin(c.branch_id) or c.master_id=(dojo.me()).id or s=(dojo.me()).id))
$$;
create or replace function dojo.teaches(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from batches where id=b and master_id=(dojo.me()).id and branch_id=(dojo.me()).branch_id)
$$;
drop policy roll on attendance;
create policy roll on attendance to authenticated using(dojo.teaches(batch_id) and dojo.student(student_id,batch_id))
 with check(dojo.teaches(batch_id) and dojo.student(student_id,batch_id) and marked_by=auth.uid());
drop policy class on announcements;
create policy class on announcements to authenticated using(scope='batch' and dojo.teaches(target_id) and created_by=auth.uid())
 with check(scope='batch' and dojo.teaches(target_id) and created_by=auth.uid());
create policy training_teacher on users for select to authenticated using(dojo.assigned(id,(dojo.me()).id));
create policy history_read on belt_history for select to authenticated using(
 (dojo.me()).role='main_admin' or student_id=(dojo.me()).id or (branch_id=(dojo.me()).branch_id and dojo.student(student_id)));
create function dojo.log(a uuid,b uuid,what text,who text) returns void language sql security definer set search_path=public,pg_temp as $$
 insert into activity_log(actor_id,actor_name,branch_id,action,subject_name) values(a,(select name from users where id=a),b,what,who)
$$;
revoke all on function dojo.log from public,anon,authenticated;
create function dojo.roll_log() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='INSERT' or old.status is distinct from new.status then
 perform dojo.log(auth.uid(),new.branch_id,'Attendance '||new.status,(select name from users where id=new.student_id)||' · '||new.date);
 end if;
 return new;
end $$;
create trigger log_roll after insert or update on attendance for each row execute function dojo.roll_log();
create function dojo.history_snapshot() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 select name into new.branch_name from branches where id=new.branch_id;
 select name into new.batch_name from batches where id=new.batch_id;
 return new;
end $$;
create trigger snapshot before insert on belt_history for each row execute function dojo.history_snapshot();
insert into belt_history(event_id,student_id,grade,graded_on,branch_id,batch_id,reason)
 select gen_random_uuid(),p.user_id,p.grade,coalesce(p.last_grading_date,p.join_date,current_date),u.branch_id,p.batch_id,'Existing record · '||p.current_belt
 from student_profiles p join users u on u.id=p.user_id;

create function public.promote_batch(class_id uuid,grading_date date,selection jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); c batches; p student_profiles; s users; item record; event uuid:=gen_random_uuid(); n int;
begin
 select * into c from batches where id=class_id for share;
 if c.id is null or (a.role='main_admin' or dojo.admin(c.branch_id) or dojo.teaches(c.id)) is not true then raise exception 'Access denied'; end if;
 if grading_date is null or grading_date>current_date or jsonb_typeof(selection) is distinct from 'object' or selection='{}'::jsonb then raise exception 'Select students and a valid grading date'; end if;
 for item in select * from jsonb_each_text(selection) order by key loop
  select * into s from users where id=item.key::uuid and branch_id=c.branch_id and not archived for update;
  select * into p from student_profiles where user_id=s.id and batch_id=c.id for update;
  if p.user_id is null or s.id=a.id or p.grade is null or p.grade>=19 or p.grade is distinct from item.value::int or grading_date<coalesce(p.join_date,grading_date) or grading_date<=p.last_grading_date then raise exception 'Roster, grade or date changed. Refresh and review the selection.'; end if;
  select count(*) into n from attendance where student_id=s.id and status='present' and date<=grading_date and date>coalesce(p.last_grading_date,p.join_date-1,'-infinity'::date);
  insert into belt_history(event_id,student_id,previous,grade,prior_date,graded_on,branch_id,batch_id,actor,attended,reason)
  values(event,s.id,p.grade,p.grade+1,p.last_grading_date,grading_date,c.branch_id,c.id,a.name,n,'Promotion');
  update student_profiles set grade=p.grade+1,current_belt=(select colour from grades where id=p.grade+1),last_grading_date=grading_date where user_id=s.id;
  perform dojo.log(a.id,c.branch_id,'Promoted to '||(select label from grades where id=p.grade+1),s.name);
 end loop;
 return event;
end $$;
-- Allow the grading routine to change grade. Table UPDATE remains revoked.
drop trigger progress on student_profiles;
create trigger progress before update on student_profiles for each row execute function dojo.guard('current_belt','grade','last_grading_date');
create function public.undo_grading(event uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare h belt_history; s users; a users:=dojo.me(); p student_profiles;
begin
 if a.role is distinct from 'main_admin' then raise exception 'Main Admin only'; end if;
 for h in select * from belt_history where event_id=event and reason='Promotion' and not reversed order by student_id for update loop
  select * into s from users where id=h.student_id for update;
  select * into p from student_profiles where user_id=s.id for update;
  if p.grade<>h.grade or p.last_grading_date<>h.graded_on or (h.grade=10 and s.role='master') then raise exception 'Reverse later promotions first. Approved Masters cannot be demoted below Black Belt.'; end if;
  update student_profiles set grade=h.previous,current_belt=(select colour from grades where id=h.previous),last_grading_date=h.prior_date where user_id=s.id;
  update belt_history set reversed=true where id=h.id;
  insert into belt_history(event_id,student_id,previous,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),s.id,h.grade,h.previous,current_date,s.branch_id,p.batch_id,a.name,'Correction');
  perform dojo.log(a.id,s.branch_id,'Promotion reversed',s.name);
 end loop;
 if not found then raise exception 'No reversible promotion';end if;
end $$;
create function public.student_action(target uuid,operation text,initial_grade int default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare s users; a users:=dojo.me(); p student_profiles;
begin
 select * into s from users where id=target for update;
 select * into p from student_profiles where user_id=target for update;
 if p.user_id is null or (a.role='main_admin' or dojo.admin(s.branch_id)) is not true then raise exception 'Access denied'; end if;
 if operation='Approve Master' and s.role='student' and p.grade>=10 and s.is_active then
  update users set role='master' where id=target;
 elsif operation='Archive' and s.role='student' and not s.archived then
  update users set archived=true,is_active=false where id=target;
 elsif operation='Restore' and s.archived then
  update users set archived=false,is_active=true where id=target;
 elsif operation='Confirm grade' and p.grade is null and initial_grade between 1 and 19 and (p.current_belt='Orange' or (p.current_belt='Brown' and initial_grade between 6 and 9) or (p.current_belt='Black' and initial_grade between 10 and 15)) then
  update student_profiles set grade=initial_grade,current_belt=(select colour from grades where id=initial_grade) where user_id=target;
  insert into belt_history(event_id,student_id,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),target,initial_grade,coalesce(p.last_grading_date,p.join_date,current_date),s.branch_id,p.batch_id,a.name,operation);
 else raise exception 'Action not available'; end if;
 perform dojo.log(a.id,s.branch_id,operation,s.name);
end $$;
revoke all on function promote_batch,undo_grading,student_action from public,anon;
grant execute on function promote_batch,undo_grading,student_action to authenticated;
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
  if t.archived then raise exception 'Restore the student first'; end if;
  if not (details ? 'active') then enabled:=t.is_active; end if;
  role_name:=t.role;
  b:=t.branch_id;
  if a.role='main_admin' and role_name in ('student','master') then b:=coalesce((details->>'branch')::uuid,b); end if;
  if role_name='master' and b<>t.branch_id and (exists(select from batches where master_id=subject) or exists(select from student_profiles where user_id=subject)) then raise exception 'Reassign batches first'; end if;
  if subject=actor and not enabled then raise exception 'Cannot deactivate yourself'; end if;
  update users set login_id=username,is_active=enabled,branch_id=b,
    name=case when a.role='master' then t.name else coalesce(details->>'name',t.name) end,
    phone=case when a.role='master' then t.phone else coalesce(details->>'phone',t.phone) end where id=subject;
 end if;
 if role_name='student' then
  if a.role='master' and details ? 'batch' then raise exception 'Access denied'; end if;
  c:=coalesce((details->>'batch')::uuid,(select batch_id from student_profiles where user_id=subject));
  if not exists(select from batches where id=c and branch_id=b) then raise exception 'Invalid batch'; end if;
  if creating then
   insert into student_profiles(user_id,batch_id,grade,current_belt,join_date,last_grading_date)
    select subject,c,g.id,g.colour,coalesce((details->>'joined')::date,current_date),nullif(details->>'graded','')::date
    from grades g where g.id=coalesce((details->>'grade')::int,(select min(id) from grades where colour=details->>'belt'),1);
   if not found then raise exception 'Unknown grade';end if;
   insert into belt_history(event_id,student_id,grade,graded_on,branch_id,batch_id,actor,reason)
    select gen_random_uuid(),subject,p.grade,coalesce(p.last_grading_date,p.join_date),b,c,a.name,'Admission' from student_profiles p where p.user_id=subject;
  else
   if exists(select from student_profiles where user_id=subject and batch_id<>c) then
    perform dojo.log(actor,t.branch_id,'Transferred from batch',t.name);
    perform dojo.log(actor,b,'Transferred to batch',t.name);
   end if;
   update student_profiles set batch_id=c,join_date=case when a.role='master' then join_date else coalesce((details->>'joined')::date,join_date) end where user_id=subject;
  end if;
 end if;
 perform dojo.log(actor,b,case when creating then 'Account created' when t.login_id<>username then 'Username changed' when enabled<>t.is_active then 'Access changed' else 'Account updated' end,(select name from users where id=subject));
end $$;

create function public.log_password_reset(actor uuid,subject uuid) returns void language sql security definer set search_path=public,pg_temp as $$
 select dojo.log(actor,branch_id,'Password reset',name) from users where id=subject
$$;
revoke all on function log_password_reset from public,anon,authenticated;
grant execute on function log_password_reset to service_role;
-- Storage policies are installed only on Supabase.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('dojo-avatars','dojo-avatars',false,51200,array['image/webp']);
create function dojo.photo_access(path text,writing boolean) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from users u where path=u.id::text||'.webp' and
 (u.id=(dojo.me()).id or (dojo.me()).role='main_admin' or
 (dojo.admin(u.branch_id) and u.role in ('student','master')) or
 ((dojo.me()).role='master' and u.role='student' and dojo.assigned(auth.uid(),u.id)) or
 (not writing and (dojo.assigned(u.id,auth.uid()) or dojo.assigned(auth.uid(),u.id)))))
$$;
create policy dojo_view on storage.objects for select to authenticated using(bucket_id='dojo-avatars' and dojo.photo_access(name,false));
create policy dojo_write on storage.objects for all to authenticated using(bucket_id='dojo-avatars' and dojo.photo_access(name,true)) with check(bucket_id='dojo-avatars' and dojo.photo_access(name,true));
commit;
