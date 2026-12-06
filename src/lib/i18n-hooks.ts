import { useAuth } from './auth';
import { translate } from './i18n';

export function useT() {
  const { locale } = useAuth();
  return (key: string) => translate(locale, key);
}

export function formatMoney(n: number, locale: string) {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-US' : 'fr-FR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

export { translate };
