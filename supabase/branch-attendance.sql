-- Apply after required-dan.sql. Preserve the separate instructor and roster permissions.
begin;
create or replace function dojo.can_run_class(target uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select dojo.teaches(target) or exists(select from batches b where b.id=target and dojo.admin(b.branch_id))
$$;
revoke all on function dojo.can_run_class(uuid) from public,anon,authenticated;
drop policy if exists private_corrections on public.belt_history;
create policy private_corrections on public.belt_history as restrictive for select to authenticated using (
 (not reversed and reason<>'Correction') or (dojo.me()).role='main_admin' or dojo.admin(branch_id)
);
create or replace function public.edit_class(target uuid,session_key uuid,original date,lesson date,at_time time,
 elective boolean,cancel boolean,revision int) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c class_sessions; a users:=dojo.me();
begin
 if dojo.can_run_class(target) is not true then raise exception 'Access denied';end if;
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
create or replace function public.mark_class(class_id uuid,lesson date,session_key uuid,revision int,marks jsonb)
 returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare m record; c class_sessions; b batches; a users:=dojo.me(); student_label text;
begin
 select * into b from batches where id=class_id and dojo.can_run_class(id) for share;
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
 where u.id<>a.id and (p.batch_id=b.id or exists(select from master_enrollments e where e.user_id=p.user_id and e.batch_id=b.id and e.ended is null and e.started<=lesson)) and u.id=m.student_id and u.branch_id=b.branch_id and not u.archived for share of p,u;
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
create or replace function public.schedule_extra(target uuid,lesson date,at_time time,elective boolean,notify_batch boolean)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare k uuid; n uuid;
begin
 if dojo.can_run_class(target) is not true then raise exception 'Access denied';end if;
 k:=public.edit_class(target,null,null,lesson,at_time,elective,false,null);
 if notify_batch then
   insert into announcements(created_by,title,body,scope,target_id,audience)
   select auth.uid(),'Extra class · '||b.name,lesson||' · '||to_char(at_time,'HH24:MI')||
    case when elective then ' · Optional attendance' else ' · Compulsory attendance' end,
    'batch',target,'students' from batches b where b.id=target returning id into n;
   update class_sessions set notice_id=n where id=k;
 end if;
 return k;
end $$;
create or replace function public.delete_class(session_key uuid,revision int,confirmation text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c class_sessions; b batches;
begin
 select * into c from class_sessions where id=session_key and version=revision for update;
 select * into b from batches where id=c.batch_id and dojo.can_run_class(id) for share;
 if b.id is null or confirmation is distinct from 'DELETE' then raise exception 'Access denied or class changed';end if;
 delete from roll_changes where session_id=c.id;
 delete from attendance where session_id=c.id;
 delete from class_sessions where id=c.id;
 perform dojo.log(auth.uid(),b.branch_id,'Class deleted',b.name||' · '||c.day||' · '||c.starts);
end $$;
commit;
