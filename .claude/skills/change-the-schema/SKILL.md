---

name: change-the-schema
description: Add or change a table, column or constraint in PostgreSQL. Use for anything in db/migrations.
---

The old version of the app keeps running while the new schema is already there. So every step must suit both.

- **Add a column:** nullable or with a constant default. Fill it in a second migration, make it `not null` in a third.
- **Rename or remove:** add the new one, write to both, move the reads, remove the old one in a later release.
- **Constraint on a big table:** `add constraint ... not valid`, then `validate constraint` in the next file.
- **Index on a big table:** `create index concurrently` can't run in a transaction, and our runner uses one. Raise it first.
- **New table:** `workspace_id` with `on delete cascade`, a policy like the ones in `003_isolation.sql`, and grants for
  `holdfast_app` with only what the app does.

Put a rule in the database when breaking it would hurt a client. "One event per room" is the example.
Run `npm test` on a server too: `TEST_DATABASE_URL=postgres://... npm test`.
