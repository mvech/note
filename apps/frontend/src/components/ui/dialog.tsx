import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

type DialogProps = {
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  contentClassName?: string;
} & HTMLAttributes<HTMLDivElement>;

export function Dialog({ open, onClose, children, className, contentClassName, ...props }: DialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div className={cn('ui-dialog-backdrop', className)} onClick={onClose} role="presentation" {...props}>
      <section
        className={cn('ui-dialog-content', contentClassName)}
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </section>
    </div>
  );
}
