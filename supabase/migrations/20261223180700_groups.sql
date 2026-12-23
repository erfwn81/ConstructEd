-- Small groups: answering a suggestion, agreeing on a meeting and showing names.

-- The next option for a group that has already asked for another one p_round
-- times. The same order as suggestMeeting in src/core/meeting.ts.
create function rowmate.meeting_option(
  p_shared_times text[], p_places text[], p_time_zone text, p_round integer, p_now timestamptz
) returns table (slot text, meets_on date, meets_at time, place text)
language sql stable set search_path = ''
as $$
  with local as (
    select at::date as today, extract(hour from at)::int * 60 + extract(minute from at)::int as minutes,
      extract(dow from at)::int as weekday
    from (select p_now at time zone p_time_zone as at) as clock
  ),
  starts as (
    select t.slot, s.choice, s.starts_at,
      (array_position(array['mon', 'tue', 'wed', 'thu', 'fri'], left(t.slot, 3)) - local.weekday + 7) % 7 as days,
      -- Nobody can drop everything, so a meeting is at least two hours off.
      extract(hour from s.starts_at) * 60 + extract(minute from s.starts_at) < local.minutes + 120 as is_too_soon,
      local.today
    from unnest(p_shared_times) as t (slot)
    join (values
      ('day', 0, time '12:30'), ('day', 1, time '15:00'), ('eve', 0, time '18:00'), ('eve', 1, time '19:30')
    ) as s (part, choice, starts_at) on s.part = right(t.slot, 3)
    cross join local
  ),
  options as (
    select starts.slot,
      today + days + case when days = 0 and is_too_soon then 7 else 0 end as meets_on,
      starts_at as meets_at, p.place, p.i, starts.choice
    from starts cross join unnest(p_places) with ordinality as p (place, i)
  )
  select o.slot, o.meets_on, o.meets_at, o.place
  from options as o order by o.i, o.choice, o.meets_on, o.meets_at
  limit 1 offset p_round % greatest((select count(*) from options), 1)
$$;

create function rowmate.suggest_meeting(p_group rowmate.groups, p_round integer) returns void
language sql set search_path = ''
as $$
  insert into rowmate.meetings (group_id, round, slot, meets_on, meets_at, place)
  select (p_group).id, p_round, o.slot, o.meets_on, o.meets_at, o.place
  from rowmate.classes as c, rowmate.meeting_option(
    (p_group).shared_times,
    array(select name from rowmate.meeting_places where class_id = c.id order by position),
    c.time_zone, p_round, now()
  ) as o
  where c.id = (p_group).class_id
$$;

create function rowmate.meeting_of(p_group_id uuid) returns rowmate.meetings
language sql stable set search_path = ''
as $$ select * from rowmate.meetings where group_id = p_group_id order by round desc limit 1 $$;

create function rowmate.meeting_is_over(p_meeting rowmate.meetings, p_time_zone text) returns boolean
language sql stable set search_path = ''
return ((p_meeting).meets_on + (p_meeting).meets_at) at time zone p_time_zone
  + case when (p_meeting).is_set then interval '2 hours' else interval '0' end < now();

create function rowmate.joined_count(p_group_id uuid) returns bigint
language sql stable set search_path = ''
as $$ select count(*) from rowmate.group_members where group_id = p_group_id and answer = 'yes' $$;

-- Sets the meeting once everyone in the group has said yes.
create function rowmate.settle_meeting(p_group_id uuid) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_meeting rowmate.meetings := rowmate.meeting_of(p_group_id);
begin
  if v_meeting.id is null or v_meeting.is_set or exists (
    select from rowmate.group_members as m
    where m.group_id = p_group_id and m.answer = 'yes' and not exists (
      select from rowmate.meeting_answers as a where a.meeting_id = v_meeting.id and a.account_id = m.account_id
    )
  ) then
    return false;
  end if;
  update rowmate.meetings set is_set = true where id = v_meeting.id;
  return true;
end
$$;

-- Decides what an answer means for the group: it opens once three people are
-- in, and closes once three no longer can be.
create function rowmate.settle_group(p_group_id uuid, p_accepted boolean) returns void
language plpgsql set search_path = ''
as $$
declare
  v_group rowmate.groups;
  v_joined bigint := rowmate.joined_count(p_group_id);
  v_possible bigint;
  v_before jsonb;
begin
  select * into v_group from rowmate.groups where id = p_group_id;
  select count(*) into v_possible from rowmate.group_members
  where group_id = p_group_id and answer in ('yes', 'waiting');
  v_before := rowmate.shown_counts(v_group.class_id);

  if v_group.status = 'gathering' and v_possible < 3 then
    update rowmate.groups set status = 'closed' where id = p_group_id;
  elsif v_group.status = 'gathering' and v_joined >= 3 then
    update rowmate.groups set status = 'open', opened_at = now() where id = p_group_id;
    perform rowmate.suggest_meeting(v_group, 0);
  end if;

  -- People who have their group are no longer looking for one.
  if v_joined >= 3 then
    delete from rowmate.signals as s using rowmate.group_members as m
    where m.group_id = p_group_id and m.answer = 'yes' and s.account_id = m.account_id
      and s.topic_id is not distinct from v_group.topic_id;
  end if;
  -- The first and second yes change nothing that the others can see, so they
  -- get no live event about them.
  if not p_accepted or v_joined >= 3 then
    perform rowmate.tell_group(p_group_id, 'group');
  end if;
  perform rowmate.tell_counts_changed(v_group.class_id, v_before);
end
$$;

-- Whether a suggested seat is still there to take.
create function rowmate.seat_is_open(p_group rowmate.groups) returns boolean
language sql stable set search_path = ''
return (p_group).answer_by > now()
  and ((p_group).status = 'gathering' or ((p_group).status = 'open' and (p_group).names_shown_at is null));

create function public.answer_suggestion(p_group_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_seat(p_group_id);
  v_group rowmate.groups;
begin
  if p_accept is null then
    perform rowmate.refuse('Say whether you want to join.');
  end if;
  perform rowmate.lock_class(class_id) from rowmate.groups where id = p_group_id;
  v_seat := rowmate.my_seat(p_group_id);
  select * into v_group from rowmate.groups where id = p_group_id;
  if v_seat.answer <> 'waiting' or not rowmate.seat_is_open(v_group) then
    perform rowmate.refuse('That group is no longer waiting for you.');
  end if;
  update rowmate.group_members set answer = case when p_accept then 'yes' else 'no' end
  where group_id = p_group_id and account_id = v_seat.account_id;
  perform rowmate.settle_group(p_group_id, p_accept);
end
$$;

-- The caller's seat in an open group, holding the class still meanwhile.
create function rowmate.my_open_seat(p_group_id uuid) returns rowmate.group_members
language plpgsql set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_seat(p_group_id);
begin
  perform rowmate.lock_class(class_id) from rowmate.groups where id = p_group_id;
  v_seat := rowmate.my_seat(p_group_id);
  if v_seat.answer <> 'yes' or not exists (
    select from rowmate.groups where id = p_group_id and status = 'open'
  ) then
    perform rowmate.refuse('That can wait until the group is together.');
  end if;
  return v_seat;
end
$$;

create function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
begin
  update rowmate.group_members set answer = 'left'
  where group_id = p_group_id and account_id = v_seat.account_id;
  -- If the others had all said yes to names, showing them now would tell them
  -- who hadn't. So everyone is asked again.
  delete from rowmate.reveal_votes as v using rowmate.groups as g
  where v.group_id = p_group_id and g.id = p_group_id and g.names_shown_at is null;
  if rowmate.joined_count(p_group_id) < 2 then
    update rowmate.groups set status = 'closed' where id = p_group_id;
  else
    perform rowmate.settle_meeting(p_group_id);
  end if;
  perform rowmate.tell_group(p_group_id, 'group');
end
$$;

create function public.answer_meeting(p_group_id uuid, p_meeting_id uuid, p_answer text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
  v_meeting rowmate.meetings := rowmate.meeting_of(p_group_id);
  v_group rowmate.groups;
  v_is_over boolean;
begin
  select * into v_group from rowmate.groups where id = p_group_id;
  select rowmate.meeting_is_over(v_meeting, c.time_zone) into v_is_over
  from rowmate.classes as c where c.id = v_group.class_id;
  if v_meeting.id is distinct from p_meeting_id or (v_meeting.is_set and not v_is_over) then
    perform rowmate.refuse('The meeting changed while you were answering. Look again.');
  elsif p_answer = 'yes' and v_is_over then
    perform rowmate.refuse('That time has passed. Ask for another.');
  elsif p_answer is null or p_answer not in ('yes', 'another') then
    perform rowmate.refuse('Say yes, or ask for another time.');
  end if;

  if p_answer = 'another' then
    perform rowmate.suggest_meeting(v_group, v_meeting.round + 1);
    perform rowmate.tell_group(p_group_id, 'group');
    return;
  end if;
  insert into rowmate.meeting_answers (meeting_id, account_id) values (v_meeting.id, v_seat.account_id)
  on conflict do nothing;
  -- No live event until it is set: nobody is told who has answered so far.
  if rowmate.settle_meeting(p_group_id) then
    perform rowmate.tell_group(p_group_id, 'group');
  end if;
end
$$;

-- Says yes to showing names, or takes the yes back with null. It answers the
-- same way whatever the others have said, and tells them nothing until the
-- last yes.
create function public.agree_to_names(p_group_id uuid, p_real_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
  v_name text;
begin
  if exists (select from rowmate.groups where id = p_group_id and names_shown_at is not null) then
    return;
  elsif p_real_name is null then
    delete from rowmate.reveal_votes where group_id = p_group_id and account_id = v_seat.account_id;
    return;
  end if;

  v_name := rowmate.check_real_name(p_real_name);
  update rowmate.accounts_in_class set real_name = v_name where id = v_seat.account_id;
  insert into rowmate.reveal_votes (group_id, account_id, real_name) values (p_group_id, v_seat.account_id, v_name)
  on conflict (group_id, account_id) do update set real_name = excluded.real_name;

  if not exists (
    select from rowmate.group_members as m
    where m.group_id = p_group_id and m.answer = 'yes' and not exists (
      select from rowmate.reveal_votes as v where v.group_id = p_group_id and v.account_id = m.account_id
    )
  ) then
    update rowmate.groups set names_shown_at = now() where id = p_group_id;
    perform rowmate.tell_group(p_group_id, 'group');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Matching. Only the server's own Edge Function may call these. It runs
-- matchGroups from src/core and hands back account ids, never names.

-- Closes groups that ran out of time, and stops looking for people who never
-- answered.
create function rowmate.close_late_groups(p_class_id uuid) returns void
language plpgsql set search_path = ''
as $$
declare
  v_late uuid;
begin
  for v_late in
    select id from rowmate.groups where class_id = p_class_id and status = 'gathering' and answer_by <= now()
  loop
    delete from rowmate.signals as s using rowmate.group_members as m, rowmate.groups as g
    where g.id = v_late and m.group_id = v_late and m.answer = 'waiting'
      and s.account_id = m.account_id and s.topic_id is not distinct from g.topic_id;
    update rowmate.groups set status = 'closed' where id = v_late;
    perform rowmate.tell_group(v_late, 'group');
  end loop;
end
$$;

-- Whether someone is already holding a suggested seat.
create function rowmate.is_deciding(p_account_id uuid) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select from rowmate.group_members as m join rowmate.groups as g on g.id = m.group_id
    where m.account_id = p_account_id and rowmate.seat_is_open(g)
      and (m.answer = 'waiting' or (m.answer = 'yes' and g.status = 'gathering'))
  )
$$;

create function public.matching_input(p_class_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_before jsonb;
  v_result jsonb;
begin
  perform rowmate.lock_class(p_class_id);
  v_before := rowmate.shown_counts(p_class_id);
  perform rowmate.close_late_groups(p_class_id);
  perform rowmate.tell_counts_changed(p_class_id, v_before);

  with looking as materialized (
    select a.id, array(select slot from rowmate.free_times where account_id = a.id) as times
    from rowmate.accounts_in_class as a
    where a.class_id = p_class_id
      and exists (select from rowmate.active_signals where account_id = a.id)
      and exists (select from rowmate.free_times where account_id = a.id)
      and not rowmate.is_muted(a.id)
      and not rowmate.is_deciding(a.id)
  ),
  taps as materialized (
    select s.* from rowmate.active_signals as s join looking on looking.id = s.account_id
  ),
  -- Hold out two minutes for someone who gets it, so that the first three lost
  -- people don't leave without a helper who is about to tap.
  holding as materialized (
    select topic_id, min(tapped_at) + interval '2 minutes' as until, count(*) as lost
    from taps where kind = 'lost' group by topic_id having min(tapped_at) + interval '2 minutes' > now()
  )
  select jsonb_build_object(
    'seed', p_class_id || ' ' || (select count(*) from rowmate.groups where class_id = p_class_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'freeTimes', times)) from looking), '[]'),
    'lost', coalesce((select jsonb_agg(jsonb_build_object('personId', account_id, 'topicId', topic_id)) from taps where kind = 'lost'), '[]'),
    'helpers', coalesce((select jsonb_agg(jsonb_build_object('personId', account_id, 'topicId', topic_id)) from taps where kind = 'gets'), '[]'),
    'firstDay', coalesce((select jsonb_agg(account_id) from taps where kind = 'first-day'), '[]'),
    'blocks', coalesce((
      select jsonb_agg(jsonb_build_array(b.blocker_id, b.blocked_id))
      from rowmate.blocks as b
      join looking as one on one.id = b.blocker_id join looking as two on two.id = b.blocked_id
    ), '[]'),
    'turnedDown', coalesce((
      select jsonb_agg(array(select account_id from rowmate.group_members where group_id = g.id))
      from rowmate.groups as g
      where g.class_id = p_class_id and g.created_at > now() - interval '2 days' and (
        g.status = 'closed'
        or exists (select from rowmate.group_members where group_id = g.id and answer = 'no')
      )
    ), '[]'),
    'waitForHelper', coalesce((select jsonb_agg(topic_id) from holding), '[]'),
    'lookAgainInMs', (
      select ceil(extract(epoch from min(until) - now()) * 1000) from holding where lost >= 3
    )
  ) into v_result;
  return v_result;
end
$$;

-- Saves groups after checking every hard rule again, because taps may have
-- changed while the match was running. Says how many it could not use.
create function public.save_groups(p_class_id uuid, p_groups jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_item jsonb;
  v_topic_id uuid;
  v_members uuid[];
  v_shared text[];
  v_group_id uuid;
  v_saved integer := 0;
  v_skipped integer := 0;
begin
  perform rowmate.lock_class(p_class_id);
  for v_item in select * from jsonb_array_elements(p_groups) loop
    v_topic_id := (v_item ->> 'topicId')::uuid;
    v_members := array(select distinct id::uuid from jsonb_array_elements_text(v_item -> 'memberIds') as id);
    v_shared := array(
      select f.slot from rowmate.free_times as f where f.account_id = any (v_members)
      group by f.slot having count(*) = cardinality(v_members)
      order by array_position(array['mon-day', 'mon-eve', 'tue-day', 'tue-eve', 'wed-day', 'wed-eve',
        'thu-day', 'thu-eve', 'fri-day', 'fri-eve'], f.slot)
    );
    if cardinality(v_members) not between 3 and 4
      or cardinality(v_shared) = 0
      -- Everyone still wants this, is in the class, and holds no other seat.
      or cardinality(v_members) <> (
        select count(distinct s.account_id) from rowmate.active_signals as s
        where s.account_id = any (v_members) and s.class_id = p_class_id
          and s.topic_id is not distinct from v_topic_id
          and not rowmate.is_deciding(s.account_id) and not rowmate.is_muted(s.account_id)
      )
      -- A topic group needs someone who is lost.
      or (v_topic_id is not null and not exists (
        select from rowmate.active_signals
        where account_id = any (v_members) and topic_id = v_topic_id and kind = 'lost'
      ))
      or exists (
        select from rowmate.blocks where blocker_id = any (v_members) and blocked_id = any (v_members)
      )
    then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    insert into rowmate.groups (class_id, topic_id, shared_times) values (p_class_id, v_topic_id, v_shared)
    returning id into v_group_id;
    insert into rowmate.group_members (group_id, account_id, identity_id, gets_it)
    select v_group_id, i.account_id, i.id, exists (
      select from rowmate.active_signals as s
      where s.account_id = i.account_id and s.kind = 'gets' and s.topic_id = v_topic_id
    )
    from rowmate.identities as i where i.account_id = any (v_members) and i.is_current;
    perform rowmate.tell_group(v_group_id, 'group');
    v_saved := v_saved + 1;
  end loop;
  return jsonb_build_object('saved', v_saved, 'skipped', v_skipped);
end
$$;

-- Topics for the "does one of these mean the same?" list. A count under three
-- is left out here, so it never even reaches the Edge Function.
create function public.current_topics(p_class_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'lost', (
    select nullif(count(*), least(count(*), 2)) from rowmate.active_signals where topic_id = t.id and kind = 'lost'
  ))), '[]')
  from rowmate.topics as t where t.class_id = p_class_id and rowmate.is_current_topic(t)
$$;

-- The Edge Function asks this as the caller before it does anything for them.
create function public.am_in_class(p_class_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from rowmate.accounts_in_class where class_id = p_class_id and user_id = (select rowmate.my_user_id())
  )
$$;
