import { LanguageBadge } from "~/components/ui/language-badge";

type Greeting = { lang: string; tone: number; before: string; after: string };

const GREETINGS: readonly Greeting[] = [
  { lang: "en", tone: 4, before: "See you at ", after: "" },
  { lang: "vi", tone: 1, before: "Hẹn gặp bạn lúc ", after: "" },
  { lang: "ja", tone: 2, before: "", after: "にお会いしましょう" },
  { lang: "fr", tone: 5, before: "Rendez-vous à ", after: "" },
  { lang: "es", tone: 6, before: "Nos vemos a las ", after: "" },
  { lang: "de", tone: 3, before: "Wir sehen uns um ", after: "" },
];

export function AuthGreetings() {
  return (
    <div className="auth-greetings" aria-hidden="true">
      {GREETINGS.map((greeting) => (
        <p
          key={greeting.lang}
          className="auth-greeting"
          lang={greeting.lang}
          data-tone={greeting.tone}
        >
          <LanguageBadge lang={greeting.lang} tone={greeting.tone} />
          <span>
            {greeting.before}
            <span className="mark-placeholder">{"{time}"}</span>
            {greeting.after}
          </span>
        </p>
      ))}
    </div>
  );
}
