-- Every table lives in the private schema "rowmate". The Data API only serves
-- the schema "public", which holds nothing but functions that check the caller.
-- Row Level Security is on for every table, with no policies on purpose: even
-- if someone grants access by mistake, a browser still reads nothing.
create schema rowmate;
comment on schema rowmate is 'Private. Reached only through the checked functions in public.';

create table rowmate.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  room text,
  meets text,
  -- Meeting times are wall-clock times where the class is.
  time_zone text not null,
  -- The secret part of the join link.
  link text not null unique,
  chat_on boolean not null default true,
  paused_until timestamptz,
  created_at timestamptz not null default now()
);

-- The email endings that may join, such as unc.edu.
create table rowmate.class_domains (
  class_id uuid not null references rowmate.classes on delete cascade,
  domain text not null,
  primary key (class_id, domain)
);

-- Who is in a class. This id and the user id never leave the server.
create table rowmate.accounts_in_class (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'student' check (role in ('owner', 'student')),
  -- The name this person last typed for a group. Only ever sent back to them.
  real_name text,
  last_message_at timestamptz,
  joined_at timestamptz not null default now(),
  unique (class_id, user_id)
);
create index on rowmate.accounts_in_class (user_id);
create unique index one_owner_per_class on rowmate.accounts_in_class (class_id) where role = 'owner';

-- What classmates see instead of an account: a name with a random id. The
-- link in account_id is the app's biggest secret.
create table rowmate.identities (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  kind text not null check (kind in ('nickname', 'real')),
  name text not null,
  -- The one this person writes under now. Older ones keep their old messages.
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index one_current_identity on rowmate.identities (account_id) where is_current;
create unique index nicknames_are_unique on rowmate.identities (class_id, lower(name)) where kind = 'nickname';
create index on rowmate.identities (account_id);

create table rowmate.topics (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  label text not null,
  created_by uuid references rowmate.accounts_in_class on delete set null,
  created_at timestamptz not null default now(),
  -- Taken off the board by whoever looks after the class, or by three reports.
  taken_down_at timestamptz
);
create index on rowmate.topics (class_id, created_at desc);
create index on rowmate.topics (created_by, created_at desc);

-- Raw taps on the three buttons. Counts leave the server, rows never do.
create table rowmate.signals (
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  kind text not null check (kind in ('lost', 'gets', 'first-day')),
  topic_id uuid references rowmate.topics on delete cascade,
  tapped_at timestamptz not null default now(),
  primary key (account_id, kind),
  check ((kind = 'first-day') = (topic_id is null))
);
create index on rowmate.signals (topic_id);

create table rowmate.free_times (
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  slot text not null check (slot ~ '^(mon|tue|wed|thu|fri)-(day|eve)$'),
  primary key (account_id, slot)
);

create table rowmate.groups (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  -- null for a first-day group.
  topic_id uuid references rowmate.topics on delete cascade,
  status text not null default 'gathering' check (status in ('gathering', 'open', 'closed')),
  shared_times text[] not null check (cardinality(shared_times) > 0),
  answer_by timestamptz not null default now() + interval '12 hours',
  opened_at timestamptz,
  names_shown_at timestamptz,
  created_at timestamptz not null default now()
);
create index on rowmate.groups (class_id, status);
create index on rowmate.groups (topic_id);

create table rowmate.group_members (
  group_id uuid not null references rowmate.groups on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  identity_id uuid not null references rowmate.identities on delete cascade,
  gets_it boolean not null default false,
  answer text not null default 'waiting' check (answer in ('waiting', 'yes', 'no', 'left')),
  primary key (group_id, account_id)
);
create index on rowmate.group_members (account_id);
create index on rowmate.group_members (identity_id);

create table rowmate.meeting_places (
  class_id uuid not null references rowmate.classes on delete cascade,
  position integer not null,
  name text not null,
  primary key (class_id, position)
);

create table rowmate.meetings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references rowmate.groups on delete cascade,
  -- How many options this group has already asked to change.
  round integer not null,
  slot text not null,
  meets_on date not null,
  meets_at time not null,
  place text not null,
  is_set boolean not null default false,
  created_at timestamptz not null default now(),
  unique (group_id, round)
);

-- One row per yes. Nobody but the server knows who has answered.
create table rowmate.meeting_answers (
  meeting_id uuid not null references rowmate.meetings on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  primary key (meeting_id, account_id)
);
create index on rowmate.meeting_answers (account_id);

-- One row per yes to showing names, with the name to show. Never leaves the
-- server until everyone in the group has one.
create table rowmate.reveal_votes (
  group_id uuid not null references rowmate.groups on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  real_name text not null,
  primary key (group_id, account_id)
);
create index on rowmate.reveal_votes (account_id);

create table rowmate.messages (
  id uuid primary key default gen_random_uuid(),
  -- The order of messages. Stays on the server, because it counts every class.
  seq bigint generated always as identity,
  class_id uuid not null references rowmate.classes on delete cascade,
  -- null in the class chat.
  group_id uuid references rowmate.groups on delete cascade,
  -- The chat it is in, as one value: the group, or else the class. One index
  -- then finds the latest messages of any chat.
  chat_id uuid not null generated always as (coalesce(group_id, class_id)) stored,
  identity_id uuid not null references rowmate.identities on delete cascade,
  body text not null,
  -- hidden: three reports, waiting for a review. removed: the text is gone.
  state text not null default 'shown' check (state in ('shown', 'hidden', 'removed')),
  sent_at timestamptz not null default now()
);
create index on rowmate.messages (chat_id, seq desc);
create index on rowmate.messages (group_id) where group_id is not null;
create index on rowmate.messages (identity_id);

-- A block names an identity but applies to the person behind it.
create table rowmate.blocks (
  blocker_id uuid not null references rowmate.accounts_in_class on delete cascade,
  identity_id uuid not null references rowmate.identities on delete cascade,
  blocked_id uuid not null references rowmate.accounts_in_class on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, identity_id)
);
create index on rowmate.blocks (blocked_id);
create index on rowmate.blocks (identity_id);

create table rowmate.reports (
  message_id uuid not null references rowmate.messages on delete cascade,
  reporter_id uuid not null references rowmate.accounts_in_class on delete cascade,
  reason text not null check (reason in ('mean', 'identity', 'spam', 'other')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (message_id, reporter_id)
);
create index on rowmate.reports (reporter_id);

create table rowmate.topic_reports (
  topic_id uuid not null references rowmate.topics on delete cascade,
  reporter_id uuid not null references rowmate.accounts_in_class on delete cascade,
  created_at timestamptz not null default now(),
  primary key (topic_id, reporter_id)
);
create index on rowmate.topic_reports (reporter_id);

-- Like a block, a mute names an identity and applies to the person.
create table rowmate.mutes (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references rowmate.classes on delete cascade,
  identity_id uuid not null references rowmate.identities on delete cascade,
  account_id uuid not null references rowmate.accounts_in_class on delete cascade,
  created_at timestamptz not null default now(),
  lifted_at timestamptz
);
create unique index one_mute_per_identity on rowmate.mutes (identity_id) where lifted_at is null;
create index on rowmate.mutes (class_id);
create index on rowmate.mutes (account_id);

-- Everything done to look after a class, and who did it. Holds no message text.
create table rowmate.action_log (
  id bigint generated always as identity primary key,
  class_id uuid not null references rowmate.classes on delete cascade,
  account_id uuid references rowmate.accounts_in_class on delete set null,
  action text not null,
  identity_id uuid references rowmate.identities on delete set null,
  message_id uuid references rowmate.messages on delete set null,
  detail text,
  done_at timestamptz not null default now()
);
create index on rowmate.action_log (class_id, id desc);
create index on rowmate.action_log (account_id);
create index on rowmate.action_log (identity_id);
create index on rowmate.action_log (message_id);

-- Word lists. Edit them in the database without touching the app.
create table rowmate.nickname_words (
  part smallint not null check (part in (1, 2)),
  word text not null,
  primary key (part, word)
);

create table rowmate.blocked_words (
  word text primary key,
  -- The word with double letters squeezed, to catch "shiiit".
  squeezed text not null
);
create index on rowmate.blocked_words (squeezed);

create table rowmate.blocked_phrases (phrase text primary key);

create table rowmate.public_email_providers (domain text primary key);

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
