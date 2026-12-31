-- Row-level security. The app works as holdfast_app, which sees only rows of the workspace named in
-- app.workspace. A forgotten "where workspace_id = ..." then returns nothing, instead of someone else's data.
-- Jobs that serve every workspace (sending, cleaning up) run as the owner of the tables.
do $$
begin
  if not exists (select from pg_roles where rolname = 'holdfast_app') then
    create role holdfast_app nologin;
  end if;
  execute format('grant holdfast_app to %I', current_user);
end $$;

grant usage on schema public, sim, mart to holdfast_app;
grant select on brands, venues, rooms, workspaces to holdfast_app;
grant select, insert on accounts, corrections, events, inbox, mart.runs to holdfast_app;
grant select, insert, update on enquiries, bookings, proposals, deliveries, mart.accounts to holdfast_app;
grant select, insert, update on mart.bookings, sim.records to holdfast_app;
grant select, insert, delete on sim.outages to holdfast_app;

do $$
declare t record;
begin
  for t in
    select table_schema, table_name from information_schema.columns
    where column_name = 'workspace_id' and table_schema in ('public', 'sim', 'mart')
  loop
    execute format('alter table %I.%I enable row level security', t.table_schema, t.table_name);
    execute format(
      'create policy own_workspace on %I.%I to holdfast_app
         using (workspace_id = nullif(current_setting(''app.workspace'', true), '''')::uuid)
         with check (workspace_id = nullif(current_setting(''app.workspace'', true), '''')::uuid)',
      t.table_schema, t.table_name);
  end loop;
end $$;

alter table workspaces enable row level security;
create policy own_workspace on workspaces to holdfast_app
  using (id = nullif(current_setting('app.workspace', true), '')::uuid);
