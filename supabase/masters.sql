-- Apply once after promotion.sql and activity.sql.
begin;
alter table batches add column masters_class boolean not null default false;
create table public.master_enrollments(
 id uuid primary key default gen_random_uuid(), batch_id uuid not null references batches,
 user_id uuid not null references users, started date not null default current_date, ended timestamptz
);
create unique index active_training on master_enrollments(batch_id,user_id) where ended is null;
create index training_member on master_enrollments(user_id,batch_id);
alter table master_enrollments enable row level security;
revoke all on master_enrollments from public,authenticated,anon;
grant select on master_enrollments to authenticated;
create function dojo.trains(b uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from master_enrollments where batch_id=b and user_id=(dojo.me()).id and ended is null)
$$;
create function dojo.instructs_member(person uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from master_enrollments where user_id=person and ended is null and dojo.teaches(batch_id))
$$;
create policy memberships on master_enrollments for select using(
 user_id=(dojo.me()).id or (dojo.me()).role='main_admin' or dojo.teaches(batch_id)
 or exists(select from batches b where b.id=batch_id and dojo.admin(b.branch_id)));
create policy training_batch on batches for select using(dojo.trains(id));
create policy training_lessons on class_sessions for select using(dojo.trains(batch_id));
create policy training_members on users for select using(dojo.instructs_member(id) or exists(
 select from batches b where dojo.trains(b.id) and (b.master_id=users.id or users.id=any(b.co_masters))));
create policy training_profiles on student_profiles for select using(dojo.instructs_member(user_id));

create policy training_belts on belt_history for select using(dojo.instructs_member(student_id) and branch_id=(dojo.me()).branch_id);
create policy training_roll on attendance for select using(dojo.teaches(batch_id));
create policy training_feed on announcements for select using(
 (scope='batch' and (dojo.trains(target_id) or exists(select from batches b where b.id=target_id and dojo.admin(b.branch_id))))
 or (scope='branch' and dojo.admin(target_id)) or created_by=(dojo.me()).id);

create function dojo.protect_training() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='student_profiles' then
  if exists(select from batches where id=new.batch_id and masters_class) then raise exception 'Select a regular student batch'; end if;
 else
  if tg_op='UPDATE' and old.masters_class<>new.masters_class then raise exception 'Class type is permanent';end if;
  if exists(select from master_enrollments where batch_id=new.id and ended is null and user_id=any(array_prepend(new.master_id,new.co_masters))) then raise exception 'An instructor cannot train in this class';end if;
 end if;
 return new;
end $$;
create trigger protect_roster before insert or update of batch_id on student_profiles for each row execute function dojo.protect_training();
create trigger protect_type before update on batches for each row execute function dojo.protect_training();

create function public.save_masters_class(target uuid,campus uuid,class_name text,instructors uuid[],weekdays text[],common_time time,times jsonb,members jsonb,prior uuid[]) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); b uuid; m record; person users; g grades;
begin
 if (a.role='main_admin' or dojo.admin(campus)) is not true or jsonb_typeof(members) is distinct from 'object' or nullif(trim(class_name),'') is null or cardinality(weekdays)=0 then raise exception 'Invalid class or access denied'; end if;
 if target is null then
  insert into batches(branch_id,name,master_id,co_masters,days,time_slot,day_times,masters_class)
  values(campus,class_name,instructors[1],instructors[2:],weekdays,common_time,times,true) returning id into b;
 else
  select id into b from batches where id=target and branch_id=campus and masters_class for update;
  if b is null or array(select user_id from master_enrollments where batch_id=b and ended is null order by user_id) is distinct from array(select unnest(prior) order by 1) then raise exception 'Roster changed. Refresh and retry.';end if;
  update master_enrollments set ended=now() where batch_id=b and ended is null and not (members ? user_id::text);
  update batches set name=class_name,master_id=instructors[1],co_masters=instructors[2:],days=weekdays,time_slot=common_time,day_times=times where id=b;
 end if;
 for m in select * from jsonb_each_text(members) order by key loop
  select * into person from users where id=m.key::uuid and role='master' and branch_id=campus and not archived for update;
  if person.id is null or person.id=any(instructors) then raise exception 'Choose Masters from this dojo who are not teaching this class'; end if;
  if exists(select from master_enrollments where batch_id=b and user_id=person.id and ended is null) then continue;end if;
  if not person.is_active then raise exception 'Inactive Master'; end if;
  if not exists(select from student_profiles where user_id=person.id) then
   select * into g from grades where id=m.value::int and id>=10;
   if g.id is null then raise exception 'Select the starting Dan rank'; end if;
   insert into student_profiles(user_id,current_belt,grade) values(person.id,g.colour,g.id);
   insert into belt_history(event_id,student_id,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),person.id,g.id,current_date,campus,b,a.name,'Admission');
  end if;
  insert into master_enrollments(batch_id,user_id) values(b,person.id);
 end loop;
 perform dojo.log(a.id,campus,'Masters class saved',class_name);
end $$;
create function public.delete_notice(notice uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); n announcements; campus uuid;
begin
 select * into n from announcements where id=notice;
 if n.scope='branch' then campus:=n.target_id;
 elsif n.scope='batch' then select branch_id into campus from batches where id=n.target_id;end if;
 if n.id is null or (a.role='main_admin' or (a.role in ('master','branch_admin') and n.created_by=a.id) or (campus is not null and dojo.admin(campus))) is not true then raise exception 'Notice unavailable';end if;
 delete from announcements where id=n.id or (n.audience='person' and audience='person' and created_at=n.created_at and created_by=n.created_by and scope=n.scope and target_id is not distinct from n.target_id and title=n.title and body=n.body);
 if not found then raise exception 'Notice already removed'; end if;
 perform dojo.log(a.id,campus,'Notice deleted',n.title);
end $$;
revoke all on function public.save_masters_class,public.delete_notice from public,anon;
grant execute on function public.save_masters_class,public.delete_notice to authenticated;
create or replace function public.mark_class(class_id uuid,lesson date,session_key uuid,revision int,marks jsonb)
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

create or replace function public.undo_grading(event uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare h belt_history; s users; a users:=dojo.me(); p student_profiles;
begin
 if a.role is null or a.role not in ('main_admin','branch_admin','master') then raise exception 'Access denied'; end if;
 for h in select * from belt_history where event_id=event and reason='Promotion' and not reversed order by student_id for update loop
  select * into s from users where id=h.student_id for update;
  select * into p from student_profiles where user_id=s.id for update;
  -- Check every affected student before committing any part of the event.
  if a.role <> 'main_admin' and (
    a.branch_id is distinct from h.branch_id or a.branch_id is distinct from s.branch_id
    or (dojo.student(s.id) is not true and not exists(select from master_enrollments e where e.batch_id=h.batch_id and e.user_id=s.id and ended is null))
    or (a.role='master' and (s.id=a.id or (p.batch_id is distinct from h.batch_id and not exists(select from master_enrollments e where e.batch_id=h.batch_id and e.user_id=s.id and ended is null)) or dojo.teaches(h.batch_id) is not true))
  ) then raise exception 'This grading includes students outside your scope. Contact the Main Admin.'; end if;
  if p.grade is distinct from h.grade or p.last_grading_date is distinct from h.graded_on or (h.previous<10 and s.role='master') then raise exception 'Reverse later promotions first. Approved Masters cannot be demoted below Black Belt.'; end if;
  update student_profiles set grade=h.previous,current_belt=(select colour from grades where id=h.previous),last_grading_date=h.prior_date where user_id=s.id;
  update belt_history set reversed=true where id=h.id;
  insert into belt_history(event_id,student_id,previous,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),s.id,h.grade,h.previous,current_date,s.branch_id,h.batch_id,a.name,'Correction');
  perform dojo.log(a.id,s.branch_id,'Promotion reversed',s.name);
 end loop;
 if not found then raise exception 'No reversible promotion';end if;
end $$;
revoke all on function public.undo_grading(uuid) from public,anon;
grant execute on function public.undo_grading(uuid) to authenticated;
create or replace function public.promote_batch(class_id uuid,grading_date date,selection jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); c batches; p student_profiles; s users; item record; event uuid:=gen_random_uuid(); n int; expected int; destination int;
begin
 select * into c from batches where id=class_id for share;
 if c.id is null or (a.role='main_admin' or dojo.admin(c.branch_id) or dojo.teaches(c.id)) is not true then raise exception 'Access denied'; end if;
 if grading_date is null or grading_date>current_date or jsonb_typeof(selection) is distinct from 'object' or selection='{}'::jsonb then raise exception 'Select students and a valid grading date'; end if;
 for item in select * from jsonb_each(selection) order by key loop
  -- Legacy numeric selections still advance exactly one grade.
  if jsonb_typeof(item.value)='number' then
    expected:=item.value::int;
    destination:=expected+1;
  else
    expected:=(item.value->>'from')::int;
    destination:=(item.value->>'to')::int;
  end if;
  if destination is null or destination<=expected or destination>19 then raise exception 'Choose a higher grade'; end if;
  select * into s from users where id=item.key::uuid and branch_id=c.branch_id and not archived for update;
  select * into p from student_profiles where user_id=s.id and (batch_id=c.id or exists(select from master_enrollments e where e.batch_id=c.id and e.user_id=s.id and ended is null and started<=grading_date)) for update;
  if p.user_id is null or s.id=a.id or p.grade is null or p.grade>=19 or p.grade is distinct from expected or grading_date<coalesce(p.join_date,grading_date) or grading_date<p.last_grading_date then raise exception 'Roster, grade or date changed. Refresh and review the selection.'; end if;
  select count(*) into n from attendance where exists(select from class_sessions cs where cs.id=session_id and not cs.cancelled) and student_id=s.id and status='present' and date<=grading_date and date>coalesce(p.last_grading_date,p.join_date-1,'-infinity'::date);
  insert into belt_history(event_id,student_id,previous,grade,prior_date,graded_on,branch_id,batch_id,actor,attended,reason)
  values(event,s.id,p.grade,destination,p.last_grading_date,grading_date,c.branch_id,c.id,a.name,n,'Promotion');
  update student_profiles set grade=destination,current_belt=(select colour from grades where id=destination),last_grading_date=grading_date where user_id=s.id;
  perform dojo.log(a.id,c.branch_id,'Promoted to '||(select label from grades where id=destination),s.name);
 end loop;
 return event;
end $$;
create function public.training_by_type(advanced boolean,first_day date,last_day date,campus uuid,team uuid,teacher uuid)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 with lessons as (
 select c.*,b.branch_id from class_sessions c join batches b on b.id=c.batch_id
 where b.masters_class=advanced and ((dojo.me()).role in ('main_admin','branch_admin') or dojo.teaches(b.id))
 and c.day between first_day and last_day and (campus is null or b.branch_id=campus)
 and (team is null or c.batch_id=team) and (teacher is null or c.conductor=teacher)
 ), marks as (
 select l.id,l.day,l.starts,a.student_id,a.status from lessons l join attendance a on a.session_id=l.id
 where l.completed and not l.cancelled and (not l.optional or a.status='present')
 ), totals as (
 select id,count(*) filter(where status='present') as present,count(*) filter(where status='absent') as absent,
 count(*) filter(where status='excused') as excused from marks group by id
 ), entries as (
 select l.id,l.day,l.starts,l.batch_id,l.branch_id,l.conductor,l.origin,l.cancelled,l.completed,l.optional,l.version,
 coalesce(t.present,0) as present,coalesce(t.absent,0) as absent,coalesce(t.excused,0) as excused
 from lessons l left join totals t using(id)
 ), ranked as (
 select student_id,day,status,row_number() over(partition by student_id order by day desc,starts desc,id) as n from marks
 ), risk as (
 select student_id,count(*) filter(where n<first_break) as missed,max(day) filter(where status='present') as last_seen
 from (select *,coalesce(min(n) filter(where status<>'absent') over(partition by student_id),2147483647) first_break from ranked) r
 group by student_id having count(*) filter(where n<first_break)>=3
 )
 select jsonb_build_object('sessions',coalesce((select jsonb_agg(entries order by day,starts) from entries),'[]'),
 'risk',coalesce((select jsonb_agg(risk) from risk),'[]'))
$$;
revoke all on function public.training_by_type from public,anon;
grant execute on function public.training_by_type to authenticated;
commit;
