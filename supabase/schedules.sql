-- DojoTrack incremental migration. Requires teams.sql. Apply once.
begin;
alter table public.batches add column day_times jsonb;

-- Legacy rows keep a single time. Never infer a missing time for a custom day.
create function dojo.validate_times() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare d text;
begin
  if new.day_times is null then return new; end if;
  if jsonb_typeof(new.day_times) <> 'object' or cardinality(new.days)=0
     or cardinality(new.days) <> (select count(*) from jsonb_object_keys(new.day_times))
     or cardinality(new.days) <> (select count(distinct value) from unnest(new.days) t(value))
  then raise exception 'Invalid training days'; end if;
  foreach d in array new.days loop
    if d not in ('Sun','Mon','Tue','Wed','Thu','Fri','Sat')
       or coalesce(new.day_times->>d,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    then raise exception 'Missing or invalid time for %', d; end if;
  end loop;
  new.time_slot := (new.day_times->>new.days[1])::time;
  return new;
end $$;
create trigger validate_times before insert or update of days,day_times,time_slot
 on public.batches for each row execute function dojo.validate_times();

-- Each selected student is paired with the batch shown at confirmation.
-- A concurrent transfer cancels the whole operation, including batch creation.
create function public.save_batch_with_students(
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
      join batches b on b.id=p.batch_id
      where u.id=item.key::uuid and u.role='student' and not u.archived
        and u.branch_id=campus and b.branch_id=campus
        and p.batch_id=item.value::uuid and p.batch_id<>result
      for update of u,p;
    if not found then raise exception 'Roster changed or invalid transfer'; end if;
    update student_profiles set batch_id=result where user_id=item.key::uuid;
    perform dojo.log(a.id,campus,'Moved to '||class_name,student_name);
  end loop;
  return result;
end $$;
revoke all on function public.save_batch_with_students from public,anon;
grant execute on function public.save_batch_with_students to authenticated;

-- Existing notices keep their original scope. Audience narrows it further.
alter table public.announcements
  add column audience text not null default 'everyone'
    check(audience in ('everyone','masters','students','person','assigned')),
  add column recipient_id uuid references public.users(id),
  add constraint notice_person check((audience='person')=(recipient_id is not null)),
  add constraint notice_batch check(scope<>'batch' or audience='everyone'),
  add constraint notice_assigned check(audience<>'assigned' or scope='branch');

create function dojo.can_publish(kind text,destination uuid,group_name text,person uuid)
returns boolean language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a public.users := dojo.me();
begin
  if a.id is null then return false; end if;
  if a.role='branch_admin' and kind='branch' and destination=a.branch_id then
    return group_name in ('everyone','masters','students') or
      (group_name='person' and exists(select from users u where u.id=person
        and u.branch_id=a.branch_id and u.role in ('master','student') and u.is_active));
  end if;
  if a.role='master' then
    if kind='batch' then return group_name='everyone' and dojo.teaches(destination); end if;
    if kind='branch' and destination=a.branch_id then
      return group_name='assigned' or
        (group_name='person' and dojo.assigned(a.id,person) and
          exists(select from users where id=person and role='student' and is_active));
    end if;
  end if;
  return false;
end $$;
revoke all on function dojo.can_publish from public,anon;
grant execute on function dojo.can_publish to authenticated;

drop policy feed on public.announcements;
drop policy local on public.announcements;
drop policy class on public.announcements;
-- Retain the existing Main Admin policy. All other writes require ownership.
create policy notice_read on public.announcements for select to authenticated using (
  (dojo.me()).id is not null and (
    (created_by=(dojo.me()).id and (dojo.me()).role in ('master','branch_admin')
      and (target_id=(dojo.me()).branch_id or (scope='batch' and dojo.teaches(target_id))))
    or (
      (scope='global' or (scope='branch' and target_id=(dojo.me()).branch_id)
        or (scope='batch' and dojo.batch(target_id)))
      and (
        audience='everyone'
        or (audience='masters' and (dojo.me()).role='master')
        or (audience='students' and (dojo.me()).role='student')
        or (audience='person' and recipient_id=(dojo.me()).id)
        or (audience='assigned' and (dojo.me()).role='student'
             and dojo.assigned(created_by,(dojo.me()).id))
      )
    )
  )
);
create policy notice_post on public.announcements for insert to authenticated with check (
  created_by=auth.uid() and dojo.can_publish(scope,target_id,audience,recipient_id)
);
create policy notice_edit on public.announcements for update to authenticated using (
  created_by=auth.uid() and dojo.can_publish(scope,target_id,audience,recipient_id)
) with check (
  created_by=auth.uid() and dojo.can_publish(scope,target_id,audience,recipient_id)
);
-- Audience cannot be broadened by editing the text of a published notice.
revoke update on public.announcements from authenticated;
grant update(title,body) on public.announcements to authenticated;
commit;
