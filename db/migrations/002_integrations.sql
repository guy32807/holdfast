-- Transactional outbox. An event is written in the same transaction as the change it describes,
-- so a booking can't exist without the messages that tell Salesforce and NetSuite about it.
create table events (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null references workspaces on delete cascade,
  type          text not null,
  subject_id    uuid not null,
  actor         text not null,
  data          jsonb not null default '{}',
  at            timestamptz not null default now()
);
create index events_by_subject on events (workspace_id, subject_id, id);

create table deliveries (
  id               bigint generated always as identity primary key,
  workspace_id     uuid not null references workspaces on delete cascade,
  event_id         bigint not null references events on delete cascade,
  subject_id       uuid not null,
  destination      text not null check (destination in ('salesforce', 'netsuite')),
  status           text not null default 'waiting' check (status in ('waiting', 'sending', 'delivered', 'stuck')),
  attempts         int not null default 0,
  next_attempt_at  timestamptz not null default now(),
  last_error       text,
  delivered_at     timestamptz,
  unique (event_id, destination)
);
create index deliveries_due on deliveries (next_attempt_at) where status in ('waiting', 'sending');
create index deliveries_open on deliveries (subject_id, destination, id) where status <> 'delivered';

-- Messages that came in. The primary key makes a repeated webhook harmless.
create table inbox (
  source        text not null,
  message_id    text not null,
  workspace_id  uuid not null references workspaces on delete cascade,
  received_at   timestamptz not null default now(),
  primary key (source, message_id)
);

-- The stand-ins for Salesforce and NetSuite. They live apart from our own data on purpose:
-- only the simulator reads and writes them.
create schema sim;
create table sim.records (
  workspace_id  uuid not null references workspaces on delete cascade,
  system        text not null,
  type          text not null,
  external_id   text not null,
  body          jsonb not null,
  writes        int not null default 1,
  updated_at    timestamptz not null default now(),
  primary key (workspace_id, system, type, external_id)
);
create table sim.outages (
  workspace_id  uuid not null references workspaces on delete cascade,
  system        text not null,
  primary key (workspace_id, system)
);

-- The warehouse: facts and scores that the pipeline builds from the working data.
create schema mart;
create table mart.bookings (
  workspace_id    uuid not null references workspaces on delete cascade,
  booking_id      uuid not null,
  account_id      uuid not null,
  brand_id        text not null,
  asked_brand_id  text not null,
  venue_id        text not null,
  room_id         text not null,
  event_date      date not null,
  room_days       numeric(5, 1) not null,
  status          text not null,
  currency        text not null,
  total_cents     int not null,
  primary key (workspace_id, booking_id)
);
create table mart.accounts (
  workspace_id    uuid not null references workspaces on delete cascade,
  account_id      uuid not null,
  events          int not null,
  brands_used     int not null,
  last_event      date,
  next_event      date,
  stage           text not null check (stage in ('new', 'active', 'quiet', 'multi-brand')),
  sent_stage      text,
  primary key (workspace_id, account_id)
);
create table mart.runs (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null references workspaces on delete cascade,
  watermark     timestamptz not null,
  rows_changed  int not null,
  checks        jsonb not null,
  ok            boolean not null,
  at            timestamptz not null default now()
);
