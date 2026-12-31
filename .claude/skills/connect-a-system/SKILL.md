---

name: connect-a-system
description: Connect Holdfast to another business system (CRM, ERP, HR, email), or send more to Salesforce or NetSuite. Use when a change here must be known there.
---

1. Ask what decision the data serves there, and which side owns each field. If both sides may change it, stop and ask.
2. Read the system's own documentation for one thing: how to write the same record twice without making two. It's usually
   an external ID with an upsert. Link the page in the pull request.
3. `src/modules/integrations/events.ts`: say which events the system listens to.
4. `adapters.ts`: one function per record. Take what the booking is _now_, not what the event said.
   Give up at once on 4xx, except 401, 408 and 429.
5. `simulator.ts`: the path and the method, with the system's real status codes.
6. Extend the `destination` check in a new migration.
7. Tests in `tests/integrations.test.ts`: arrives; arrives once when sent twice; waits while the system is down;
   gets stuck, and says so, when the message is wrong.
8. In the pull request, say what you couldn't try against the real system.
