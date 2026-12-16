'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PasskeyButton } from '@/components/admin/auth/passkey-button';
import { ActionForm } from '@/components/admin/form-controls';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Link } from '@/i18n/navigation';
import { cancelTwoFactorAction, loginAction, twoFactorAction, type LoginState } from './actions';

export function LoginForm({
  initialStep,
  notice,
  passkeys,
  demo,
}: {
  initialStep: LoginState['step'];
  /** Public demo: the published demo account (shown and pre-filled). */
  demo?: { email: string; password: string } | null;
  /** The public URL allows passkeys: offer "Sign in with passkey". */
  passkeys: boolean;
  notice?: 'reset' | 'invited' | null;
}) {
  const t = useTranslations('admin.login');
  const ts = useTranslations('adminSecurity.login');
  const [state, setState] = useState<LoginState>({ step: initialStep, error: null });
  const [pending, setPending] = useState(false);

  const submit = async (formData: FormData) => {
    setPending(true);
    try {
      setState(
        await (state.step === 'code'
          ? twoFactorAction(state, formData)
          : loginAction(state, formData)),
      );
    } finally {
      setPending(false);
    }
  };

  if (state.step === 'code') {
    return (
      <ActionForm action={submit} className="space-y-4">
        <p className="text-sm text-muted-foreground">{ts('codeIntro')}</p>
        {state.error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{ts(`errors.${state.error}`)}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-2">
          <Label htmlFor="code">{ts('code')}</Label>
          {/* Hint above the field: keyboards and the code autofill bar never cover it. */}
          <p id="code-hint" className="text-xs text-muted-foreground">
            {ts('codeHint')}
          </p>
          <Input
            id="code"
            name="code"
            autoComplete="one-time-code"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-describedby="code-hint"
            autoFocus
            required
          />
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? t('submitting') : ts('verify')}
        </Button>
        <PasskeyButton
          mode="second-factor"
          label={ts('passkeySecondFactor')}
          disabled={pending}
          onError={(error) => setState({ step: 'code', error })}
        />
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={pending}
          onClick={async () => setState(await cancelTwoFactorAction())}
        >
          {ts('back')}
        </Button>
      </ActionForm>
    );
  }

  return (
    <ActionForm action={submit} className="space-y-4">
      {notice && (
        <Alert>
          <AlertDescription>{ts(`notice.${notice}`)}</AlertDescription>
        </Alert>
      )}
      {demo && (
        <Alert data-testid="demo-credentials">
          <AlertDescription className="space-y-1">
            <p className="font-medium text-foreground">{t('demoTitle')}</p>
            <p>{t('demoIntro')}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 font-mono text-xs">
              <dt className="font-sans">{t('demoEmail')}</dt>
              <dd className="break-all select-all">{demo.email}</dd>
              <dt className="font-sans">{t('demoPassword')}</dt>
              <dd className="break-all select-all">{demo.password}</dd>
            </dl>
          </AlertDescription>
        </Alert>
      )}
      {state.error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {state.error === 'INVALID_CODE' ? t('errors.INVALID') : ts(`errors.${state.error}`)}
          </AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="email">{t('email')}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          defaultValue={demo?.email}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">{t('password')}</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          defaultValue={demo?.password}
          required
        />
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t('submitting') : t('submit')}
      </Button>
      {passkeys && (
        <>
          <p className="text-center text-xs text-muted-foreground">{ts('or')}</p>
          <PasskeyButton
            mode="login"
            label={ts('passkey')}
            disabled={pending}
            onError={(error) => setState({ step: 'password', error })}
          />
        </>
      )}
      <p className="text-center text-sm">
        <Link href="/admin/forgot-password" className="text-muted-foreground underline">
          {ts('forgot')}
        </Link>
      </p>
    </ActionForm>
  );
}
