-- Apply once after schedules.sql. Existing rolls become one session per batch/day.
begin;
alter table belt_history add column instructors text[];
create or replace function dojo.history_snapshot() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 select name into new.branch_name from branches where id=new.branch_id;
 select b.name,array(select u.name from unnest(array_prepend(b.master_id,b.co_masters)) with ordinality m(id,n)
 join users u on u.id=m.id order by n) into new.batch_name,new.instructors from batches b where b.id=new.batch_id;
 return new;
end $$;

create function public.personal_login(actor uuid,username text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users;
begin
 select * into a from users where id=actor and is_active and not archived for update;
 if a.id is null or (a.role<>'main_admin' and not exists(select from branches where id=a.branch_id and status='active'))
 or coalesce(username,'') !~ '^[a-z0-9][a-z0-9_.-]{1,39}$' then raise exception 'Access denied';end if;
 if a.login_id<>username then
 update users set login_id=username where id=actor;
 perform dojo.log(actor,a.branch_id,'Username changed',a.name);
 end if;
end $$;
revoke all on function personal_login from public,anon,authenticated;
grant execute on function personal_login to service_role;

revoke update on student_profiles from authenticated,anon,public;
drop trigger progress on student_profiles;
create trigger progress before update on student_profiles for each row execute function dojo.guard('current_belt','grade','last_grading_date','batch_id');
alter table student_profiles alter column batch_id drop not null;
create policy waiting on student_profiles for select to authenticated using(batch_id is null and exists
 (select from users u where u.id=user_id and dojo.admin(u.branch_id)));
create function public.available_students() returns table(id uuid,name text) language sql stable security definer set search_path=public,pg_temp as $$
 select u.id,u.name from users u join student_profiles p on p.user_id=u.id
 where (dojo.me()).role='master' and u.branch_id=(dojo.me()).branch_id and p.batch_id is null
 and u.role='student' and not u.archived order by u.name
$$;
create function public.change_roster(student uuid,source_batch uuid,destination uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); s users;
begin
 if a.role is distinct from 'master' or source_batch is not distinct from destination
 or (source_batch is not null and not dojo.teaches(source_batch))
 or (destination is not null and not dojo.teaches(destination)) then raise exception 'Access denied';end if;
 select * into s from users where id=student and role='student' and branch_id=a.branch_id and not archived for update;
 update student_profiles set batch_id=destination where user_id=s.id and batch_id is not distinct from source_batch;
 if not found then raise exception 'Assignment changed. Reload first.';end if;
 perform dojo.log(a.id,a.branch_id,coalesce('Assigned to '||(select name from batches where id=destination),'Removed from batch'),s.name);
end $$;
create function public.edit_schedule(target uuid,label text,weekdays text[],common_time time,times jsonb) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not dojo.teaches(target) or nullif(trim(label),'') is null or coalesce(cardinality(weekdays),0)=0
 or not weekdays <@ array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'] or array_position(weekdays,null) is not null
 then raise exception 'Check schedule and access'; end if;
 update batches set name=trim(label),days=weekdays,time_slot=common_time,day_times=times where id=target;
 perform dojo.log(auth.uid(),(dojo.me()).branch_id,'Schedule changed',label);
end $$;

create table public.class_sessions(
 id uuid primary key default gen_random_uuid(), batch_id uuid not null references batches,
 origin date, day date not null, starts time not null, optional boolean not null default false,
 cancelled boolean not null default false, conductor uuid references users, completed boolean not null default false,
 version int not null default 1,unique(batch_id,origin));
create unique index class_slot on class_sessions(batch_id,day,starts) where not cancelled;
create index class_day on class_sessions(day);
insert into class_sessions(batch_id,origin,day,starts,completed)
 select distinct a.batch_id,a.date,a.date,coalesce((b.day_times->>(array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[extract(dow from a.date)::int+1])::time,b.time_slot),true
 from attendance a join batches b on b.id=a.batch_id;
alter table attendance add column session_id uuid references class_sessions;
update attendance a set session_id=c.id from class_sessions c where c.batch_id=a.batch_id and c.day=a.date;
alter table attendance alter column session_id set not null,drop constraint attendance_student_id_batch_id_date_key,add unique(session_id,student_id);
revoke insert,update,delete on attendance from public,authenticated,anon;
create table public.roll_changes(id uuid primary key default gen_random_uuid(),session_id uuid references class_sessions,
 student_name text,previous text,status text,actor text,changed_at timestamptz default now());
alter table class_sessions enable row level security;
alter table roll_changes enable row level security;
revoke all on class_sessions,roll_changes from public,anon,authenticated;
grant select on class_sessions,roll_changes to authenticated;
create policy lessons on class_sessions for select to authenticated using((dojo.me()).role='main_admin' or dojo.batch(batch_id)
 or exists(select from attendance a where a.session_id=class_sessions.id and a.student_id=(dojo.me()).id));
create policy revisions on roll_changes for select to authenticated using(exists(select from class_sessions c where c.id=session_id and
 ((dojo.me()).role in ('branch_admin','main_admin') or dojo.teaches(c.batch_id))));

create function public.edit_class(target uuid,session_key uuid,original date,lesson date,at_time time,
 elective boolean,cancel boolean,revision int) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c class_sessions; a users:=dojo.me();
begin
 if dojo.teaches(target) is not true then raise exception 'Access denied';end if;
 if session_key is null then
 insert into class_sessions(batch_id,origin,day,starts,optional,cancelled)
 values(target,original,lesson,at_time,elective,cancel) returning * into c;
 else
 update class_sessions set day=lesson,starts=at_time,optional=elective,cancelled=cancel,version=version+1
 where id=session_key and batch_id=target and version=revision and (not completed or lesson<=current_date+1) returning * into c;
 if not found then raise exception 'Class changed. Reload first.';end if;
 update attendance set date=lesson where session_id=c.id and date<>lesson;
 end if;
 perform dojo.log(a.id,a.branch_id,case when cancel then 'Class cancelled' else 'Class saved' end,(select name from batches where id=target)||' · '||lesson);
 return c.id;
end $$;

create function public.mark_class(class_id uuid,lesson date,session_key uuid,revision int,marks jsonb)
 returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare m record; c class_sessions; b batches; a users:=dojo.me(); student_label text;
begin
 select * into b from batches where id=class_id and dojo.teaches(id) for share;
 if b.id is null or lesson is null or lesson>current_date+1 or jsonb_typeof(marks) is distinct from 'array' or marks='[]'::jsonb then raise exception 'Invalid class';end if;
 if session_key is null then
 insert into class_sessions(batch_id,origin,day,starts) values(class_id,lesson,lesson,
 coalesce((b.day_times->>(array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[extract(dow from lesson)::int+1])::time,b.time_slot))
 on conflict(batch_id,origin) do nothing;
 end if;
 select * into c from class_sessions where batch_id=class_id and day=lesson and not cancelled
 and (case when session_key is null then origin=lesson and version=1 else id=session_key and version=revision end) for update;
 if c.id is null then raise exception 'Class changed' using errcode='PT409'; end if;
 for m in select * from jsonb_to_recordset(marks) as x(student_id uuid,status text,prior text) order by student_id loop
 select u.name into student_label from student_profiles p join users u on u.id=p.user_id
 where p.batch_id=b.id and u.id=m.student_id and u.branch_id=b.branch_id and not u.archived for share of p,u;
 if not found then raise exception 'Invalid student';end if;
 if m.prior is null then
 insert into attendance(session_id,branch_id,batch_id,date,student_id,status,marked_by)
 values(c.id,b.branch_id,b.id,lesson,m.student_id,m.status,a.id) on conflict(session_id,student_id) do nothing;
 else
 update attendance set status=m.status,marked_by=a.id where session_id=c.id and student_id=m.student_id and status=m.prior;
 end if;
 if not found then raise exception 'Attendance changed' using errcode='PT409';end if;
 if m.prior is not null and m.prior<>m.status then
 insert into roll_changes(session_id,student_name,previous,status,actor) values(c.id,student_label,m.prior,m.status,a.name);
 end if;
 end loop;
 update class_sessions set completed=true,conductor=case when not completed then a.id else conductor end,version=version+1 where id=c.id;
end $$;
create or replace function public.save_roll(class_id uuid,lesson date,marks jsonb) returns void language sql security invoker set search_path=public,pg_temp as $$
 select public.mark_class(class_id,lesson,c.id,c.version,marks) from (values (1)) seed(n) left join class_sessions c on c.batch_id=class_id and c.origin=lesson
$$;
create or replace function public.promote_batch(class_id uuid,grading_date date,selection jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); c batches; p student_profiles; s users; item record; event uuid:=gen_random_uuid(); n int;
begin
 select * into c from batches where id=class_id for share;
 if c.id is null or (a.role='main_admin' or dojo.admin(c.branch_id) or dojo.teaches(c.id)) is not true then raise exception 'Access denied'; end if;
 if grading_date is null or grading_date>current_date or jsonb_typeof(selection) is distinct from 'object' or selection='{}'::jsonb then raise exception 'Select students and a valid grading date'; end if;
 for item in select * from jsonb_each_text(selection) order by key loop
  select * into s from users where id=item.key::uuid and branch_id=c.branch_id and not archived for update;
  select * into p from student_profiles where user_id=s.id and batch_id=c.id for update;
  if p.user_id is null or s.id=a.id or p.grade is null or p.grade>=19 or p.grade is distinct from item.value::int or grading_date<coalesce(p.join_date,grading_date) or grading_date<=p.last_grading_date then raise exception 'Roster, grade or date changed. Refresh and review the selection.'; end if;
  select count(*) into n from attendance where exists(select from class_sessions cs where cs.id=session_id and not cs.cancelled) and student_id=s.id and status='present' and date<=grading_date and date>coalesce(p.last_grading_date,p.join_date-1,'-infinity'::date);
  insert into belt_history(event_id,student_id,previous,grade,prior_date,graded_on,branch_id,batch_id,actor,attended,reason)
  values(event,s.id,p.grade,p.grade+1,p.last_grading_date,grading_date,c.branch_id,c.id,a.name,n,'Promotion');
  update student_profiles set grade=p.grade+1,current_belt=(select colour from grades where id=p.grade+1),last_grading_date=grading_date where user_id=s.id;
  perform dojo.log(a.id,c.branch_id,'Promoted to '||(select label from grades where id=p.grade+1),s.name);
 end loop;
 return event;
end $$;
-- Invoker privileges preserve all branch policies. Return grouped counts only.
create function public.class_summary(first_day date,last_day date,campus uuid,team uuid,teacher uuid,period text)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 with lessons as (
 select c.*,b.branch_id from class_sessions c join batches b on b.id=c.batch_id
 where (dojo.me()).role in ('main_admin','branch_admin') and c.completed and not c.cancelled
 and day between first_day and last_day and (campus is null or b.branch_id=campus)
 and (team is null or b.id=team) and (teacher is null or c.conductor=teacher)
 ), marks as (
 select l.branch_id,l.day,l.starts,a.student_id,a.status from lessons l join attendance a on a.session_id=l.id
 where not l.optional or a.status='present'
 ), points as (
 select date_trunc(period,day::timestamp)::date as label,count(*) as total,count(*) filter(where status='present') as attended
 from marks group by 1 order by 1
 ), dojos as (
 select branch_id as id,count(*) as total,count(*) filter(where status='present') as attended from marks group by 1
 ), instructors as (
 select conductor as id,count(*) as total from lessons group by 1 order by 2 desc
 ), risk as (
 select student_id from (select *,row_number() over(partition by student_id order by day desc,starts desc) n from marks) t
 where n<=3 group by 1 having count(*) filter(where status='absent')=3
 )
 select jsonb_build_object('points',(select jsonb_agg(points) from points),'dojos',(select jsonb_agg(dojos) from dojos),
 'masters',(select jsonb_agg(instructors) from instructors),'risk',(select jsonb_agg(student_id) from risk))
$$;
revoke all on function available_students,change_roster,edit_schedule,edit_class,mark_class,class_summary from public,anon;
grant execute on function available_students,change_roster,edit_schedule,edit_class,mark_class,class_summary to authenticated;
-- Preserve admin access to unassigned students and atomic batch moves.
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
    (a.role='master' and t.role='student' and t.branch_id=a.branch_id and exists(select from student_profiles p join batches d on d.id=p.batch_id where p.user_id=subject and (d.master_id=actor or actor=any(d.co_masters)) and d.branch_id=a.branch_id)))
   is not true then raise exception 'Access denied'; end if;
  if (kind='Credential' or (kind='Master' and t.role='master') or (kind='Student' and t.role='student')) is not true then raise exception 'Access denied'; end if;
  if a.role<>'main_admin' and details ? 'branch' and (details->>'branch')::uuid is distinct from a.branch_id then raise exception 'Access denied'; end if;
  if t.archived then raise exception 'Restore the student first'; end if;
  if not (details ? 'active') then enabled:=t.is_active; end if;
  role_name:=t.role;
  b:=t.branch_id;
  if a.role='main_admin' and role_name in ('student','master') then b:=coalesce((details->>'branch')::uuid,b); end if;
  if role_name='master' and b<>t.branch_id and (exists(select from batches where master_id=subject or subject=any(co_masters)) or exists(select from student_profiles where user_id=subject)) then raise exception 'Reassign batches first'; end if;
  if subject=actor and not enabled then raise exception 'Cannot deactivate yourself'; end if;
  update users set login_id=username,is_active=enabled,branch_id=b,
    name=case when a.role='master' then t.name else coalesce(details->>'name',t.name) end,
    phone=case when a.role='master' then t.phone else coalesce(details->>'phone',t.phone) end where id=subject;
 end if;
 if role_name='student' then
  if a.role='master' and details ? 'batch' then raise exception 'Access denied'; end if;
  c:=coalesce((details->>'batch')::uuid,(select batch_id from student_profiles where user_id=subject));
  if (creating or c is not null or kind<>'Credential') and not exists(select from batches where id=c and branch_id=b) then raise exception 'Invalid batch'; end if;
  if creating then
   insert into student_profiles(user_id,batch_id,grade,current_belt,join_date,last_grading_date)
    select subject,c,g.id,g.colour,coalesce((details->>'joined')::date,current_date),nullif(details->>'graded','')::date
    from grades g where g.id=coalesce((details->>'grade')::int,(select min(id) from grades where colour=details->>'belt'),1);
   if not found then raise exception 'Unknown grade';end if;
   insert into belt_history(event_id,student_id,grade,graded_on,branch_id,batch_id,actor,reason)
    select gen_random_uuid(),subject,p.grade,coalesce(p.last_grading_date,p.join_date),b,c,a.name,'Admission' from student_profiles p where p.user_id=subject;
  else
   if exists(select from student_profiles where user_id=subject and batch_id is distinct from c) then
    perform dojo.log(actor,t.branch_id,'Transferred from batch',t.name);
    perform dojo.log(actor,b,'Transferred to batch',t.name);
   end if;
   update student_profiles set batch_id=c,join_date=case when a.role='master' then join_date else coalesce((details->>'joined')::date,join_date) end where user_id=subject;
  end if;
 end if;
 perform dojo.log(actor,b,case when creating then 'Account created' when t.login_id<>username then 'Username changed' when enabled<>t.is_active then 'Access changed' else 'Account updated' end,(select name from users where id=subject));
end $$;
create or replace function public.save_batch_with_students(
  target uuid, campus uuid, class_name text, instructors uuid[], weekdays text[],
  common_time time, times jsonb, moves jsonb
) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.users := dojo.me(); result uuid; item record; student_name text;
begin
  if (a.role='main_admin' or dojo.admin(campus)) is not true
    or jsonb_typeof(moves) is distinct from 'object' or moves='{}'::jsonb
    or nullif(trim(class_name),'') is null or coalesce(cardinality(weekdays),0)=0
    or not (weekdays <@ array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])
    or array_position(weekdays,null) is not null
    or instructors[1] is null then raise exception 'Access denied or invalid batch'; end if;
  if target is null then
    insert into batches(branch_id,name,master_id,co_masters,days,time_slot,day_times)
    values(campus,class_name,instructors[1],instructors[2:],weekdays,common_time,times)
    returning id into result;
  else
    update batches set name=class_name,master_id=instructors[1],co_masters=instructors[2:],
      days=weekdays,time_slot=common_time,day_times=times
    where id=target and branch_id=campus returning id into result;
    if result is null then raise exception 'Batch unavailable'; end if;
  end if;
  for item in select * from jsonb_each_text(moves) order by key loop
    select u.name into student_name from users u
      join student_profiles p on p.user_id=u.id
      left join batches b on b.id=p.batch_id
      where u.id=item.key::uuid and u.role='student' and not u.archived
        and u.branch_id=campus and (p.batch_id is null or b.branch_id=campus)
        and p.batch_id is not distinct from item.value::uuid and p.batch_id is distinct from result
      for update of u,p;
    if not found then raise exception 'Roster changed or invalid transfer'; end if;
    update student_profiles set batch_id=result where user_id=item.key::uuid;
    perform dojo.log(a.id,campus,'Moved to '||class_name,student_name);
  end loop;
  return result;
end $$;
commit;
