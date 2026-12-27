begin;
-- Profile-level rank changes do not belong to any one class.
alter table public.belt_history alter column batch_id drop not null;
create or replace function public.save_masters_class(target uuid,campus uuid,class_name text,instructors uuid[],weekdays text[],common_time time,times jsonb,members jsonb,prior uuid[]) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); b uuid; m record; person users;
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
  -- Enrollment never assigns or changes a Dan.
  insert into student_profiles(user_id,current_belt,grade)
    values(person.id,'Dan not set',null) on conflict(user_id) do nothing;
  insert into master_enrollments(batch_id,user_id) values(b,person.id);
 end loop;
 perform dojo.log(a.id,campus,'Masters class saved',class_name);
end $$;

create or replace function public.set_master_rank(person uuid,expected int,destination int)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); m users; p student_profiles; g grades; attended_count int;
begin
 select * into m from users where id=person and role='master' and not archived for update;
 if m.id is null or (a.role='main_admin' or dojo.admin(m.branch_id)) is not true then
  raise exception 'Only an administrator for this dojo may update this rank';
 end if;
 select * into g from grades where id=destination and id between 10 and 19;
 select * into p from student_profiles where user_id=person for update;
 if g.id is null or p.grade is distinct from expected or destination<=p.grade or p.last_grading_date>current_date then
  raise exception 'Choose a higher Dan or refresh the current rank';
 end if;
 if p.user_id is null then
  insert into student_profiles(user_id,current_belt,grade) values(person,g.colour,g.id);
 else
  update student_profiles set grade=g.id,current_belt=g.colour,
   last_grading_date=case when p.grade is null then p.last_grading_date else current_date end
   where user_id=person;
 end if;
 select count(*) into attended_count from attendance t join class_sessions c on c.id=t.session_id
  where t.student_id=person and not c.cancelled and t.status='present' and t.date<=current_date
  and t.date>coalesce(p.last_grading_date,p.join_date-1,current_date);
 insert into belt_history(event_id,student_id,previous,grade,prior_date,graded_on,branch_id,actor,attended,reason)
 values(gen_random_uuid(),person,p.grade,g.id,p.last_grading_date,current_date,m.branch_id,a.name,attended_count,
 case when p.grade is null then 'Rank recorded' else 'Promotion' end);
 perform dojo.log(a.id,m.branch_id,'Master rank updated to '||g.label,m.name);
end $$;
revoke all on function public.set_master_rank from public,anon;
grant execute on function public.set_master_rank to authenticated;
commit;
