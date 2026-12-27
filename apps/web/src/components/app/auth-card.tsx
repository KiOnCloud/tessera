import type { ReactNode } from "react";
import { BrandMark } from "./brand-mark";

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="brand">
          <BrandMark />
          Tessera
        </p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}
