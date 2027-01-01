import { useRouter } from "@tanstack/react-router";
import { useLocale, useText } from "~/hooks/use-text";
import { LOCALE_NAMES, LOCALES } from "~/i18n/text";
import { chooseLocale } from "~/server/functions/account";

export function LanguageSelect() {
  const t = useText();
  const locale = useLocale();
  const router = useRouter();

  const choose = async (chosen: string) => {
    await chooseLocale({ data: { locale: chosen } });
    await router.invalidate();
  };

  return (
    <label className="workspace-switcher language-select">
      <span className="visually-hidden">{t("nav.interfaceLanguage")}</span>
      <select value={locale} onChange={(event) => choose(event.target.value)}>
        {LOCALES.map((option) => (
          <option key={option} value={option} lang={option}>
            {LOCALE_NAMES[option]}
          </option>
        ))}
      </select>
    </label>
  );
}
