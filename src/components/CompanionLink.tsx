import { Capacitor } from '@capacitor/core';
import { ArrowUpRight, MonitorSmartphone } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';

export function CompanionLink() {
  const { theme } = useTheme();
  const { lang, t } = useLanguage();
  const enabled = location.hostname === 'xkey.xlayer.my' || import.meta.env.DEV ||
    import.meta.env.VITE_XKEY_COMPANION === 'true';
  if (Capacitor.isNativePlatform() || !enabled) return null;
  return (
    <a
      className="inline-flex max-w-full items-center justify-center gap-2 rounded-xl border border-brand-500/40 bg-brand-500/10 px-4 py-3 text-sm font-semibold text-brand-300 transition-colors hover:bg-brand-500/20 focus-visible:ring-2 focus-visible:ring-brand-400"
      href={'/companion/?theme=' + (theme === 'light' ? 'light' : 'dark') + '#' + lang}
      target="_blank"
      rel="noopener noreferrer"
    >
      <MonitorSmartphone size={18} className="shrink-0" />
      <span dir="auto">{t('companion.openWeb')}</span>
      <ArrowUpRight size={16} className="shrink-0" />
    </a>
  );
}
