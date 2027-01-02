import type { ReactNode } from "react";
import { useText } from "~/hooks/use-text";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

const openAsModal = (node: HTMLDialogElement | null) => {
  if (node && !node.open) node.showModal();
};

export function Dialog({ title, onClose, children }: DialogProps) {
  const t = useText();
  return (
    <dialog ref={openAsModal} className="dialog" aria-label={title} onClose={onClose}>
      <header className="dialog-header">
        <h2>{title}</h2>
        <button
          type="button"
          className="btn btn-quiet"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          ✕
        </button>
      </header>
      {children}
    </dialog>
  );
}
