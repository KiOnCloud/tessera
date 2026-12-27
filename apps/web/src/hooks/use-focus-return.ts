import { useEffect, useRef } from "react";

type Focusable = { focus: (options?: { preventScroll?: boolean }) => void };

export function returnFocus(
  previousId: string | null,
  currentId: string | null,
  find: (id: string) => Focusable | null,
): string | null {
  if (currentId !== null) return currentId;
  if (previousId !== null) find(previousId)?.focus({ preventScroll: true });
  return null;
}

export function useFocusReturn(openerId: string | null): void {
  const previous = useRef<string | null>(openerId);
  useEffect(() => {
    previous.current = returnFocus(previous.current, openerId, (id) => document.getElementById(id));
  }, [openerId]);
}
