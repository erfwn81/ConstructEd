-- Making, finding and joining a class.

-- 20 random hex digits, 80 bits, so a link can't be guessed.
create function rowmate.new_link() returns text
language sql volatile set search_path = ''
as $$
  select substr(hex, 1, 12) || substr(hex, 25, 8)
  from (select replace(gen_random_uuid()::text, '-', '') as hex) as random
$$;

create function rowmate.add_identity(p_me rowmate.accounts_in_class, p_kind text, p_name text) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
begin
  if p_kind = 'nickname' then
    if p_name is null or not rowmate.is_nickname(p_name) then
      perform rowmate.refuse('Pick one of the nicknames we suggest, or type your real name.');
    end if;
    v_name := btrim(p_name);
  elsif p_kind = 'real' then
    v_name := rowmate.check_real_name(p_name);
  else
    perform rowmate.refuse('Choose a nickname or your real name.');
  end if;

  insert into rowmate.identities (class_id, account_id, kind, name)
  values ((p_me).class_id, (p_me).id, p_kind, v_name)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    perform rowmate.refuse('Someone just took that nickname. Shuffle for another one.');
  end if;
  return v_id;
end
$$;

-- A nickname that nobody in the class has. Leave the link out for a new class.
create function public.suggest_nickname(p_link text default null) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_class_id uuid;
  v_name text;
begin
  if (select rowmate.my_user_id()) is null then
    raise exception using errcode = 'RM401', message = 'Sign in with your school email first.';
  end if;
  select id into v_class_id from rowmate.classes where link = p_link;
  select one.word || ' ' || two.word into v_name
  from rowmate.nickname_words as one, rowmate.nickname_words as two
  where one.part = 1 and two.part = 2 and not exists (
    select from rowmate.identities
    where class_id = v_class_id and kind = 'nickname' and lower(name) = lower(one.word || ' ' || two.word)
  )
  order by random() limit 1;
  if v_name is null then
    -- A very full class: start adding numbers.
    select one.word || ' ' || two.word || ' ' || n into v_name
    from generate_series(2, 999) as n, rowmate.nickname_words as one, rowmate.nickname_words as two
    where one.part = 1 and two.part = 2 and not exists (
      select from rowmate.identities
      where class_id = v_class_id and kind = 'nickname'
        and lower(name) = lower(one.word || ' ' || two.word || ' ' || n)
    )
    order by n, random() limit 1;
  end if;
  return v_name;
end
$$;

-- What the "make a class" form starts with: the caller's own school.
create function public.my_school_ending() returns text
language sql stable security definer set search_path = ''
as $$ select rowmate.school_ending(rowmate.email_host(rowmate.my_email())) $$;

create function rowmate.save_endings(p_class_id uuid, p_endings text[]) returns void
language plpgsql set search_path = ''
as $$
declare
  v_endings text[] := array(
    select distinct rowmate.check_ending(ending)
    from unnest(p_endings) as ending where not rowmate.is_blank(ending)
  );
begin
  if cardinality(v_endings) = 0 then
    perform rowmate.refuse('Add at least one email ending, such as unc.edu.');
  elsif cardinality(v_endings) > 10 then
    perform rowmate.refuse('Ten email endings is the most a class can have.');
  end if;
  delete from rowmate.class_domains where class_id = p_class_id;
  insert into rowmate.class_domains (class_id, domain) select p_class_id, unnest(v_endings);
end
$$;

create function rowmate.save_places(p_class_id uuid, p_places text[]) returns void
language plpgsql set search_path = ''
as $$
declare
  v_places text[] := array(
    select rowmate.check_text(place, 60, false)
    from unnest(p_places) with ordinality as places (place, i)
    where not rowmate.is_blank(place) order by i
  );
begin
  if cardinality(v_places) = 0 then
    perform rowmate.refuse('Add at least one public place, such as "Library, first floor".');
  elsif cardinality(v_places) > 10 then
    perform rowmate.refuse('Ten places is the most a class can have.');
  end if;
  delete from rowmate.meeting_places where class_id = p_class_id;
  insert into rowmate.meeting_places (class_id, position, name)
  select p_class_id, i, place from unnest(v_places) with ordinality as places (place, i);
end
$$;

-- What is wrong with an address for a class, or null.
create function rowmate.address_problem(p_host text, p_class_id uuid) returns text
language sql stable set search_path = ''
as $$
  select 'This class is for ' || string_agg(domain, ' or ' order by domain) || ' addresses, and yours is at '
    || p_host || '.'
  from rowmate.class_domains where class_id = p_class_id
  having not bool_or(rowmate.is_within(p_host, domain))
$$;

-- The app asks before it sends a code, so nobody waits for one that would get
-- them nowhere. The answer is what to tell them, or null. It says nothing that
-- the class's link doesn't already show, and the same rules run again when
-- someone makes or joins a class.
create function public.check_address(p_email text, p_link text default null) returns text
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
  return rowmate.address_problem(v_host, (select id from rowmate.classes where link = p_link));
end
$$;

create function public.make_class(
  p_name text, p_room text, p_meets text, p_time_zone text, p_endings text[], p_kind text, p_shown_name text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := rowmate.my_email();
  v_class_id uuid;
  v_me rowmate.accounts_in_class;
begin
  perform pg_advisory_xact_lock(hashtextextended((select rowmate.my_user_id())::text, 1));
  if (
    select count(*) from rowmate.accounts_in_class
    where user_id = (select rowmate.my_user_id()) and role = 'owner' and joined_at > now() - interval '1 day'
  ) >= 5 then
    perform rowmate.refuse('You''ve made five classes today. Try again tomorrow.');
  end if;
  begin
    perform now() at time zone p_time_zone;
  exception when invalid_parameter_value then
    perform rowmate.refuse('We couldn''t read your time zone. Reload the page and try again.');
  end;

  insert into rowmate.classes (name, room, meets, time_zone, link)
  values (
    rowmate.check_text(p_name, 80, false, 'Give the class a name, such as Biology 101.'),
    rowmate.check_optional_text(p_room, 60), rowmate.check_optional_text(p_meets, 60),
    p_time_zone, rowmate.new_link()
  )
  returning id into v_class_id;
  perform rowmate.save_endings(v_class_id, p_endings);
  perform rowmate.save_places(v_class_id, array['Library, first floor', 'Student union, main tables']);

  insert into rowmate.accounts_in_class (class_id, user_id, role)
  values (v_class_id, (select rowmate.my_user_id()), 'owner') returning * into v_me;
  perform rowmate.add_identity(v_me, p_kind, p_shown_name);
  return v_class_id;
end
$$;

-- What someone sees before joining. Anyone with the link may ask.
create function public.look_up_class(p_link text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', c.name,
    'room', c.room,
    'meets', c.meets,
    'endings', (select jsonb_agg(domain order by domain) from rowmate.class_domains where class_id = c.id),
    'joinedId', (
      select class_id from rowmate.accounts_in_class where class_id = c.id and user_id = (select rowmate.my_user_id())
    )
  )
  from rowmate.classes as c where c.link = p_link
$$;

create function public.join_class(p_link text, p_kind text, p_shown_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := rowmate.my_email();
  v_class_id uuid;
  v_problem text;
  v_me rowmate.accounts_in_class;
begin
  select id into v_class_id from rowmate.classes where link = p_link;
  if v_class_id is null then
    perform rowmate.refuse('This link doesn''t work any more. Ask a classmate for the new one.');
  end if;
  perform rowmate.lock_class(v_class_id);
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

  insert into rowmate.accounts_in_class (class_id, user_id)
  values (v_class_id, (select rowmate.my_user_id())) returning * into v_me;
  perform rowmate.add_identity(v_me, p_kind, p_shown_name);
  perform rowmate.tell_class(v_class_id, 'class');
  return v_class_id;
end
$$;

create function public.my_classes() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'room', c.room, 'meets', c.meets, 'isMine', a.role = 'owner'
  ) order by a.joined_at desc), '[]')
  from rowmate.accounts_in_class as a join rowmate.classes as c on c.id = a.class_id
  where a.user_id = (select rowmate.my_user_id())
$$;
