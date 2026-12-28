-- Apply once after teams.sql. Older broadcasts shared a transaction timestamp.
begin;
alter table public.messages
 add column send_id uuid,
 add column message_edited boolean not null default false,
 add column message_deleted boolean not null default false,
 add column reply_edited boolean not null default false,
 add column reply_deleted boolean not null default false,
 add column revision integer not null default 0;
drop trigger reply on public.messages;
with groups as (
 select id, first_value(id) over(partition by student_id,created_at,category,message_text order by id) first_id
 from public.messages where created_at is not null
)
update public.messages m set send_id=g.first_id from groups g where m.id=g.id;
update public.messages set send_id=id where send_id is null;
alter table public.messages alter column send_id set default gen_random_uuid(), alter column send_id set not null;
create index messages_by_send on public.messages(student_id,send_id);
revoke insert,update,delete on public.messages from public,anon,authenticated;
grant insert(student_id,master_id,category,message_text,send_id) on public.messages to authenticated;

create function public.change_message(target uuid,operation text,content text,expected integer)
returns setof public.messages language plpgsql security definer set search_path=public,pg_temp as $$
declare a users:=dojo.me(); m messages; body text:=btrim(content);
begin
 if a.id is null or operation is null then raise exception 'Access denied'; end if;
 if operation in ('edit','reply') and coalesce(body,'') !~ '[^[:space:]]' then raise exception 'Enter a message'; end if;
 if a.role='student' and operation in ('edit','delete') then
   select * into strict m from messages where id=target and student_id=a.id;
   perform 1 from messages where student_id=a.id and send_id=m.send_id order by id for update;
   if exists(select from messages where student_id=a.id and send_id=m.send_id and (status='resolved' or message_deleted))
     then raise exception 'This message is locked'; end if;
   if not exists(select from messages where id=target and revision=expected) then raise exception 'Message changed. Refresh and try again.'; end if;
   return query update messages set message_text=case when operation='delete' then '' else body end,
     message_edited=operation='edit',message_deleted=operation='delete',revision=revision+1
     where student_id=a.id and send_id=m.send_id returning *;
 elsif a.role='master' and operation in ('reply','edit','delete','resolve') then
   select * into strict m from messages where id=target and master_id=a.id and dojo.assigned(a.id,student_id) for update;
   if m.status='resolved' or m.revision is distinct from expected then raise exception 'Conversation changed or resolved'; end if;
   if operation='reply' and (m.reply_text is not null or m.reply_deleted or m.message_deleted) then raise exception 'Cannot reply'; end if;
   if operation in ('edit','delete') and (m.reply_text is null or m.reply_deleted) then raise exception 'No editable reply'; end if;
   return query update messages set
    reply_text=case when operation='resolve' then reply_text when operation='delete' then null else body end,
    reply_edited=case when operation='resolve' then reply_edited else operation='edit' end,
    reply_deleted=reply_deleted or operation='delete',
    status=case when operation='resolve' then 'resolved' else 'replied' end, revision=revision+1
    where id=target returning *;
 else raise exception 'Access denied'; end if;
end $$;
revoke all on function public.change_message(uuid,text,text,integer) from public,anon;
grant execute on function public.change_message(uuid,text,text,integer) to authenticated;
commit;
