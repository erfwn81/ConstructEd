-- Similar wording by meaning. The Edge Function "similar-topics" turns words
-- into 384 numbers with the gte-small model, and pgvector compares them.
create extension if not exists vector with schema extensions;

-- Empty until the Edge Function has worked it out. There is no index: a class
-- has a few dozen topics, and comparing them all takes less than a millisecond.
alter table rowmate.topics add column meaning extensions.vector(384);

-- Topics for the "does one of these mean the same?" list. A count under three
-- is left out here, so it never even reaches the Edge Function. With the
-- meaning of what someone typed, as a list of numbers, it also says how alike
-- each topic is, from 0 to 1, or null while that isn't known.
drop function public.current_topics(uuid);
create function public.current_topics(p_class_id uuid, p_meaning text default null) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'label', t.label,
    'lost', (
      select nullif(count(*), least(count(*), 2)) from rowmate.active_signals where topic_id = t.id and kind = 'lost'
    ),
    'likeness', 1 - (t.meaning operator(extensions.<=>) p_meaning::extensions.vector)
  )), '[]')
  from rowmate.topics as t where t.class_id = p_class_id and rowmate.is_current_topic(t)
$$;

-- Keeps what the model worked out, as [{"id": …, "meaning": [384 numbers]}].
create function public.save_meanings(p_class_id uuid, p_meanings jsonb) returns void
language sql security definer set search_path = ''
as $$
  update rowmate.topics as t set meaning = (item ->> 'meaning')::extensions.vector
  from jsonb_array_elements(p_meanings) as item
  where t.id = (item ->> 'id')::uuid and t.class_id = p_class_id and t.meaning is null
$$;
