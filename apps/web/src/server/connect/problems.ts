export const ASK_PROBLEMS = ["app", "address", "request", "server", "busy"] as const;
export type AskProblem = (typeof ASK_PROBLEMS)[number];
