import { ShownError } from "./shown-error";

export const FEATURES = ["ai-vendors", "public-pages", "guide-emails", "billing"] as const;
export type Feature = (typeof FEATURES)[number];

export class FeatureOff extends ShownError {
  readonly status = 404;

  constructor() {
    super("refusal.featureOff");
    this.name = "FeatureOff";
  }
}

const isFeature = (name: string): name is Feature => FEATURES.some((known) => known === name);

export function readFeatures(value: string | undefined): readonly Feature[] {
  const names = (value ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
  const unknown = names.find((name) => !isFeature(name));
  if (unknown !== undefined) {
    throw new Error(`FEATURES may list ${FEATURES.join(", ")}, got "${unknown}"`);
  }
  return FEATURES.filter((feature) => names.includes(feature));
}

export function requireFeature(feature: Feature | undefined, on: readonly Feature[]): void {
  if (feature !== undefined && !on.includes(feature)) throw new FeatureOff();
}
