-- Looking after a class. None of this says who a nickname is: people are named
-- by the identity that everyone can already see, and every action is logged.

create function public.delete_message(p_message_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
begin
  select * into v_message from rowmate.messages where id = p_message_id for update;
  v_me := rowmate.me_looking_after(v_message.class_id);
  -- A group's chat is private, so its messages can only be removed after a report.
  if v_message.group_id is not null and not exists (
    select from rowmate.reports where message_id = p_message_id and reviewed_at is null
  ) then
    perform rowmate.refuse('That message isn''t here.');
  elsif exists (select from rowmate.identities where id = v_message.identity_id and account_id = v_me.id) then
    perform rowmate.refuse('Nobody can act on their own messages.');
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

-- Decides on a reported message: keep it, or remove it.
create function public.review_message(p_message_id uuid, p_keep boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_message rowmate.messages;
  v_me rowmate.accounts_in_class;
begin
  select * into v_message from rowmate.messages where id = p_message_id for update;
  v_me := rowmate.me_looking_after(v_message.class_id);
  if exists (select from rowmate.identities where id = v_message.identity_id and account_id = v_me.id) then
    perform rowmate.refuse('Nobody can act on a report about their own message.');
  elsif not exists (select from rowmate.reports where message_id = p_message_id and reviewed_at is null) then
    perform rowmate.refuse('Someone already reviewed that one.');
  elsif not coalesce(p_keep, true) then
    perform public.delete_message(p_message_id);
    return;
  end if;
  update rowmate.messages set state = 'shown' where id = p_message_id returning * into v_message;
  update rowmate.reports set reviewed_at = now() where message_id = p_message_id and reviewed_at is null;
  perform rowmate.log_action(v_me, 'keep-message', v_message.identity_id, p_message_id);
  perform rowmate.tell_message_changed(v_message);
end
$$;

-- A mute applies to the person but only ever talks about the name it was put
-- on. Muting another name of the same person works the same as the first time,
-- so nothing gives away that two names belong together.
create function public.mute_person(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
  v_account_id uuid;
begin
  select account_id into v_account_id from rowmate.identities where id = p_identity_id and class_id = p_class_id;
  if v_account_id is null then
    perform rowmate.refuse('That person isn''t in this class.');
  elsif v_account_id = v_me.id then
    perform rowmate.refuse('That''s you.');
  end if;
  insert into rowmate.mutes (class_id, identity_id, account_id) values (p_class_id, p_identity_id, v_account_id)
  on conflict do nothing;
  if found then
    perform rowmate.log_action(v_me, 'mute', p_identity_id);
    perform rowmate.tell_person(v_account_id, 'class');
  end if;
end
$$;

create function public.unmute_person(p_class_id uuid, p_identity_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
  v_account_id uuid;
begin
  update rowmate.mutes set lifted_at = now()
  where class_id = p_class_id and identity_id = p_identity_id and lifted_at is null
  returning account_id into v_account_id;
  if v_account_id is not null then
    perform rowmate.log_action(v_me, 'unmute', p_identity_id);
    perform rowmate.tell_person(v_account_id, 'class');
  end if;
end
$$;

-- Pauses every chat in the class, groups included, for an exam. Null ends it.
create function public.pause_chat(p_class_id uuid, p_minutes integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
begin
  if p_minutes is not null and p_minutes not between 1 and 480 then
    perform rowmate.refuse('A pause can last up to 8 hours.');
  end if;
  update rowmate.classes set paused_until = now() + make_interval(mins => p_minutes) where id = p_class_id;
  perform rowmate.log_action(v_me, case when p_minutes is null then 'resume-chat' else 'pause-chat' end,
    p_detail => p_minutes::text);
  perform rowmate.tell_class(p_class_id, 'class');
end
$$;

create function public.set_class_chat(p_class_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
begin
  update rowmate.classes set chat_on = p_on where id = p_class_id and chat_on <> p_on;
  if found then
    perform rowmate.log_action(v_me, case when p_on then 'chat-on' else 'chat-off' end);
    perform rowmate.tell_class(p_class_id, 'class');
  end if;
end
$$;

create function public.replace_link(p_class_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
  v_link text;
begin
  update rowmate.classes set link = rowmate.new_link() where id = p_class_id returning link into v_link;
  perform rowmate.log_action(v_me, 'replace-link');
  perform rowmate.tell_class(p_class_id, 'class');
  return v_link;
end
$$;

create function public.save_class_details(
  p_class_id uuid, p_name text, p_room text, p_meets text, p_endings text[], p_places text[]
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_owner(p_class_id);
begin
  update rowmate.classes set
    name = rowmate.check_text(p_name, 80, false, 'Give the class a name, such as Biology 101.'),
    room = rowmate.check_optional_text(p_room, 60),
    meets = rowmate.check_optional_text(p_meets, 60)
  where id = p_class_id;
  perform rowmate.save_endings(p_class_id, p_endings);
  perform rowmate.save_places(p_class_id, p_places);
  perform rowmate.log_action(v_me, 'save-details');
  perform rowmate.tell_class(p_class_id, 'class');
end
$$;

-- Reported messages that the caller may review. Their own are left out without
-- a word.
create function rowmate.reports_for(p_me rowmate.accounts_in_class) returns setof rowmate.messages
language sql stable set search_path = ''
as $$
  select m.* from rowmate.messages as m join rowmate.identities as i on i.id = m.identity_id
  where m.class_id = (p_me).class_id and i.account_id <> (p_me).id
    and exists (select from rowmate.reports where message_id = m.id and reviewed_at is null)
$$;

create function public.get_class_settings(p_class_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
begin
  return jsonb_build_object(
    'endings', (select jsonb_agg(domain order by domain) from rowmate.class_domains where class_id = p_class_id),
    'places', (select jsonb_agg(name order by position) from rowmate.meeting_places where class_id = p_class_id),
    -- How many reports and why, never from whom.
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'messageId', m.id,
        'author', rowmate.identity_json(m.identity_id),
        'text', m.body,
        'sentAt', rowmate.to_ms(m.sent_at),
        'inGroup', m.group_id is not null,
        'isHidden', m.state = 'hidden',
        'reasons', (
          select jsonb_object_agg(reason, n) from (
            select reason, count(*) as n from rowmate.reports
            where message_id = m.id and reviewed_at is null group by reason
          ) as counted
        )
      ) order by m.seq)
      from rowmate.reports_for(v_me) as m
    ), '[]'),
    'muted', coalesce((
      select jsonb_agg(rowmate.identity_json(identity_id) order by created_at)
      from rowmate.mutes where class_id = p_class_id and lifted_at is null
    ), '[]'),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'at', rowmate.to_ms(l.done_at), 'by', case when l.account_id = v_me.id then 'you' else a.role end,
        'action', l.action, 'about', i.name, 'detail', l.detail
      ) order by l.id desc)
      from (select * from rowmate.action_log where class_id = p_class_id order by id desc limit 50) as l
      left join rowmate.accounts_in_class as a on a.id = l.account_id
      left join rowmate.identities as i on i.id = l.identity_id
    ), '[]')
  );
end
$$;
