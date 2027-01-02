import type { Plans } from "./plans";

const metered = new WeakMap<object, Plans>();

export const meterDb = (db: object, plans: Plans): void => {
  metered.set(db, plans);
};

export const plansFor = (db: object): Plans | null => metered.get(db) ?? null;
