export function AiDataNote({ className }: { className: string }) {
  return (
    <p className={className}>
      Drafting sends the source text, its context and what it said before it last changed, the
      project description, the note for the language, the glossary terms it contains, up to eight
      nearby strings and up to three approved translations to the Claude API. They come from this
      project, and from others in the workspace only when both share their translation memory.
      Nothing is sent until someone presses a Draft with AI button.
    </p>
  );
}
