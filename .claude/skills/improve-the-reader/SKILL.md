---

name: improve-the-reader
description: Improve how enquiries are read into briefs, by rules, prompt or model. Use when a brief was read wrongly or a score should go up.
---

1. Write the enquiry that went wrong as a new case in `evals/cases.ts`. Invent the text; never copy a client's.
   Decide what is expected by reading it as a person would, before you look at what the reader says.
2. Score before the change: `npm run eval -- rules`, or `ollama:<model>`, or `claude` (costs money, so ask first).
3. Change one thing.
4. Score again, and compare the _wrong_ facts before the missed ones. A wrong date costs a client; a missed one costs a question.
5. Don't write a pattern for one test sentence. If it wouldn't help a sentence you haven't seen, leave it out.
6. Put both scores in the pull request, also when the change didn't help.
