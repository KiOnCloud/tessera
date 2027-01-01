import { createElement } from "react";
import { T, Tessera, useT } from "../src/index.ts";

function Pay() {
  const t = useT();
  return createElement("p", null, t("pay", { amount: 12 }));
}

export const App = () =>
  createElement(
    Tessera,
    { from: "https://tessera.test/live/address", language: "vi", fallback: "en" },
    createElement(Pay),
    createElement(T, { id: "terms", components: { a: createElement("a", { href: "/terms" }) } }),
  );
