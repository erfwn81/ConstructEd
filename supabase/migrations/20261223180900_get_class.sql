-- Everything a class screen shows, except messages. This function decides what
-- one person may know about their class, so read it first when you check the
-- app's privacy. It sends identity ids and never account or user ids.

create function rowmate.seats_json(p_group rowmate.groups, p_me_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
    'identity', rowmate.identity_json(m.identity_id),
    'isMe', m.account_id = p_me_id,
    'getsIt', m.gets_it,
    -- Real names only after everyone agreed, and only here.
    'realName', case when (p_group).names_shown_at is not null then (
      select real_name from rowmate.reveal_votes where group_id = m.group_id and account_id = m.account_id
    ) end
  ) order by m.identity_id)
  from rowmate.group_members as m
  where m.group_id = (p_group).id and (
    m.answer = 'yes'
    -- While a group gathers, its suggested seats are all shown the same way.
    -- Nobody is told who has answered.
    or (m.answer = 'waiting' and ((p_group).status = 'gathering' or m.account_id = p_me_id))
  )
$$;

create function rowmate.group_json(p_group rowmate.groups, p_me_id uuid, p_time_zone text) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', (p_group).id,
    'topic', (select label from rowmate.topics where id = (p_group).topic_id),
    'status', (p_group).status,
    'seats', rowmate.seats_json(p_group, p_me_id),
    'sharedTimes', (p_group).shared_times,
    'meeting', (
      select jsonb_build_object(
        'id', m.id,
        'option', jsonb_build_object(
          'freeTime', m.slot, 'date', m.meets_on, 'time', to_char(m.meets_at, 'HH24:MI'), 'place', m.place
        ),
        'isSet', m.is_set,
        'isOver', rowmate.meeting_is_over(m, p_time_zone),
        'iSaidYes', exists (
          select from rowmate.meeting_answers where meeting_id = m.id and account_id = p_me_id
        )
      )
      from rowmate.meeting_of((p_group).id) as m where m.id is not null and (p_group).status = 'open'
    ),
    -- Whether names are shown and what the caller said. Nothing about how the
    -- others voted ever leaves the server.
    'names', jsonb_build_object(
      'shown', (p_group).names_shown_at is not null,
      'iAgreed', exists (
        select from rowmate.reveal_votes where group_id = (p_group).id and account_id = p_me_id
      )
    )
  )
$$;

create function public.get_class(p_class_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_class rowmate.classes;
  v_identity rowmate.identities := rowmate.my_identity(v_me);
begin
  select * into v_class from rowmate.classes where id = p_class_id;
  return jsonb_build_object(
    'course', jsonb_build_object(
      'id', v_class.id,
      'name', v_class.name,
      'room', v_class.room,
      'when', v_class.meets,
      'people', (select count(*) from rowmate.accounts_in_class where class_id = p_class_id)
    ),
    'link', v_class.link,
    'role', v_me.role,
    'chatOn', v_class.chat_on,
    'pausedUntil', case when rowmate.is_paused(v_class) then rowmate.to_ms(v_class.paused_until) end,
    'iAmMuted', rowmate.is_muted(v_me.id),
    'reportsToReview', case when rowmate.looks_after(v_me) then (select count(*) from rowmate.reports_for(v_me)) end,
    'me', rowmate.identity_json(v_identity.id) || jsonb_build_object(
      'freeTimes', array(
        select slot from rowmate.free_times where account_id = v_me.id
        order by array_position(array['mon-day', 'mon-eve', 'tue-day', 'tue-eve', 'wed-day', 'wed-eve',
          'thu-day', 'thu-eve', 'fri-day', 'fri-eve'], slot)
      ),
      'realName', coalesce(v_me.real_name, case when v_identity.kind = 'real' then v_identity.name end, '')
    ),
    -- Without the ones the caller reported.
    'topics', coalesce((
      select jsonb_agg(topic order by i)
      from jsonb_array_elements(rowmate.lit_topics(p_class_id)) with ordinality as lit (topic, i)
      where not exists (
        select from rowmate.topic_reports where topic_id = (topic ->> 'id')::uuid and reporter_id = v_me.id
      )
    ), '[]'),
    'firstDay', rowmate.first_day_count(p_class_id),
    'taps', (
      select jsonb_build_object(
        'lost', (max(jsonb_build_object('topicId', t.id, 'label', t.label)::text) filter (where s.kind = 'lost'))::jsonb,
        'gets', (max(jsonb_build_object('topicId', t.id, 'label', t.label)::text) filter (where s.kind = 'gets'))::jsonb,
        'firstDay', coalesce(bool_or(s.kind = 'first-day'), false)
      )
      from rowmate.active_signals as s left join rowmate.topics as t on t.id = s.topic_id
      where s.account_id = v_me.id
    ),
    'suggestion', (
      select jsonb_build_object(
        'id', g.id,
        'topic', (select label from rowmate.topics where id = g.topic_id),
        'seats', rowmate.seats_json(g, v_me.id),
        'sharedTimes', g.shared_times
      )
      from rowmate.groups as g join rowmate.group_members as m on m.group_id = g.id
      where m.account_id = v_me.id and m.answer = 'waiting' and rowmate.seat_is_open(g)
      order by g.created_at limit 1
    ),
    'groups', coalesce((
      select jsonb_agg(rowmate.group_json(g, v_me.id, v_class.time_zone) order by g.created_at desc)
      from rowmate.groups as g join rowmate.group_members as m on m.group_id = g.id
      where m.account_id = v_me.id and m.answer = 'yes'
        and (g.status = 'open' or (g.status = 'gathering' and g.answer_by > now()))
    ), '[]'),
    -- Only the names the caller blocked, not other names of the same people.
    'blocked', coalesce((
      select jsonb_agg(rowmate.identity_json(identity_id) order by created_at)
      from rowmate.blocks where blocker_id = v_me.id
    ), '[]')
  );
end
$$;
