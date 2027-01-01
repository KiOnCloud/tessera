import en from "./messages/en.json";
import vi from "./messages/vi.json";

export const tessera = {
  from: process.env.TESSERA_ADDRESS,
  language: "vi",
  fallback: "en",
  strings: { en, vi },
};
