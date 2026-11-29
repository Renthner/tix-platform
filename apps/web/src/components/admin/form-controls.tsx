'use client';

import { useTranslations } from 'next-intl';
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useFormStatus } from 'react-dom';
import { toast } from 'sonner';
import { PageHeaderLayout, type PageHeaderProps } from '@/components/admin/page-header-layout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useUnsavedFormGuard } from '@/components/admin/unsaved-changes';
import { Label } from '@/components/ui/label';
import type { ActionState, FieldErrorCode } from '@/lib/action-state';
import { cn } from '@/lib/utils';

export function errorOf(state: ActionState, name: string): FieldErrorCode | undefined {
  return state.status === 'error' ? state.fieldErrors?.[name] : undefined;
}

/**
 * Submission round of the surrounding <ActionForm>: `round` counts finished submissions, and
 * `claimFocus` lets the first invalid field of a round take the focus.
 */
const ActionFormRound = createContext<{
  round: number;
  claimFocus: (element: HTMLElement) => void;
} | null>(null);

/**
 * Submission round of the surrounding <ActionForm> (null outside of one): fields call
 * `claimFocus(control)` when they show an error, so the first invalid field of a round gets focus.
 */
export function useActionFormRound() {
  return useContext(ActionFormRound);
}

/** The form control a <Field> wraps (by `htmlFor`, else the first control inside). */
function controlOf(wrapper: HTMLElement | null, id: string | undefined): HTMLElement | null {
  if (id) {
    const byId = document.getElementById(id);
    if (byId) return byId;
  }
  return wrapper?.querySelector<HTMLElement>('input, select, textarea, [role="combobox"]') ?? null;
}

/** Adds (or removes) one id to a control's `aria-describedby` without touching the others. */
function setDescribedBy(element: HTMLElement, id: string, on: boolean) {
  const ids = (element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  const next = on ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter((i) => i !== id);
  if (next.length) element.setAttribute('aria-describedby', next.join(' '));
  else element.removeAttribute('aria-describedby');
}

/**
 * Label + control + hint/error of an admin form. The hint or error paragraph is linked to the
 * control (`aria-describedby`), the control carries `aria-invalid` ("false" until an error shows –
 * Firefox/Safari would otherwise announce untouched required fields as invalid), and required
 * controls get a visual asterisk next to the label (the `required` attribute itself is what
 * screen readers announce). Inside an <ActionForm> the first invalid field takes the focus, which
 * announces its error; in plain forms the error is a live region instead.
 *
 * `group`: the field wraps a set of controls (checkbox list, picker) – rendered as a
 * `<fieldset>` with the label as `<legend>`, the hint/error describing the group.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  group = false,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  error?: FieldErrorCode;
  hint?: ReactNode;
  group?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations('admin.errors');
  const form = useContext(ActionFormRound);
  const wrapper = useRef<HTMLElement>(null);
  const baseId = useId();
  const messageId = `${htmlFor ?? baseId}-message`;
  // The error stays (red border + message) until the user edits the field.
  const [dismissed, setDismissed] = useState(false);
  const round = form?.round ?? 0;
  const claimFocus = form?.claimFocus;
  useEffect(() => setDismissed(false), [error, round]);
  const shown = error && !dismissed ? error : undefined;
  const described = !!shown || !!hint;
  // Links the hint/error paragraph and keeps aria-invalid explicit ("false" while valid).
  useEffect(() => {
    if (group) {
      const fieldset = wrapper.current;
      if (!fieldset || !described) return;
      setDescribedBy(fieldset, messageId, true);
      return () => setDescribedBy(fieldset, messageId, false);
    }
    const control = controlOf(wrapper.current, htmlFor);
    if (!control) return;
    if (described) setDescribedBy(control, messageId, true);
    const ownInvalid = control.getAttribute('aria-invalid');
    const managed = ownInvalid === null || control.dataset.fieldInvalid === '';
    if (managed) {
      control.setAttribute('aria-invalid', shown ? 'true' : 'false');
      control.dataset.fieldInvalid = '';
    }
    return () => {
      if (described) setDescribedBy(control, messageId, false);
      if (managed) control.setAttribute('aria-invalid', 'false');
    };
  }, [group, htmlFor, messageId, described, shown]);
  useEffect(() => {
    if (!shown) return;
    const control = controlOf(wrapper.current, group ? undefined : htmlFor);
    if (!control) return;
    claimFocus?.(control);
    const clear = () => setDismissed(true);
    // Groups: any edit inside the group clears the error.
    const target: HTMLElement = group && wrapper.current ? wrapper.current : control;
    target.addEventListener('input', clear);
    target.addEventListener('change', clear);
    return () => {
      target.removeEventListener('input', clear);
      target.removeEventListener('change', clear);
    };
  }, [shown, round, htmlFor, group, claimFocus]);
  // A new submit shows the (same) error again – also in plain forms outside <ActionForm>.
  useEffect(() => {
    const formElement = wrapper.current?.closest('form');
    if (!formElement) return;
    const show = () => setDismissed(false);
    formElement.addEventListener('submit', show);
    return () => formElement.removeEventListener('submit', show);
  }, []);
  const message = shown ? (
    // Inside an <ActionForm> the focus moves to the field, which announces the linked error; a
    // live region on top would be announced twice (or compete with the toast).
    <p id={messageId} className="text-xs text-destructive" role={form ? undefined : 'alert'}>
      {t(shown)}
    </p>
  ) : hint ? (
    <p id={messageId} className="text-xs text-muted-foreground">
      {hint}
    </p>
  ) : null;
  // Asterisk only while the wrapped control is `required` (CSS :has – no JS, no flash).
  const requiredMark = (
    <span
      aria-hidden="true"
      className="-ms-1 hidden text-destructive group-has-required/field:inline"
    >
      *
    </span>
  );
  if (group) {
    return (
      <fieldset
        ref={wrapper as RefObject<HTMLFieldSetElement>}
        className={cn('group/field m-0 min-w-0 space-y-1.5 border-0 p-0', className)}
      >
        <legend className="mb-1.5 flex items-center gap-2 p-0 text-sm leading-none font-medium">
          {label}
          {requiredMark}
        </legend>
        {children}
        {message}
      </fieldset>
    );
  }
  return (
    <div
      ref={wrapper as RefObject<HTMLDivElement>}
      className={cn('group/field space-y-1.5', className)}
    >
      <Label htmlFor={htmlFor}>
        {label}
        {requiredMark}
      </Label>
      {children}
      {message}
    </div>
  );
}

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

/** Pending state of the surrounding <ActionForm> (null outside of one). */
const ActionFormPending = createContext<boolean | null>(null);

/**
 * Form bound to a `useActionState` dispatcher.
 *
 * Unlike `<form action={…}>`, it does NOT let React reset the form after the action:
 * React 19 resets uncontrolled fields (inputs, switches) to their initial defaults after
 * every form action – on validation errors the user's input vanished, and after saving
 * fields briefly showed stale values. Here the user's input always stays; forms that
 * create new items pass `resetOnSuccess` (the action state) to clear themselves.
 */
export function ActionForm({
  action,
  resetOnSuccess,
  unsavedGuard,
  children,
  ...props
}: Omit<ComponentProps<'form'>, 'action' | 'onSubmit'> & {
  action: (formData: FormData) => void;
  resetOnSuccess?: ActionState;
  /**
   * Warn before leaving the page with unsaved edits in this form. Pass the form's action state:
   * a `success` result marks the current data as saved.
   */
  unsavedGuard?: ActionState;
}) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const [round, setRound] = useState(0);
  const wasPending = useRef(false);
  const focusedRound = useRef(-1);
  useEffect(() => {
    if (wasPending.current && !pending) setRound((r) => r + 1);
    wasPending.current = pending;
  }, [pending]);
  const claimFocus = useCallback(
    (element: HTMLElement) => {
      // Fields claim in document order: the first invalid field of a round gets the focus.
      if (focusedRound.current === round) return;
      focusedRound.current = round;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      element.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      element.focus({ preventScroll: true });
    },
    [round],
  );
  const roundValue = useMemo(() => ({ round, claimFocus }), [round, claimFocus]);
  useUnsavedFormGuard(formRef, unsavedGuard, unsavedGuard !== undefined);
  const lastAt = useRef<number | null>(null);
  useEffect(() => {
    if (!resetOnSuccess || resetOnSuccess.status !== 'success') return;
    if (resetOnSuccess.at === lastAt.current) return;
    lastAt.current = resetOnSuccess.at;
    formRef.current?.reset();
  }, [resetOnSuccess]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Submit events of forms rendered in a portal (e.g. confirm dialogs) bubble through the React
    // tree to this form; they belong to their own ActionForm.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (pending) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const owned =
      submitter instanceof HTMLElement &&
      'form' in submitter &&
      submitter.form === event.currentTarget;
    const formData = new FormData(event.currentTarget, owned ? (submitter as HTMLElement) : null);
    startTransition(() => action(formData));
  };

  return (
    <ActionFormPending.Provider value={pending}>
      <ActionFormRound.Provider value={roundValue}>
        <form ref={formRef} {...props} onSubmit={onSubmit}>
          {children}
        </form>
      </ActionFormRound.Provider>
    </ActionFormPending.Provider>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  ...props
}: ComponentProps<typeof Button> & { pendingLabel?: ReactNode }) {
  const status = useFormStatus();
  const actionFormPending = useContext(ActionFormPending);
  const pending = actionFormPending ?? status.pending;
  const t = useTranslations('common.actions');
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? (pendingLabel ?? t('saving')) : children}
    </Button>
  );
}

/** Shows a toast on success and an alert for form-level errors of an action state. */
export function ActionFeedback({ state }: { state: ActionState }) {
  const tMessages = useTranslations('admin.messages');
  const tForm = useTranslations('admin.errors.form');
  const lastAt = useRef<number | null>(null);
  useEffect(() => {
    if (state.status === 'idle' || state.at === lastAt.current) return;
    lastAt.current = state.at;
    if (state.status === 'success') toast.success(tMessages(state.message ?? 'saved'));
    else if (!state.formError) toast.error(tForm('validation'));
  }, [state, tMessages, tForm]);
  if (state.status !== 'error' || !state.formError) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{tForm(state.formError)}</AlertDescription>
    </Alert>
  );
}

/** Same markup as `AdminPageHeader` (one visual for every admin page), without breadcrumbs. */
export function PageHeader(props: Omit<PageHeaderProps, 'breadcrumbs'>) {
  return <PageHeaderLayout {...props} />;
}
