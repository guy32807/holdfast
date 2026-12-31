import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="message">
      <h1>There is nothing here</h1>
      <p>The page doesn't exist, or it belonged to a demo that has ended. Demos last two days.</p>
      <p>
        <Link href="/">Start a new one</Link>
      </p>
    </main>
  );
}
