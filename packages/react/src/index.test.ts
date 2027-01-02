import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { T, Tessera, useLanguage, useT } from "./index.ts";

const strings = {
  vi: {
    terms: "Xem <a>điều khoản</a> của {shop}<br/>{count, plural, other {# mục}}",
    nav: { home: "Trang chủ" },
    open: "<a>Một <b>hai</a> ba",
    broken: "Chào {name",
  },
  en: { help: "Help" },
  "shop/vi": { buy: "Mua" },
};

const rendered = (child: ReactNode) =>
  renderToStaticMarkup(
    createElement(
      Tessera,
      { language: "vi-VN", fallback: "en", strings, onError: () => {} },
      child,
    ),
  );

function Words() {
  const t = useT();
  const shop = useT("shop");
  const { language } = useLanguage();
  return [t("nav.home"), t("help"), shop("buy"), t("not.there"), language].join(" | ");
}

test("a hook gives the texts of each namespace, with parents and fallbacks", () => {
  expect(rendered(createElement(Words))).toBe("Trang chủ | Help | Mua | not.there | vi-VN");
});

test("tags with a given element become it, and a value cannot bring a tag", () => {
  const html = rendered(
    createElement(T, {
      id: "terms",
      values: { shop: "<a>An & Co</a>", count: 2 },
      components: { a: createElement("a", { href: "/terms" }), br: createElement("br") },
    }),
  );
  expect(html).toBe(
    'Xem <a href="/terms">điều khoản</a> của &lt;a&gt;An &amp; Co&lt;/a&gt;<br/>2 mục',
  );
});

test("a tag without an element shows as written, and one that nobody closes does not break", () => {
  expect(rendered(createElement(T, { id: "terms", values: { shop: "x", count: 1 } }))).toContain(
    "&lt;a&gt;điều khoản&lt;/a&gt;",
  );
  const components = { a: createElement("a"), b: createElement("b") };
  expect(rendered(createElement(T, { id: "open", components }))).toBe("<a>Một <b></b>hai</a> ba");
});

test("a text that is no message shows its words", () => {
  expect(rendered(createElement(T, { id: "broken", values: { name: "An" } }))).toBe("Chào {name");
});

test("a component outside says what is missing", () => {
  expect(() => renderToStaticMarkup(createElement(Words))).toThrow("no <Tessera> around");
});
