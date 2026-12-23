-- The three buttons. Raw taps never leave the server: only counts of three or
-- more people do, and only when the number that people can see has changed.

create view rowmate.active_signals as
select s.account_id, s.kind, s.topic_id, s.tapped_at, a.class_id
from rowmate.signals as s join rowmate.accounts_in_class as a on a.id = s.account_id
where s.tapped_at > now() - interval '24 hours';
revoke all on rowmate.active_signals from public, anon, authenticated, service_role;

create function rowmate.lit_topics(p_class_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'lost', lost) order by lost desc, label), '[]')
  from (
    select t.id, t.label, count(*) as lost
    from rowmate.active_signals as s join rowmate.topics as t on t.id = s.topic_id
    where s.class_id = p_class_id and s.kind = 'lost'
    group by t.id having count(*) >= 3
  ) as lit
$$;

create function rowmate.first_day_count(p_class_id uuid) returns bigint
language sql stable set search_path = ''
as $$
  select nullif(count(*), least(count(*), 2)) from rowmate.active_signals
  where class_id = p_class_id and kind = 'first-day'
$$;

-- Everything about taps that the whole class can see.
create function rowmate.shown_counts(p_class_id uuid) returns jsonb
language sql stable set search_path = ''
return jsonb_build_array(rowmate.lit_topics(p_class_id), rowmate.first_day_count(p_class_id));

-- Tells the class only if what it can see is different from before. A live
-- event for every tap would give away the first and second person.
create function rowmate.tell_counts_changed(p_class_id uuid, p_before jsonb) returns void
language plpgsql set search_path = ''
as $$
begin
  if rowmate.shown_counts(p_class_id) is distinct from p_before then
    perform rowmate.tell_class(p_class_id, 'class');
  end if;
end
$$;

-- A topic lasts as long as someone's tap on it, and at least a day.
create function rowmate.is_current_topic(p_topic rowmate.topics) returns boolean
language sql stable set search_path = ''
return p_topic.taken_down_at is null and (
  p_topic.created_at > now() - interval '24 hours'
  or exists (select from rowmate.active_signals where topic_id = p_topic.id)
);

create function rowmate.add_topic(p_me rowmate.accounts_in_class, p_text text) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_label text := regexp_replace(
    rowmate.check_text(p_text, 80, false, 'Say what lost you. One word is enough.'), '\s+', ' ', 'g');
  v_id uuid;
begin
  -- New words show up while others type, so they follow the rules of the chat.
  perform rowmate.check_may_write(p_me);
  if exists (
    select from rowmate.topics
    where class_id = (p_me).class_id and lower(label) = lower(v_label) and taken_down_at is not null
  ) then
    perform rowmate.refuse('Those words were taken down in this class. Say it another way.');
  end if;
  -- Two topics are never merged for the student, but two with the very same
  -- words would look like a mistake, so ask which one they mean.
  if exists (
    select from rowmate.topics as t
    where t.class_id = (p_me).class_id and lower(t.label) = lower(v_label) and rowmate.is_current_topic(t)
  ) then
    perform rowmate.refuse('A classmate wrote exactly that. Tap theirs, or add a few words to yours.');
  elsif (
    select count(*) from rowmate.topics
    where created_by = (p_me).id and created_at > now() - interval '1 hour'
  ) >= 10 then
    perform rowmate.refuse('That''s a lot of new topics in an hour. Tap one that is already there.');
  end if;
  insert into rowmate.topics (class_id, label, created_by) values ((p_me).class_id, v_label, (p_me).id)
  returning id into v_id;
  return v_id;
end
$$;

-- One of the three buttons. Being lost takes a topic that is already there, or
-- new words for one.
create function public.tap(p_class_id uuid, p_kind text, p_topic_id uuid default null, p_new_topic text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_topic_id uuid := p_topic_id;
  v_before jsonb;
begin
  if p_kind is null or p_kind not in ('lost', 'gets', 'first-day') then
    perform rowmate.refuse('Pick one of the three buttons.');
  end if;
  perform rowmate.lock_class(p_class_id);
  v_before := rowmate.shown_counts(p_class_id);

  if p_kind = 'first-day' then
    v_topic_id := null;
  elsif p_topic_id is null and p_kind = 'lost' then
    v_topic_id := rowmate.add_topic(v_me, p_new_topic);
  elsif not exists (
    select from rowmate.topics as t
    where t.id = p_topic_id and t.class_id = p_class_id and rowmate.is_current_topic(t)
  ) then
    perform rowmate.refuse('That one is gone. Pick another, or say it in your own words.');
  end if;

  if exists (
    select from rowmate.groups as g join rowmate.group_members as m on m.group_id = g.id
    where m.account_id = v_me.id and m.answer = 'yes' and g.status = 'open'
      and g.topic_id is not distinct from v_topic_id
  ) then
    perform rowmate.refuse('You already have a group for this. Open it from the top of the page.');
  end if;

  -- Nobody is lost on a topic and helping with it at the same time.
  delete from rowmate.signals where account_id = v_me.id and kind <> p_kind and topic_id = v_topic_id;
  insert into rowmate.signals (account_id, kind, topic_id) values (v_me.id, p_kind, v_topic_id)
  on conflict (account_id, kind) do update set topic_id = excluded.topic_id, tapped_at = now();
  perform rowmate.tell_counts_changed(p_class_id, v_before);
end
$$;

create function public.clear_tap(p_class_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_before jsonb;
begin
  perform rowmate.lock_class(p_class_id);
  v_before := rowmate.shown_counts(p_class_id);
  delete from rowmate.signals where account_id = v_me.id and kind = p_kind;
  perform rowmate.tell_counts_changed(p_class_id, v_before);
end
$$;

-- Topics are words that the whole class can read, so they can be reported like a
-- message. Whoever looks after the class takes one down right away, and so do
-- three reports from different people. It doesn't come back.
create function public.report_topic(p_topic_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_class_id uuid;
  v_me rowmate.accounts_in_class;
  v_before jsonb;
begin
  select class_id into v_class_id from rowmate.topics where id = p_topic_id;
  v_me := rowmate.me_in(v_class_id);
  perform rowmate.lock_class(v_class_id);
  if exists (select from rowmate.topics where id = p_topic_id and taken_down_at is not null) then
    return;
  end if;

  insert into rowmate.topic_reports (topic_id, reporter_id) values (p_topic_id, v_me.id) on conflict do nothing;
  if rowmate.looks_after(v_me) then
    perform rowmate.log_action(v_me, 'take-down-topic');
  elsif (select count(*) from rowmate.topic_reports where topic_id = p_topic_id) < 3 then
    return;
  end if;
  v_before := rowmate.shown_counts(v_class_id);
  update rowmate.topics set taken_down_at = now() where id = p_topic_id;
  delete from rowmate.signals where topic_id = p_topic_id;
  perform rowmate.tell_counts_changed(v_class_id, v_before);
end
$$;

create function public.save_free_times(p_class_id uuid, p_times text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
  v_times text[] := array(
    select distinct slot from unnest(p_times) as slot where slot ~ '^(mon|tue|wed|thu|fri)-(day|eve)$'
  );
begin
  if cardinality(v_times) = 0 then
    perform rowmate.refuse('Pick at least one time, so we can find people who are free too.');
  end if;
  delete from rowmate.free_times where account_id = v_me.id and slot <> all (v_times);
  insert into rowmate.free_times (account_id, slot) select v_me.id, unnest(v_times) on conflict do nothing;
end
$$;
