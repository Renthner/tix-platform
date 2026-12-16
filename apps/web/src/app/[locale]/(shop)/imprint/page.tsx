import { LegalPage, legalPageMetadata } from '@/components/shop/legal-page';

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return legalPageMetadata('imprint', params);
}

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <LegalPage kind="imprint" params={params} />;
}
