-- Apply once after training.sql. Original assignments remain the first Master.
begin;
alter table public.batches add column co_masters uuid[] not null default '{}';
grant select(co_masters) on batches to service_role;
create function dojo.check_team() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare members uuid[]:=array_prepend(new.master_id,new.co_masters); n int;
begin
 if tg_op='UPDATE' and new.branch_id<>old.branch_id then raise exception 'Batch transfers are not supported'; end if;
 perform 1 from users where id=any(members) and branch_id=new.branch_id and role='master' order by id for update;
 get diagnostics n=row_count;
 if n<>cardinality(members) or exists(select from student_profiles where batch_id=new.id and user_id=any(members))
 then raise exception 'Select distinct Masters from this branch who do not train in this batch';end if;
 return new;
end $$;
create trigger validate_team before insert or update of branch_id,master_id,co_masters on batches for each row execute function dojo.check_team();

create or replace function dojo.teaches(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from batches where id=b and (master_id=(dojo.me()).id or (dojo.me()).id=any(co_masters)) and branch_id=(dojo.me()).branch_id and (dojo.me()).role='master')
$$;
create or replace function dojo.batch(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from batches c where c.id=b and c.branch_id=(dojo.me()).branch_id and
 (dojo.admin(c.branch_id) or dojo.teaches(b) or exists(select from student_profiles s where s.user_id=(dojo.me()).id and s.batch_id=b)))
$$;
create or replace function dojo.student(s uuid,b uuid default null) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from student_profiles p join users u on u.id=p.user_id join batches c on c.id=p.batch_id
 where u.id=s and u.branch_id=c.branch_id and (b is null or p.batch_id=b) and c.branch_id=(dojo.me()).branch_id
 and (dojo.admin(c.branch_id) or dojo.teaches(c.id) or s=(dojo.me()).id))
$$;
create or replace function dojo.assigned(m uuid,s uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from student_profiles p join batches c on p.batch_id=c.id where (c.master_id=m or m=any(c.co_masters)) and p.user_id=s and dojo.student(s,c.id))
$$;
-- Co-teachers can see each other's names. Message threads stay private.
create function dojo.colleague(m uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from batches b where dojo.teaches(b.id) and (m=b.master_id or m=any(b.co_masters)))
$$;
create policy colleague on users for select to authenticated using(role='master' and dojo.colleague(id));
-- Keep students' private messages restricted to the selected instructor.
drop policy inbox on messages;
drop policy reply on messages;
create policy inbox on messages for select to authenticated using(student_id=(dojo.me()).id or (master_id=(dojo.me()).id and dojo.assigned(master_id,student_id)));
create policy reply on messages for update to authenticated using(master_id=(dojo.me()).id and dojo.assigned(master_id,student_id)) with check(master_id=(dojo.me()).id and status in ('replied','resolved'));

-- Resolve private Auth information only inside the trusted Edge Function.
create function public.account_identity(username text) returns table(uid uuid,mail text)
language sql stable security definer set search_path=public,pg_temp as $$
 select u.id,a.email::text from public.users u join auth.users a on a.id=u.id left join public.branches b on b.id=u.branch_id
 where lower(u.login_id)=lower(username) and u.is_active and (u.role='main_admin' or b.status='active')
$$;
revoke all on function account_identity from public,anon,authenticated;
grant execute on function account_identity to service_role;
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


-- Only the trusted handler can remove unused records. Existing FK constraints
-- also guard against unrelated history and concurrent attendance writes.
revoke delete on public.batches, public.users, public.student_profiles, public.attendance, public.announcements from authenticated,anon,public;
create function public.remove_unused(actor uuid,kind text,target uuid,confirmation text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare a users; b uuid; label text;
begin
 select * into a from users where id=actor and is_active and role in ('main_admin','branch_admin') for update;
 if a.id is null then raise exception 'Denied'; end if;
 if kind='Student' then
  select name,branch_id into label,b from users where id=target and role='student' for update;
 elsif kind='Batch' then
  select name,branch_id into label,b from batches where id=target for update;
 end if;
 if b is null or confirmation is distinct from label or
 (a.role='branch_admin' and (b is distinct from a.branch_id or not exists(select from branches where id=b and status='active')))
 then raise exception 'Denied'; end if;
 if kind='Student' then
  delete from belt_history where student_id=target and (reason='Admission' or reason like 'Existing record · %');
  delete from student_profiles where user_id=target;
  delete from users where id=target;
 else
  if exists(select from announcements where scope='batch' and target_id=target)
   or exists(select from belt_history where batch_id=target and reason not like 'Existing record · %' and reason<>'Admission')
  then raise foreign_key_violation; end if;
  delete from batches where id=target;
 end if;
 perform dojo.log(actor,b,kind||' deleted',label);
 return case when kind='Student' then target end;
end $$;
revoke all on function public.remove_unused from public,anon,authenticated;
grant execute on function public.remove_unused to service_role;

-- Compare against what the instructor saw. Roll back the entire submission
-- if another instructor changed a selected mark before this save.
create function public.save_roll(class_id uuid,lesson date,marks jsonb) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare m record; campus uuid;
begin
 select branch_id into campus from batches where id=class_id and dojo.teaches(id);
 if campus is null or lesson is null or lesson>current_date+1 or jsonb_typeof(marks) is distinct from 'array' then raise exception 'Invalid class'; end if;
 for m in select * from jsonb_to_recordset(marks) as x(student_id uuid,status text,prior text) order by student_id loop
  if m.prior is null then
   insert into attendance(branch_id,batch_id,date,student_id,status,marked_by)
    values(campus,class_id,lesson,m.student_id,m.status,auth.uid())
    on conflict(student_id,batch_id,date) do nothing;
  else
   update attendance set status=m.status,marked_by=auth.uid()
    where batch_id=class_id and date=lesson and student_id=m.student_id and status=m.prior;
  end if;
  if not found then raise exception 'Attendance changed' using errcode='PT409'; end if;
 end loop;
end $$;
revoke all on function public.save_roll from public,anon;
grant execute on function public.save_roll to authenticated;
commit;
