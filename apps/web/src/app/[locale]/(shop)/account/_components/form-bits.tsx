'use client';

import { CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { useActionFormRound } from '@/components/admin/form-controls';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { fieldErrorOf, type AccountFormState } from '@/lib/account-form';
import { cn } from '@/lib/utils';

/** Form-level error or success message of an account action state. */
export function FormStatus({
  state,
  hideSuccess = false,
}: {
  state: AccountFormState;
  hideSuccess?: boolean;
}) {
  const t = useTranslations('account');
  if (state.status === 'error') {
    // Field-level problems are shown next to the fields.
    if (state.error === 'VALIDATION_FAILED' && state.fieldErrors) return null;
    return (
      <Alert variant="destructive" role="alert">
        <CircleAlert />
        <AlertDescription>{t(`errors.${state.error}`, state.values ?? {})}</AlertDescription>
      </Alert>
    );
  }
  if (state.status === 'success' && !hideSuccess) {
    return (
      <Alert role="status">
        <CircleCheck />
        <AlertDescription>{t(`messages.${state.message}`, state.values ?? {})}</AlertDescription>
      </Alert>
    );
  }
  return null;
}

/**
 * Labelled input with translated field error (`account.fieldErrors.<code>`). After a failed submit
 * the first invalid field of the form takes the focus (its linked error is read then – no separate
 * live region per field); password fields get a "show password" toggle.
 */
export function TextField({
  name,
  label,
  state,
  hint,
  className,
  inputClassName,
  type,
  ...inputProps
}: Omit<ComponentProps<typeof Input>, 'name' | 'id'> & {
  name: string;
  label: ReactNode;
  state: AccountFormState;
  hint?: ReactNode;
  /** Classes of the input itself (`className` styles the wrapper). */
  inputClassName?: string;
}) {
  const t = useTranslations('account.fieldErrors');
  const error = fieldErrorOf(state, name);
  const values = state.status === 'error' ? (state.values ?? {}) : {};
  const id = `account-${name}`;
  const round = useActionFormRound();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (error && inputRef.current) round?.claimFocus(inputRef.current);
    // A new round with the same error focuses again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, round?.round]);
  const control = {
    ref: inputRef,
    id,
    name,
    'aria-invalid': Boolean(error),
    'aria-describedby': error || hint ? `${id}-note` : undefined,
    className: inputClassName,
  };
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {type === 'password' ? (
        <PasswordInput {...control} {...inputProps} />
      ) : (
        <Input {...control} type={type} {...inputProps} />
      )}
      {error ? (
        <p id={`${id}-note`} className="text-xs text-destructive">
          {t(error, values)}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
