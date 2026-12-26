-- What one person can set about themselves: a real name in place of the
-- nickname, and tags.

-- Only the last refusal has new words. When a whole class joins at once, two
-- people can be offered the same nickname, and the app now shows the slower one
-- another.
create or replace function rowmate.add_identity(p_me rowmate.accounts_in_class, p_kind text, p_name text) returns uuid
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
    perform rowmate.refuse('Someone just took that nickname. Here''s another one.');
  end if;
  return v_id;
end
$$;

-- One way only. Messages, groups, tags and private chats stay with the
-- nickname, and nobody is told: not with a live event, and not by a number
-- that changes.
create function public.switch_to_real_name(p_class_id uuid, p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_student(p_class_id);
  v_old rowmate.identities;
begin
  perform rowmate.lock_class(p_class_id);
  v_old := rowmate.my_identity(v_me);
  if v_old.kind <> 'nickname' then
    perform rowmate.refuse('You already use your real name in this class.');
  end if;
  update rowmate.identities set is_current = false where id = v_old.id;
  perform rowmate.add_identity(v_me, 'real', p_name);
end
$$;

-- ---------------------------------------------------------------------------
-- Tags

create function public.save_tags(p_class_id uuid, p_tags text[], p_major text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_as_student(p_class_id);
  v_identity_id uuid := (rowmate.my_identity(v_me)).id;
  v_major text := regexp_replace(rowmate.check_optional_text(p_major, 40), '\s+', ' ', 'g');
begin
  if exists (
    select from unnest(p_tags) as picked where not exists (select from rowmate.tag_choices where tag = picked)
  ) then
    perform rowmate.refuse('Pick from the tags on the page, or type your major.');
  elsif (select count(*) from rowmate.tag_choices where is_year and tag = any (p_tags)) > 1 then
    perform rowmate.refuse('Pick one year.');
  end if;
  delete from rowmate.tags where identity_id = v_identity_id;
  insert into rowmate.tags (identity_id, tag)
  select v_identity_id, tag from unnest(p_tags || v_major) as tag where tag is not null
  on conflict do nothing;
end
$$;

-- The tags of a name that others may see. A real name shows all of them. A
-- nickname shows the ones that at least three people in the class share,
-- spelled the way most of them do, so that a spelling gives nobody away.
create function rowmate.shown_tags(p_identity_id uuid) returns text[]
language sql stable set search_path = ''
as $$
  select coalesce(array_agg(shown order by position nulls first, shown), '{}')
  from (
    select c.position, case when i.kind = 'real' then t.tag else (
      select mode() within group (order by same.tag)
      from rowmate.tags as same join rowmate.identities as whose on whose.id = same.identity_id
      where whose.class_id = i.class_id and lower(same.tag) = lower(t.tag)
      -- People, not names: someone who switched counts once, before and after.
      having count(distinct whose.account_id) >= 3
    ) end as shown
    from rowmate.tags as t
    join rowmate.identities as i on i.id = t.identity_id
    left join rowmate.tag_choices as c on c.tag = t.tag
    where t.identity_id = p_identity_id
  ) as each
  where shown is not null
$$;

-- What a tap on someone's name shows. Teachers get no tags, because a few of
-- them together could tell a teacher who a nickname is.
create function public.get_person(p_class_id uuid, p_identity_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me rowmate.accounts_in_class := rowmate.me_in(p_class_id);
begin
  if not exists (select from rowmate.identities where id = p_identity_id and class_id = p_class_id) then
    perform rowmate.refuse('That person isn''t in this class.');
  end if;
  return rowmate.identity_json(p_identity_id) || jsonb_build_object(
    'tags', case when v_me.role = 'teacher' then '{}' else rowmate.shown_tags(p_identity_id) end,
    -- Only the owner is told who was asked to help, and who said yes.
    'helping', case when v_me.role = 'owner' then (
      select case when accepted_at is null then 'asked' else 'yes' end
      from rowmate.helpers where identity_id = p_identity_id
    ) end
  );
end
$$;
