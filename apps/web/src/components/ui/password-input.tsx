'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Input } from './input';

/**
 * Password field with a "Show password" toggle (a real `<button type="button">` with
 * `aria-pressed`), shared by the shop account forms and the admin sign-in. The value, autofill and
 * password-manager behaviour are those of the plain input; only `type` switches.
 */
function PasswordInput({ className, ref, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  const t = useTranslations('common.password');
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn('pr-10', className)}
        {...props}
      />
      <button
        type="button"
        aria-pressed={visible}
        aria-label={t('show')}
        aria-controls={props.id}
        onClick={() => setVisible((v) => !v)}
        disabled={props.disabled}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-focus disabled:opacity-50"
      >
        {visible ? (
          <EyeOff className="size-4" aria-hidden />
        ) : (
          <Eye className="size-4" aria-hidden />
        )}
      </button>
    </div>
  );
}

export { PasswordInput };
