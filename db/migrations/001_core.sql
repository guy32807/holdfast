-- The working data of the group. Everything a visitor can change carries workspace_id,
-- and 003_isolation.sql makes the database itself keep workspaces apart.
create extension if not exists btree_gist;

create table brands (
  id    text primary key,
  name  text not null,
  about text not null
);

create table venues (
  id        text primary key,
  brand_id  text not null references brands,
  name      text not null,
  city      text not null,
  timezone  text not null,
  currency  text not null check (currency in ('USD', 'GBP'))
);

create table rooms (
  id                 text primary key,
  venue_id           text not null references venues,
  name               text not null,
  theatre            int not null check (theatre > 0),
  cabaret            int not null check (cabaret > 0),
  standing           int not null check (standing > 0),
  day_rate_cents     int not null check (day_rate_cents > 0),
  catering_cents     int not null check (catering_cents > 0),
  features           text[] not null default '{}'
);

create table workspaces (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now()
);

create table accounts (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces on delete cascade,
  name          text not null,
  unique (workspace_id, name),
  unique (workspace_id, id)
);

create table enquiries (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces on delete cascade,
  account_id    uuid not null,
  contact       text not null,
  brand_id      text not null references brands,
  body          text not null check (length(body) between 10 and 4000),
  brief         jsonb not null,
  reader        text not null,
  created_at    timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, account_id) references accounts (workspace_id, id) on delete cascade
);

-- What a person changed in a brief that software had read. This is how we know, in production,
-- whether the reader does its job.
create table corrections (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null references workspaces on delete cascade,
  enquiry_id    uuid not null,
  reader        text not null,
  field         text not null,
  was           jsonb,
  became        jsonb,
  corrected_by  text not null,
  at            timestamptz not null default now(),
  foreign key (workspace_id, enquiry_id) references enquiries (workspace_id, id) on delete cascade
);

create table bookings (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces on delete cascade,
  reference        text not null,
  enquiry_id       uuid,
  account_id       uuid not null,
  room_id          text not null references rooms,
  asked_brand_id   text not null references brands,
  event_date       date not null,
  days             int not null check (days between 1 and 5),
  day_part         text not null check (day_part in ('morning', 'afternoon', 'evening', 'full_day')),
  during           tstzrange not null check (not isempty(during)),
  guests           int not null check (guests > 0),
  layout           text not null check (layout in ('theatre', 'cabaret', 'standing')),
  room_cents       int not null check (room_cents >= 0),
  catering_cents   int not null check (catering_cents >= 0),
  total_cents      int generated always as (room_cents + catering_cents) stored,
  paid_cents       int not null default 0 check (paid_cents >= 0),
  currency         text not null,
  status           text not null check (status in ('held', 'confirmed', 'released', 'cancelled')),
  hold_expires_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, reference),
  check ((status = 'held') = (hold_expires_at is not null)),
  foreign key (workspace_id, account_id) references accounts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, enquiry_id) references enquiries (workspace_id, id) on delete cascade,

  -- The rule of the house: one room, one event. No code path can break it, however many run at once.
  constraint one_event_per_room exclude using gist (
    workspace_id with =, room_id with =, during with &&
  ) where (status in ('held', 'confirmed'))
);
create index bookings_by_change on bookings (workspace_id, updated_at);
create index bookings_by_enquiry on bookings (workspace_id, enquiry_id);
create index bookings_by_expiry on bookings (hold_expires_at) where status = 'held';

-- An agent may suggest a hold. Only a person can turn the suggestion into one.
create table proposals (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces on delete cascade,
  enquiry_id    uuid not null,
  room_id       text not null references rooms,
  reason        text not null check (length(reason) between 5 and 500),
  proposed_by   text not null,
  status        text not null default 'open' check (status in ('open', 'accepted', 'declined')),
  decided_by    text,
  created_at    timestamptz not null default now(),
  foreign key (workspace_id, enquiry_id) references enquiries (workspace_id, id) on delete cascade
);
create unique index one_open_proposal on proposals (workspace_id, enquiry_id, room_id) where status = 'open';
