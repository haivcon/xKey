import { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowUpRight, Copy, MonitorSmartphone, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { isSupportedLanguage } from '../locales';
import { secureCopy } from '../utils/clipboard';

const canonical = 'https://xkey.xlayer.my/companion/';
const labels = {
  activate: 'activation.activate', find: 'journey.find', receive: 'journey.receive',
  send: 'pq.transfer', sync: 'activation.sync', history: 'journey.activity', verify: 'companion.verify',
} as const;
const action = 'inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl border border-brand-500/40 bg-brand-500/10 px-3 py-2 text-sm font-semibold text-brand-300 hover:bg-brand-500/20 [overflow-wrap:anywhere]';

type Props = { compact?: boolean; qr?: boolean; view?: keyof typeof labels };
export function CompanionLink({ compact, qr, view }: Props) {
  const { theme } = useTheme();
  const { lang, t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [feedback, report] = useState('');
  const native = Capacitor.isNativePlatform();
  if (!native && location.hostname !== 'xkey.xlayer.my' && !import.meta.env.DEV &&
      import.meta.env.VITE_XKEY_COMPANION !== 'true') return null;
  const label = t('companion.openWeb') + (view ? ' · ' + t(labels[view]) : '');
  const href = '/companion/?theme=' + (theme === 'light' ? 'light' : 'dark') +
    (view ? '&view=' + view : '') + '#' + (isSupportedLanguage(lang) ? lang : 'en');
  const url = native ? canonical : new URL(href, location.origin).href;
  const style = compact ? 'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-800 text-brand-300 hover:bg-surface-700' : action;
  const content = <><MonitorSmartphone size={20} aria-hidden="true" className="shrink-0" />
    {!compact && <span>{label}</span>}</>;
  return <>
    {!native && <a className={style} title={label} aria-label={label} href={href} target="_blank" rel="noopener noreferrer">
      {content}{!compact && <ArrowUpRight size={16} aria-hidden="true" className="shrink-0" />}
    </a>}
    {(native || qr) && <>
      <button type="button" aria-haspopup="dialog" className={native ? style : action}
        aria-label={native ? label : t('companion.urlQr')} title={native ? label : t('companion.urlQr')}
        onClick={() => { report(''); dialog.current?.showModal(); }}>
        {native ? content : <><QrCode size={18} aria-hidden="true" />{t('companion.urlQr')}</>}
      </button>
      <dialog ref={dialog} aria-label={label} className="companion-sheet rounded-t-2xl bg-surface-900 p-4 text-center text-sm text-surface-100">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-start">{label}</strong>
          <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label={t('common.close')}
            onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <p>{t('journey.singleDevice')}</p>
        <QRCodeSVG value={url} size={224} marginSize={4} role="img" aria-label={t('companion.urlQr')} className="mx-auto my-3 h-auto max-w-full" />
        <p dir="ltr" className="select-text break-all">{url}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" className={action} onClick={async () => report(await secureCopy(url) ? 'common.copied' : 'common.error')}>
            <Copy size={16} />{t('common.copy')}
          </button>
          <a className={action} href={url} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={16} />{t('companion.browser')}</a>
        </div>
        <p role="status">{feedback && t(feedback)}</p>
      </dialog>
    </>}
  </>;
}
