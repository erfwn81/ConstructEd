-- Live events say that something changed, never what. The app then asks a
-- function, which checks the caller every time. That matters because Supabase
-- keeps live events for a few days and can replay them, and because it checks
-- who may listen only once per connection.
--
--   class:<class id>    events: class, messages, message (with a message id)
--   person:<user id>    events: class, group (with a group id), and message
--                       (with the id of a message in one of their groups)

create function rowmate.tell_class(p_class_id uuid, p_event text, p_id uuid default null) returns void
language sql set search_path = ''
as $$
  select realtime.send(
    case when p_id is null then '{}'::jsonb else jsonb_build_object('id', p_id) end,
    p_event, 'class:' || p_class_id, true
  )
$$;

create function rowmate.tell_person(p_account_id uuid, p_event text, p_id uuid default null) returns void
language sql set search_path = ''
as $$
  select realtime.send(
    case when p_id is null then '{}'::jsonb else jsonb_build_object('id', p_id) end,
    p_event, 'person:' || user_id, true
  )
  from rowmate.accounts_in_class where id = p_account_id
$$;

-- Everyone who has joined a group, or still may.
create function rowmate.tell_group(p_group_id uuid, p_event text) returns void
language sql set search_path = ''
as $$
  select rowmate.tell_person(account_id, p_event, p_group_id)
  from rowmate.group_members where group_id = p_group_id and answer in ('yes', 'waiting')
$$;

-- Whether the caller may listen to a channel. Realtime asks this through the
-- policy below when someone connects.
create function public.can_listen(p_channel text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when (select rowmate.my_user_id()) is null then false
    when p_channel = 'person:' || (select rowmate.my_user_id()) then true
    when p_channel like 'class:%' then exists (
      select from rowmate.accounts_in_class
      where class_id::text = substr(p_channel, 7) and user_id = (select rowmate.my_user_id())
    )
    else false
  end
$$;

-- Reading only. With no insert policy, nobody can send events from a browser.
create policy "Classmates can listen to their class" on realtime.messages
for select to authenticated
using (extension = 'broadcast' and (select public.can_listen((select realtime.topic()))));
