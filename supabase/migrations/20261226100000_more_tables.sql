-- Tables for helpers, teachers, tags, private messages and emails, and what the
-- older tables need to know about them.

-- ---------------------------------------------------------------------------
-- Teachers

alter table rowmate.accounts_in_class
  drop constraint accounts_in_class_role_check,
  add constraint accounts_in_class_role_check check (role in ('owner', 'student', 'teacher')),
  -- The first message in the class chat that this person may read, or null for
  -- all of them.
  add column reads_from bigint,
  -- A teacher can't even be saved without one, so no function can forget it.
  add constraint teachers_read_from_when_they_joined check (role <> 'teacher' or reads_from is not null),
  -- Set while this person wants no private messages.
  add column private_off_at timestamptz;

alter table rowmate.identities
  drop constraint identities_kind_check,
  add constraint identities_kind_check check (kind in ('nickname', 'real', 'teacher'));

-- Each invitation has a link of its own, which works for one mailbox. It is
-- deleted when the teacher joins, so nothing here ties an address to a name.
create table rowmate.teacher_invitations (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  -- The mailbox, without a "+tag".
  email text not null,
  link text not null unique default rowmate.new_link(),
  invited_at timestamptz not null default now(),
  unique (class_id, email)
);

-- Teachers have the class chat and nothing else. This rule sits on the tables,
-- so it holds for every function. The argument is the column with the account.
create function rowmate.keep_teachers_out() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (
    select from rowmate.accounts_in_class
    where id = (to_jsonb(new) ->> tg_argv[0])::uuid and role = 'teacher'
  ) then
    perform rowmate.refuse('Teachers have the class chat, and nothing else.');
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Helpers

-- Tied to the name that the owner asked. If that person has another name too,
-- the owner learns nothing about it here.
create table rowmate.helpers (
  identity_id uuid primary key references rowmate.identities on delete cascade,
  class_id uuid not null references rowmate.classes on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  asked_at timestamptz not null default now(),
  accepted_at timestamptz
);
create index on rowmate.helpers (class_id);
create index on rowmate.helpers (account_id);

alter table rowmate.action_log
  add column as_helper boolean not null default false,
  -- The name that a helper was asked by. The owner's stays out of the log.
  add column by_identity_id uuid references rowmate.identities on delete set null;
create index on rowmate.action_log (by_identity_id);

-- ---------------------------------------------------------------------------
-- Tags

-- The ones to pick from. src/core/tags.ts has the same list, and a test
-- compares the two. A major is typed instead.
create table rowmate.tag_choices (
  tag text primary key,
  position integer not null unique,
  is_year boolean not null
);
insert into rowmate.tag_choices (tag, position, is_year) values
  ('First year', 1, true), ('Second year', 2, true), ('Third year', 3, true), ('Fourth year', 4, true),
  ('Grad student', 5, true),
  ('Commuter', 6, false), ('Lives on campus', 7, false), ('Transfer', 8, false),
  ('Works part time', 9, false), ('Early bird', 10, false), ('Night owl', 11, false);

-- They belong to a name, not to the person, so someone who switches to a real
-- name starts without any.
create table rowmate.tags (
  identity_id uuid not null references rowmate.identities on delete cascade,
  tag text not null,
  primary key (identity_id, tag)
);
create index on rowmate.tags (lower(tag));

-- ---------------------------------------------------------------------------
-- Private messages

create table rowmate.private_chats (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  -- Set when the second person says yes, or just writes back.
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on rowmate.private_chats (class_id);

-- The two people in a private chat, each under one of their names.
create table rowmate.private_members (
  chat_id uuid not null references rowmate.private_chats on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  identity_id uuid not null references rowmate.identities on delete cascade,
  started_it boolean not null,
  -- Ignored, so it is gone from this person's list. The other one isn't told.
  ignored_at timestamptz,
  -- The last message this person has looked at. The other one isn't told that either.
  saw bigint not null default 0,
  primary key (chat_id, account_id)
);
create index on rowmate.private_members (account_id);
create index on rowmate.private_members (identity_id);

alter table rowmate.messages
  drop constraint messages_state_check,
  -- joined: a line that says someone came in. It has no words of its own.
  add constraint messages_state_check check (state in ('shown', 'hidden', 'removed', 'joined')),
  add column private_chat_id uuid references rowmate.private_chats on delete cascade,
  add constraint one_chat_per_message check (num_nonnulls(group_id, private_chat_id) <= 1),
  -- A private message that never reaches the other person, because they blocked
  -- its writer or turned private messages off. The writer can't tell.
  add column is_held boolean not null default false,
  add constraint only_private_messages_are_held check (not is_held or private_chat_id is not null);
alter table rowmate.messages
  alter column chat_id set expression as (coalesce(group_id, private_chat_id, class_id));
create index on rowmate.messages (private_chat_id) where private_chat_id is not null;

-- ---------------------------------------------------------------------------
-- Groups

-- Someone who joins a group that is already open reads it from there on.
alter table rowmate.group_members add column reads_from bigint;

-- Someone who tried to join a group with a person they blocked, or who blocked
-- them. From then on the group is off their list, whatever they unblock.
create table rowmate.turned_away (
  group_id uuid not null references rowmate.groups on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  primary key (group_id, account_id)
);
create index on rowmate.turned_away (account_id);

-- ---------------------------------------------------------------------------
-- Emails

-- One row per person, for all of their classes.
create table rowmate.email_settings (
  user_id uuid primary key references auth.users on delete cascade,
  is_off boolean not null default false,
  -- The secret part of the link that turns emails off.
  off_code text not null unique default rowmate.new_link()
);

-- Emails that wait to be sent, and the ones that were. No address and no words.
create table rowmate.emails (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  group_id uuid not null references rowmate.groups on delete cascade,
  -- Set when the email is about a meeting, and null when it is about the group.
  meeting_id uuid references rowmate.meetings on delete cascade,
  made_at timestamptz not null default now(),
  taken_at timestamptz,
  tries integer not null default 0,
  sent_at timestamptz,
  unique nulls not distinct (account_id, group_id, meeting_id)
);
create index on rowmate.emails (account_id, made_at);
create index on rowmate.emails (group_id);
create index on rowmate.emails (meeting_id);

-- ---------------------------------------------------------------------------

create trigger keep_teachers_out before insert on rowmate.signals
  for each row execute function rowmate.keep_teachers_out('account_id');
create trigger keep_teachers_out before insert on rowmate.free_times
  for each row execute function rowmate.keep_teachers_out('account_id');
create trigger keep_teachers_out before insert on rowmate.topics
  for each row execute function rowmate.keep_teachers_out('created_by');
create trigger keep_teachers_out before insert on rowmate.topic_reports
  for each row execute function rowmate.keep_teachers_out('reporter_id');
create trigger keep_teachers_out before insert on rowmate.group_members
  for each row execute function rowmate.keep_teachers_out('account_id');
create trigger keep_teachers_out before insert on rowmate.helpers
  for each row execute function rowmate.keep_teachers_out('account_id');
create trigger keep_teachers_out before insert on rowmate.private_members
  for each row execute function rowmate.keep_teachers_out('account_id');

do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'rowmate' loop
    execute format('alter table rowmate.%I enable row level security', t.tablename);
    execute format('revoke all on table rowmate.%I from public, anon, authenticated, service_role', t.tablename);
  end loop;
end
$$;
