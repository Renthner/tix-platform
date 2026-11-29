import { describe, expect, it } from 'vitest';
import {
  absoluteLegalUrl,
  hasLegalText,
  legalPageContent,
  parseSetting,
  renderImprintTemplate,
  renderPrivacyTemplate,
  resolveLegalLinks,
  type LegalTemplateInput,
} from '../src';

const input: LegalTemplateInput = {
  shopName: 'Demo Shop',
  appUrl: 'https://shop.example.org',
  organizer: {
    legalName: 'Example <Club> e.V.',
    street: 'Main St 1',
    postalCode: '12345',
    city: 'Town',
    country: 'DE',
    email: 'info@example.org',
  },
  features: {
    paypal: true,
    bankTransfer: true,
    customerAccounts: false,
    waitlist: true,
    ticketNameChange: true,
    ticketTransfer: false,
    appleWallet: false,
    googleWallet: true,
    requirePhone: true,
    requireBillingAddress: true,
  },
  retention: { emailRetentionDays: 365, invoiceRetentionYears: 10, webhookRetentionDays: 90 },
};

describe('legalPages setting', () => {
  it('old settings without legalPages parse to empty, branding keeps its URLs', () => {
    expect(parseSetting('legalPages', {})).toEqual({});
    expect(parseSetting('branding', { imprintUrl: 'https://a.example.org/i' }).imprintUrl).toBe(
      'https://a.example.org/i',
    );
  });
  it('legacy URLs resolve to external links; saved pages win', () => {
    const legacy = { imprintUrl: 'https://a.example.org/i' };
    expect(resolveLegalLinks({}, legacy).imprint).toEqual({
      kind: 'imprint',
      internal: false,
      href: 'https://a.example.org/i',
    });
    expect(resolveLegalLinks({}, legacy).privacy).toBeNull();
    const pages = parseSetting('legalPages', {
      imprint: { mode: 'PAGE', content: { en: '<p>Hi</p>' } },
      privacy: { mode: 'PAGE', content: { en: '<p></p>' }, url: 'https://b.example.org/p' },
    });
    const links = resolveLegalLinks(pages, legacy);
    expect(links.imprint).toMatchObject({ internal: true, href: '/imprint' });
    // Empty built-in page falls back to its URL.
    expect(links.privacy).toMatchObject({ internal: false, href: 'https://b.example.org/p' });
  });
  it('content falls back to the default locale, then any locale', () => {
    const entry = { mode: 'PAGE' as const, content: { de: '<p>Hallo</p>' } };
    expect(legalPageContent(entry, 'en', 'de')?.locale).toBe('de');
    expect(legalPageContent({ mode: 'PAGE', content: { de: '<p> </p>' } }, 'en', 'en')).toBeNull();
    expect(hasLegalText('<p>&nbsp;</p>')).toBe(false);
  });
  it('absolute URLs for e-mails', () => {
    const t = { kind: 'imprint', internal: true, href: '/imprint' } as const;
    expect(absoluteLegalUrl(t, 'https://s.example.org/', 'de')).toBe(
      'https://s.example.org/de/imprint',
    );
    expect(absoluteLegalUrl(t, undefined, 'de')).toBeNull();
  });
});

describe('templates', () => {
  it('imprint is filled, escaped and marks missing data', () => {
    const de = renderImprintTemplate(input, 'de');
    expect(de).toContain('§ 5 DDG');
    expect(de).toContain('Example &lt;Club&gt; e.V.');
    expect(de).toContain('mailto:info@example.org');
    expect(de).toContain('<strong>[Telefonnummer]</strong>');
    expect(renderImprintTemplate(input, 'en')).toContain('Information about the provider');
    const lean = renderImprintTemplate(input, 'de', { omitOptionalSections: true });
    expect(lean).not.toContain('MStV');
  });
  it('privacy follows the enabled features', () => {
    const en = renderPrivacyTemplate(input, 'en');
    expect(en).toContain('PayPal');
    expect(en).toContain('Waiting list');
    expect(en).toContain('Google Wallet');
    expect(en).not.toContain('Apple Wallet');
    expect(en).not.toContain('Customer account');
    expect(en).toContain('https://shop.example.org/en/cookies');
    expect(en).toContain('10 years');
    const off = renderPrivacyTemplate(
      { ...input, features: { ...input.features, paypal: false, googleWallet: false } },
      'de',
      { hostingText: 'Selbst <gehostet>', extraHtml: '<p>X</p>' },
    );
    expect(off).not.toContain('PayPal');
    expect(off).toContain('Selbst &lt;gehostet&gt;');
    expect(off).toContain('<p>X</p>');
  });
});
