import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="placeholder">
      <h1>Tessera</h1>
      <p>Translation management for software products.</p>
    </main>
  );
}
