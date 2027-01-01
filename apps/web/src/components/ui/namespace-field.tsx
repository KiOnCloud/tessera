import { DEFAULT_NAMESPACE, NAMESPACE_MAX_LENGTH } from "@tessera/core/namespaces";
import { useId } from "react";
import { useText } from "~/hooks/use-text";
import { Field } from "./field";

type NamespaceFieldProps = {
  known: readonly string[];
  initial?: string | null;
  onChange?: (namespace: string) => void;
};

export function NamespaceField({ known, initial, onChange }: NamespaceFieldProps) {
  const t = useText();
  const listId = useId();
  return (
    <>
      <Field
        label={t("namespace.label")}
        name="namespace"
        autoComplete="off"
        maxLength={NAMESPACE_MAX_LENGTH}
        list={listId}
        defaultValue={initial ?? DEFAULT_NAMESPACE}
        hint={t("namespace.hint")}
        onChange={(event) => onChange?.(event.target.value)}
      />
      <datalist id={listId}>
        {known.map((namespace) => (
          <option key={namespace} value={namespace} />
        ))}
      </datalist>
    </>
  );
}
