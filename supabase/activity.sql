-- Apply once after sessions.sql. No existing sessions or marks are removed on installation.
begin;
alter table public.class_sessions add column notice_id uuid references public.announcements(id) on delete set null;
create function public.schedule_extra(target uuid,lesson date,at_time time,elective boolean,notify_batch boolean)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare k uuid; n uuid;
begin
 if dojo.teaches(target) is not true then raise exception 'Access denied';end if;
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
-- Only generated notices use the batch/student combination. Manual publishing still uses dojo.can_publish.
alter table announcements drop constraint notice_batch;
alter table announcements add constraint notice_batch check(scope<>'batch' or audience in ('everyone','students'));

create function dojo.sync_class_notice() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='DELETE' then
   delete from announcements where id=old.notice_id;
 elsif new.notice_id is not null then
   update announcements set body=case when new.cancelled then 'Cancelled · ' else '' end||
    new.day||' · '||to_char(new.starts,'HH24:MI')||case when new.optional then ' · Optional attendance' else ' · Compulsory attendance' end
    where id=new.notice_id;
 end if;
 return null;
end $$;
create trigger sync_notice after delete or update of day,starts,cancelled,optional on class_sessions
 for each row execute function dojo.sync_class_notice();

create function public.delete_class(session_key uuid,revision int,confirmation text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c class_sessions; b batches;
begin
 select * into c from class_sessions where id=session_key and version=revision for update;
 select * into b from batches where id=c.batch_id and dojo.teaches(id) for share;
 if b.id is null or confirmation is distinct from 'DELETE' then raise exception 'Access denied or class changed';end if;
 delete from roll_changes where session_id=c.id;
 delete from attendance where session_id=c.id;
 delete from class_sessions where id=c.id;
 perform dojo.log(auth.uid(),b.branch_id,'Class deleted',b.name||' · '||c.day||' · '||c.starts);
end $$;

-- One summary per session, without student marks. Access follows batch and attendance RLS.
create function public.training_activity(first_day date,last_day date,campus uuid,team uuid,teacher uuid)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 with lessons as (
 select c.*,b.branch_id from class_sessions c join batches b on b.id=c.batch_id
 where ((dojo.me()).role in ('main_admin','branch_admin') or dojo.teaches(b.id))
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
revoke all on function public.schedule_extra,public.delete_class,public.training_activity from public,anon;
grant execute on function public.schedule_extra,public.delete_class,public.training_activity to authenticated;
commit;
