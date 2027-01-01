import type en from "./messages/en.json";

declare module "@tessera/react" {
  interface Keys {
    default: typeof en;
  }
}
