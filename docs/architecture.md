# How Holdfast is built, and why

## The problem

A group has grown by joining venue brands. Each still sells its own rooms. When a client asks one brand for a day that is
full, the booking leaves the group, although a sister house nearby has the right room. Nobody sees it, because the
calendars, the CRM and the finance system each know a part.

## The shape

```mermaid
flowchart LR
  client([Client]) --> pages
  team([Team]) --> pages
  agent([AI agent]) -->|MCP, may only suggest| modules
  subgraph app [One Next.js app]
    pages[Pages and actions] --> modules[Briefs, venues, bookings]
    outbox[Outbox sender]
    pipeline[Pipeline]
  end
  subgraph pg [One PostgreSQL]
    data[(Working data and outbox)]
    mart[(Warehouse schema)]
  end
  modules --> data
  data --> outbox
  outbox --> sf[Salesforce]
  outbox --> ns[NetSuite]
  ns -->|signed webhook| modules
  data --> pipeline --> mart
  mart -->|account stages| outbox
```

One app, one language, one database. Modules are folders with a border that a test keeps, not services with a network
between them. What decides something (price, ranking, permissions, a booking's life, the check of a brief) is a pure
function. Only what may one day be swapped has an interface: the reader of enquiries, the connection to another system,
and the database.

## Decisions

### One app instead of services

A small team changes these parts together, and a booking with its messages must be one transaction. Services would add
deployments, versions and half-finished states, and solve no problem that exists here.
**Look again when** two teams block each other, or one part needs very different hardware.

### PostgreSQL keeps "one room, one event"

An exclusion constraint on workspace, room and time range refuses a second booking. A check in code ("is it free? then
save") has a gap between its two steps, and two people can fit into it. The tests let ten people race for a room on a
real server: one gets it, nine get a clear answer. The range also holds the hour for turning the room around, and is
worked out in the venue's time zone.

### Transactional outbox for Salesforce and NetSuite

Calling another system while saving has no good order. Save first, and the call may fail. Call first, and the save may
fail. So the change, its event and its messages are saved together, and sent afterwards.

- **At least once.** A sender can die after sending and before writing that down. So each message is an upsert on our own
  ID, and sending it twice changes nothing.
- **The state, not the change.** A message carries the booking as it is now. Several changes in a row become one message,
  and an old one can't overwrite a new one, because two are never sent at once for the same booking.
- **A lease, not a lock.** No transaction stays open while we wait for the other side.
- Failures that pass by themselves are tried again after 5 s, 20 s, 80 s, 5 min and 21 min. Others stop at once and raise
  an alarm.

**What it costs:** Salesforce is a few seconds behind. **Look again when** there are more events than one database can
comfortably queue. A broker can then read the same outbox.

### Comparing the books

Every message can arrive and the two sides can still differ, because people edit orders by hand. So we also compare
amounts and states with NetSuite, and show the differences to a person.

### Warehouse as a schema, SQL as the pipeline

`mart` holds facts and account stages, filled by a few SQL statements that load only what changed. Checks run in the same
transaction. If one fails, no account stage goes back to Salesforce (reverse ETL).
**Look again when** reports slow the desk down, or data from several more systems has to come together. The same SQL can
then move to dbt and a warehouse such as Snowflake or BigQuery.

### A model reads, rules decide

A model may turn a letter into facts. It doesn't rank rooms, set prices or book.

- Each fact needs a quote that is really in the letter. Without one the field stays empty, and we ask the client.
- If the model fails or takes over 20 seconds, patterns take over.
- Whether it does its job is measured twice: before release on test enquiries (see `evals/`), and in use by counting which
  facts people correct.

On 36 test enquiries:

|                                  | Date, city and size all right | Facts right | Facts wrong | Facts missed |
| -------------------------------- | ----------------------------- | ----------- | ----------- | ------------ |
| Patterns, no model               | 24                            | 115         | 10          | 35           |
| Llama 3 8B on a laptop           | 25                            | 137         | 9           | 20           |
| The same model without the check | 23                            | 127         | 80          | 10           |

The model understands indirect wording, where the patterns get nothing (5 of 9 against 0 of 9). It invents dates when none
is given, where the patterns don't. The check costs ten true facts and stops 71 false ones. The hosted demo uses the
patterns, because anyone could run up the bill of a paid model behind a public page.

### Agents may suggest

The MCP server gives an agent five tools. Four only read. The fifth makes a suggestion that a person accepts or declines.
The pass names the workspace, so no tool takes one as an argument. Client text is labelled as untrusted, and an agent that
falls for a trick in it can still do no more than suggest.

### Row-level security under the code

Each visitor works in their own copy of the demo. The app acts as a database role that sees only the rows of the current
workspace. If a query forgets its condition, it finds nothing. In a real deployment the same line could separate
countries or companies.

### The host brand confirms

Any brand can hold a sister brand's room for a client. Only the team that will run the event can promise it. This is a
guess about how people work, and the first thing to ask a real venue team.

## Limits

- Salesforce and NetSuite are simulated. The requests follow their public documentation, but were never sent to a real
  account. Open points: getting OAuth tokens, required fields, and how `replace=item` treats a closed order.
- Claude can read the enquiries (`READER=claude`), and that path is tested with stand-in answers. It has no score yet.
- The AI review of pull requests runs only once the repository has an API key. It has none, so it has never run.
- Signing in means choosing a name. A real desk needs single sign-on; `src/app/session.ts` is the place for it.
- The AWS files are validated and tested with a stand-in provider. They were never applied.
- On free hosting the clock turns once a day. Opening the desk sends waiting messages too. In containers it turns each
  minute.
- Prices are before tax, without seasons, minimums or cancellation fees.
- English enquiries only. The test enquiries were written for this project, so their score is no promise for real ones.
