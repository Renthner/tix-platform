'use client';

import { EmailText } from '@/components/email-text';
import type { CheckoutQuote, PaymentMethodOption, QuoteItem } from '@tix/core';
import type { LegalLinkTarget, OnlinePaymentMethod, PostalAddress } from '@tix/shared';
import {
  AlertCircle,
  Info,
  Landmark,
  Loader2,
  LogIn,
  UserCheck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch, errorCode, errorMessage } from '@/lib/api';
import { useFieldErrors, type FieldMap } from '@/lib/field-errors';
import { useEventDate, useMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useCart } from './cart-context';
import { CountrySelect } from './country-select';
import { DiscountCodeBox } from './discount-code-box';
import { ReservationInlineNotice } from './reservation-notices';

export { COUNTRIES } from './country-select';
const METHOD_ICON = { PAYPAL: Wallet, BANK_TRANSFER: Landmark } as const;
/** Errors after which the cart has to be reviewed before ordering again. */
const CART_ERRORS = new Set([
  'CART_EMPTY',
  'CART_EXPIRED',
  'CART_CHANGED',
  'CART_OUTDATED',
  'SEAT_UNAVAILABLE',
  'SECTION_SOLD_OUT',
  'SELECTION_INVALID',
  'COMPANION_OWNER_MISMATCH',
  'CATEGORY_LIMIT',
  'TARIFF_LIMIT',
  'TICKET_LIMIT',
]);

interface Props {
  locale: 'en' | 'de';
  /** Public demo (TIX_DEMO_MODE=1): ask for a made-up e-mail address. */
  demoNotice?: boolean;
  quotes: Record<OnlinePaymentMethod, CheckoutQuote>;
  methods: PaymentMethodOption[];
  expiresAt: number | null;
  requireTerms: boolean;
  /** Phone number / billing address are mandatory (checkout setting). */
  requirePhone: boolean;
  requireAddress: boolean;
  /** Terms / privacy policy: built-in shop page (internal) or external URL; null = not set. */
  termsLink: LegalLinkTarget | null;
  privacyLink: LegalLinkTarget | null;
  /** Sign-in / registration offered (global setting and no event of the cart hides it). */
  accountsEnabled: boolean;
  /** Payment grace period added once when the checkout was opened (minutes). */
  graceMinutes: number;
  customer: {
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    address: PostalAddress | null;
  } | null;
}

/** Controls checked in the browser before the order is sent (document order). */
const CLIENT_CHECKED = [
  'co-first',
  'co-last',
  'co-email',
  'co-phone',
  'co-company',
  'co-street',
  'co-line2',
  'co-zip',
  'co-city',
  'co-country',
  'co-note',
];

export function CheckoutForm(props: Props) {
  const t = useTranslations('checkout');
  const tErr = useTranslations('common.errors');
  const tField = useTranslations('common.fieldErrors');
  // Field messages say what to fix (issue code of the server / the browser check).
  const fe = useFieldErrors(CHECKOUT_FIELDS, tErr('FIELD_INVALID'), (code, id) => {
    if (id === 'co-terms') return tErr('TERMS_NOT_ACCEPTED');
    if (id === 'co-phone' && code === 'pattern') return t('contact.phoneHint');
    return tField.has(code as never) ? tField(code as never) : undefined;
  });
  const router = useRouter();
  const { refresh: refreshCart } = useCart();
  const available = props.methods.filter((m) => m.available);
  const [method, setMethod] = useState<OnlinePaymentMethod | null>(available[0]?.method ?? null);
  const [form, setForm] = useState({
    email: props.customer?.email ?? '',
    firstName: props.customer?.firstName ?? '',
    lastName: props.customer?.lastName ?? '',
    company: '',
    phone: props.customer?.phone ?? '',
    customerNote: '',
  });
  const [withAddress, setWithAddress] = useState(
    props.requireAddress || Boolean(props.customer?.address),
  );
  const [address, setAddress] = useState<PostalAddress>(
    props.customer?.address ?? {
      street: '',
      addressLine2: '',
      postalCode: '',
      city: '',
      country: 'DE',
    },
  );
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  // Error summary: focused after a failed submit unless a field error already took the focus.
  const errorRef = useRef<HTMLDivElement>(null);
  const [errorFocus, setErrorFocus] = useState(0);
  const quote = method ? props.quotes[method] : props.quotes.BANK_TRANSFER;
  const fieldLabels: Record<string, string> = {
    'co-first': t('contact.firstName'),
    'co-last': t('contact.lastName'),
    'co-email': t('contact.email'),
    'co-phone': t('contact.phone'),
    'co-company': t('address.company'),
    'co-street': t('address.street'),
    'co-line2': t('address.line2'),
    'co-zip': t('address.postalCode'),
    'co-city': t('address.city'),
    'co-country': t('address.country'),
    'co-note': t('contact.note'),
    'co-terms': t('termsField'),
  };
  const invalidFields = Object.keys(fe.errors).filter((id) => id in fieldLabels);
  const termsMissing = props.requireTerms && !acceptTerms && !pending;
  const summaryId = useId();

  // Entering the checkout extended the reservation – let the header countdown pick it up.
  useEffect(() => {
    void refreshCart().catch(() => undefined);
  }, [refreshCart]);

  useEffect(() => {
    if (errorFocus > 0) errorRef.current?.focus();
  }, [errorFocus]);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    fe.reset();
    if (!method) {
      setError({ code: 'PAYMENT_METHOD_UNAVAILABLE', message: t('payment.noneAvailable') });
      setErrorFocus((n) => n + 1);
      return;
    }
    // Browser pre-check (the server validates again): missing / malformed fields and the terms box
    // are reported at once – no request, the first problem gets focus, the summary lists all.
    const valid = fe.check(
      CLIENT_CHECKED,
      props.requireTerms && !acceptTerms ? { 'co-terms': 'required' } : {},
    );
    if (!valid) {
      setError({ code: 'VALIDATION_FAILED', message: t('fixFields') });
      return;
    }
    setPending(true);
    try {
      const result = await apiFetch<{ redirect: string }>('/api/checkout', {
        method: 'POST',
        json: {
          method,
          ...form,
          address:
            withAddress || props.requireAddress
              ? { ...address, addressLine2: address.addressLine2 || undefined }
              : undefined,
          acceptTerms,
          expectedTotalGross: quote.totalGross,
          locale: props.locale,
        },
      });
      await refreshCart().catch(() => undefined);
      window.location.assign(result.redirect);
    } catch (err) {
      const code = errorCode(err);
      const message = errorMessage(tErr, err);
      const fieldFocused = fe.apply(err);
      if (code === 'TERMS_NOT_ACCEPTED') fe.set('co-terms', 'required');
      // Inline only (summary + field messages): focus goes to the first field or the summary.
      setError({ code, message });
      if (!fieldFocused) setErrorFocus((n) => n + 1);
      // New prices / availability: re-render the server part, the form keeps its input.
      if (code === 'PRICE_CHANGED' || code === 'PAYMENT_METHOD_UNAVAILABLE') router.refresh();
      setPending(false);
    }
  };

  return (
    <FieldErrorsContext.Provider value={fe}>
      <form
        onSubmit={submit}
        onChange={fe.onFormChange}
        onBlur={fe.onFormBlur}
        className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]"
        noValidate
        aria-describedby={error ? summaryId : undefined}
      >
        <div className="space-y-6">
          {error && (
            <Alert
              variant="destructive"
              ref={errorRef}
              tabIndex={-1}
              data-testid="checkout-error-summary"
              id={summaryId}
              className="outline-hidden focus-visible:ring-2 focus-visible:ring-destructive"
            >
              <AlertCircle className="size-4" aria-hidden />
              <AlertDescription className="flex flex-wrap items-center gap-2">
                {error.message}
                {invalidFields.length > 0 && (
                  <ul className="w-full list-disc pl-5">
                    {invalidFields.map((id) => (
                      <li key={id}>
                        <a href={`#${id}`} className="underline">
                          {fieldLabels[id]}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {CART_ERRORS.has(error.code) && (
                  <Link href="/cart" className="font-medium underline">
                    {t('backToCart')}
                  </Link>
                )}
                {error.code === 'LOGIN_REQUIRED' && (
                  <Link
                    href={`/account/login?next=${encodeURIComponent('/checkout')}`}
                    className="font-medium underline"
                  >
                    {t('login')}
                  </Link>
                )}
              </AlertDescription>
            </Alert>
          )}

          {props.accountsEnabled && !props.customer && <AccountBox />}
          {props.customer && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
              <UserCheck className="size-5 text-primary" />
              <EmailText
                className="flex-1"
                text={t('account.signedInAs', {
                  name: `${props.customer.firstName} ${props.customer.lastName}`,
                  email: props.customer.email,
                })}
              />
              <Link href="/account" className="font-medium underline">
                {t('account.myAccount')}
              </Link>
            </div>
          )}

          <fieldset aria-labelledby="co-contact-title" className="m-0 min-w-0 border-0 p-0">
            <Card>
              <CardHeader>
                <CardTitle as="h2" id="co-contact-title">
                  {t('contact.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <FieldBox id="co-first" label={t('contact.firstName')}>
                  <Input
                    id="co-first"
                    aria-invalid={fe.invalid('co-first')}
                    autoComplete="given-name"
                    required
                    maxLength={100}
                    value={form.firstName}
                    onChange={set('firstName')}
                  />
                </FieldBox>
                <FieldBox id="co-last" label={t('contact.lastName')}>
                  <Input
                    id="co-last"
                    aria-invalid={fe.invalid('co-last')}
                    autoComplete="family-name"
                    required
                    maxLength={100}
                    value={form.lastName}
                    onChange={set('lastName')}
                  />
                </FieldBox>
                <FieldBox
                  id="co-email"
                  label={t('contact.email')}
                  hint={
                    props.demoNotice
                      ? `${t('contact.emailHint')} ${t('contact.demoEmailHint')}`
                      : t('contact.emailHint')
                  }
                >
                  <Input
                    id="co-email"
                    aria-invalid={fe.invalid('co-email')}
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    readOnly={Boolean(props.customer)}
                    value={form.email}
                    onChange={set('email')}
                  />
                </FieldBox>
                <FieldBox
                  id="co-phone"
                  label={t('contact.phone')}
                  optional={props.requirePhone ? undefined : t('optional')}
                  error={error?.code === 'PHONE_REQUIRED' ? error.message : undefined}
                >
                  <Input
                    id="co-phone"
                    type="tel"
                    autoComplete="tel"
                    required={props.requirePhone}
                    aria-required={props.requirePhone}
                    aria-invalid={error?.code === 'PHONE_REQUIRED' || fe.invalid('co-phone')}
                    maxLength={50}
                    // Mirrors PHONE_PATTERN (escaped for the browser's `v`-flag pattern syntax).
                    pattern="[0-9+\(\)\/.\- ]{5,50}"
                    title={t('contact.phoneHint')}
                    value={form.phone}
                    onChange={set('phone')}
                  />
                </FieldBox>
                {!props.requireAddress && (
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Checkbox
                      id="co-address"
                      checked={withAddress}
                      onCheckedChange={(v) => setWithAddress(v === true)}
                    />
                    <Label htmlFor="co-address" className="font-normal">
                      {t('address.toggle')}
                    </Label>
                  </div>
                )}
                {(withAddress || props.requireAddress) && (
                  <fieldset className="m-0 grid min-w-0 gap-4 border-0 p-0 sm:col-span-2 sm:grid-cols-2">
                    <legend className="sr-only">{t('address.title')}</legend>
                    <FieldBox id="co-company" label={t('address.company')} optional={t('optional')}>
                      <Input
                        id="co-company"
                        aria-invalid={fe.invalid('co-company')}
                        autoComplete="billing organization"
                        maxLength={200}
                        value={form.company}
                        onChange={set('company')}
                      />
                    </FieldBox>
                    <FieldBox
                      id="co-street"
                      label={t('address.street')}
                      error={error?.code === 'ADDRESS_REQUIRED' ? error.message : undefined}
                    >
                      <Input
                        id="co-street"
                        aria-invalid={error?.code === 'ADDRESS_REQUIRED' || fe.invalid('co-street')}
                        required
                        autoComplete="billing address-line1"
                        maxLength={200}
                        value={address.street}
                        onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                      />
                    </FieldBox>
                    <FieldBox id="co-line2" label={t('address.line2')} optional={t('optional')}>
                      <Input
                        id="co-line2"
                        aria-invalid={fe.invalid('co-line2')}
                        autoComplete="billing address-line2"
                        maxLength={200}
                        value={address.addressLine2 ?? ''}
                        onChange={(e) =>
                          setAddress((a) => ({ ...a, addressLine2: e.target.value }))
                        }
                      />
                    </FieldBox>
                    <div className="grid grid-cols-[120px_1fr] gap-4">
                      <FieldBox id="co-zip" label={t('address.postalCode')}>
                        <Input
                          id="co-zip"
                          aria-invalid={fe.invalid('co-zip')}
                          required
                          autoComplete="billing postal-code"
                          maxLength={20}
                          value={address.postalCode}
                          onChange={(e) =>
                            setAddress((a) => ({ ...a, postalCode: e.target.value }))
                          }
                        />
                      </FieldBox>
                      <FieldBox id="co-city" label={t('address.city')}>
                        <Input
                          id="co-city"
                          aria-invalid={fe.invalid('co-city')}
                          required
                          autoComplete="billing address-level2"
                          maxLength={120}
                          value={address.city}
                          onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                        />
                      </FieldBox>
                    </div>
                    <FieldBox id="co-country" label={t('address.country')}>
                      <CountrySelect
                        id="co-country"
                        autoComplete="billing country"
                        locale={props.locale}
                        value={address.country}
                        invalid={fe.invalid('co-country')}
                        onChange={(country) => setAddress((a) => ({ ...a, country }))}
                      />
                    </FieldBox>
                  </fieldset>
                )}
                <div className="sm:col-span-2">
                  <FieldBox id="co-note" label={t('contact.note')} optional={t('optional')}>
                    <Textarea
                      id="co-note"
                      aria-invalid={fe.invalid('co-note')}
                      rows={2}
                      maxLength={1000}
                      value={form.customerNote}
                      onChange={set('customerNote')}
                    />
                  </FieldBox>
                </div>
              </CardContent>
            </Card>
          </fieldset>

          <Card>
            <CardHeader>
              <CardTitle as="h2">{t('payment.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset className="m-0 min-w-0 space-y-3 border-0 p-0">
                <legend className="sr-only">{t('payment.title')}</legend>
                {available.length === 0 && (
                  <Alert variant="destructive" id="co-no-method">
                    <AlertDescription>{t('payment.noneAvailable')}</AlertDescription>
                  </Alert>
                )}
                {props.methods.map((option) => (
                  <MethodCard
                    key={option.method}
                    option={option}
                    quote={props.quotes[option.method]}
                    selected={method === option.method}
                    onSelect={() => setMethod(option.method)}
                  />
                ))}
              </fieldset>
            </CardContent>
          </Card>
        </div>

        <aside aria-labelledby="co-summary-title">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle as="h2" id="co-summary-title">
                {t('summary.title')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {props.expiresAt && (
                <div className="space-y-1 rounded-md bg-muted px-3 py-2 text-sm">
                  <ReservationInlineNotice className="text-sm text-foreground" />
                  {props.graceMinutes > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {t('summary.graceNote', { minutes: props.graceMinutes })}
                    </p>
                  )}
                </div>
              )}
              <QuoteSummary quote={quote} />
              <DiscountCodeBox onChange={() => router.refresh()} />
              {props.requireTerms && (
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="co-terms"
                    className="mt-0.5"
                    checked={acceptTerms}
                    aria-required
                    aria-invalid={fe.invalid('co-terms')}
                    aria-describedby={fe.invalid('co-terms') ? 'co-terms-error' : undefined}
                    onCheckedChange={(v) => {
                      setAcceptTerms(v === true);
                      fe.clear('co-terms');
                    }}
                  />
                  <Label htmlFor="co-terms" className="block text-sm leading-snug font-normal">
                    {t.rich('terms', {
                      terms: (chunks) => <LegalLink target={props.termsLink}>{chunks}</LegalLink>,
                      privacy: (chunks) => (
                        <LegalLink target={props.privacyLink}>{chunks}</LegalLink>
                      ),
                    })}
                  </Label>
                </div>
              )}
              {fe.invalid('co-terms') && (
                <p id="co-terms-error" className="text-xs text-destructive">
                  {fe.message('co-terms')}
                </p>
              )}
              {/* Always focusable (aria-disabled only while sending): what is missing is reported
                  on submit – the button stays reachable together with its explanation. */}
              <Button
                type="submit"
                size="lg"
                className="h-auto min-h-10 w-full whitespace-normal py-2 text-center aria-disabled:opacity-60"
                aria-disabled={pending || undefined}
                aria-describedby={
                  [termsMissing ? 'co-submit-terms' : null, !method ? 'co-no-method' : null]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              >
                {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {method === 'PAYPAL' ? t('submitPayPal') : t('submit')}
              </Button>
              {termsMissing && (
                <p id="co-submit-terms" className="text-xs text-muted-foreground">
                  {tErr('TERMS_NOT_ACCEPTED')}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {method === 'PAYPAL' ? t('submitHintPayPal') : t('submitHintBankTransfer')}
              </p>
            </CardContent>
          </Card>
        </aside>
      </form>
    </FieldErrorsContext.Provider>
  );
}

/** Prominent sign-in / registration offer (guests can still continue below). */
function AccountBox() {
  const t = useTranslations('checkout.account');
  const next = encodeURIComponent('/checkout');
  return (
    <Card className="border-primary/40 bg-primary/5">
      <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center">
        <div className="flex-1 space-y-1">
          <h2 className="text-base font-semibold">{t('title')}</h2>
          <p className="text-sm text-muted-foreground">{t('text')}</p>
        </div>
        <div className="flex flex-col gap-2 sm:w-56">
          <Button asChild size="lg">
            <Link href={`/account/login?next=${next}`}>
              <LogIn className="size-4" /> {t('login')}
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="bg-background">
            <Link href={`/account/register?next=${next}`}>
              <UserPlus className="size-4" /> {t('register')}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Field-level validation state of the checkout form (see `useFieldErrors`). */
const FieldErrorsContext = createContext<ReturnType<typeof useFieldErrors> | null>(null);

/** Zod issue path (checkout API) → control id. */
const CHECKOUT_FIELDS: FieldMap = {
  firstName: 'co-first',
  lastName: 'co-last',
  email: 'co-email',
  phone: 'co-phone',
  company: 'co-company',
  customerNote: 'co-note',
  address: 'co-street',
  'address.street': 'co-street',
  'address.addressLine2': 'co-line2',
  'address.postalCode': 'co-zip',
  'address.city': 'co-city',
  'address.country': 'co-country',
};

function FieldBox({
  id,
  label,
  optional,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  const fe = useContext(FieldErrorsContext);
  const fieldMessage = fe?.message(id);
  const errorText = error ?? fieldMessage;
  const describedBy =
    [hint ? `${id}-hint` : null, errorText ? `${id}-error` : null].filter(Boolean).join(' ') ||
    undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {optional && <span className="font-normal text-muted-foreground"> ({optional})</span>}
      </Label>
      {/* Hint and error text are linked to the control (the summary at the top announces). */}
      {isValidElement<{ 'aria-describedby'?: string }>(children)
        ? cloneElement(children, { 'aria-describedby': describedBy })
        : children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {errorText && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {errorText}
        </p>
      )}
    </div>
  );
}

function MethodCard({
  option,
  quote,
  selected,
  onSelect,
}: {
  option: PaymentMethodOption;
  quote: CheckoutQuote;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations('checkout.payment');
  const money = useMoney();
  const Icon = METHOD_ICON[option.method];
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
        selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-accent/50',
        !option.available && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="radio"
        name="method"
        className="mt-1"
        checked={selected}
        disabled={!option.available}
        onChange={onSelect}
      />
      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">{t(`methods.${option.method}.label`)}</span>
          <span className="text-sm font-medium tabular-nums">
            {money(option.totalGross, quote.currency)}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          {option.available
            ? t(`methods.${option.method}.description`)
            : t(`unavailable.${option.reason ?? 'DISABLED'}`)}
        </p>
        {option.available && option.feeTotal > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('feesIncluded', { amount: money(option.feeTotal, quote.currency) })}
          </p>
        )}
      </div>
    </label>
  );
}

function itemPlace(
  t: ReturnType<typeof useTranslations<'checkout'>>,
  item: QuoteItem,
  admission: boolean,
): string {
  return item.kind === 'SEAT'
    ? [
        item.sectionLabel,
        item.rowLabel ? t('item.row', { label: item.rowLabel }) : null,
        t('item.seat', { label: item.seatLabel ?? '' }),
      ]
        .filter(Boolean)
        .join(' · ')
    : [item.sectionLabel, t(admission ? 'item.admission' : 'item.standing')]
        .filter(Boolean)
        .join(' · ');
}

/** Itemised price summary of a quote (tickets per event, fees, total, included VAT). */
export function QuoteSummary({ quote }: { quote: CheckoutQuote }) {
  const t = useTranslations('checkout');
  const money = useMoney();
  const date = useEventDate();
  const taxes = new Map<number, number>();
  for (const event of quote.events) {
    for (const item of event.items)
      taxes.set(
        item.taxRateBasisPoints,
        (taxes.get(item.taxRateBasisPoints) ?? 0) + item.taxAmount,
      );
    for (const fee of event.fees)
      taxes.set(fee.taxRateBasisPoints, (taxes.get(fee.taxRateBasisPoints) ?? 0) + fee.totalTax);
  }
  for (const fee of quote.orderFees)
    taxes.set(fee.taxRateBasisPoints, (taxes.get(fee.taxRateBasisPoints) ?? 0) + fee.totalTax);
  const proof = quote.events.some((e) => e.items.some((i) => i.requiresProofAtEntry));

  return (
    <div className="space-y-4 text-sm">
      {quote.events.map((event) => (
        <div key={event.eventId} className="space-y-2">
          <div>
            <div className="font-medium">{event.title}</div>
            <div className="text-xs text-muted-foreground">
              {[date(event.startsAt, event.timeZone), event.venueName].filter(Boolean).join(' · ')}
            </div>
          </div>
          <ul className="space-y-1.5">
            {event.items.map((item) => (
              <li key={item.key} className="flex justify-between gap-3">
                <div className="min-w-0">
                  <div>{itemPlace(t, item, event.admission)}</div>
                  <div className="text-xs text-muted-foreground">
                    {item.categoryName} · {item.ticketTypeName}
                    {item.requiresProofAtEntry && (
                      <Badge variant="outline" className="ml-1 px-1 py-0 text-xs">
                        {t('item.proof')}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  {item.discountAmount > 0 && (
                    <div className="text-xs text-muted-foreground line-through">
                      {money(item.unitPriceGross, quote.currency)}
                    </div>
                  )}
                  {money(item.priceGross + item.codeDiscount, quote.currency)}
                </div>
              </li>
            ))}
            {event.fees.map((fee) => (
              <li key={fee.feeId} className="flex justify-between gap-3 text-muted-foreground">
                <span>
                  {fee.name}
                  {fee.quantity > 1 && ` (${fee.quantity}×)`}
                </span>
                <span className="tabular-nums">{money(fee.totalGross, quote.currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {quote.codeDiscountTotal > 0 && (
        <div
          className="flex justify-between gap-3 border-t pt-3 text-success"
          data-testid="quote-discount"
        >
          <span>
            {t('summary.discount', { codes: quote.discounts.map((d) => d.code).join(', ') })}
          </span>
          <span className="tabular-nums">−{money(quote.codeDiscountTotal, quote.currency)}</span>
        </div>
      )}
      {quote.orderFees.length > 0 && (
        <ul className="space-y-1.5 border-t pt-3">
          {quote.orderFees.map((fee) => (
            <li key={fee.feeId} className="flex justify-between gap-3 text-muted-foreground">
              <span>{fee.name}</span>
              <span className="tabular-nums">{money(fee.totalGross, quote.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between border-t pt-3 text-base font-semibold">
        <span>{t('summary.total')}</span>
        <span className="tabular-nums">{money(quote.totalGross, quote.currency)}</span>
      </div>
      {[...taxes.entries()]
        .filter(([rate, amount]) => rate > 0 && amount > 0)
        .sort((a, b) => b[0] - a[0])
        .map(([rate, amount]) => (
          <div key={rate} className="flex justify-between text-xs text-muted-foreground">
            <span>{t('summary.vat', { rate: rate / 100 })}</span>
            <span className="tabular-nums">{money(amount, quote.currency)}</span>
          </div>
        ))}
      {proof && (
        <p className="flex items-start gap-2 rounded-md bg-warning-soft p-2 text-xs text-warning">
          <Info className="mt-0.5 size-3.5 shrink-0" /> {t('proofNote')}
        </p>
      )}
    </div>
  );
}

/** Terms / privacy link of the acceptance checkbox: opens in a new tab (the cart stays open). */
function LegalLink({
  target,
  children,
}: {
  target: LegalLinkTarget | null;
  children: React.ReactNode;
}) {
  if (!target) return <>{children}</>;
  return target.internal ? (
    <Link href={target.href} target="_blank" className="underline">
      {children}
    </Link>
  ) : (
    <a href={target.href} target="_blank" rel="noopener" className="underline">
      {children}
    </a>
  );
}
