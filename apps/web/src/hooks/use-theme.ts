import { useSyncExternalStore } from "react";
import { THEME_KEY } from "~/theme-script";

export type Theme = "light" | "dark";

const CHANGED = "tessera-theme-changed";
const DARK = "(prefers-color-scheme: dark)";

const systemTheme = (): Theme => (window.matchMedia(DARK).matches ? "dark" : "light");

function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  return chosen === "light" || chosen === "dark" ? chosen : systemTheme();
}

function subscribe(onChange: () => void): () => void {
  const system = window.matchMedia(DARK);
  system.addEventListener("change", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    system.removeEventListener("change", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function remember(theme: Theme | null): void {
  try {
    if (theme === null) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch (error) {
    console.warn("The chosen theme lasts until this page closes.", error);
  }
}

export function chooseTheme(theme: Theme): void {
  const followsSystem = theme === systemTheme();
  if (followsSystem) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  remember(followsSystem ? null : theme);
  window.dispatchEvent(new Event(CHANGED));
}

export function useTheme(): Theme | null {
  return useSyncExternalStore(subscribe, currentTheme, () => null);
}
