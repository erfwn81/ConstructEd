-- Two emails: one when a group forms, and one when its meeting is set. The
-- database only says who should get one and about what. The Edge Functions
-- write and send them, and everything else works without them.

create function rowmate.plan_group_email() returns trigger
language plpgsql set search_path = ''
as $$
begin
  insert into rowmate.emails (account_id, group_id) values (new.account_id, new.group_id) on conflict do nothing;
  return null;
end
$$;
create trigger plan_email after insert on rowmate.group_members
  for each row when (new.answer = 'waiting') execute function rowmate.plan_group_email();

create function rowmate.plan_meeting_emails() returns trigger
language plpgsql set search_path = ''
as $$
begin
  insert into rowmate.emails (account_id, group_id, meeting_id)
  select account_id, new.group_id, new.id from rowmate.group_members
  where group_id = new.group_id and answer = 'yes'
  on conflict do nothing;
  return null;
end
$$;
create trigger plan_emails after update of is_set on rowmate.meetings
  for each row when (new.is_set and not old.is_set) execute function rowmate.plan_meeting_emails();

-- The emails of one class that should go out now. Only the server may call
-- this, because the answer has addresses in it. An email that nobody confirms
-- is handed out again after a minute, and three times at most.
create function public.take_emails(p_class_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_emails jsonb;
begin
  -- Everyone who gets an email also gets a link that turns them off.
  insert into rowmate.email_settings (user_id)
  select distinct a.user_id
  from rowmate.emails as e join rowmate.accounts_in_class as a on a.id = e.account_id
  where a.class_id = p_class_id and e.sent_at is null
  on conflict do nothing;

  with due as materialized (
    select e.id
    from rowmate.emails as e
    join rowmate.accounts_in_class as a on a.id = e.account_id
    join rowmate.email_settings as s on s.user_id = a.user_id
    join rowmate.groups as g on g.id = e.group_id
    join rowmate.group_members as m on m.group_id = e.group_id and m.account_id = e.account_id
    where a.class_id = p_class_id and not s.is_off
      and e.sent_at is null and e.tries < 3 and (e.taken_at is null or e.taken_at < now() - interval '1 minute')
      -- Old news helps nobody, and neither does news about something that is over.
      and e.made_at > now() - interval '2 hours'
      and case
        when e.meeting_id is null then m.answer = 'waiting' and rowmate.seat_is_open(g)
        else m.answer = 'yes' and exists (select from rowmate.coming_meeting(g.id) as c where c.id = e.meeting_id)
      end
      and (
        select count(*) from rowmate.emails
        where account_id = e.account_id and sent_at > now() - interval '1 day'
      ) < 6
    order by e.made_at limit 50
    for update of e skip locked
  ),
  taken as (
    update rowmate.emails as e set taken_at = now(), tries = e.tries + 1
    from due where e.id = due.id returning e.*
  )
  select jsonb_agg(jsonb_build_object(
    'id', t.id,
    'to', u.email,
    'classId', a.class_id,
    'groupId', t.group_id,
    'meeting', (
      select jsonb_build_object('date', meets_on, 'time', to_char(meets_at, 'HH24:MI'), 'place', place)
      from rowmate.meetings where id = t.meeting_id
    ),
    'offCode', s.off_code
  ) order by t.made_at) into v_emails
  from taken as t
  join rowmate.accounts_in_class as a on a.id = t.account_id
  join auth.users as u on u.id = a.user_id
  join rowmate.email_settings as s on s.user_id = a.user_id;
  return coalesce(v_emails, '[]');
end
$$;

create function public.emails_sent(p_class_id uuid, p_ids uuid[]) returns void
language sql security definer set search_path = ''
as $$
  update rowmate.emails as e set sent_at = now()
  from rowmate.accounts_in_class as a
  where e.id = any (p_ids) and a.id = e.account_id and a.class_id = p_class_id
$$;

-- For the link in every email. It works without signing in, and does nothing
-- but turn emails off.
create function public.turn_emails_off(p_code text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update rowmate.email_settings set is_off = true where off_code = p_code;
  if not found then
    perform rowmate.refuse('This link doesn''t work. Sign in and turn emails off in the settings of any class.');
  end if;
end
$$;

-- The same switch for someone who is signed in. It counts for all their classes.
create function public.set_emails(p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := rowmate.my_email();
begin
  insert into rowmate.email_settings (user_id, is_off) values ((select rowmate.my_user_id()), not p_on)
  on conflict (user_id) do update set is_off = excluded.is_off;
end
$$;
