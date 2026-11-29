'use client';

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useTheme } from '@/components/theme-provider';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * Toasts are a secondary channel: every error must also be shown where the user acted (inline,
 * inside an open dialog) – a modal dialog hides this region from assistive technology. Toasts stay
 * 6 s (pausing on hover / focus) and can always be closed; errors raised through `@/lib/toast`
 * stay until closed.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { preference } = useTheme();
  const t = useTranslations('common.a11y');

  return (
    <Sonner
      theme={preference}
      className="toaster group"
      containerAriaLabel={t('notifications')}
      closeButton
      duration={6_000}
      toastOptions={{ closeButtonAriaLabel: t('closeNotification') }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
