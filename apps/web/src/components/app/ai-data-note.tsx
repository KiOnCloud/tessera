export function AiDataNote({ className }: { className: string }) {
  return (
    <p className={className}>
      Drafting sends the source text, its context, the glossary terms it contains and up to three
      approved translations from this project to the Claude API. Nothing is sent until someone
      presses a Draft with AI button.
    </p>
  );
}
