import type { Locale } from "./text";

export type Moment = Date | number;

export type Formats = {
  number: (value: number) => string;
  day: (at: Moment) => string;
  utcDay: (at: Moment) => string;
  moment: (at: Moment) => string;
  utcMoment: (at: Moment) => string;
  month: (at: Moment) => string;
};

function formatsFor(locale: Locale): Formats {
  const dates = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, options);
    return (at: Moment) => format.format(at);
  };
  const number = new Intl.NumberFormat(locale);
  return {
    number: (value) => number.format(value),
    day: dates({ dateStyle: "medium" }),
    utcDay: dates({ dateStyle: "medium", timeZone: "UTC" }),
    moment: dates({ dateStyle: "medium", timeStyle: "short" }),
    utcMoment: dates({ dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }),
    month: dates({ month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

const FORMATS: Record<Locale, Formats> = { en: formatsFor("en"), vi: formatsFor("vi") };

export const formatsIn = (locale: Locale): Formats => FORMATS[locale];
