begin;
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
    or dojo.student(s.id) is not true
    or (a.role='master' and (s.id=a.id or p.batch_id is distinct from h.batch_id or dojo.teaches(h.batch_id) is not true))
  ) then raise exception 'This grading includes students outside your scope. Contact the Main Admin.'; end if;
  if p.grade is distinct from h.grade or p.last_grading_date is distinct from h.graded_on or (h.previous<10 and s.role='master') then raise exception 'Reverse later promotions first. Approved Masters cannot be demoted below Black Belt.'; end if;
  update student_profiles set grade=h.previous,current_belt=(select colour from grades where id=h.previous),last_grading_date=h.prior_date where user_id=s.id;
  update belt_history set reversed=true where id=h.id;
  insert into belt_history(event_id,student_id,previous,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),s.id,h.grade,h.previous,current_date,s.branch_id,p.batch_id,a.name,'Correction');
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
  select * into p from student_profiles where user_id=s.id and batch_id=c.id for update;
  if p.user_id is null or s.id=a.id or p.grade is null or p.grade>=19 or p.grade is distinct from expected or grading_date<coalesce(p.join_date,grading_date) or grading_date<p.last_grading_date then raise exception 'Roster, grade or date changed. Refresh and review the selection.'; end if;
  select count(*) into n from attendance where exists(select from class_sessions cs where cs.id=session_id and not cs.cancelled) and student_id=s.id and status='present' and date<=grading_date and date>coalesce(p.last_grading_date,p.join_date-1,'-infinity'::date);
  insert into belt_history(event_id,student_id,previous,grade,prior_date,graded_on,branch_id,batch_id,actor,attended,reason)
  values(event,s.id,p.grade,destination,p.last_grading_date,grading_date,c.branch_id,c.id,a.name,n,'Promotion');
  update student_profiles set grade=destination,current_belt=(select colour from grades where id=destination),last_grading_date=grading_date where user_id=s.id;
  perform dojo.log(a.id,c.branch_id,'Promoted to '||(select label from grades where id=destination),s.name);
 end loop;
 return event;
end $$;
create index if not exists attendance_student_date_idx on public.attendance(student_id,date);
commit;
