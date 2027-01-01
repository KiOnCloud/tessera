import { badgePath } from "./badge-shape";

export function LanguageBadge({ lang, tone }: { lang: string; tone: number }) {
  return (
    <span
      className="language-badge"
      data-tone={tone}
      data-long={lang.length > 3}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d={badgePath(tone)} />
      </svg>
      <b>{lang}</b>
    </span>
  );
}
