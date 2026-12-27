-- Apply after master-rank.sql. Keep promoted students and assigned ranks intact.
begin;
with missing as (
 insert into student_profiles(user_id,current_belt,grade,join_date)
 select id,'Black',10,created_at::date from users where role='master'
 on conflict(user_id) do update set grade=10,current_belt='Black' where student_profiles.grade is null
 returning user_id
)
insert into belt_history(event_id,student_id,grade,graded_on,branch_id,reason)
 select gen_random_uuid(),u.id,10,current_date,u.branch_id,'Default rank' from missing join users u on u.id=missing.user_id;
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
  if role_name='master' and b<>t.branch_id and (exists(select from batches where master_id=subject or subject=any(co_masters)) or exists(select from student_profiles where user_id=subject and batch_id is not null) or exists(select from master_enrollments where user_id=subject and ended is null)) then raise exception 'Reassign batches first'; end if;
  if subject=actor and not enabled then raise exception 'Cannot deactivate yourself'; end if;
  update users set login_id=username,is_active=enabled,branch_id=b,
    name=case when a.role='master' then t.name else coalesce(details->>'name',t.name) end,
    phone=case when a.role='master' then t.phone else coalesce(details->>'phone',t.phone) end where id=subject;
 end if;
 if creating and role_name='master' then
   insert into student_profiles(user_id,grade,current_belt,join_date)
     select subject,id,colour,current_date from grades where id=(details->>'grade')::int and id between 10 and 19;
   if not found then raise exception 'Choose a Dan rank for this Master'; end if;
   insert into belt_history(event_id,student_id,grade,graded_on,branch_id,actor,reason)
     values(gen_random_uuid(),subject,(details->>'grade')::int,current_date,b,a.name,'Rank recorded');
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

revoke all on function public.manage_account(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.manage_account(uuid,uuid,text,jsonb,boolean) to service_role;
commit;
