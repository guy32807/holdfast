# Holdfast

**One enquiry. Every room in the group.**

A client writes to one venue brand. It's full that day, and the booking leaves the group, although a sister house four
blocks away has the right room. Holdfast reads the enquiry, looks in every brand, holds the room, and keeps Salesforce
and NetSuite up to date.

[**Open the demo**](https://holdfast-rooms.vercel.app) · [How it's built, and why](docs/architecture.md) · [Working on it, for people and agents](AGENTS.md)

![A client's enquiry with the facts marked, and free rooms in two sister houses](docs/enquiry.png)

The venue group is invented, and Salesforce and NetSuite are simulated. Each visitor gets a private copy, which is deleted
after two days.

## Two minutes in the demo

1. Press **Asked for a full house**, then **Find rooms**. The marked words are the proof for each fact.
2. Hold the Lecture Room, and open the desk as Maya. Maya's brand was asked, but another brand hosts, so Maya can't confirm.
3. Switch to Jonas, and confirm. Under **What happened**, see the messages go out.
4. Switch to Sam. Under **Connected systems**, take NetSuite down, confirm another booking, and bring it back.
5. Press **Change an order by hand**, then **Compare the books**.
6. Under **AI agents**, create a pass, and let Claude Code suggest rooms. A person accepts or declines.

## What's inside

|                                         |                                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **No double bookings**                  | A PostgreSQL exclusion constraint, tested with ten people racing for one room                                                   |
| **Integrations that survive an outage** | Transactional outbox, idempotent upserts, retries, signed webhooks, and a comparison of the books                               |
| **A model that has to prove it**        | Every fact needs the client's own words. On 36 test enquiries, that cut a small model's wrong facts from 80 to 9                |
| **Data that goes somewhere**            | An incremental pipeline into a warehouse schema, checks that can stop it, and account stages back to Salesforce                 |
| **Agents with limits**                  | An MCP server where agents can look and suggest, and people decide                                                              |
| **A repository agents can work in**     | [Instructions](AGENTS.md), [skills](.claude/skills), [guard hooks](.claude/hooks) with tests, and an AI review of pull requests |
| **Safe by default**                     | Row-level security, one table of permissions, strict content security policy, no client text in logs                            |

TypeScript, React 19, Next.js 16, PostgreSQL 17, Zod, Vitest, Playwright with axe, Docker, Terraform for AWS.

## Run it

    npm install
    npm run dev        # http://localhost:3700

Nothing else to install: PostgreSQL runs inside the process. For the full setup with a database server and a clock:
`docker compose up --build`.

    npm run check      # lint, format, types
    npm test
    npm run build && npm run test:e2e

## What it doesn't do

It has never talked to a real Salesforce or NetSuite account, and the AWS files were never applied. Claude as a reader is
built but not scored yet. Signing in means choosing a name. The [full list](docs/architecture.md#limits) is with the
decisions.
