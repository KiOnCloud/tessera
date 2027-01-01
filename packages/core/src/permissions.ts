export const PERMISSIONS = ["view", "translate", "review", "edit", "manage"] as const;
export type Permission = (typeof PERMISSIONS)[number];
