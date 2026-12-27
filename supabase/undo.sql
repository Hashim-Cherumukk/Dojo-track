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
  if p.grade is distinct from h.grade or p.last_grading_date is distinct from h.graded_on or (h.grade=10 and s.role='master') then raise exception 'Reverse later promotions first. Approved Masters cannot be demoted below Black Belt.'; end if;
  update student_profiles set grade=h.previous,current_belt=(select colour from grades where id=h.previous),last_grading_date=h.prior_date where user_id=s.id;
  update belt_history set reversed=true where id=h.id;
  insert into belt_history(event_id,student_id,previous,grade,graded_on,branch_id,batch_id,actor,reason) values(gen_random_uuid(),s.id,h.grade,h.previous,current_date,s.branch_id,p.batch_id,a.name,'Correction');
  perform dojo.log(a.id,s.branch_id,'Promotion reversed',s.name);
 end loop;
 if not found then raise exception 'No reversible promotion';end if;
end $$;
revoke all on function public.undo_grading(uuid) from public,anon;
grant execute on function public.undo_grading(uuid) to authenticated;
commit;
