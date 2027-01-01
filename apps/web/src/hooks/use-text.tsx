import { createContext, type ReactNode, useContext } from "react";
import { type Formats, formatsIn } from "~/i18n/formats";
import { type Locale, type Translate, textIn } from "~/i18n/text";

const LocaleContext = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

export const useLocale = (): Locale => useContext(LocaleContext);

export const useText = (): Translate => textIn(useLocale());

export const useFormats = (): Formats => formatsIn(useLocale());
