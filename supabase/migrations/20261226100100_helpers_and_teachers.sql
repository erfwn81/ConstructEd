-- Up to three helpers look after the class with its owner, and a teacher can
-- be invited into the class chat.

-- ---------------------------------------------------------------------------
-- Who is asking

-- The owner, or a helper who said yes.
create or replace function rowmate.looks_after(p_me rowmate.accounts_in_class) returns boolean
language sql stable set search_path = ''
return p_me.role = 'owner' or exists (
  select from rowmate.helpers where account_id = p_me.id and accepted_at is not null
);

-- For everything but the class chat.
create function rowmate.me_as_student(p_class_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if v_me.role = 'teacher' then
    perform rowmate.refuse('Teachers have the class chat, and nothing else.');
  end if;
  return v_me;
end
$$;

-- The Edge Functions ask this as the caller before they do anything for them.
-- It replaces am_in_class, which was true for a teacher too.
drop function public.am_in_class(uuid);
create function public.am_student_in(p_class_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from rowmate.accounts_in_class
    where class_id = p_class_id and user_id = (select rowmate.my_user_id()) and role <> 'teacher'
  )
$$;

-- Everyone who looks after a class.
create function rowmate.tell_who_looks_after(p_class_id uuid) returns void
language sql set search_path = ''
as $$
  select rowmate.tell_person(a.id, 'class') from rowmate.accounts_in_class as a
  where a.class_id = p_class_id and rowmate.looks_after(a)
$$;

-- The log names a helper the way the owner knows them, and says no name for
-- the owner: a helper may not know who that is. Whoever else looks after the
-- class hears that there is something new in it.
create or replace function rowmate.log_action(
  p_me rowmate.accounts_in_class, p_action text,
  p_identity_id uuid default null, p_message_id uuid default null, p_detail text default null
) returns void
language sql set search_path = ''
as $$
  insert into rowmate.action_log (class_id, account_id, action, identity_id, message_id, detail, as_helper, by_identity_id)
  values (
    (p_me).class_id, (p_me).id, p_action, p_identity_id, p_message_id, p_detail, (p_me).role <> 'owner',
    (
      select identity_id from rowmate.helpers
      where account_id = (p_me).id and accepted_at is not null order by accepted_at limit 1
    )
  );
  select rowmate.tell_who_looks_after((p_me).class_id);
$$;

-- ---------------------------------------------------------------------------
-- Helpers

-- Asks one of the names that everyone can see. Asking a second name of the
-- same person works like the first time, so it gives nothing away.
create function public.ask_to_help(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
  v_account_id uuid;
begin
  perform rowmate.lock_class(p_class_id);
  select account_id into v_account_id from rowmate.identities where id = p_identity_id and class_id = p_class_id;
  if v_account_id is null then
    perform rowmate.refuse('That person isn''t in this class.');
  elsif v_account_id = v_me.id then
    perform rowmate.refuse('That''s you. You already look after this class.');
  elsif exists (select from rowmate.helpers where identity_id = p_identity_id) then
    return;
  elsif (select count(*) from rowmate.helpers where class_id = p_class_id) >= 3 then
    perform rowmate.refuse('Three helpers is the most a class can have. Remove one first.');
  end if;
  insert into rowmate.helpers (identity_id, class_id, account_id) values (p_identity_id, p_class_id, v_account_id);
  perform rowmate.log_action(v_me, 'ask-to-help', p_identity_id);
  perform rowmate.tell_person(v_account_id, 'class');
end
$$;

-- Says yes, says no, or stops helping later on. It is about one name at a
-- time, so the owner never sees two names change together.
create function public.answer_help_request(p_class_id uuid, p_identity_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if coalesce(p_accept, false) then
    update rowmate.helpers set accepted_at = coalesce(accepted_at, now())
    where identity_id = p_identity_id and account_id = v_me.id;
  else
    delete from rowmate.helpers where identity_id = p_identity_id and account_id = v_me.id;
  end if;
  if not found then
    perform rowmate.refuse('Nobody is asking you to help any more.');
  end if;
  perform rowmate.tell_who_looks_after(p_class_id);
end
$$;

create function public.remove_helper(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
  v_account_id uuid;
begin
  delete from rowmate.helpers where identity_id = p_identity_id and class_id = p_class_id
  returning account_id into v_account_id;
  if v_account_id is not null then
    perform rowmate.log_action(v_me, 'remove-helper', p_identity_id);
    perform rowmate.tell_person(v_account_id, 'class');
  end if;
end
$$;

-- Helpers can mute anyone, the owner's nickname included: a refusal would tell
-- them whose it is. The owner can lift any mute, and nobody else can lift
-- their own.
create or replace function public.unmute_person(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
  v_account_id uuid;
begin
  if v_me.role <> 'owner' and exists (
    select from rowmate.identities where id = p_identity_id and account_id = v_me.id
  ) then
    perform rowmate.refuse('That''s you, so someone else has to lift it.');
  end if;
  update rowmate.mutes set lifted_at = now()
  where class_id = p_class_id and identity_id = p_identity_id and lifted_at is null
  returning account_id into v_account_id;
  if v_account_id is not null then
    perform rowmate.log_action(v_me, 'unmute', p_identity_id);
    perform rowmate.tell_person(v_account_id, 'class');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Teachers

create function public.invite_teacher(p_class_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
  v_email text := rowmate.mailbox(btrim(p_email));
  v_host text := rowmate.email_host(v_email);
begin
  if v_host is null or v_host !~ '^[^\s@]+\.[^\s@]+$' or v_email ~ '\s' or char_length(v_email) > 200 then
    perform rowmate.refuse('That doesn''t look like an email address. Check it for a typo.');
  elsif rowmate.is_public_provider(v_host) then
    perform rowmate.refuse('Use their school email. An address at ' || v_host || ' can''t join a class.');
  elsif rowmate.address_problem(v_host, p_class_id) is not null then
    perform rowmate.refuse(
      'Teachers need a school address that this class is open to. Add ' || v_host || ' to the email endings first.'
    );
  end if;
  perform rowmate.lock_class(p_class_id);
  if (select count(*) from rowmate.teacher_invitations where class_id = p_class_id)
    + (select count(*) from rowmate.accounts_in_class where class_id = p_class_id and role = 'teacher') >= 5 then
    perform rowmate.refuse('Five teachers is the most a class can have. Remove one first.');
  end if;
  -- Nothing here says whether that address already belongs to someone in the class.
  insert into rowmate.teacher_invitations (class_id, email) values (p_class_id, v_email) on conflict do nothing;
  if found then
    perform rowmate.log_action(v_me, 'invite-teacher');
  end if;
end
$$;

create function public.cancel_invitation(p_class_id uuid, p_invitation_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
begin
  delete from rowmate.teacher_invitations where id = p_invitation_id and class_id = p_class_id;
end
$$;

-- Their messages go with them.
create function public.remove_teacher(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
  v_teacher rowmate.identities;
begin
  select * into v_teacher from rowmate.identities
  where id = p_identity_id and class_id = p_class_id and kind = 'teacher';
  if v_teacher.id is null then
    perform rowmate.refuse('That teacher isn''t in this class any more.');
  end if;
  perform rowmate.log_action(v_me, 'remove-teacher', p_detail => v_teacher.name);
  delete from rowmate.accounts_in_class where id = v_teacher.account_id;
  perform rowmate.tell_class(p_class_id, 'class');
  perform rowmate.tell_class(p_class_id, 'messages');
end
$$;

-- The class behind its own link, or behind a teacher's invitation.
create function rowmate.class_behind(p_link text) returns uuid
language sql stable set search_path = ''
return coalesce(
  (select id from rowmate.classes where link = p_link),
  (select class_id from rowmate.teacher_invitations where link = p_link)
);

-- An invitation is checked like any other link: by its ending. Whether the
-- address is the invited one comes out only after the code from its mailbox.
create or replace function public.check_address(p_email text, p_link text default null) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_host text := rowmate.email_host(btrim(p_email));
begin
  if v_host is null or v_host !~ '^[^\s@]+\.[^\s@]+$' or btrim(p_email) ~ '\s' then
    return 'That doesn''t look like an email address. Check it for a typo.';
  elsif rowmate.is_public_provider(v_host) then
    return 'Use your school email. An address at ' || v_host || ' can''t make or join a class.';
  end if;
  return rowmate.address_problem(v_host, rowmate.class_behind(p_link));
end
$$;

create or replace function public.look_up_class(p_link text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', c.name,
    'room', c.room,
    'meets', c.meets,
    'endings', (select jsonb_agg(domain order by domain) from rowmate.class_domains where class_id = c.id),
    'asTeacher', c.link <> p_link,
    'joinedId', (
      select class_id from rowmate.accounts_in_class where class_id = c.id and user_id = (select rowmate.my_user_id())
    )
  )
  from rowmate.classes as c where c.id = rowmate.class_behind(p_link)
$$;

-- Where someone who comes in right now starts reading a chat.
create function rowmate.reads_from_now(p_class_id uuid, p_chat_id uuid) returns bigint
language plpgsql set search_path = ''
as $$
begin
  -- With this lock nobody is in the middle of sending, so nothing that was
  -- said before can still get a higher number.
  perform rowmate.lock_chat(p_class_id);
  return (select coalesce(max(seq), 0) + 1 from rowmate.messages where chat_id = p_chat_id);
end
$$;

create or replace function public.join_class(p_link text, p_kind text, p_shown_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := rowmate.my_email();
  v_class_id uuid := rowmate.class_behind(p_link);
  v_invited text;
  v_problem text;
  v_me rowmate.accounts_in_class;
  v_name_id uuid;
begin
  perform rowmate.lock_class(v_class_id);
  -- Asked again, because the link may have been replaced while this waited.
  if v_class_id is null or rowmate.class_behind(p_link) is distinct from v_class_id then
    perform rowmate.refuse('This link doesn''t work any more. Ask a classmate for the new one.');
  end if;
  if exists (
    select from rowmate.accounts_in_class where class_id = v_class_id and user_id = (select rowmate.my_user_id())
  ) then
    return v_class_id;
  end if;
  v_problem := rowmate.address_problem(rowmate.email_host(v_email), v_class_id);
  if v_problem is not null then
    perform rowmate.refuse(v_problem);
  end if;
  -- One mailbox, one person. Otherwise sam+1, sam+2 and sam+3 could hide a
  -- message on their own.
  if exists (
    select from rowmate.accounts_in_class as a join auth.users as u on u.id = a.user_id
    where a.class_id = v_class_id and rowmate.mailbox(u.email) = rowmate.mailbox(v_email)
  ) then
    perform rowmate.refuse('Your mailbox is already in this class. Sign in with the address you used before.');
  end if;

  if exists (select from rowmate.classes where id = v_class_id and link = p_link) then
    insert into rowmate.accounts_in_class (class_id, user_id)
    values (v_class_id, (select rowmate.my_user_id())) returning * into v_me;
    perform rowmate.add_identity(v_me, p_kind, p_shown_name);
    perform rowmate.tell_class(v_class_id, 'class');
    return v_class_id;
  end if;

  -- Behind an invitation, and only for the mailbox it was made for.
  select email into v_invited from rowmate.teacher_invitations where link = p_link;
  if v_invited is distinct from rowmate.mailbox(v_email) then
    perform rowmate.refuse('This invitation is for another address. Sign in with the one it was sent to.');
  end if;
  insert into rowmate.accounts_in_class (class_id, user_id, role, reads_from) values (
    v_class_id, (select rowmate.my_user_id()), 'teacher', rowmate.reads_from_now(v_class_id, v_class_id)
  ) returning * into v_me;
  insert into rowmate.identities (class_id, account_id, kind, name)
  values (v_class_id, v_me.id, 'teacher', rowmate.check_real_name(p_shown_name)) returning id into v_name_id;
  delete from rowmate.teacher_invitations where link = p_link;
  -- Everyone in the chat can see that a teacher reads it from here on.
  insert into rowmate.messages (class_id, identity_id, body, state) values (v_class_id, v_name_id, '', 'joined');
  perform rowmate.tell_class(v_class_id, 'class');
  perform rowmate.tell_class(v_class_id, 'messages');
  return v_class_id;
end
$$;
