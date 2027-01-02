"use client";

import { T, useLanguage, useT } from "@tessera/react";

export function Checkout() {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  return (
    <section>
      <button type="button">{t("shop.pay", { amount: 12 })}</button>
      <p>
        <T id="shop.terms" components={{ terms: <a href="/terms">terms</a> }} />
      </p>
      <button type="button" onClick={() => void setLanguage(language === "vi" ? "en" : "vi")}>
        {language === "vi" ? "English" : "Tiếng Việt"}
      </button>
    </section>
  );
}
