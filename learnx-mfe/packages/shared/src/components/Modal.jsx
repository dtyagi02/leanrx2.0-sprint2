// The public API stays intentionally small, while Radix supplies dialog
// semantics, focus management, focus restoration and Escape handling.

import * as Dialog from '@radix-ui/react-dialog';

export function Modal({ titleId, title, onClose, children }) {
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal" />
        <Dialog.Content className="dialog" aria-labelledby={titleId} aria-modal="true">
          <div className="dialog-head">
            <Dialog.Title asChild><h2 id={titleId}>{title}</h2></Dialog.Title>
            <Dialog.Close asChild><button type="button" className="profile">Close</button></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
