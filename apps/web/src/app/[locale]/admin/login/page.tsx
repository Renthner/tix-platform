import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { resolveLocale } from '@/i18n/locale';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { redirect } from '@/i18n/navigation';
import { pickMessages } from '@/i18n/messages';
import { passkeysAvailable } from '@tix/core';
import { getAdminSession, readPendingAdminLogin } from '@/server/auth';
import { getCore } from '@/server/core';
import { LoginForm } from './login-form';

export async function generateMetadata() {
  const t = await getTranslations('admin.login');
  return { title: t('title'), robots: { index: false } };
}

export default async function AdminLoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ notice?: string }>;
}) {
  const locale = await resolveLocale(params);
  if (await getAdminSession()) redirect({ href: '/admin', locale });
  const t = await getTranslations('admin.login');
  const { notice } = await searchParams;
  const pending = await readPendingAdminLogin();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle as="h1">{t('title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <NextIntlClientProvider
            messages={await pickMessages(['common', 'admin', 'adminSecurity'])}
          >
            <LoginForm
              initialStep={pending ? 'code' : 'password'}
              passkeys={passkeysAvailable(getCore())}
              notice={notice === 'reset' || notice === 'invited' ? notice : null}
            />
          </NextIntlClientProvider>
        </CardContent>
      </Card>
    </main>
  );
}
