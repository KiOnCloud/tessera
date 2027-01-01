import type { ServiceId } from "./checks";

export const LANGUAGES = ["en", "vi"] as const;
export type Language = (typeof LANGUAGES)[number];
type Unit = "day" | "hour" | "minute" | "second";

type Texts = {
  title: string;
  about: string;
  services: Record<ServiceId, string>;
  good: string;
  down: (names: string) => string;
  allDown: string;
  late: string;
  fresh: string;
  freshNote: string;
  unknown: string;
  unknownNote: string;
  checked: (length: string) => string;
  lastDays: string;
  noData: string;
  noFailures: (days: number) => string;
  failures: (days: string) => string;
  history: string;
  quiet: string;
  wasDown: (name: string, length: string) => string;
  isDown: (name: string, length: string) => string;
  since: (start: string) => string;
  between: (start: string, end: string) => string;
  older: string;
  help: string;
  app: string;
  otherLanguage: string;
  units: Record<Unit, (count: number) => string>;
};

const english = (unit: Unit) => (count: number) => `${count} ${unit}${count === 1 ? "" : "s"}`;

export const TEXTS: Record<Language, Texts> = {
  en: {
    title: "Tessera status",
    about:
      "Whether Tessera works right now, how it did in the last 90 days, and what was down when.",
    services: {
      website: "Website",
      api: "API, command line and agents",
      database: "Database",
      live: "Published texts",
    },
    good: "All good",
    down: (names) => `Down right now: ${names}`,
    allDown: "Everything is down",
    late: "Checks are late",
    fresh: "No checks yet",
    freshNote: "The first one comes within a minute.",
    unknown: "No figures right now",
    unknownNote:
      "The database of this page does not answer. Tessera has another one and may well work.",
    checked: (length) => `Checked ${length} ago`,
    lastDays: "Last 90 days",
    noData: "No data",
    noFailures: (days) => `${english("day")(days)} with checks, nothing failed`,
    failures: (days) => `Checks failed on ${days}`,
    history: "What happened",
    quiet: "Nothing was down.",
    wasDown: (name, length) => `${name}: down for ${length}`,
    isDown: (name, length) => `${name}: down for ${length} so far`,
    since: (start) => `Since ${start} UTC`,
    between: (start, end) => `${start} to ${end} UTC`,
    older: "Older ones are in",
    help: "Need help? Write to",
    app: "Open Tessera",
    otherLanguage: "Tiếng Việt",
    units: {
      day: english("day"),
      hour: english("hour"),
      minute: english("minute"),
      second: english("second"),
    },
  },
  vi: {
    title: "Trạng thái Tessera",
    about: "Tessera có đang hoạt động không, 90 ngày qua thế nào, và phần nào đã ngừng khi nào.",
    services: {
      website: "Trang web",
      api: "API, dòng lệnh và agent",
      database: "Cơ sở dữ liệu",
      live: "Văn bản đã xuất bản",
    },
    good: "Mọi thứ đều ổn",
    down: (names) => `Đang ngừng: ${names}`,
    allDown: "Tất cả đang ngừng",
    late: "Lần kiểm tra bị trễ",
    fresh: "Chưa có lần kiểm tra nào",
    freshNote: "Lần đầu sẽ có trong vòng một phút.",
    unknown: "Hiện không có số liệu",
    unknownNote:
      "Cơ sở dữ liệu của trang này không trả lời. Tessera dùng cơ sở dữ liệu khác và có thể vẫn hoạt động.",
    checked: (length) => `Kiểm tra ${length} trước`,
    lastDays: "90 ngày qua",
    noData: "Không có số liệu",
    noFailures: (days) => `${days} ngày có kiểm tra, không lần nào hỏng`,
    failures: (days) => `Có lần kiểm tra hỏng vào ${days}`,
    history: "Những gì đã xảy ra",
    quiet: "Chưa phần nào ngừng.",
    wasDown: (name, length) => `${name}: ngừng ${length}`,
    isDown: (name, length) => `${name}: đã ngừng ${length}`,
    since: (start) => `Từ ${start} UTC`,
    between: (start, end) => `${start} đến ${end} UTC`,
    older: "Các lần cũ hơn nằm trong",
    help: "Cần giúp đỡ? Viết cho",
    app: "Mở Tessera",
    otherLanguage: "English",
    units: {
      day: (count) => `${count} ngày`,
      hour: (count) => `${count} giờ`,
      minute: (count) => `${count} phút`,
      second: (count) => `${count} giây`,
    },
  },
};
