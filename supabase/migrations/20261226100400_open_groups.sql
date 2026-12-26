-- Open groups that a student can join without being asked. Classmates see the
-- topic, how many are in it and when it meets, and never who is in it.

-- What a group looks like from the outside. A seat that is still held for
-- someone who was asked doesn't count as free.
create view rowmate.groups_with_room as
select g.*, seats.taken
from rowmate.groups as g cross join lateral (
  select count(*) filter (where m.answer = 'yes') as taken,
    count(*) filter (where m.answer = 'yes' or (m.answer = 'waiting' and g.answer_by > now())) as held
  from rowmate.group_members as m where m.group_id = g.id
) as seats
where g.status = 'open' and seats.held < 4
  -- Names are for the people who agreed to show them to each other.
  and g.names_shown_at is null
  -- Older ones have found their rhythm, or gone quiet.
  and g.opened_at > now() - interval '14 days'
  and not exists (select from rowmate.topics where id = g.topic_id and taken_down_at is not null);
revoke all on rowmate.groups_with_room from public, anon, authenticated, service_role;

-- The meeting a group has agreed on and not had yet, or nothing.
create function rowmate.coming_meeting(p_group_id uuid) returns setof rowmate.meetings
language sql stable set search_path = ''
as $$
  select m.* from rowmate.meeting_of(p_group_id) as m
  join rowmate.groups as g on g.id = m.group_id join rowmate.classes as c on c.id = g.class_id
  where m.is_set and not rowmate.meeting_is_over(m, c.time_zone)
$$;

create function rowmate.my_free_times(p_me_id uuid) returns text[]
language sql stable set search_path = ''
return array(select slot from rowmate.free_times where account_id = p_me_id);

-- The groups on one student's list. A block doesn't change it. If it did,
-- someone could block one name after the other, watch which groups go away, and
-- learn who sits where, or that two names are the same person.
create function rowmate.groups_to_join(p_me rowmate.accounts_in_class) returns setof rowmate.groups_with_room
language sql stable set search_path = ''
as $$
  select g.* from rowmate.groups_with_room as g
  cross join lateral (select rowmate.my_free_times((p_me).id) as times) as mine
  where g.class_id = (p_me).class_id
    and not rowmate.is_muted((p_me).id)
    -- Free when the group is. Someone who hasn't said when sees them all.
    and (cardinality(mine.times) = 0 or (
      g.shared_times && mine.times
      and not exists (select from rowmate.coming_meeting(g.id) as m where m.slot <> all (mine.times))
    ))
    and not exists (
      select from rowmate.topic_reports where topic_id = g.topic_id and reporter_id = (p_me).id
    )
    -- Not in it, not asked and not gone from it. Whoever said no may think again.
    and not exists (
      select from rowmate.group_members where group_id = g.id and account_id = (p_me).id and answer <> 'no'
    )
    -- One group per topic at a time.
    and not exists (
      select from rowmate.group_members as m join rowmate.groups as other on other.id = m.group_id
      where m.account_id = (p_me).id and other.topic_id is not distinct from g.topic_id and (
        (m.answer = 'yes' and other.status in ('gathering', 'open'))
        or (m.answer = 'waiting' and rowmate.seat_is_open(other))
      )
    )
    and not exists (select from rowmate.turned_away where group_id = g.id and account_id = (p_me).id)
$$;

create function rowmate.open_groups_json(p_me rowmate.accounts_in_class) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id,
    'topic', (select label from rowmate.topics where id = g.topic_id),
    'taken', g.taken,
    'sharedTimes', case when cardinality(mine.times) = 0 then g.shared_times else array(
      select slot from unnest(g.shared_times) with ordinality as shared (slot, i)
      where slot = any (mine.times) order by i
    ) end,
    'someoneGetsIt', exists (
      select from rowmate.group_members where group_id = g.id and answer = 'yes' and gets_it
    ),
    -- When, but not where. The place is for the people who go there.
    'meets', (
      select jsonb_build_object('date', m.meets_on, 'time', to_char(m.meets_at, 'HH24:MI'))
      from rowmate.coming_meeting(g.id) as m
    )
  ) order by g.opened_at desc, g.id), '[]')
  from rowmate.groups_to_join(p_me) as g
  cross join lateral (select rowmate.my_free_times((p_me).id) as times) as mine
$$;

-- Everything about taps and groups that the whole class can see. The class
-- gets a live event only when this changes.
create or replace function rowmate.shown_counts(p_class_id uuid) returns jsonb
language sql stable set search_path = ''
return jsonb_build_array(
  rowmate.lit_topics(p_class_id),
  rowmate.first_day_count(p_class_id),
  (
    select jsonb_agg(jsonb_build_array(
      g.id, g.taken, g.shared_times, (select id from rowmate.coming_meeting(g.id))
    ) order by g.id)
    from rowmate.groups_with_room as g where g.class_id = p_class_id
  )
);

-- True when the caller is in. False when the group can't be joined any more,
-- because it filled up or closed, or because of a block. Nothing says which.
create function public.join_open_group(p_group_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class;
  v_group rowmate.groups;
  v_meeting rowmate.meetings;
  v_identity_id uuid;
  v_times text[];
  v_before jsonb;
begin
  select * into v_group from rowmate.groups where id = p_group_id;
  v_me := rowmate.me_as_student(v_group.class_id);
  perform rowmate.lock_class(v_me.class_id);
  if rowmate.is_muted(v_me.id) then
    perform rowmate.refuse('You''re muted in this class, so you can''t join a group right now.');
  elsif not exists (select from rowmate.groups_to_join(v_me) as g where g.id = p_group_id) then
    return false;
  elsif exists (
    select from rowmate.group_members as m join rowmate.blocks as b
      on (b.blocker_id = v_me.id and b.blocked_id = m.account_id)
      or (b.blocker_id = m.account_id and b.blocked_id = v_me.id)
    where m.group_id = p_group_id and m.answer in ('yes', 'waiting')
  ) then
    -- Gone from this list for good, so that nobody can try again with another
    -- name blocked and compare.
    insert into rowmate.turned_away (group_id, account_id) values (p_group_id, v_me.id);
    return false;
  end if;
  v_before := rowmate.shown_counts(v_me.class_id);
  v_identity_id := (rowmate.my_identity(v_me)).id;
  v_times := rowmate.my_free_times(v_me.id);

  if cardinality(v_times) > 0 then
    update rowmate.groups set shared_times = array(
      select slot from unnest(shared_times) with ordinality as shared (slot, i) where slot = any (v_times) order by i
    ) where id = p_group_id;
  end if;
  select * into v_group from rowmate.groups where id = p_group_id;

  insert into rowmate.group_members (group_id, account_id, identity_id, gets_it, answer, reads_from) values (
    p_group_id, v_me.id, v_identity_id,
    exists (
      select from rowmate.active_signals where account_id = v_me.id and kind = 'gets' and topic_id = v_group.topic_id
    ),
    'yes', rowmate.reads_from_now(v_me.class_id, p_group_id)
  )
  on conflict (group_id, account_id) do update set
    identity_id = excluded.identity_id, gets_it = excluded.gets_it, answer = 'yes', reads_from = excluded.reads_from;
  insert into rowmate.messages (class_id, group_id, identity_id, body, state)
  values (v_me.class_id, p_group_id, v_identity_id, '', 'joined');

  -- The others agreed to show their names to each other, not to someone new.
  delete from rowmate.reveal_votes where group_id = p_group_id;

  select * into v_meeting from rowmate.meeting_of(p_group_id);
  if exists (select from rowmate.coming_meeting(p_group_id)) then
    -- The list said when the group meets, so joining is a yes to that.
    insert into rowmate.meeting_answers (meeting_id, account_id) values (v_meeting.id, v_me.id);
  elsif not v_meeting.is_set and v_meeting.slot <> all (v_group.shared_times) then
    perform rowmate.suggest_meeting(v_group, v_meeting.round + 1);
  end if;

  delete from rowmate.signals where account_id = v_me.id and topic_id is not distinct from v_group.topic_id;
  perform rowmate.tell_group(p_group_id, 'group');
  perform rowmate.tell_counts_changed(v_me.class_id, v_before);
  return true;
end
$$;

-- ---------------------------------------------------------------------------
-- What the older functions do now also changes the list of open groups.

create or replace function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
  v_class_id uuid := (select class_id from rowmate.groups where id = p_group_id);
  v_before jsonb := rowmate.shown_counts(v_class_id);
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
  perform rowmate.tell_counts_changed(v_class_id, v_before);
end
$$;

create or replace function public.answer_meeting(p_group_id uuid, p_meeting_id uuid, p_answer text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
  v_meeting rowmate.meetings := rowmate.meeting_of(p_group_id);
  v_group rowmate.groups;
  v_is_over boolean;
  v_before jsonb;
begin
  select * into v_group from rowmate.groups where id = p_group_id;
  v_before := rowmate.shown_counts(v_group.class_id);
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
    perform rowmate.tell_counts_changed(v_group.class_id, v_before);
  end if;
end
$$;

create or replace function public.agree_to_names(p_group_id uuid, p_real_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_seat rowmate.group_members := rowmate.my_open_seat(p_group_id);
  v_class_id uuid;
  v_name text;
  v_before jsonb;
begin
  if exists (select from rowmate.groups where id = p_group_id and names_shown_at is not null) then
    return;
  elsif p_real_name is null then
    delete from rowmate.reveal_votes where group_id = p_group_id and account_id = v_seat.account_id;
    return;
  end if;

  v_name := rowmate.check_real_name(p_real_name);
  update rowmate.accounts_in_class set real_name = v_name where id = v_seat.account_id
  returning class_id into v_class_id;
  insert into rowmate.reveal_votes (group_id, account_id, real_name) values (p_group_id, v_seat.account_id, v_name)
  on conflict (group_id, account_id) do update set real_name = excluded.real_name;

  if not exists (
    select from rowmate.group_members as m
    where m.group_id = p_group_id and m.answer = 'yes' and not exists (
      select from rowmate.reveal_votes as v where v.group_id = p_group_id and v.account_id = m.account_id
    )
  ) then
    v_before := rowmate.shown_counts(v_class_id);
    update rowmate.groups set names_shown_at = now() where id = p_group_id;
    perform rowmate.tell_group(p_group_id, 'group');
    perform rowmate.tell_counts_changed(v_class_id, v_before);
  end if;
end
$$;

-- Tags now help to put first-day groups together. The rest is as before.
create or replace function public.matching_input(p_class_id uuid) returns jsonb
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
    select a.id, rowmate.my_free_times(a.id) as times, array(
      select lower(t.tag) from rowmate.tags as t join rowmate.identities as i on i.id = t.identity_id
      where i.account_id = a.id and i.is_current
    ) as tags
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
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'freeTimes', times, 'tags', tags)) from looking
    ), '[]'),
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
