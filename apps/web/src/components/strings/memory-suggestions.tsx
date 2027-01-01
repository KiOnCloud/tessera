import { Button } from "~/components/ui/button";
import type { Suggestion } from "~/server/repo/memory";
import { useSuggestions } from "./board-data";
import type { TileRef } from "./board-model";

type MemorySuggestionsProps = {
  slug: string;
  at: TileRef;
  source: string;
  draft: string;
  enabled: boolean;
  onUse: (text: string) => void;
};

const percent = (similarity: number) => `${Math.floor(similarity * 100)}%`;

const placeOf = (from: Suggestion["from"]) =>
  from.kind === "file" ? from.name : `${from.project} · ${from.key}`;

export function MemorySuggestions(props: MemorySuggestionsProps) {
  const { slug, at, source, draft, enabled, onUse } = props;
  const suggestions = useSuggestions(slug, at, source, enabled);
  if (suggestions.isError) return <p className="form-error">{suggestions.error.message}</p>;
  if (suggestions.data === undefined || suggestions.data.length === 0) return null;
  return (
    <section aria-label="From memory">
      <p className="editor-section-title">From memory</p>
      <ul className="memory-list">
        {suggestions.data.map((suggestion) => (
          <li key={suggestion.text} className="memory-item">
            <span className="memory-text" lang={at.lang}>
              {suggestion.text}
            </span>
            {suggestion.source === source ? null : (
              <span className="memory-source">{suggestion.source}</span>
            )}
            <span className="memory-meta">
              {percent(suggestion.similarity)} · {placeOf(suggestion.from)}
            </span>
            <Button
              className="btn-small"
              disabled={suggestion.text === draft}
              aria-label={`Use ${suggestion.text}`}
              onClick={() => onUse(suggestion.text)}
            >
              Use
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
