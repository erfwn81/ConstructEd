-- Private messages between two students, each under one of their names.
--
-- The first message is a request: one message, until the other person says yes
-- or writes back. Whoever sent it sees "waiting" whether it was ignored,
-- blocked, or never arrived because private messages are off. A block counts
-- for the person, so a request under a new name doesn't get through either,
-- and nobody is told.

-- One person's own row for a private chat, or the usual refusal.
create function rowmate.my_side(p_chat_id uuid) returns rowmate.private_members
language plpgsql stable set search_path = ''
as $$
declare
  v_mine rowmate.private_members;
begin
  select m.* into v_mine
  from rowmate.private_members as m join rowmate.accounts_in_class as a on a.id = m.account_id
  where m.chat_id = p_chat_id and a.user_id = (select rowmate.my_user_id());
  if v_mine.chat_id is null then
    perform rowmate.no_such_chat();
  end if;
  return v_mine;
end
$$;

create function rowmate.has_written(p_side rowmate.private_members) returns boolean
language sql stable set search_path = ''
return exists (
  select from rowmate.messages where private_chat_id = p_side.chat_id and identity_id = p_side.identity_id
);

create function rowmate.send_privately(p_me rowmate.accounts_in_class, p_chat_id uuid, p_text text)
returns rowmate.messages
language plpgsql set search_path = ''
as $$
declare
  v_chat rowmate.private_chats;
  v_mine rowmate.private_members;
  v_other rowmate.private_members;
  v_is_held boolean;
  v_message rowmate.messages;
begin
  perform rowmate.lock_chat((p_me).class_id);
  select * into v_chat from rowmate.private_chats where id = p_chat_id;
  select * into v_mine from rowmate.private_members where chat_id = p_chat_id and account_id = (p_me).id;
  select * into v_other from rowmate.private_members where chat_id = p_chat_id and account_id <> (p_me).id;
  if v_other.chat_id is null then
    perform rowmate.refuse('This person isn''t in the class any more.');
  elsif (p_me).private_off_at is not null then
    perform rowmate.refuse('Your private messages are off. Turn them on in the settings first.');
  elsif v_chat.accepted_at is null and rowmate.has_written(v_mine) then
    perform rowmate.refuse('You can write again once they say yes.');
  end if;

  v_is_held := (select private_off_at is not null from rowmate.accounts_in_class where id = v_other.account_id)
    -- In a chat they said yes to, only a block of this very name counts. If one
    -- of another name did too, the sudden silence would give away the link.
    or exists (
      select from rowmate.blocks where blocker_id = v_other.account_id and identity_id = v_mine.identity_id
    )
    or (v_chat.accepted_at is null and exists (
      select from rowmate.blocks
      where (blocker_id = v_other.account_id and blocked_id = v_mine.account_id)
        or (blocker_id = v_mine.account_id and blocked_id = v_other.account_id)
    ));
  v_message := rowmate.save_message(p_me, v_mine.identity_id, p_text, p_private_chat_id => p_chat_id, p_is_held => v_is_held);

  update rowmate.private_members set saw = v_message.seq, ignored_at = null
  where chat_id = p_chat_id and account_id = (p_me).id;
  if not v_is_held then
    -- Writing back is a yes.
    if v_chat.accepted_at is null and rowmate.has_written(v_other) then
      update rowmate.private_chats set accepted_at = now() where id = p_chat_id;
    end if;
    perform rowmate.tell_person(v_other.account_id, 'private', p_chat_id);
  end if;
  perform rowmate.tell_person((p_me).id, 'private', p_chat_id);
  return v_message;
end
$$;

-- Writes to someone by a name that everyone can see. Two names have one chat,
-- whoever wrote first.
create function public.write_privately(p_class_id uuid, p_identity_id uuid, p_text text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_student(p_class_id);
  v_my_name_id uuid := (rowmate.my_identity(v_me)).id;
  v_other rowmate.identities;
  v_chat_id uuid;
begin
  select * into v_other from rowmate.identities where id = p_identity_id and class_id = p_class_id;
  if v_other.id is null then
    perform rowmate.refuse('That person isn''t in this class.');
  elsif v_other.account_id = v_me.id then
    perform rowmate.refuse('That''s you.');
  elsif v_other.kind = 'teacher' then
    perform rowmate.refuse('Teachers don''t get private messages here. Write in the class chat.');
  elsif exists (select from rowmate.blocks where blocker_id = v_me.id and identity_id = p_identity_id) then
    perform rowmate.refuse('You blocked this person. Unblock them first.');
  end if;

  perform rowmate.lock_chat(p_class_id);
  select mine.chat_id into v_chat_id
  from rowmate.private_members as mine join rowmate.private_members as other on other.chat_id = mine.chat_id
  where mine.identity_id = v_my_name_id and other.identity_id = p_identity_id;
  if v_chat_id is null then
    if (
      select count(*) from rowmate.private_members as m join rowmate.private_chats as c on c.id = m.chat_id
      where m.account_id = v_me.id and m.started_it and c.created_at > now() - interval '1 day'
    ) >= 10 then
      perform rowmate.refuse('That''s ten new people in one day. Try again tomorrow.');
    end if;
    insert into rowmate.private_chats (class_id) values (p_class_id) returning id into v_chat_id;
    insert into rowmate.private_members (chat_id, account_id, identity_id, started_it)
    values (v_chat_id, v_me.id, v_my_name_id, true), (v_chat_id, v_other.account_id, p_identity_id, false);
  end if;
  perform rowmate.send_privately(v_me, v_chat_id, p_text);
  return v_chat_id;
end
$$;

-- Says yes to a request, or ignores it. Ignoring tells nobody anything.
create function public.answer_private_request(p_chat_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_mine rowmate.private_members := rowmate.my_side(p_chat_id);
begin
  if rowmate.has_written(v_mine) or not exists (
    select from rowmate.messages where private_chat_id = p_chat_id and not is_held
  ) then
    perform rowmate.refuse('There is nothing to answer here.');
  elsif not coalesce(p_accept, false) then
    update rowmate.private_members set ignored_at = now()
    where chat_id = p_chat_id and account_id = v_mine.account_id;
    return;
  end if;
  update rowmate.private_chats set accepted_at = coalesce(accepted_at, now()) where id = p_chat_id;
  perform rowmate.tell_person(account_id, 'private', p_chat_id)
  from rowmate.private_members where chat_id = p_chat_id and account_id <> v_mine.account_id;
end
$$;

-- Remembers how far someone has read. Only for the mark on their own screen.
create function public.saw_private_chat(p_chat_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_mine rowmate.private_members := rowmate.my_side(p_chat_id);
begin
  update rowmate.private_members set saw = greatest(saw, (
    select coalesce(max(seq), 0) from rowmate.messages where chat_id = p_chat_id and not is_held
  )) where chat_id = p_chat_id and account_id = v_mine.account_id;
end
$$;

create function public.set_private_messages(p_class_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_student(p_class_id);
begin
  update rowmate.accounts_in_class set private_off_at = case when p_on then null else now() end where id = v_me.id;
end
$$;

-- One person's private chats, newest first. Chats that this person ignored or
-- blocked are left out, and so are the ones with nothing in them for this person.
create function rowmate.private_chats_json(p_me rowmate.accounts_in_class) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'person', rowmate.identity_json(other.identity_id),
    -- This person's own name in it, which may be one from before they switched.
    'as', rowmate.identity_json(mine.identity_id),
    -- waiting: they haven't said yes. request: it is this person's turn to.
    'status', case
      when c.accepted_at is not null then 'open'
      when rowmate.has_written(mine) then 'waiting'
      else 'request'
    end,
    'isNew', last.seq > mine.saw and last.identity_id <> mine.identity_id,
    'lastAt', rowmate.to_ms(last.sent_at)
  ) order by last.seq desc), '[]')
  from rowmate.private_members as mine
  join rowmate.private_chats as c on c.id = mine.chat_id
  join rowmate.private_members as other on other.chat_id = c.id and other.account_id <> mine.account_id
  cross join lateral (
    select m.* from rowmate.messages as m
    where m.chat_id = c.id and (not m.is_held or m.identity_id = mine.identity_id)
    order by m.seq desc limit 1
  ) as last
  where (p_me).private_off_at is null and mine.account_id = (p_me).id and mine.ignored_at is null and not exists (
    select from rowmate.blocks where blocker_id = mine.account_id and identity_id = other.identity_id
  )
$$;
