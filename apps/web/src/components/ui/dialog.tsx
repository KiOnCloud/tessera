import type { ReactNode } from "react";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

const openAsModal = (node: HTMLDialogElement | null) => {
  if (node && !node.open) node.showModal();
};

export function Dialog({ title, onClose, children }: DialogProps) {
  return (
    <dialog ref={openAsModal} className="dialog" aria-label={title} onClose={onClose}>
      <header className="dialog-header">
        <h2>{title}</h2>
        <button type="button" className="btn btn-quiet" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>
      {children}
    </dialog>
  );
}
