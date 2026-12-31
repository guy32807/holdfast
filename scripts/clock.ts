// Turns the clock once a minute, next to the app. Vercel has its own cron, so this is only for containers.
// Several clocks at once do no harm: each turn takes only work that nobody else has taken.
const url = `${process.argv[2] ?? "http://127.0.0.1:3000"}/api/jobs/tick`;

for (;;) {
  try {
    const answer = await fetch(url, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      signal: AbortSignal.timeout(50_000),
    });
    if (!answer.ok) console.error(JSON.stringify({ level: "error", event: "clock.refused", status: answer.status }));
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", event: "clock.unreachable", kind: (error as Error).name }));
  }
  await new Promise((done) => setTimeout(done, 60_000));
}

export {};
