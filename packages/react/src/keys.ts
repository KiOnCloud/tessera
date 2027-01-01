import type { Keys } from "./index.ts";

type Path<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Path<T[K]>}`;
}[keyof T & string];

export type Namespace = [keyof Keys] extends [never] ? string : (keyof Keys & string) | "default";
export type Key<N extends string = "default"> = N extends keyof Keys ? Path<Keys[N]> : string;
