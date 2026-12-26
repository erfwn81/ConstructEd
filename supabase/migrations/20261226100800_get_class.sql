-- Everything a class screen shows, except messages, now with open groups,
-- private chats, tags and teachers. This function decides what one person may
-- know about their class, so read it first when you check the app's privacy.
-- It sends identity ids and never account or user ids.

create or replace function rowmate.seats_json(p_group rowmate.groups, p_me_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
    'identity', rowmate.identity_json(m.identity_id),
    'isMe', m.account_id = p_me_id,
    'getsIt', m.gets_it,
    'tags', rowmate.shown_tags(m.identity_id),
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

create or replace function public.get_class(p_class_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_class rowmate.classes;
  v_identity rowmate.identities := rowmate.my_identity(v_me);
  v_for_all jsonb;
begin
  select * into v_class from rowmate.classes where id = p_class_id;
  v_for_all := jsonb_build_object(
    'course', jsonb_build_object(
      'id', v_class.id,
      'name', v_class.name,
      'room', v_class.room,
      'when', v_class.meets,
      -- Every seat is a student.
      'people', (select count(*) from rowmate.accounts_in_class where class_id = p_class_id and role <> 'teacher')
    ),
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
      'realName', coalesce(v_me.real_name, case when v_identity.kind <> 'nickname' then v_identity.name end, ''),
      'tags', array(
        select t.tag from rowmate.tags as t left join rowmate.tag_choices as c on c.tag = t.tag
        where t.identity_id = v_identity.id order by c.position nulls first, t.tag
      ),
      'emailsOn', not exists (
        select from rowmate.email_settings where user_id = v_me.user_id and is_off
      ),
      'privateIsOn', v_me.private_off_at is null
    ),
    -- Only the names the caller blocked, not other names of the same people.
    'blocked', coalesce((
      select jsonb_agg(rowmate.identity_json(identity_id) order by created_at)
      from rowmate.blocks where blocker_id = v_me.id
    ), '[]')
  );

  if v_me.role = 'teacher' then
    -- The class chat and nothing else, not even that there is anything else.
    return v_for_all || jsonb_build_object(
      'link', null, 'topics', '[]'::jsonb, 'firstDay', null,
      'taps', jsonb_build_object('lost', null, 'gets', null, 'firstDay', false),
      'suggestion', null, 'groups', '[]'::jsonb, 'openGroups', '[]'::jsonb, 'privateChats', '[]'::jsonb,
      'helping', '[]'::jsonb
    );
  end if;

  return v_for_all || jsonb_build_object(
    'link', v_class.link,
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
    'openGroups', rowmate.open_groups_json(v_me),
    'privateChats', rowmate.private_chats_json(v_me),
    -- The names under which the owner asked the caller to help.
    'helping', coalesce((
      select jsonb_agg(
        rowmate.identity_json(identity_id) || jsonb_build_object('accepted', accepted_at is not null) order by asked_at
      )
      from rowmate.helpers where account_id = v_me.id
    ), '[]')
  );
end
$$;

-- The settings for whoever looks after the class. A helper gets the part they
-- can act on. The rest is for the owner alone.
create or replace function public.get_class_settings(p_class_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_looking_after(p_class_id);
begin
  return jsonb_build_object(
    -- How many reports and why, never from whom.
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'messageId', m.id,
        'author', rowmate.identity_json(m.identity_id),
        'text', m.body,
        'sentAt', rowmate.to_ms(m.sent_at),
        'where', case
          when m.group_id is not null then 'group' when m.private_chat_id is not null then 'private' else 'class'
        end,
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
        'id', l.id,
        'at', rowmate.to_ms(l.done_at),
        'by', case when l.account_id = v_me.id then 'you' when l.as_helper then 'helper' else 'owner' end,
        -- The name a helper was asked by. Who the owner is stays out of it.
        'helper', helper.name,
        'action', l.action, 'about', i.name, 'detail', l.detail
      ) order by l.id desc)
      from (select * from rowmate.action_log where class_id = p_class_id order by id desc limit 50) as l
      left join rowmate.identities as i on i.id = l.identity_id
      left join rowmate.identities as helper on helper.id = l.by_identity_id
    ), '[]'),
    'forOwner', case when v_me.role = 'owner' then jsonb_build_object(
      'endings', (select jsonb_agg(domain order by domain) from rowmate.class_domains where class_id = p_class_id),
      'places', (select jsonb_agg(name order by position) from rowmate.meeting_places where class_id = p_class_id),
      'helpers', coalesce((
        select jsonb_agg(
          rowmate.identity_json(identity_id) || jsonb_build_object('accepted', accepted_at is not null)
          order by asked_at
        )
        from rowmate.helpers where class_id = p_class_id
      ), '[]'),
      'teachers', coalesce((
        select jsonb_agg(rowmate.identity_json(id) order by created_at)
        from rowmate.identities where class_id = p_class_id and kind = 'teacher'
      ), '[]'),
      -- Addresses that the owner typed. They are gone once the teacher joins.
      'invitations', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'link', link) order by invited_at)
        from rowmate.teacher_invitations where class_id = p_class_id
      ), '[]')
    ) end
  );
end
$$;
