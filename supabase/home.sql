-- Run after masters.sql. Caller RLS applies to every included table.
begin;
create or replace function public.dojo_home()
returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $$
 select jsonb_build_object(
   'branches',array(select b from public.branches b order by b.id),
   'batches',array(select c from public.batches c order by c.id),
   'enrollments',array(select e from public.master_enrollments e order by e.id),
   'logs',array(select l from (
      select id,action,subject_name,actor_name,created_at from public.activity_log
      order by created_at desc,id limit 5
   ) l)
 )
$$;
revoke all on function public.dojo_home() from public,anon;
grant execute on function public.dojo_home() to authenticated;
commit;
