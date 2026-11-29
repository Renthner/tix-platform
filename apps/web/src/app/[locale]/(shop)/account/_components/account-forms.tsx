'use client';

import type { PostalAddress } from '@tix/shared';
import { LogOut } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useActionState, useEffect, useRef } from 'react';
import { useFormStatus } from 'react-dom';
import { ActionForm } from '@/components/admin/form-controls';
import { CountrySelect } from '@/components/shop/country-select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useRouter } from '@/i18n/navigation';
import { ACCOUNT_IDLE, fieldErrorOf, type AccountFormState } from '@/lib/account-form';
import {
  changePasswordAction,
  resendVerificationAction,
  signOutAction,
  updateProfileAction,
} from '../actions';
import { FormStatus, TextField } from './form-bits';

/** Re-renders the server page once after each successful save (fresh session data). */
function useRefreshOnSuccess(state: AccountFormState) {
  const router = useRouter();
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (state.status !== 'success' || state.at === last.current) return;
    last.current = state.at;
    router.refresh();
  }, [state, router]);
}

export function ProfileForm({
  email,
  firstName,
  lastName,
  phone,
  address,
  defaultCountry,
}: {
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  address: PostalAddress | null;
  defaultCountry: string;
}) {
  const t = useTranslations('account');
  const tField = useTranslations('account.fieldErrors');
  const locale = useLocale();
  const [state, action, pending] = useActionState<AccountFormState, FormData>(
    updateProfileAction,
    ACCOUNT_IDLE,
  );
  useRefreshOnSuccess(state);
  const countryError = fieldErrorOf(state, 'country');
  return (
    <ActionForm action={action} className="space-y-4" noValidate>
      <FormStatus state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="firstName"
          label={t('fields.firstName')}
          autoComplete="given-name"
          defaultValue={firstName}
          maxLength={100}
          state={state}
        />
        <TextField
          name="lastName"
          label={t('fields.lastName')}
          autoComplete="family-name"
          defaultValue={lastName}
          maxLength={100}
          state={state}
        />
        <TextField
          name="email"
          type="email"
          label={t('fields.email')}
          value={email}
          readOnly
          disabled
          hint={t('profile.emailHint')}
          state={state}
        />
        <TextField
          name="phone"
          type="tel"
          label={t('profile.phone')}
          autoComplete="tel"
          defaultValue={phone ?? ''}
          maxLength={50}
          state={state}
        />
      </div>
      <fieldset className="space-y-4">
        <legend className="text-sm font-medium">{t('profile.addressTitle')}</legend>
        <TextField
          name="street"
          label={t('profile.street')}
          autoComplete="billing address-line1"
          defaultValue={address?.street ?? ''}
          maxLength={200}
          state={state}
        />
        <TextField
          name="addressLine2"
          label={t('profile.addressLine2')}
          autoComplete="billing address-line2"
          defaultValue={address?.addressLine2 ?? ''}
          maxLength={200}
          state={state}
        />
        <div className="grid gap-4 sm:grid-cols-[1fr_2fr_1fr]">
          <TextField
            name="postalCode"
            label={t('profile.postalCode')}
            autoComplete="billing postal-code"
            defaultValue={address?.postalCode ?? ''}
            maxLength={20}
            state={state}
          />
          <TextField
            name="city"
            label={t('profile.city')}
            autoComplete="billing address-level2"
            defaultValue={address?.city ?? ''}
            maxLength={120}
            state={state}
          />
          {/* Same country list as the checkout (autofill may insert a country name, which a
              two-letter text field would cut off). */}
          <div className="space-y-1.5">
            <Label htmlFor="account-country">{t('profile.country')}</Label>
            <CountrySelect
              id="account-country"
              name="country"
              autoComplete="billing country"
              locale={locale}
              defaultValue={address?.country ?? defaultCountry}
              invalid={Boolean(countryError)}
              aria-describedby={countryError ? 'account-country-note' : undefined}
            />
            {countryError && (
              <p id="account-country-note" className="text-xs text-destructive">
                {tField(countryError, state.status === 'error' ? (state.values ?? {}) : {})}
              </p>
            )}
          </div>
        </div>
      </fieldset>
      <Button
        type="submit"
        className="aria-disabled:opacity-60"
        aria-disabled={pending || undefined}
      >
        {pending ? t('fields.submitting') : t('profile.submit')}
      </Button>
    </ActionForm>
  );
}

export function PasswordForm({
  hasPassword,
  adminConfirm = false,
  minLength,
}: {
  hasPassword: boolean;
  /** Linked admin session without a customer password: the admin password confirms ownership. */
  adminConfirm?: boolean;
  minLength: number;
}) {
  const t = useTranslations('account');
  const [state, action, pending] = useActionState<AccountFormState, FormData>(
    changePasswordAction,
    ACCOUNT_IDLE,
  );
  useRefreshOnSuccess(state);
  return (
    <ActionForm
      action={action}
      resetOnSuccess={toResetState(state)}
      className="space-y-4"
      noValidate
    >
      <FormStatus state={state} />
      {(hasPassword || adminConfirm) && (
        <TextField
          name="currentPassword"
          type="password"
          label={adminConfirm ? t('password.adminCurrent') : t('password.current')}
          autoComplete="current-password"
          state={state}
        />
      )}
      <TextField
        name="newPassword"
        type="password"
        label={t('fields.newPassword')}
        autoComplete="new-password"
        hint={t('fields.passwordHint', { min: minLength })}
        state={state}
      />
      <TextField
        name="newPasswordConfirm"
        type="password"
        label={t('fields.passwordConfirm')}
        autoComplete="new-password"
        state={state}
      />
      <Button
        type="submit"
        className="aria-disabled:opacity-60"
        aria-disabled={pending || undefined}
      >
        {pending
          ? t('fields.submitting')
          : hasPassword
            ? t('password.submit')
            : t('password.submitSet')}
      </Button>
    </ActionForm>
  );
}

/** `ActionForm` clears itself on an admin-style success state – passwords are not kept. */
function toResetState(state: AccountFormState) {
  return state.status === 'success'
    ? { status: 'success' as const, at: state.at }
    : { status: 'idle' as const };
}

export function ResendVerificationForm({ next }: { next?: string }) {
  const t = useTranslations('account');
  const [state, action, pending] = useActionState<AccountFormState, FormData>(
    resendVerificationAction,
    ACCOUNT_IDLE,
  );
  useRefreshOnSuccess(
    state.status === 'success' && state.message === 'alreadyVerified' ? state : ACCOUNT_IDLE,
  );
  return (
    <ActionForm action={action} className="space-y-3">
      {next && <input type="hidden" name="next" value={next} />}
      <FormStatus state={state} />
      {state.status !== 'success' && (
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {pending ? t('fields.submitting') : t('overview.resend')}
        </Button>
      )}
    </ActionForm>
  );
}

function SignOutSubmit() {
  const t = useTranslations('account');
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" size="sm" disabled={pending}>
      <LogOut />
      {t('overview.signOut')}
    </Button>
  );
}

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <SignOutSubmit />
    </form>
  );
}
