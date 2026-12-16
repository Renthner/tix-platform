/**
 * Starting-point templates of the built-in legal pages ("Insert template" in Settings → Legal
 * pages, and the demo seed). They are filled from the organiser settings and describe what this
 * software actually processes; every gap is a clearly marked placeholder in square brackets.
 *
 * NOT legal advice: the admin shows that note next to the buttons, the operator has to review and
 * complete the text. The output is rich-text HTML within the allowlist of the editor / sanitiser
 * (h2, h3, p, ul, li, strong, a with absolute http(s)/mailto/tel links). Every inserted value is
 * HTML-escaped. Pure, without runtime imports.
 */

export interface LegalTemplateOrganizer {
  legalName?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  /** ISO 3166-1 alpha-2. */
  country?: string;
  vatId?: string;
  taxNumber?: string;
  registerCourt?: string;
  registerNumber?: string;
  representatives?: string;
  email?: string;
  phone?: string;
  website?: string;
}

export interface LegalTemplateInput {
  shopName: string;
  /** Public base URL of the shop without locale (APP_URL); used for the cookie page link. */
  appUrl?: string | null;
  supportEmail?: string;
  organizer: LegalTemplateOrganizer;
  /** What is switched on in this installation (sections are only written for used features). */
  features: {
    paypal: boolean;
    bankTransfer: boolean;
    customerAccounts: boolean;
    waitlist: boolean;
    ticketNameChange: boolean;
    ticketTransfer: boolean;
    appleWallet: boolean;
    googleWallet: boolean;
    requirePhone: boolean;
    requireBillingAddress: boolean;
  };
  /** Settings → Privacy (retention). */
  retention: {
    emailRetentionDays: number;
    invoiceRetentionYears: number;
    webhookRetentionDays: number;
  };
}

export interface ImprintTemplateOptions {
  /**
   * Leave out the optional sections whose data are missing (representatives, register, VAT,
   * editorial responsibility) and the "please check" notes instead of writing placeholders.
   */
  omitOptionalSections?: boolean;
  /** Paragraph(s) inserted at the top (already safe HTML). */
  introHtml?: string;
}

export interface PrivacyTemplateOptions {
  /** Replaces the hosting-provider placeholder (plain text, escaped); drops the CDN placeholder. */
  hostingText?: string;
  /** Replaces the e-mail service placeholder (plain text, escaped). */
  emailDeliveryText?: string;
  /** Replaces the web server log retention placeholder (plain text, escaped). */
  logRetentionText?: string;
  /** Replaces the supervisory authority placeholder (plain text, escaped). */
  supervisoryAuthorityText?: string;
  /** Replaces the "last updated" placeholder (plain text, escaped). */
  updatedOn?: string;
  /** Leave out the optional placeholders (data protection officer, further recipients). */
  omitOptionalSections?: boolean;
  /** Extra section inserted right after the controller section (already safe HTML). */
  extraHtml?: string;
}

type Lang = 'de' | 'en';
const lang = (locale: string): Lang => (locale.toLowerCase().startsWith('de') ? 'de' : 'en');

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const filled = (v: string | undefined | null): v is string => !!v && v.trim() !== '';
const h2 = (text: string) => `<h2>${text}</h2>`;
const h3 = (text: string) => `<h3>${text}</h3>`;
const p = (...lines: string[]) => `<p>${lines.filter(Boolean).join('<br>')}</p>`;
const ul = (items: string[]) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join('')}</ul>`;
/** Marked placeholder the operator has to replace. */
const ph = (text: string) => `<strong>[${escapeHtml(text)}]</strong>`;
const val = (v: string | undefined | null, placeholder: string) =>
  filled(v) ? escapeHtml(v.trim()) : ph(placeholder);
const mail = (address: string) =>
  `<a href="mailto:${escapeHtml(address)}">${escapeHtml(address)}</a>`;
const link = (href: string, text?: string) =>
  `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(text ?? href)}</a>`;

/** "Germany" / "Deutschland" from the ISO code (falls back to the code). */
function countryName(code: string | undefined, l: Lang): string | null {
  if (!filled(code)) return null;
  try {
    return new Intl.DisplayNames([l], { type: 'region' }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** Name and postal address lines of the organiser, placeholders where fields are missing. */
function addressLines(o: LegalTemplateOrganizer, shopName: string, l: Lang): string[] {
  const de = l === 'de';
  const name = filled(o.legalName)
    ? escapeHtml(o.legalName.trim())
    : ph(de ? `Name / Firma des Anbieters, z. B. ${shopName}` : `Name / company, e.g. ${shopName}`);
  const city =
    filled(o.postalCode) || filled(o.city)
      ? escapeHtml([o.postalCode, o.city].filter(filled).join(' ').trim())
      : ph(de ? 'PLZ und Ort' : 'Postal code and city');
  const lines = [name, val(o.street, de ? 'Straße und Hausnummer' : 'Street and number'), city];
  const country = countryName(o.country, l);
  if (country) lines.push(escapeHtml(country));
  return lines;
}

function contactEmail(input: LegalTemplateInput): string | null {
  const e = input.organizer.email ?? input.supportEmail;
  return filled(e) ? e.trim() : null;
}

// ─── Imprint ────────────────────────────────────────────────────────────────

/**
 * Imprint. German: provider information under § 5 DDG (Digitale-Dienste-Gesetz, replaced § 5 TMG
 * in 2024) and the person responsible for editorial content under § 18 (2) MStV. English: the same
 * information, worded neutrally.
 */
export function renderImprintTemplate(
  input: LegalTemplateInput,
  locale: string,
  options: ImprintTemplateOptions = {},
): string {
  const l = lang(locale);
  const de = l === 'de';
  const o = input.organizer;
  const email = contactEmail(input);
  const omit = options.omitOptionalSections === true;
  const out: string[] = [];
  if (options.introHtml) out.push(options.introHtml);

  out.push(h2(de ? 'Angaben gemäß § 5 DDG' : 'Information about the provider'));
  out.push(p(...addressLines(o, input.shopName, l)));

  if (!omit || filled(o.representatives)) {
    out.push(h3(de ? 'Vertreten durch' : 'Represented by'));
    out.push(
      p(
        filled(o.representatives)
          ? escapeHtml(o.representatives.trim())
          : ph(
              de
                ? 'Vertretungsberechtigte Person(en), z. B. Vorstand oder Geschäftsführung – bei Einzelpersonen entfällt dieser Abschnitt'
                : 'Authorised representative(s), e.g. board or managing director – omit for individuals',
            ),
      ),
    );
  }

  out.push(h3(de ? 'Kontakt' : 'Contact'));
  out.push(
    p(
      `${de ? 'Telefon' : 'Phone'}: ${val(o.phone, de ? 'Telefonnummer' : 'Phone number')}`,
      `${de ? 'E-Mail' : 'E-mail'}: ${email ? mail(email) : ph(de ? 'E-Mail-Adresse' : 'E-mail address')}`,
      ...(filled(o.website) ? [`${de ? 'Website' : 'Website'}: ${link(o.website.trim())}`] : []),
    ),
  );

  if (!omit || filled(o.registerCourt) || filled(o.registerNumber)) {
    out.push(h3(de ? 'Registereintrag' : 'Register entry'));
    out.push(
      filled(o.registerCourt) || filled(o.registerNumber)
        ? p(
            `${de ? 'Registergericht' : 'Register court'}: ${val(o.registerCourt, de ? 'Registergericht' : 'Register court')}`,
            `${de ? 'Registernummer' : 'Register number'}: ${val(o.registerNumber, de ? 'Registernummer' : 'Register number')}`,
          )
        : p(
            ph(
              de
                ? 'Falls vorhanden: Register (Handels-, Vereins-, Genossenschaftsregister), Registergericht und Registernummer – sonst Abschnitt löschen'
                : 'If applicable: register (commercial / association register), register court and number – otherwise delete this section',
            ),
          ),
    );
  }

  if (!omit || filled(o.vatId)) {
    out.push(h3(de ? 'Umsatzsteuer' : 'VAT'));
    out.push(
      filled(o.vatId)
        ? p(
            `${de ? 'Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG' : 'VAT identification number'}: ${escapeHtml(o.vatId.trim())}`,
          )
        : p(
            ph(
              de
                ? 'Falls vorhanden: Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG bzw. Wirtschafts-Identifikationsnummer – sonst Abschnitt löschen'
                : 'If applicable: VAT identification number – otherwise delete this section',
            ),
          ),
    );
  }

  if (!omit) {
    out.push(
      h3(
        de
          ? 'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV'
          : 'Responsible for the editorial content',
      ),
    );
    out.push(
      p(
        ph(
          de
            ? 'Name und Anschrift der verantwortlichen Person (nur bei journalistisch-redaktionellen Inhalten, z. B. Blog oder Magazin – sonst Abschnitt löschen)'
            : 'Name and address of the responsible person (only for journalistic / editorial content – otherwise delete this section)',
        ),
      ),
    );
  }

  out.push(h3(de ? 'Verbraucherstreitbeilegung' : 'Consumer dispute resolution'));
  out.push(
    p(
      de
        ? `Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.${omit ? '' : ` ${ph('Bitte prüfen und ggf. anpassen (§ 36 VSBG)')}`}`
        : `We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.${omit ? '' : ` ${ph('Please check and adapt to your situation')}`}`,
    ),
  );
  return out.join('');
}

// ─── Privacy policy ─────────────────────────────────────────────────────────

/**
 * Privacy policy under the GDPR, tailored to what the shop processes: orders, optional customer
 * accounts, waiting list (double opt-in), ticket self-service, e-mail delivery, PayPal / bank
 * transfer, wallet passes, entrance scans, rate limiting, strictly necessary cookies, retention.
 */
export function renderPrivacyTemplate(
  input: LegalTemplateInput,
  locale: string,
  options: PrivacyTemplateOptions = {},
): string {
  const l = lang(locale);
  const de = l === 'de';
  const f = input.features;
  const r = input.retention;
  const o = input.organizer;
  const email = contactEmail(input);
  const cookiesUrl = filled(input.appUrl)
    ? `${input.appUrl.replace(/\/+$/, '')}/${l}/cookies`
    : null;
  const omit = options.omitOptionalSections === true;
  const text = (value: string | undefined, placeholder: string) =>
    filled(value) ? escapeHtml(value.trim()) : ph(placeholder);
  const out: string[] = [];

  // 1. Controller
  out.push(h2(de ? '1. Verantwortlicher' : '1. Controller'));
  out.push(
    p(
      de
        ? 'Verantwortlich für die Verarbeitung personenbezogener Daten in diesem Ticketshop im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:'
        : 'The controller responsible for processing personal data in this ticket shop within the meaning of the General Data Protection Regulation (GDPR) is:',
    ),
  );
  out.push(
    p(
      ...addressLines(o, input.shopName, l),
      `${de ? 'E-Mail' : 'E-mail'}: ${email ? mail(email) : ph(de ? 'E-Mail-Adresse' : 'E-mail address')}`,
      ...(filled(o.phone) ? [`${de ? 'Telefon' : 'Phone'}: ${escapeHtml(o.phone.trim())}`] : []),
    ),
  );
  if (!omit) {
    out.push(h3(de ? 'Datenschutzbeauftragte(r)' : 'Data protection officer'));
    out.push(
      p(
        ph(
          de
            ? 'Falls benannt: Name und Kontaktdaten der/des Datenschutzbeauftragten – sonst Abschnitt löschen'
            : 'If appointed: name and contact details of the data protection officer – otherwise delete this section',
        ),
      ),
    );
  }
  if (options.extraHtml) out.push(options.extraHtml);

  // 2. Overview
  out.push(h2(de ? '2. Überblick' : '2. Overview'));
  out.push(
    p(
      de
        ? 'Wir verarbeiten Ihre Daten nur, soweit es für den Betrieb des Ticketshops, den Verkauf und die Zustellung Ihrer Tickets, die Zahlungsabwicklung und den Einlass zur Veranstaltung nötig ist oder Sie eingewilligt haben. Wir setzen keine Analyse- oder Tracking-Werkzeuge ein, zeigen keine Werbung, erstellen keine Profile und verkaufen keine Daten. Automatisierte Entscheidungen im Sinne von Art. 22 DSGVO finden nicht statt.'
        : 'We only process your data as far as it is needed to run the ticket shop, sell and deliver your tickets, handle payment and admit you to the event, or as far as you have consented. We use no analytics or tracking tools, show no advertising, create no profiles and do not sell any data. There is no automated decision-making within the meaning of Art. 22 GDPR.',
    ),
  );

  // 3. Hosting, server logs, abuse protection
  out.push(
    h2(
      de
        ? '3. Hosting, Server-Protokolle und Missbrauchsschutz'
        : '3. Hosting, server logs and abuse protection',
    ),
  );
  out.push(
    p(
      de
        ? `Der Ticketshop wird betrieben bei: ${text(options.hostingText, 'Hosting-Anbieter mit Name und Anschrift, bzw. „auf eigenen Servern“; mit dem Anbieter ist ein Auftragsverarbeitungsvertrag (Art. 28 DSGVO) zu schließen')}`
        : `The ticket shop is hosted by: ${text(options.hostingText, 'hosting provider with name and address, or "on our own servers"; a data processing agreement (Art. 28 GDPR) is required with the provider')}`,
    ),
  );
  if (!options.hostingText && !omit) {
    out.push(
      p(
        ph(
          de
            ? 'Optional, falls genutzt: vorgeschaltetes Content-Delivery-Netzwerk / Proxy (z. B. Cloudflare) mit Name, Anschrift, Zweck (Auslieferung, Schutz vor Angriffen) und ggf. Drittlandübermittlung – sonst Absatz löschen'
            : 'Optional, if used: content delivery network / proxy in front of the shop (e.g. Cloudflare) with name, address, purpose (delivery, attack protection) and any transfer to third countries – otherwise delete this paragraph',
        ),
      ),
    );
  }
  out.push(
    p(
      de
        ? `Beim Aufruf der Seiten verarbeitet der Server technisch notwendige Verbindungsdaten (IP-Adresse, Zeitpunkt, aufgerufene Adresse, Browser-Kennung). Zum Schutz vor Überlastung und Missbrauch (z. B. automatisierte Massenanfragen) wird die IP-Adresse kurzzeitig in Zählern für Ratenbegrenzungen verwendet, die nach wenigen Minuten verfallen. Protokolle des Webservers werden ${text(options.logRetentionText, 'Speicherdauer, z. B. 14 Tage')} aufbewahrt. Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren und stabilen Betrieb (Art. 6 Abs. 1 lit. f DSGVO).`
        : `When you open the pages, the server processes technically necessary connection data (IP address, time, requested address, browser identifier). To protect the shop against overload and abuse (e.g. automated mass requests) the IP address is briefly used in rate-limiting counters that expire after a few minutes. Web server logs are kept for ${text(options.logRetentionText, 'retention period, e.g. 14 days')}. The legal basis is our legitimate interest in a secure and stable operation (Art. 6 (1) (f) GDPR).`,
    ),
  );

  // 4. Cookies
  out.push(h2(de ? '4. Cookies und lokale Speicherung' : '4. Cookies and local storage'));
  out.push(
    p(
      de
        ? `Wir verwenden ausschließlich technisch notwendige Cookies, z. B. für Ihren Warenkorb, die Sitzung, die gewählte Sprache und Darstellung sowie den virtuellen Warteraum. Sie sind für den von Ihnen gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG); eine Einwilligung ist dafür nicht nötig. Alle Cookies mit Zweck und Speicherdauer finden Sie ${cookiesUrl ? link(cookiesUrl, 'in unserer Cookie-Übersicht') : 'in unserer Cookie-Übersicht'}.`
        : `We only use strictly necessary cookies, e.g. for your cart, your session, the chosen language and display and the virtual waiting room. They are strictly required for the service you request; no consent is needed for them. All cookies with their purpose and lifetime are listed ${cookiesUrl ? link(cookiesUrl, 'in our cookie overview') : 'in our cookie overview'}.`,
    ),
  );

  // 5. Orders
  const orderData = de
    ? [
        'Vor- und Nachname sowie E-Mail-Adresse',
        `Telefonnummer${f.requirePhone ? '' : ' (freiwillig)'}`,
        `Rechnungsanschrift${f.requireBillingAddress ? '' : ' (freiwillig)'}`,
        'bestellte Tickets, Plätze, Tarife, Preise, ggf. eingelöste Codes',
        'gewählte Zahlungsart und Zahlungsstatus',
        'Zeitpunkt der Bestellung, IP-Adresse bei Bestellabschluss und eine optionale Nachricht an uns',
      ]
    : [
        'first and last name and e-mail address',
        `phone number${f.requirePhone ? '' : ' (optional)'}`,
        `billing address${f.requireBillingAddress ? '' : ' (optional)'}`,
        'ordered tickets, seats, tariffs, prices and any codes redeemed',
        'chosen payment method and payment status',
        'time of the order, IP address when placing the order and an optional message to us',
      ];
  out.push(h2(de ? '5. Ticketbestellung' : '5. Ordering tickets'));
  out.push(
    p(de ? 'Wenn Sie Tickets bestellen, verarbeiten wir:' : 'When you order tickets, we process:'),
  );
  out.push(ul(orderData));
  out.push(
    p(
      de
        ? `Wir nutzen die Daten, um den Vertrag zu erfüllen: Bestellung bestätigen, Zahlung zuordnen, Rechnung und Tickets erstellen und zusenden, Sie über Änderungen oder Absagen der Veranstaltung informieren und den Einlass ermöglichen (Art. 6 Abs. 1 lit. b DSGVO). Rechnungs- und Buchhaltungsdaten bewahren wir aufgrund gesetzlicher Pflichten auf (Art. 6 Abs. 1 lit. c DSGVO). Ohne diese Angaben können wir keine Bestellung annehmen.`
        : `We use the data to perform the contract: confirm the order, match the payment, create and send the invoice and tickets, inform you about changes to or cancellation of the event and admit you to it (Art. 6 (1) (b) GDPR). Invoices and accounting records are kept because the law requires it (Art. 6 (1) (c) GDPR). We cannot accept an order without this information.`,
    ),
  );
  out.push(
    p(
      de
        ? 'Tickets enthalten einen signierten QR-Code. Beim Einlass wird er gescannt; wir speichern Zeitpunkt, Ergebnis und das verwendete Prüfgerät, um doppelte Einlässe zu verhindern.'
        : 'Tickets carry a signed QR code. It is scanned at the entrance; we store the time, the result and the scanning device to prevent a ticket from being used twice.',
    ),
  );

  // 6. Customer account
  let n = 6;
  if (f.customerAccounts) {
    out.push(h2(de ? `${n}. Kundenkonto` : `${n}. Customer account`));
    out.push(
      p(
        de
          ? 'Sie können ohne Kundenkonto bestellen. Legen Sie freiwillig ein Konto an, speichern wir E-Mail-Adresse, Name, ggf. Telefonnummer und Anschrift sowie Ihr Passwort ausschließlich als sicheren Hash. Für angemeldete Sitzungen speichern wir zusätzlich IP-Adresse und Browser-Kennung, damit Sie Ihre aktiven Anmeldungen nachvollziehen können. Die E-Mail-Adresse wird per Bestätigungslink verifiziert. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Sie können die Löschung Ihres Kontos jederzeit verlangen; Bestell- und Rechnungsdaten mit gesetzlicher Aufbewahrungspflicht bleiben bis zum Ablauf der Frist erhalten.'
          : 'You can order without an account. If you choose to create one, we store your e-mail address, name, phone number and address if given, and your password only as a secure hash. For signed-in sessions we also store the IP address and browser identifier so that you can review your active sign-ins. Your e-mail address is verified with a confirmation link. The legal basis is Art. 6 (1) (b) GDPR. You can ask for your account to be deleted at any time; order and invoice data that we must keep by law are retained until the period ends.',
      ),
    );
    n++;
  }

  // 7. Waiting list
  if (f.waitlist) {
    out.push(h2(de ? `${n}. Warteliste` : `${n}. Waiting list`));
    out.push(
      p(
        de
          ? 'Ist eine Veranstaltung ausverkauft, können Sie sich in eine Warteliste eintragen. Dafür speichern wir Ihre E-Mail-Adresse, die gewünschte Ticketanzahl und Ihre Sprache. Der Eintrag wird erst wirksam, nachdem Sie den Link in unserer Bestätigungs-E-Mail angeklickt haben (Double-Opt-in); unbestätigte Einträge löschen wir automatisch. Werden wieder Tickets frei, benachrichtigen wir Sie per E-Mail. Rechtsgrundlage ist Ihre Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), die Sie jederzeit über den Abmeldelink in jeder E-Mail widerrufen können. Nach der Veranstaltung wird der Eintrag gelöscht.'
          : 'If an event is sold out, you can join its waiting list. For this we store your e-mail address, the number of tickets you want and your language. The entry only becomes active after you click the link in our confirmation e-mail (double opt-in); unconfirmed entries are deleted automatically. When tickets become available again, we notify you by e-mail. The legal basis is your consent (Art. 6 (1) (a) GDPR), which you can withdraw at any time via the unsubscribe link in every e-mail. The entry is deleted after the event.',
      ),
    );
    n++;
  }

  // 8. Ticket self-service
  if (f.ticketNameChange || f.ticketTransfer) {
    out.push(
      h2(
        de
          ? `${n}. Namen auf Tickets und Weitergabe`
          : `${n}. Names on tickets and passing tickets on`,
      ),
    );
    out.push(
      p(
        de
          ? `Sie können ${f.ticketNameChange ? 'den Namen der Person eintragen, die ein Ticket nutzt' : ''}${f.ticketNameChange && f.ticketTransfer ? ', und ' : ''}${f.ticketTransfer ? 'Tickets an andere Personen weitergeben; dafür verarbeiten wir Name und E-Mail-Adresse der empfangenden Person und senden ihr das Ticket per E-Mail zu. Bitte informieren Sie die Person vorab darüber' : ''}. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b und f DSGVO (Abwicklung des Vertrags und ordnungsgemäßer Einlass).`
          : `You can ${f.ticketNameChange ? 'enter the name of the person using a ticket' : ''}${f.ticketNameChange && f.ticketTransfer ? ' and ' : ''}${f.ticketTransfer ? 'pass tickets on to other people; for this we process the name and e-mail address of the recipient and send them the ticket by e-mail. Please tell the recipient about this beforehand' : ''}. The legal basis is Art. 6 (1) (b) and (f) GDPR (performing the contract and orderly admission).`,
      ),
    );
    n++;
  }

  // 9. E-mail
  out.push(h2(de ? `${n}. E-Mail-Versand` : `${n}. E-mails`));
  out.push(
    p(
      de
        ? `Bestellbestätigungen, Zahlungshinweise, Tickets, Rechnungen und Informationen zu Ihrer Veranstaltung senden wir per E-Mail. Der Versand erfolgt über ${text(options.emailDeliveryText, 'E-Mail-Dienstleister / Mailserver mit Name und Anschrift, ggf. Auftragsverarbeitungsvertrag')}. Werbe-E-Mails versenden wir nicht. Inhalte versendeter Nachrichten (z. B. Variablen und Fehlermeldungen) löschen wir ${r.emailRetentionDays > 0 ? `nach ${r.emailRetentionDays} Tagen` : ph('Speicherdauer')}; die E-Mail selbst kann Teil der Bestellunterlagen sein.`
        : `We send order confirmations, payment instructions, tickets, invoices and information about your event by e-mail. Delivery is handled by ${text(options.emailDeliveryText, 'e-mail service provider / mail server with name and address, data processing agreement if applicable')}. We do not send marketing e-mails. The contents of sent messages (e.g. variables and error messages) are deleted ${r.emailRetentionDays > 0 ? `after ${r.emailRetentionDays} days` : ph('retention period')}; the e-mail itself may be part of the order records.`,
    ),
  );
  n++;

  // 10. Payment
  out.push(h2(de ? `${n}. Zahlung` : `${n}. Payment`));
  if (f.bankTransfer) {
    out.push(h3(de ? 'Überweisung (Vorkasse)' : 'Bank transfer (payment in advance)'));
    out.push(
      p(
        de
          ? `Zahlen Sie per Überweisung, erhalten Sie einen persönlichen Verwendungszweck. Um Zahlungen Ihrer Bestellung zuzuordnen, verarbeiten wir die Umsatzdaten unseres Bankkontos (Name und IBAN der zahlenden Person, Betrag, Datum, Verwendungszweck). Umsätze werden ${ph('über die Schnittstelle unserer Bank (FinTS), einen Kontoinformationsdienst wie finAPI oder als Kontoauszugsdatei')} abgerufen. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b und c DSGVO.`
          : `If you pay by bank transfer, you receive a personal payment reference. To match payments to your order we process the transaction data of our bank account (name and IBAN of the payer, amount, date, payment reference). Transactions are retrieved ${ph("via our bank's interface (FinTS), an account information service such as finAPI, or as statement files")}. The legal basis is Art. 6 (1) (b) and (c) GDPR.`,
      ),
    );
  }
  if (f.paypal) {
    out.push(h3('PayPal'));
    out.push(
      p(
        de
          ? `Wählen Sie PayPal, werden Sie zu PayPal weitergeleitet. Wir übermitteln dafür Bestellnummer und Betrag; PayPal teilt uns das Ergebnis der Zahlung sowie die Zahlungskennung mit, Name und E-Mail-Adresse Ihres PayPal-Kontos können dabei an uns übermittelt werden. Anbieter ist die PayPal (Europe) S.à r.l. et Cie, S.C.A., 22–24 Boulevard Royal, L-2449 Luxemburg, die für die Zahlungsabwicklung eigenverantwortlich handelt. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Benachrichtigungen von PayPal löschen wir nach ${r.webhookRetentionDays > 0 ? `${r.webhookRetentionDays} Tagen` : ph('Speicherdauer')} bis auf die buchhalterisch nötigen Angaben. Mehr dazu in der ${link('https://www.paypal.com/de/legalhub/paypal/privacy-full', 'Datenschutzerklärung von PayPal')}.`
          : `If you choose PayPal, you are redirected to PayPal. We transmit the order number and amount; PayPal tells us the result of the payment and its payment ID, and may pass on the name and e-mail address of your PayPal account. The provider is PayPal (Europe) S.à r.l. et Cie, S.C.A., 22–24 Boulevard Royal, L-2449 Luxembourg, which acts as an independent controller for the payment. The legal basis is Art. 6 (1) (b) GDPR. Notifications from PayPal are erased after ${r.webhookRetentionDays > 0 ? `${r.webhookRetentionDays} days` : ph('retention period')} except for the details needed for bookkeeping. See ${link('https://www.paypal.com/de/legalhub/paypal/privacy-full', "PayPal's privacy statement")} for details.`,
      ),
    );
  }
  if (!f.bankTransfer && !f.paypal) {
    out.push(
      p(ph(de ? 'Angebotene Zahlungsarten beschreiben' : 'Describe the payment methods offered')),
    );
  }
  n++;

  // 11. Wallet
  if (f.appleWallet || f.googleWallet) {
    out.push(h2(de ? `${n}. Tickets im Wallet` : `${n}. Tickets in a wallet app`));
    if (f.appleWallet) {
      out.push(
        p(
          de
            ? 'Auf Wunsch können Sie Ihr Ticket als Apple-Wallet-Datei herunterladen. Die Datei wird auf unserem Server erzeugt und enthält Veranstaltung, Platz, Name und Ticketcode; wir übermitteln dafür keine Daten an Apple. Was nach dem Hinzufügen auf Ihrem Gerät geschieht, richtet sich nach den Bedingungen von Apple.'
            : 'If you wish, you can download your ticket as an Apple Wallet file. It is created on our server and contains the event, seat, name and ticket code; we do not transmit any data to Apple for this. What happens on your device after you add it is governed by Apple’s terms.',
        ),
      );
    }
    if (f.googleWallet) {
      out.push(
        p(
          de
            ? `Klicken Sie auf „Zu Google Wallet hinzufügen“, übermitteln wir die Ticketdaten (Veranstaltung, Platz, Name, Ticketcode) an Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland, damit das Ticket in Ihrem Google-Konto gespeichert werden kann. Dies geschieht nur auf Ihre Anforderung (Art. 6 Abs. 1 lit. b DSGVO). Google kann Daten auch in die USA übermitteln. Siehe ${link('https://policies.google.com/privacy', 'Datenschutzerklärung von Google')}.`
            : `If you click "Add to Google Wallet", we transmit the ticket data (event, seat, name, ticket code) to Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland, so that the ticket can be stored in your Google account. This only happens at your request (Art. 6 (1) (b) GDPR). Google may also transfer data to the USA. See ${link('https://policies.google.com/privacy', "Google's privacy policy")}.`,
        ),
      );
    }
    n++;
  }

  // 12. Recipients
  out.push(h2(de ? `${n}. Empfänger und Drittländer` : `${n}. Recipients and third countries`));
  out.push(
    p(
      de
        ? `Ihre Daten erhalten nur die oben genannten Dienstleister (Hosting, E-Mail-Versand${f.paypal ? ', PayPal' : ''}${f.googleWallet ? ', Google Wallet' : ''}) sowie bei Bedarf Steuerberatung und Behörden, soweit wir gesetzlich dazu verpflichtet sind.${omit ? '' : ` ${ph('Weitere Empfänger, z. B. Veranstaltungsort oder Kooperationspartner, ergänzen – sonst Satz löschen')}`} Eine Übermittlung in Länder außerhalb der EU / des EWR findet nur statt, wenn es oben angegeben ist und ein Angemessenheitsbeschluss (z. B. EU-US Data Privacy Framework) oder geeignete Garantien bestehen.`
        : `Your data are only received by the service providers named above (hosting, e-mail delivery${f.paypal ? ', PayPal' : ''}${f.googleWallet ? ', Google Wallet' : ''}) and, where necessary, by tax advisers and authorities as far as we are legally obliged.${omit ? '' : ` ${ph('Add further recipients, e.g. the venue or partners – otherwise delete this sentence')}`} Data are only transferred to countries outside the EU / EEA where stated above and where an adequacy decision (e.g. the EU-US Data Privacy Framework) or appropriate safeguards exist.`,
    ),
  );
  n++;

  // 13. Retention
  out.push(h2(de ? `${n}. Speicherdauer` : `${n}. Retention`));
  out.push(
    ul(
      (de
        ? [
            `Rechnungen, Gutschriften und Buchungsbelege bewahren wir ${r.invoiceRetentionYears} Jahre ab Ende des Ausstellungsjahres auf. Die gesetzlichen Fristen nach § 147 AO und § 257 HGB betragen je nach Unterlage 10 Jahre (Bücher, Jahresabschlüsse), 8 Jahre (Buchungsbelege) oder 6 Jahre (Handels- und Geschäftsbriefe).`,
            'Übrige Bestelldaten speichern wir, solange sie für die Veranstaltung, mögliche Rückfragen und Erstattungen sowie die Abwehr von Ansprüchen nötig sind (regelmäßige Verjährung: 3 Jahre).',
            [
              f.customerAccounts && 'Daten eines Kundenkontos bis zu seiner Löschung',
              f.waitlist &&
                'Einträge in Wartelisten bis zum Widerruf bzw. bis nach der Veranstaltung',
            ]
              .filter(Boolean)
              .join('; ') + '.',
            'Danach löschen oder anonymisieren wir die Daten.',
          ]
        : [
            `Invoices, credit notes and accounting vouchers are kept for ${r.invoiceRetentionYears} years from the end of the year of issue. The statutory periods under German law (§ 147 AO, § 257 HGB) are 10 years (books, annual accounts), 8 years (accounting vouchers) or 6 years (business letters), depending on the document.`,
            'Other order data are kept as long as needed for the event, possible questions and refunds, and the defence against claims (regular limitation period: 3 years).',
            [
              f.customerAccounts && 'Customer account data until the account is deleted',
              f.waitlist && 'waiting-list entries until withdrawal or until after the event',
            ]
              .filter(Boolean)
              .join('; ') + '.',
            'After that we delete or anonymise the data.',
          ]
      ).filter((item) => item !== '.'),
    ),
  );
  n++;

  // 14. Rights
  out.push(h2(de ? `${n}. Ihre Rechte` : `${n}. Your rights`));
  out.push(
    p(
      de
        ? `Sie haben das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) sowie das Recht, erteilte Einwilligungen jederzeit mit Wirkung für die Zukunft zu widerrufen (Art. 7 Abs. 3). Soweit wir Daten auf Grundlage berechtigter Interessen verarbeiten, können Sie aus Gründen, die sich aus Ihrer besonderen Situation ergeben, jederzeit widersprechen (Art. 21 DSGVO). Wenden Sie sich dazu an ${email ? mail(email) : ph('E-Mail-Adresse')}.`
        : `You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18) and data portability (Art. 20), and the right to withdraw any consent at any time with effect for the future (Art. 7 (3)). Where we process data on the basis of legitimate interests, you can object at any time on grounds relating to your particular situation (Art. 21 GDPR). Please contact ${email ? mail(email) : ph('e-mail address')}.`,
    ),
  );
  out.push(
    p(
      de
        ? `Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), z. B. bei der für uns zuständigen: ${text(options.supervisoryAuthorityText, 'Name und Anschrift der zuständigen Aufsichtsbehörde, in Deutschland die Landesdatenschutzbehörde am Sitz des Verantwortlichen')}.`
        : `You also have the right to lodge a complaint with a data protection supervisory authority (Art. 77 GDPR), e.g. the one responsible for us: ${text(options.supervisoryAuthorityText, 'name and address of the competent supervisory authority')}.`,
    ),
  );
  n++;

  out.push(h2(de ? `${n}. Änderungen` : `${n}. Changes`));
  out.push(
    p(
      de
        ? `Wir passen diese Datenschutzerklärung an, wenn sich der Ticketshop oder die Rechtslage ändert. Stand: ${text(options.updatedOn, 'Datum')}`
        : `We update this privacy policy when the ticket shop or the law changes. Last updated: ${text(options.updatedOn, 'date')}`,
    ),
  );
  return out.join('');
}
