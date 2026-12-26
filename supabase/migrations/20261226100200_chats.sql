-- The class chat, the chat of each group and private chats. They share one
-- table and these functions. A chat is named by the id of its group or private
-- chat, and by null when it is the class chat.

create function rowmate.is_mine(p_identity_id uuid, p_me_id uuid) returns boolean
language sql stable set search_path = ''
return exists (select from rowmate.identities where id = p_identity_id and account_id = p_me_id);

create function rowmate.no_such_chat() returns void
language plpgsql set search_path = ''
as $$
begin
  raise exception using errcode = 'RM404', message = 'This chat isn''t here, or you''re not in it.';
end
$$;

-- The caller's account, after checking that they may read this chat. The
-- refusal is the same for a chat that doesn't exist.
drop function rowmate.me_reading(uuid, uuid);
create function rowmate.me_reading(p_class_id uuid, p_chat_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if not (
    p_chat_id is null or p_chat_id = p_class_id
    or exists (
      select from rowmate.group_members as m join rowmate.groups as g on g.id = m.group_id
      where m.group_id = p_chat_id and m.account_id = v_me.id and m.answer = 'yes' and g.status = 'open'
    )
    or exists (select from rowmate.private_members where chat_id = p_chat_id and account_id = v_me.id)
  ) then
    perform rowmate.no_such_chat();
  end if;
  return v_me;
end
$$;

-- The first message that someone may read in a chat. Teachers read the class
-- chat from when they joined, and so does anyone who joins an open group.
create function rowmate.reads_from(p_me rowmate.accounts_in_class, p_chat_id uuid) returns bigint
language sql stable set search_path = ''
return coalesce(
  case
    when p_chat_id = p_me.class_id then p_me.reads_from
    else (select reads_from from rowmate.group_members where group_id = p_chat_id and account_id = p_me.id)
  end,
  0
);

-- The caller's account, after checking that they may read this very message.
create function rowmate.me_reading_message(p_message rowmate.messages) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_reading((p_message).class_id, (p_message).chat_id);
begin
  if (p_message).seq < rowmate.reads_from(v_me, (p_message).chat_id)
    or ((p_message).is_held and not rowmate.is_mine((p_message).identity_id, v_me.id)) then
    perform rowmate.no_such_chat();
  end if;
  return v_me;
end
$$;

-- Left out of a chat without a word: messages under a name that this person
-- blocked, and private ones that were kept from them.
create function rowmate.is_left_out(p_message rowmate.messages, p_me_id uuid) returns boolean
language sql stable set search_path = ''
return exists (
    select from rowmate.blocks where blocker_id = p_me_id and identity_id = p_message.identity_id
  )
  or (p_message.is_held and not rowmate.is_mine(p_message.identity_id, p_me_id));
drop function rowmate.is_blocked(rowmate.messages, uuid);

-- ---------------------------------------------------------------------------
-- Reading

-- The newest messages, or the ones just before or after a message.
drop function public.get_messages(uuid, uuid, uuid, uuid, integer);
create function public.get_messages(
  p_class_id uuid, p_chat_id uuid default null,
  p_before uuid default null, p_after uuid default null, p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_reading(p_class_id, p_chat_id);
  v_chat_id uuid := coalesce(p_chat_id, p_class_id);
  v_from bigint := rowmate.reads_from(v_me, v_chat_id);
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_before bigint;
  v_after bigint;
  v_found rowmate.messages[];
  v_more boolean;
begin
  -- Turned off means nobody reads it either. The messages are kept and come
  -- back when the chat does.
  if v_chat_id = p_class_id and not (select chat_on from rowmate.classes where id = p_class_id) then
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
      where m.chat_id = v_chat_id and m.seq >= v_from and m.seq > v_after and not rowmate.is_left_out(m, v_me.id)
      order by m.seq limit v_limit + 1
    );
  else
    v_found := array(
      select m from rowmate.messages as m
      where m.chat_id = v_chat_id and m.seq >= v_from and (v_before is null or m.seq < v_before)
        and not rowmate.is_left_out(m, v_me.id)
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
create or replace function public.get_message(p_message_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
begin
  select * into v_message from rowmate.messages where id = p_message_id;
  v_me := rowmate.me_reading_message(v_message);
  return rowmate.message_json(v_message, v_me.id);
end
$$;

-- ---------------------------------------------------------------------------
-- Writing

-- Saves one message, for any chat.
create function rowmate.save_message(
  p_me rowmate.accounts_in_class, p_identity_id uuid, p_text text,
  p_group_id uuid default null, p_private_chat_id uuid default null, p_is_held boolean default false
) returns rowmate.messages
language plpgsql set search_path = ''
as $$
declare
  v_may_link boolean := (select kind <> 'nickname' from rowmate.identities where id = p_identity_id);
  v_message rowmate.messages;
begin
  perform rowmate.check_may_write(p_me);
  perform rowmate.lock_chat((p_me).class_id);
  insert into rowmate.messages (class_id, group_id, private_chat_id, identity_id, body, is_held)
  values (
    (p_me).class_id, p_group_id, p_private_chat_id, p_identity_id,
    rowmate.check_text(p_text, 500, v_may_link), p_is_held
  )
  returning * into v_message;

  -- One message every few seconds, across all chats of the class. The row lock
  -- makes two sends at the same moment take turns.
  update rowmate.accounts_in_class set last_message_at = clock_timestamp()
  where id = (p_me).id and (last_message_at is null or last_message_at <= clock_timestamp() - interval '3 seconds');
  if not found then
    perform rowmate.refuse('One message every few seconds. Try again in a moment.');
  end if;
  return v_message;
end
$$;

drop function public.send_message(uuid, text, uuid);
create function public.send_message(p_class_id uuid, p_text text, p_chat_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_reading(p_class_id, p_chat_id);
  v_message rowmate.messages;
begin
  if coalesce(p_chat_id, p_class_id) = p_class_id then
    if not (select chat_on from rowmate.classes where id = p_class_id) then
      perform rowmate.refuse('Class chat is off in this class. The buttons and groups still work.');
    end if;
    v_message := rowmate.save_message(v_me, (rowmate.my_identity(v_me)).id, p_text);
    perform rowmate.tell_class(p_class_id, 'messages');
  elsif exists (select from rowmate.private_members where chat_id = p_chat_id) then
    v_message := rowmate.send_privately(v_me, p_chat_id, p_text);
  else
    v_message := rowmate.save_message(v_me, (
      select identity_id from rowmate.group_members where group_id = p_chat_id and account_id = v_me.id
    ), p_text, p_group_id => p_chat_id);
    perform rowmate.tell_group(p_chat_id, 'group');
  end if;
  return rowmate.message_json(v_message, v_me.id);
end
$$;

-- ---------------------------------------------------------------------------
-- Reporting and removing

-- Tells everyone who can see a message that it changed.
create or replace function rowmate.tell_message_changed(p_message rowmate.messages) returns void
language plpgsql set search_path = ''
as $$
begin
  if (p_message).group_id is not null then
    perform rowmate.tell_person(account_id, 'message', (p_message).id)
    from rowmate.group_members where group_id = (p_message).group_id and answer = 'yes';
  elsif (p_message).private_chat_id is not null then
    perform rowmate.tell_person(account_id, 'message', (p_message).id)
    from rowmate.private_members where chat_id = (p_message).private_chat_id;
  else
    perform rowmate.tell_class((p_message).class_id, 'message', (p_message).id);
  end if;
end
$$;

create or replace function public.report_message(p_message_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
  v_reports integer;
  -- A private message never gets there: only one person can report it.
  v_enough integer := 3;
begin
  select * into v_message from rowmate.messages where id = p_message_id for update;
  v_me := rowmate.me_reading_message(v_message);
  if rowmate.is_mine(v_message.identity_id, v_me.id) then
    perform rowmate.refuse('That''s your own message.');
  elsif p_reason is null or p_reason not in ('mean', 'identity', 'spam', 'other') then
    perform rowmate.refuse('Pick what is wrong with it.');
  elsif v_message.state = 'joined' then
    perform rowmate.refuse('That line only says who came in.');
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
  perform rowmate.tell_who_looks_after(v_message.class_id);
end
$$;

create or replace function public.delete_message(p_message_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
begin
  select * into v_message from rowmate.messages where id = p_message_id for update;
  v_me := rowmate.me_looking_after(v_message.class_id);
  -- Groups and private chats are private, so a message there can only be
  -- removed after a report.
  if v_message.chat_id <> v_message.class_id and not exists (
    select from rowmate.reports where message_id = p_message_id and reviewed_at is null
  ) then
    perform rowmate.refuse('That message isn''t here.');
  elsif rowmate.is_mine(v_message.identity_id, v_me.id) then
    perform rowmate.refuse('Nobody can act on their own messages.');
  elsif v_message.state = 'joined' then
    perform rowmate.refuse('That line stays, so everyone knows who can read along.');
  elsif v_message.state = 'removed' then
    return;
  end if;
  -- The words are gone for good, not just hidden.
  update rowmate.messages set state = 'removed', body = '' where id = p_message_id returning * into v_message;
  update rowmate.reports set reviewed_at = now() where message_id = p_message_id and reviewed_at is null;
  perform rowmate.log_action(v_me, 'delete-message', v_message.identity_id, p_message_id);
  perform rowmate.tell_message_changed(v_message);
end
$$;
