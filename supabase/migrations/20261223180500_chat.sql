-- The class chat and the chat of each group.

-- The caller's own seat in a group they have joined, or a refusal that is the
-- same for a group that doesn't exist and a group the caller isn't in.
create function rowmate.my_seat(p_group_id uuid) returns rowmate.group_members
language plpgsql stable set search_path = ''
as $$
declare
  v_seat rowmate.group_members;
begin
  select m.* into v_seat
  from rowmate.group_members as m
  join rowmate.accounts_in_class as a on a.id = m.account_id
  join rowmate.groups as g on g.id = m.group_id
  where m.group_id = p_group_id and a.user_id = (select rowmate.my_user_id())
    and m.answer in ('yes', 'waiting') and g.status <> 'closed';
  if v_seat.group_id is null then
    raise exception using errcode = 'RM404', message = 'This group isn''t here, or you''re not in it.';
  end if;
  return v_seat;
end
$$;

create function rowmate.identity_json(p_identity_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', id, 'name', name, 'kind', kind)
  from rowmate.identities where id = p_identity_id
$$;

-- A message as one person may see it. The text of a hidden, removed or
-- reported message stays on the server.
create function rowmate.message_json(p_message rowmate.messages, p_me_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', (p_message).id,
    'author', jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind),
    'mine', i.account_id = p_me_id,
    'state', seen.state,
    'text', case when seen.state = 'shown' then (p_message).body else '' end,
    'sentAt', rowmate.to_ms((p_message).sent_at)
  )
  from rowmate.identities as i,
    lateral (
      select case
        when (p_message).state = 'shown' and exists (
          select from rowmate.reports
          where message_id = (p_message).id and reporter_id = p_me_id and reviewed_at is null
        ) then 'reported'
        else (p_message).state
      end as state
    ) as seen
  where i.id = (p_message).identity_id
$$;

-- The caller's account, after checking that they may read this chat.
create function rowmate.me_reading(p_class_id uuid, p_group_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_seat rowmate.group_members;
begin
  if p_group_id is not null then
    v_seat := rowmate.my_seat(p_group_id);
    if v_seat.account_id <> v_me.id or v_seat.answer <> 'yes' or not exists (
      select from rowmate.groups where id = p_group_id and status = 'open'
    ) then
      raise exception using errcode = 'RM404', message = 'This group isn''t here, or you''re not in it.';
    end if;
  end if;
  return v_me;
end
$$;

-- Whether the caller blocked the name on a message.
create function rowmate.is_blocked(p_message rowmate.messages, p_me_id uuid) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select from rowmate.blocks where blocker_id = p_me_id and identity_id = (p_message).identity_id
  )
$$;

-- The newest messages, or the ones just before or after a message.
create function public.get_messages(
  p_class_id uuid, p_group_id uuid default null,
  p_before uuid default null, p_after uuid default null, p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_reading(p_class_id, p_group_id);
  v_chat_id uuid := coalesce(p_group_id, p_class_id);
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_before bigint;
  v_after bigint;
  v_found rowmate.messages[];
  v_more boolean;
begin
  -- Turned off means nobody reads it either. The messages are kept and come
  -- back when the chat does.
  if p_group_id is null and not (select chat_on from rowmate.classes where id = p_class_id) then
    return jsonb_build_object('hasMore', false, 'messages', '[]'::jsonb);
  end if;
  select seq into v_before from rowmate.messages where id = p_before and chat_id = v_chat_id;
  select seq into v_after from rowmate.messages where id = p_after and chat_id = v_chat_id;
  -- That message went away with its author's account. There is more, but not
  -- from here: the reader has to start over from the newest messages.
  if coalesce(p_before, p_after) is not null and v_before is null and v_after is null then
    return jsonb_build_object('hasMore', true, 'messages', '[]'::jsonb);
  end if;

  if v_after is not null then
    v_found := array(
      select m from rowmate.messages as m
      where m.chat_id = v_chat_id and m.seq > v_after and not rowmate.is_blocked(m, v_me.id)
      order by m.seq limit v_limit + 1
    );
  else
    v_found := array(
      select m from rowmate.messages as m
      where m.chat_id = v_chat_id and (v_before is null or m.seq < v_before)
        and not rowmate.is_blocked(m, v_me.id)
      order by m.seq desc limit v_limit + 1
    );
  end if;
  v_more := cardinality(v_found) > v_limit;

  return jsonb_build_object(
    -- More in the direction that was asked for: older, or newer with p_after.
    'hasMore', v_more,
    'messages', coalesce((
      select jsonb_agg(rowmate.message_json(one, v_me.id) order by one.seq)
      from unnest(v_found[1:v_limit]) as one
    ), '[]')
  );
end
$$;

-- One message again, after a live event said that it changed.
create function public.get_message(p_message_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
begin
  select * into v_message from rowmate.messages where id = p_message_id;
  v_me := rowmate.me_reading(v_message.class_id, v_message.group_id);
  return rowmate.message_json(v_message, v_me.id);
end
$$;

create function public.send_message(p_class_id uuid, p_text text, p_group_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_reading(p_class_id, p_group_id);
  v_identity rowmate.identities;
  v_message rowmate.messages;
begin
  if p_group_id is null and not (select chat_on from rowmate.classes where id = p_class_id) then
    perform rowmate.refuse('Class chat is off in this class. The buttons and groups still work.');
  end if;
  perform rowmate.check_may_write(v_me);

  if p_group_id is null then
    v_identity := rowmate.my_identity(v_me);
  else
    select i.* into v_identity from rowmate.group_members as m join rowmate.identities as i on i.id = m.identity_id
    where m.group_id = p_group_id and m.account_id = v_me.id;
  end if;

  perform rowmate.lock_chat(p_class_id);
  insert into rowmate.messages (class_id, group_id, identity_id, body)
  values (p_class_id, p_group_id, v_identity.id, rowmate.check_text(p_text, 500, v_identity.kind = 'real'))
  returning * into v_message;

  -- One message every few seconds, across the class and its groups. The row
  -- lock makes two sends at the same moment take turns.
  update rowmate.accounts_in_class set last_message_at = clock_timestamp()
  where id = v_me.id and (last_message_at is null or last_message_at <= clock_timestamp() - interval '3 seconds');
  if not found then
    perform rowmate.refuse('One message every few seconds. Try again in a moment.');
  end if;

  if p_group_id is null then
    perform rowmate.tell_class(p_class_id, 'messages');
  else
    perform rowmate.tell_group(p_group_id, 'group');
  end if;
  return rowmate.message_json(v_message, v_me.id);
end
$$;

-- Tells everyone who can see a message that it changed.
create function rowmate.tell_message_changed(p_message rowmate.messages) returns void
language plpgsql set search_path = ''
as $$
begin
  if (p_message).group_id is null then
    perform rowmate.tell_class((p_message).class_id, 'message', (p_message).id);
  else
    perform rowmate.tell_person(account_id, 'message', (p_message).id)
    from rowmate.group_members where group_id = (p_message).group_id and answer = 'yes';
  end if;
end
$$;

create function public.report_message(p_message_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
  v_reports integer;
  v_enough integer := 3;
begin
  select * into v_message from rowmate.messages where id = p_message_id for update;
  v_me := rowmate.me_reading(v_message.class_id, v_message.group_id);
  if exists (select from rowmate.identities where id = v_message.identity_id and account_id = v_me.id) then
    perform rowmate.refuse('That''s your own message.');
  elsif p_reason is null or p_reason not in ('mean', 'identity', 'spam', 'other') then
    perform rowmate.refuse('Pick what is wrong with it.');
  elsif v_message.state = 'removed' then
    return;
  end if;

  insert into rowmate.reports (message_id, reporter_id, reason) values (p_message_id, v_me.id, p_reason)
  on conflict (message_id, reporter_id) do nothing;
  if not found then return; end if;

  select count(*) into v_reports from rowmate.reports where message_id = p_message_id and reviewed_at is null;
  if v_message.group_id is not null then
    -- A group of three has only two other people in it.
    select greatest(2, least(3, count(*) - 1)) into v_enough
    from rowmate.group_members where group_id = v_message.group_id and answer = 'yes';
  end if;
  if v_message.state = 'shown' and v_reports >= v_enough then
    update rowmate.messages set state = 'hidden' where id = p_message_id returning * into v_message;
    perform rowmate.tell_message_changed(v_message);
  end if;
  perform rowmate.tell_person(id, 'class') from rowmate.accounts_in_class
  where class_id = v_message.class_id and role = 'owner';
end
$$;

-- ---------------------------------------------------------------------------
-- Blocking

create function public.block_person(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_blocked_id uuid;
begin
  select account_id into v_blocked_id from rowmate.identities where id = p_identity_id and class_id = p_class_id;
  if v_blocked_id is null then
    perform rowmate.refuse('That person isn''t in this class.');
  elsif v_blocked_id = v_me.id then
    perform rowmate.refuse('That''s you.');
  end if;
  insert into rowmate.blocks (blocker_id, identity_id, blocked_id)
  values (v_me.id, p_identity_id, v_blocked_id) on conflict do nothing;
end
$$;

create function public.unblock_person(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  delete from rowmate.blocks where blocker_id = v_me.id and identity_id = p_identity_id;
end
$$;
