'use client';

import { Loader2, Pencil, Send } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useRouter } from '@/i18n/navigation';
import { apiFetch, errorMessage } from '@/lib/api';

interface Props {
  /** Order page only; the holder page and the admin screens pass `apiBase`. */
  orderId?: string;
  token: string | null;
  ticketId: string;
  /** Code shown in the dialog titles. */
  ticketCode: string;
  attendeeName: string | null;
  canChangeName: boolean;
  canTransfer: boolean;
  /** Admin screens post to the admin API (no policy, no order token). */
  apiBase?: string;
  /** Admin: the recipient field also accepts the buyer's address (hands the ticket back). */
  admin?: boolean;
}

/** Field problems of the self-service dialogs (shown inline, linked to the control). */
type FieldProblem = 'required' | 'email' | 'mismatch';

/** Shows a success toast once the dialog is gone (the page outside a modal is hidden from AT). */
function toastAfterClose(text: string) {
  setTimeout(() => toast.success(text), 300);
}

/**
 * Per-ticket self-service on the order page: change the attendee name / hand the ticket over.
 * Errors are shown inside the open dialog (a modal hides the toast region from screen readers),
 * the submit buttons stay focusable and report missing input on submit.
 */
export function TicketSelfServiceActions({
  orderId,
  token,
  ticketId,
  ticketCode,
  attendeeName,
  canChangeName,
  canTransfer,
  apiBase,
  admin = false,
}: Props) {
  const t = useTranslations('checkout.order.selfService');
  const tErr = useTranslations('common.errors');
  const tField = useTranslations('common.fieldErrors');
  const router = useRouter();
  const base = apiBase ?? `/api/orders/${orderId}/tickets/${ticketId}`;

  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState(attendeeName ?? '');
  const [nameProblem, setNameProblem] = useState<FieldProblem | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientEmailRepeat, setRecipientEmailRepeat] = useState('');
  const [message, setMessage] = useState('');
  const [problems, setProblems] = useState<Partial<Record<'rn' | 're' | 'rr', FieldProblem>>>({});
  const [transferError, setTransferError] = useState<string | null>(null);
  const [pending, setPending] = useState<'name' | 'transfer' | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const transferRefs = {
    rn: useRef<HTMLInputElement>(null),
    re: useRef<HTMLInputElement>(null),
    rr: useRef<HTMLInputElement>(null),
  };

  const emailsMatch = () =>
    recipientEmail.trim().toLowerCase() === recipientEmailRepeat.trim().toLowerCase();
  const problemText = (p: FieldProblem) =>
    p === 'mismatch' ? t('recipientEmailMismatch') : tField(p);

  const saveName = async () => {
    if (pending) return;
    setNameError(null);
    if (name.trim() === '') {
      setNameProblem('required');
      nameRef.current?.focus();
      return;
    }
    setPending('name');
    try {
      await apiFetch(`${base}/name`, { method: 'POST', json: { t: token ?? undefined, name } });
      setNameOpen(false);
      toastAfterClose(t('nameSaved'));
      router.refresh();
    } catch (err) {
      setNameError(errorMessage(tErr, err));
    } finally {
      setPending(null);
    }
  };

  const transfer = async () => {
    if (pending) return;
    setTransferError(null);
    // Checked on submit (and the repeat on leaving the field) – never while typing.
    const found: Partial<Record<'rn' | 're' | 'rr', FieldProblem>> = {};
    if (recipientName.trim() === '') found.rn = 'required';
    if (recipientEmail.trim() === '') found.re = 'required';
    else if (transferRefs.re.current && !transferRefs.re.current.validity.valid) found.re = 'email';
    if (recipientEmailRepeat.trim() === '') found.rr = 'required';
    else if (!emailsMatch()) found.rr = 'mismatch';
    setProblems(found);
    const first = (['rn', 're', 'rr'] as const).find((k) => found[k]);
    if (first) {
      transferRefs[first].current?.focus();
      return;
    }
    setPending('transfer');
    try {
      await apiFetch(`${base}/transfer`, {
        method: 'POST',
        json: {
          t: token ?? undefined,
          recipientName,
          recipientEmail,
          ...(message.trim() ? { message } : {}),
        },
      });
      setTransferOpen(false);
      toastAfterClose(t('transferred'));
      setRecipientName('');
      setRecipientEmail('');
      setRecipientEmailRepeat('');
      setMessage('');
      router.refresh();
    } catch (err) {
      setTransferError(errorMessage(tErr, err));
    } finally {
      setPending(null);
    }
  };

  /** Keeps the dialog open while a request runs (Esc / outside click). */
  const guard = (e: Event) => {
    if (pending) e.preventDefault();
  };

  const fieldProps = (key: 'rn' | 're' | 'rr') => {
    const problem = problems[key];
    return {
      ref: transferRefs[key],
      id: `${key}-${ticketId}`,
      'aria-invalid': problem !== undefined,
      'aria-describedby': problem ? `${key}-${ticketId}-error` : undefined,
    };
  };
  const fieldError = (key: 'rn' | 're' | 'rr') =>
    problems[key] ? (
      <p id={`${key}-${ticketId}-error`} className="text-xs text-destructive">
        {problemText(problems[key]!)}
      </p>
    ) : null;
  const clearProblem = (key: 'rn' | 're' | 'rr') =>
    setProblems((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  return (
    <div className="flex items-center gap-2" data-slot="ticket-self-service">
      {canChangeName && (
        <Dialog
          open={nameOpen}
          onOpenChange={(open) => {
            setNameOpen(open);
            setNameError(null);
            setNameProblem(null);
          }}
        >
          <DialogTrigger asChild>
            <Button variant="ghost" size="sm" data-slot="ticket-change-name">
              <Pencil className="size-4" aria-hidden />
              {t('changeName')}
            </Button>
          </DialogTrigger>
          <DialogContent onEscapeKeyDown={guard} onInteractOutside={guard}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveName();
              }}
              className="space-y-4"
              noValidate
            >
              <DialogHeader>
                <DialogTitle>{t('nameTitle', { code: ticketCode })}</DialogTitle>
                <DialogDescription>{t('nameText')}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor={`name-${ticketId}`}>{t('nameLabel')}</Label>
                <Input
                  ref={nameRef}
                  id={`name-${ticketId}`}
                  name="attendeeName"
                  value={name}
                  maxLength={120}
                  required
                  autoComplete="off"
                  aria-invalid={nameProblem !== null}
                  aria-describedby={nameProblem ? `name-${ticketId}-error` : undefined}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameProblem(null);
                  }}
                />
                {nameProblem && (
                  <p id={`name-${ticketId}-error`} className="text-xs text-destructive">
                    {problemText(nameProblem)}
                  </p>
                )}
              </div>
              {nameError && (
                <p
                  id={`name-${ticketId}-failed`}
                  role="alert"
                  className="text-sm text-destructive"
                  data-slot="ticket-dialog-error"
                >
                  {nameError}
                </p>
              )}
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    {t('cancel')}
                  </Button>
                </DialogClose>
                <Button
                  type="submit"
                  className="aria-disabled:opacity-60"
                  aria-disabled={pending !== null || undefined}
                  aria-describedby={nameError ? `name-${ticketId}-failed` : undefined}
                >
                  {pending === 'name' && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {t('save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {canTransfer && (
        <Dialog
          open={transferOpen}
          onOpenChange={(open) => {
            setTransferOpen(open);
            setTransferError(null);
            setProblems({});
          }}
        >
          <DialogTrigger asChild>
            <Button variant="ghost" size="sm" data-slot="ticket-transfer">
              <Send className="size-4" aria-hidden />
              {t('transfer')}
            </Button>
          </DialogTrigger>
          <DialogContent onEscapeKeyDown={guard} onInteractOutside={guard}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void transfer();
              }}
              className="space-y-4"
              noValidate
            >
              <DialogHeader>
                <DialogTitle>{t('transferTitle', { code: ticketCode })}</DialogTitle>
                <DialogDescription>{t('transferText')}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor={`rn-${ticketId}`}>{t('recipientName')}</Label>
                <Input
                  {...fieldProps('rn')}
                  name="recipientName"
                  value={recipientName}
                  maxLength={120}
                  required
                  autoComplete="off"
                  onChange={(e) => {
                    setRecipientName(e.target.value);
                    clearProblem('rn');
                  }}
                />
                {fieldError('rn')}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`re-${ticketId}`}>{t('recipientEmail')}</Label>
                <Input
                  {...fieldProps('re')}
                  name="recipientEmail"
                  type="email"
                  value={recipientEmail}
                  maxLength={254}
                  required
                  autoComplete="off"
                  onChange={(e) => {
                    setRecipientEmail(e.target.value);
                    clearProblem('re');
                    clearProblem('rr');
                  }}
                />
                {fieldError('re')}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`rr-${ticketId}`}>{t('recipientEmailRepeat')}</Label>
                {/* Kept as a typo check (client decision); pasting is allowed, a mismatch is
                    reported when leaving the field or on submit – never while typing. */}
                <Input
                  {...fieldProps('rr')}
                  name="recipientEmailRepeat"
                  type="email"
                  value={recipientEmailRepeat}
                  maxLength={254}
                  required
                  autoComplete="off"
                  onChange={(e) => {
                    setRecipientEmailRepeat(e.target.value);
                    clearProblem('rr');
                  }}
                  onBlur={() => {
                    if (recipientEmailRepeat.trim() !== '' && !emailsMatch())
                      setProblems((prev) => ({ ...prev, rr: 'mismatch' }));
                  }}
                />
                {fieldError('rr')}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`rm-${ticketId}`}>{t('message')}</Label>
                <Textarea
                  id={`rm-${ticketId}`}
                  name="message"
                  value={message}
                  maxLength={500}
                  rows={3}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('transferWarning')}</p>
              {admin && <p className="text-xs text-muted-foreground">{t('handBackHint')}</p>}
              {transferError && (
                <p
                  id={`transfer-${ticketId}-failed`}
                  role="alert"
                  className="text-sm text-destructive"
                  data-slot="ticket-dialog-error"
                >
                  {transferError}
                </p>
              )}
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    {t('cancel')}
                  </Button>
                </DialogClose>
                <Button
                  type="submit"
                  className="aria-disabled:opacity-60"
                  aria-disabled={pending !== null || undefined}
                  aria-describedby={transferError ? `transfer-${ticketId}-failed` : undefined}
                >
                  {pending === 'transfer' && (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  )}
                  {t('transferConfirm')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Admin: send the recipient's ticket e-mail of a transferred ticket again. */
export function ResendHolderMailButton({ apiBase }: { apiBase: string }) {
  const t = useTranslations('checkout.order.selfService');
  const tErr = useTranslations('common.errors');
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      data-slot="ticket-resend-holder"
      onClick={async () => {
        setPending(true);
        try {
          await apiFetch(`${apiBase}/resend-holder`, { method: 'POST', json: {} });
          toast.success(t('resent'));
        } catch (err) {
          toast.error(errorMessage(tErr, err));
        } finally {
          setPending(false);
        }
      }}
    >
      {pending && <Loader2 className="size-4 animate-spin" />}
      {t('resend')}
    </Button>
  );
}
