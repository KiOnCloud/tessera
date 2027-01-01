import { useState } from "react";
import { useText } from "./use-text";

export function useSubmit<Args extends unknown[]>(action: (...args: Args) => Promise<void>) {
  const t = useText();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (...args: Args) => {
    setPending(true);
    setError(null);
    try {
      await action(...args);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("common.somethingWrong"));
    } finally {
      setPending(false);
    }
  };

  return { run, pending, error };
}
