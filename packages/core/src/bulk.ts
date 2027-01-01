export const TILE_ACTIONS = [
  "approve",
  "unapprove",
  "copy-source",
  "memory",
  "fix",
  "clear",
] as const;
export const KEY_ACTIONS = ["tag", "untag", "move", "delete"] as const;

export const isReview = (action: (typeof TILE_ACTIONS)[number]): boolean =>
  action === "approve" || action === "unapprove";
