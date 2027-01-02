import { useText } from "~/hooks/use-text";
import { chooseTheme, useTheme } from "~/hooks/use-theme";
import { MoonIcon, SunIcon } from "./nav-icons";

export function ThemeToggle() {
  const t = useText();
  const theme = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={t("nav.darkTheme")}
      aria-pressed={dark}
      onClick={() => chooseTheme(dark ? "light" : "dark")}
    >
      {dark ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
