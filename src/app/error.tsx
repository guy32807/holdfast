"use client";

export default function Failed({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="message">
      <h1>This page didn't load</h1>
      <p>Your data is safe. Please try again.{error.digest && ` If it keeps happening, the number is ${error.digest}.`}</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
