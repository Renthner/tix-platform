'use client';

import { Check, Copy, Loader2, Wallet } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';
import { apiFetch, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

/** A value with a copy-to-clipboard button (bank details on the order page). */
export function CopyValue({
  value,
  copyText,
  strong,
  mono,
}: {
  value: string;
  copyText?: string;
  strong?: boolean;
  mono?: boolean;
}) {
  const t = useTranslations('checkout.order');
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText ?? value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t('copyFailed'));
    }
  };
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span
        className={cn(
          'min-w-0 break-words',
          strong && 'text-base font-semibold',
          mono && 'font-mono',
        )}
      >
        {value}
      </span>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-7"
        onClick={copy}
        aria-label={t('copy')}
      >
        {copied ? (
          <Check className="size-3.5" aria-hidden />
        ) : (
          <Copy className="size-3.5" aria-hidden />
        )}
      </Button>
      <span role="status" className="sr-only">
        {copied ? t('copied') : ''}
      </span>
    </span>
  );
}

/**
 * Pay a pending PayPal order (redirect to PayPal) or abandon it. Results are shown inline next to
 * the buttons (the error stays until the next attempt); after the cancel dialog closes, focus goes
 * to that status line instead of falling back to the page start.
 */
export function OrderPaymentActions({ orderId, token }: { orderId: string; token: string | null }) {
  const t = useTranslations('checkout.order.paypal');
  const tErr = useTranslations('common.errors');
  const router = useRouter();
  const [pending, setPending] = useState<'pay' | 'cancel' | null>(null);
  const [result, setResult] = useState<{ kind: 'error' | 'done'; text: string } | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const pay = async () => {
    if (pending) return;
    setPending('pay');
    setResult(null);
    try {
      const { redirect } = await apiFetch<{ redirect: string }>(`/api/orders/${orderId}/paypal`, {
        method: 'POST',
        json: { t: token ?? undefined },
      });
      window.location.assign(redirect);
    } catch (err) {
      setResult({ kind: 'error', text: errorMessage(tErr, err) });
      setPending(null);
    }
  };

  const cancel = async () => {
    if (pending) return;
    setPending('cancel');
    setResult(null);
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        json: { t: token ?? undefined },
      });
      setResult({ kind: 'done', text: t('cancelled') });
      router.refresh();
    } catch (err) {
      setResult({ kind: 'error', text: errorMessage(tErr, err) });
      // Focus sat on the status line (dialog closed): move it to the error.
      if (document.activeElement === statusRef.current)
        setTimeout(() => errorRef.current?.focus(), 0);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="lg"
        onClick={pay}
        aria-disabled={pending !== null || undefined}
        className="aria-disabled:opacity-60"
        aria-describedby={result?.kind === 'error' ? `pay-status-${orderId}` : undefined}
      >
        {pending === 'pay' ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <Wallet className="size-4" aria-hidden />
        )}
        {t('pay')}
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            aria-disabled={pending !== null || undefined}
            className="aria-disabled:opacity-60"
          >
            {t('cancel')}
          </Button>
        </DialogTrigger>
        <DialogContent
          onCloseAutoFocus={(e) => {
            // Confirming starts the request: focus its status line (the trigger is busy).
            if (pending === 'cancel' && statusRef.current) {
              e.preventDefault();
              statusRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('cancelTitle')}</DialogTitle>
            <DialogDescription>{t('cancelText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('keep')}</Button>
            </DialogClose>
            <DialogClose asChild>
              <Button variant="destructive" onClick={() => void cancel()}>
                {t('cancelConfirm')}
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Both regions stay mounted (only their text changes) so screen readers announce them. */}
      <div className="w-full text-sm">
        <p
          ref={statusRef}
          tabIndex={-1}
          role="status"
          className="text-muted-foreground outline-hidden"
          data-slot="order-payment-status"
        >
          {pending === 'cancel' ? t('cancelling') : result?.kind === 'done' ? result.text : ''}
        </p>
        <p
          ref={errorRef}
          id={`pay-status-${orderId}`}
          tabIndex={-1}
          role="alert"
          className="text-destructive outline-hidden"
          data-slot="order-payment-error"
        >
          {result?.kind === 'error' ? result.text : ''}
        </p>
      </div>
    </div>
  );
}
