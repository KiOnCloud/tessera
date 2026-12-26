import type { AiStatus } from "~/server/ai/usage";

const count = new Intl.NumberFormat("en");
const monthName = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function AiSection({ status }: { status: AiStatus }) {
  const used = count.format(status.tiles);
  return (
    <section className="card" aria-labelledby="ai-heading">
      <h2 id="ai-heading">AI drafts</h2>
      {status.available ? (
        <p className="muted">
          Translators can ask Claude for a first draft of a missing translation. A draft always
          waits for a person to review and approve it.
        </p>
      ) : (
        <p className="note">
          AI drafting is off because this server has no Claude API key. Whoever runs the server
          turns it on by setting ANTHROPIC_API_KEY; the Draft with AI buttons appear after that.
        </p>
      )}
      <dl className="facts">
        <dt>Model</dt>
        <dd>
          <code>{status.model}</code>
        </dd>
        <dt>Used in {monthName.format(new Date(`${status.month}-01T00:00:00Z`))}</dt>
        <dd>
          {status.limit === null
            ? `${used} AI drafts, no monthly limit`
            : `${used} of ${count.format(status.limit)} AI drafts`}
        </dd>
        <dt>Tokens this month</dt>
        <dd>
          {count.format(status.inputTokens)} in, {count.format(status.outputTokens)} out
        </dd>
      </dl>
      {status.limitReached ? (
        <p className="form-error" role="status">
          This workspace has reached its monthly limit. AI drafting starts again on the 1st.
        </p>
      ) : null}
      <p className="note">
        Drafting sends the source text, its context, the glossary terms it contains and up to three
        approved translations from this project to the Claude API. Nothing is sent until someone
        presses a Draft with AI button.
      </p>
    </section>
  );
}
