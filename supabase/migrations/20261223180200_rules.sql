-- Small rules that the public functions share. They match src/core, and a test
-- runs both on the same examples.

-- A refusal in plain words. The app shows the text of errors that start with
-- "RM" and nothing about any other error.
create function rowmate.refuse(p_message text) returns void
language plpgsql set search_path = ''
as $$
begin
  raise exception using errcode = 'RM400', message = p_message;
end
$$;

-- ---------------------------------------------------------------------------
-- Text

create function rowmate.has_link(p_text text) returns boolean
language sql immutable set search_path = ''
return p_text ~* '\y(https?|ftp)://'
  or p_text ~* '\ywww\.[a-z0-9-]+\.'
  or p_text ~* '\y[a-z0-9-]+\.(com|org|net|edu|gov|io|gg|app|dev|xyz|info|link|site|online|shop|club|ly|ru|cn)\y'
  or p_text ~* '\y[a-z0-9-]+\.(me|us|co|tv|be|to|it|is|so|in)/\S';

create function rowmate.has_blocked_word(p_text text) returns boolean
language plpgsql stable set search_path = ''
as $$
declare
  v_plain text;
  v_words text[];
  v_sentence text;
begin
  v_plain := lower(regexp_replace(normalize(p_text, nfkd), '[\u0300-\u036f\u200b-\u200d\u2060\ufeff]', '', 'g'));
  -- "sh!t" has a lookalike in it. "sh!" at the end is just a shout.
  select v.plain into v_plain
  from (
    with recursive steps as (
      select v_plain as plain, 1 as i
      union all
      select regexp_replace(
          plain,
          '[' || substr('013457@$!', i, 1) || '](?=[013457@$!]*[a-z])',
          substr('oieastasi', i, 1),
          'g'
        ), i + 1
      from steps where i <= 9
    )
    select plain from steps order by i desc limit 1
  ) as v;

  v_words := array_remove(regexp_split_to_array(v_plain, '[^a-z]+'), '');
  v_sentence := ' ' || array_to_string(v_words, ' ') || ' ';
  -- "s h i t": three or more single letters in a row, read as one word.
  v_words := v_words || array(
    select replace(letters[1], ' ', '')
    from regexp_matches(v_sentence, '(?<= )(?:[a-z] ){3,}', 'g') as letters
  );

  return exists (
      select from unnest(v_words) as said (word)
      join rowmate.blocked_words as b
        on b.word = said.word
        -- "shiiiit". Only for three in a row, so ordinary double letters are safe.
        or (said.word ~ '(.)\1\1' and b.squeezed = rowmate.squeeze(said.word))
    )
    or exists (
      select from rowmate.blocked_phrases as p where position(' ' || p.phrase || ' ' in v_sentence) > 0
    );
end
$$;

create function rowmate.is_blank(p_text text) returns boolean
language sql immutable set search_path = ''
return p_text is null
  or p_text !~ '[^\s\u0001-\u0020\u00a0\u00ad\u115f\u1160\u200b-\u200f\u2028-\u202f\u2060-\u206f\u2800\u3000\u3164\ufeff]';

-- Trims the text and refuses it if it breaks a rule.
create function rowmate.check_text(
  p_text text, p_longest integer, p_links_allowed boolean, p_if_blank text default 'Write something first.'
) returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_text text := btrim(p_text, E' \t\r\n');
begin
  if rowmate.is_blank(v_text) then
    perform rowmate.refuse(p_if_blank);
  elsif char_length(v_text) > p_longest then
    perform rowmate.refuse('That''s too long. Try a shorter version.');
  elsif not p_links_allowed and rowmate.has_link(v_text) then
    perform rowmate.refuse('Nicknames can''t post links. Say where to find it instead.');
  elsif rowmate.has_blocked_word(v_text) then
    perform rowmate.refuse('That has a word this class doesn''t allow. Try saying it another way.');
  end if;
  return v_text;
end
$$;

-- The same for text that may be left out, such as a room.
create function rowmate.check_optional_text(p_text text, p_longest integer) returns text
language sql stable set search_path = ''
return case when rowmate.is_blank(p_text) then null else rowmate.check_text(p_text, p_longest, false) end;

-- ---------------------------------------------------------------------------
-- Names

create function rowmate.is_nickname(p_name text) returns boolean
language sql stable set search_path = ''
return exists (
  select from rowmate.nickname_words as one, rowmate.nickname_words as two
  where one.part = 1 and two.part = 2
    and lower(regexp_replace(btrim(p_name), '\s+[0-9]{1,3}$', '')) = lower(one.word || ' ' || two.word)
);

create function rowmate.check_real_name(p_name text) returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_name text := regexp_replace(
    rowmate.check_text(p_name, 40, false, 'Type your name first.'), '\s+', ' ', 'g');
begin
  -- Everything but letters, their marks, and the marks that real names use.
  if v_name ~ '[\u0021-\u0026\u0028-\u002c\u002f-\u0040\u005b-\u0060\u007b-\u00a9\u00ab-\u00b4\u00b6-\u00b9\u00bb-\u00bf\u00d7\u00f7\u2000-\u200b\u200e-\u2018\u201a-\u2bff\u3000-\u303f\ufe00-\ufe0f\uff00-\uff20\U0001F000-\U0001FAFF]'
    or v_name ~ '^[''’. -]' then
    perform rowmate.refuse('Use letters only, the way your group should read your name.');
  elsif rowmate.is_nickname(v_name) then
    perform rowmate.refuse('That one is a nickname. Pick a nickname instead, or type your real name.');
  elsif lower(v_name) ~ '^(the )?(class )?(teacher|professor|instructor|owner|helper|moderator|admin|administrator|rowmate)$' then
    perform rowmate.refuse('That looks like a role, not a name. Type your real name.');
  end if;
  return v_name;
end
$$;

-- ---------------------------------------------------------------------------
-- School emails

-- Exact domain or a true subdomain, so notunc.edu never matches unc.edu.
create function rowmate.is_within(p_host text, p_ending text) returns boolean
language sql immutable set search_path = ''
return p_host = p_ending or right(p_host, char_length(p_ending) + 1) = '.' || p_ending;

create function rowmate.email_host(p_email text) returns text
language sql immutable set search_path = ''
return lower(substring(p_email from '@([^@]+)$'));

create function rowmate.is_public_provider(p_host text) returns boolean
language sql stable set search_path = ''
return exists (select from rowmate.public_email_providers where rowmate.is_within(p_host, domain));

-- Endings that many schools share, such as ac.uk, edu.au and k12.ca.us.
create function rowmate.is_shared_ending(p_ending text) returns boolean
language sql immutable set search_path = ''
return p_ending !~ '\.'
  or p_ending ~ '^(ac|co|com|edu|gov|net|org|sch|school|k12)\.[a-z]{2}$'
  or p_ending ~ '^([a-z0-9-]+\.)?[a-z]{2}\.us$';

-- The whole school for an address: live.unc.edu gives unc.edu, and
-- student.gla.ac.uk gives gla.ac.uk.
create function rowmate.school_ending(p_host text) returns text
language sql immutable set search_path = ''
return (
  select string_agg(label, '.' order by i)
  from unnest(string_to_array(p_host, '.')) with ordinality as parts (label, i)
  where i > (
    select max(n) from generate_series(0, cardinality(string_to_array(p_host, '.')) - 1) as n
    where not rowmate.is_shared_ending(array_to_string((string_to_array(p_host, '.'))[n + 1:], '.'))
  )
);

create function rowmate.check_ending(p_ending text) returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_ending text := regexp_replace(lower(btrim(p_ending)), '^(.*@|\.+|www\.)|\.+$', '', 'g');
begin
  if char_length(v_ending) > 100 or v_ending !~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]*[a-z0-9])?$' then
    perform rowmate.refuse('"' || left(p_ending, 40) || '" isn''t an email ending. Write it like unc.edu.');
  elsif rowmate.is_public_provider(v_ending) then
    perform rowmate.refuse('Anyone can get an address at ' || v_ending || ', so it can''t be used for a class. Use your school''s ending.');
  elsif rowmate.is_shared_ending(v_ending) then
    perform rowmate.refuse(v_ending || ' is shared by many schools. Add your school''s own part, like unc.edu.');
  end if;
  return v_ending;
end
$$;

-- "sam+1@unc.edu" and "sam@unc.edu" reach the same mailbox.
create function rowmate.mailbox(p_email text) returns text
language sql immutable set search_path = ''
return lower(regexp_replace(p_email, '\+[^@]*@', '@'));

-- Who is calling, if they signed in with a code or a link from their own
-- mailbox. Anyone else counts as nobody, here and in every function below. With
-- one wrong setting, Supabase would let people put a password on a classmate's
-- address, wait for that classmate to join, and then read their nickname.
create function rowmate.my_user_id() returns uuid
language sql stable set search_path = ''
as $$
  select auth.uid() where exists (
    select from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) as proof
    where proof ->> 'method' in ('otp', 'magiclink')
  )
$$;

create function rowmate.my_email() returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_email text;
begin
  select lower(u.email) into v_email
  from auth.users as u
  where u.id = (select rowmate.my_user_id()) and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception using errcode = 'RM401', message = 'Sign in with your school email first.';
  end if;
  if rowmate.is_public_provider(rowmate.email_host(v_email)) then
    perform rowmate.refuse('Use your school email. An address at ' || rowmate.email_host(v_email) || ' can''t make or join a class.');
  end if;
  return v_email;
end
$$;

-- ---------------------------------------------------------------------------
-- Who is asking

-- The caller's own row, or a refusal that is the same for a class that doesn't
-- exist and a class the caller isn't in.
create function rowmate.me_in(p_class_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class;
begin
  select * into v_me from rowmate.accounts_in_class
  where class_id = p_class_id and user_id = (select rowmate.my_user_id());
  if v_me.id is null then
    raise exception using errcode = 'RM404', message = 'This class isn''t here, or you''re not in it.';
  end if;
  return v_me;
end
$$;

-- Whoever made the class looks after it.
create function rowmate.looks_after(p_me rowmate.accounts_in_class) returns boolean
language sql immutable set search_path = ''
return p_me.role = 'owner';

create function rowmate.me_looking_after(p_class_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if not rowmate.looks_after(v_me) then
    perform rowmate.refuse('Only the person who looks after this class can do that.');
  end if;
  return v_me;
end
$$;

create function rowmate.me_as_owner(p_class_id uuid) returns rowmate.accounts_in_class
language plpgsql stable set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if v_me.role <> 'owner' then
    perform rowmate.refuse('Only the person who made this class can do that.');
  end if;
  return v_me;
end
$$;

create function rowmate.my_identity(p_me rowmate.accounts_in_class) returns rowmate.identities
language sql stable set search_path = ''
as $$ select * from rowmate.identities where account_id = (p_me).id and is_current $$;

create function rowmate.is_muted(p_account_id uuid) returns boolean
language sql stable set search_path = ''
return exists (select from rowmate.mutes where account_id = p_account_id and lifted_at is null);

create function rowmate.is_paused(p_class rowmate.classes) returns boolean
language sql stable set search_path = ''
return coalesce(p_class.paused_until > now(), false);

-- A refusal when the caller may not write anything in this class right now.
create function rowmate.check_may_write(p_me rowmate.accounts_in_class) returns void
language plpgsql stable set search_path = ''
as $$
declare
  v_class rowmate.classes;
begin
  select * into v_class from rowmate.classes where id = (p_me).class_id;
  if rowmate.is_muted((p_me).id) then
    perform rowmate.refuse('You''re muted in this class, so you can read but not write.');
  elsif rowmate.is_paused(v_class) then
    perform rowmate.refuse('Chat is paused right now. It will be back soon.');
  end if;
end
$$;

-- Changes to groups and counts happen one at a time in each class.
create function rowmate.lock_class(p_class_id uuid) returns void
language sql set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended(p_class_id::text, 0)) $$;

-- Messages in one class are saved one after the other. Otherwise a message with
-- a lower number could show up after a higher one, and an app that asks for
-- "everything after the last one" would never see it.
create function rowmate.lock_chat(p_class_id uuid) returns void
language sql set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended(p_class_id::text, 2)) $$;

create function rowmate.log_action(
  p_me rowmate.accounts_in_class, p_action text,
  p_identity_id uuid default null, p_message_id uuid default null, p_detail text default null
) returns void
language sql set search_path = ''
as $$
  insert into rowmate.action_log (class_id, account_id, action, identity_id, message_id, detail)
  values ((p_me).class_id, (p_me).id, p_action, p_identity_id, p_message_id, p_detail)
$$;

create function rowmate.to_ms(p_time timestamptz) returns bigint
language sql immutable set search_path = ''
return (extract(epoch from p_time) * 1000)::bigint;
