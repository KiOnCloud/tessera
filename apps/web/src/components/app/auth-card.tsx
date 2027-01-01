import type { ReactNode } from "react";
import { AuthGreetings } from "./auth-greetings";
import { BrandMark } from "./brand-mark";
import { LanguageSelect } from "./language-select";

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-card-head">
          <p className="brand">
            <BrandMark />
            Tessera
          </p>
          <LanguageSelect />
        </div>
        <h1>{title}</h1>
        {children}
      </section>
      <AuthGreetings />
    </main>
  );
}
