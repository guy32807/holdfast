# A client who asks a full house gets a room in a sister house

**Why.** An enquiry goes to one brand. If it's full, the client gets a no, and nobody checks the other brands.

**True afterwards.**

- [x] A search covers every brand in the client's city, and says which rooms are too small, taken or free.
- [x] Each room comes with reasons and gaps that a person can read out to the client.
- [x] A room without step-free access goes to the end of the list when the client needs it.
- [x] For a taken room, the nearest free days are shown.
- [x] A sister brand's room can be held for the client. Only the host brand or Operations can confirm it.
- [x] Reports show what stayed in the group this way, per currency.

**Not part of this.** Commission between brands, splitting an event over two houses, other cities.

**Where.** `venues/match.ts` ranks, `venues/search.ts` asks the database, and `bookings.asked_brand_id` remembers whom
the client wrote to.

**What can go wrong.** Two clients want the last room: the database lets one through, and the other sees what is still
free. A hold runs out: the room is free at once, even before the clean-up job has seen it.

**How we'll know it helps.** "Kept in the group" on the Reports page.
