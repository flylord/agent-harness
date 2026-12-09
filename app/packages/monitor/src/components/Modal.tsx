import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import type { ReactElement, ReactNode } from 'react';

export type ModalProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function Modal({ open, title, onClose, children }: ModalProps): ReactElement {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/50" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <button
            type="button"
            onClick={onClose}
            aria-label="Zatvori"
            className="absolute top-3 right-3 inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            ×
          </button>
          <DialogTitle className="border-b border-gray-200 px-5 py-4 pr-12 font-semibold text-gray-900 dark:border-gray-800 dark:text-white">
            {title}
          </DialogTitle>
          {children}
        </DialogPanel>
      </div>
    </Dialog>
  );
}
