'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { IDLE, type ActionState } from '@/lib/action-state';
import { ActionForm, ActionFeedback, SubmitButton } from './form-controls';

/** Button that opens a confirmation dialog and then runs a (bound) server action. */
export function ConfirmAction({
  action,
  title,
  description,
  confirmLabel,
  variant = 'destructive',
  size = 'sm',
  disabled = false,
  label,
  acknowledge,
  children,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: ReactNode;
  variant?: ComponentProps<typeof Button>['variant'];
  size?: ComponentProps<typeof Button>['size'];
  disabled?: boolean;
  /** Accessible name / tooltip for icon-only triggers. */
  label?: string;
  /** An explicit checkbox that must be ticked before the action can be confirmed. */
  acknowledge?: { name: string; label: ReactNode };
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A running action keeps the dialog open: its result must stay visible.
        if (!next && pending) return;
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant={variant === 'destructive' ? 'outline' : variant}
          size={size}
          disabled={disabled}
          aria-label={label}
          title={label}
        >
          {children}
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        onEscapeKeyDown={(e) => {
          if (pending) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {/* Mounted per opening (the dialog content unmounts on close): a reopened dialog never
            shows the previous attempt's error. */}
        <ConfirmActionForm
          action={action}
          variant={variant}
          confirmLabel={confirmLabel}
          acknowledge={acknowledge}
          onPending={setPending}
          onDone={() => {
            setPending(false);
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ConfirmActionForm({
  action,
  variant,
  confirmLabel,
  acknowledge,
  onPending,
  onDone,
  onCancel,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  variant: ComponentProps<typeof Button>['variant'];
  confirmLabel: ReactNode;
  acknowledge?: { name: string; label: ReactNode };
  onPending: (pending: boolean) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('common.actions');
  const [acknowledged, setAcknowledged] = useState(false);
  const [state, formAction, pending] = useActionState(action, IDLE);
  useEffect(() => {
    onPending(pending);
  }, [pending, onPending]);
  useEffect(() => () => onPending(false), [onPending]);
  useEffect(() => {
    if (state.status === 'success') onDone();
    // onDone is a fresh closure per render; only a new result matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <ActionForm action={formAction} className="space-y-4">
      <ActionFeedback state={state} />
      {acknowledge ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name={acknowledge.name}
            className="mt-0.5 size-4"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          <span>{acknowledge.label}</span>
        </label>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          {t('cancel')}
        </Button>
        <SubmitButton
          variant={variant}
          {...(acknowledge && !acknowledged ? { disabled: true } : {})}
        >
          {confirmLabel}
        </SubmitButton>
      </DialogFooter>
    </ActionForm>
  );
}
