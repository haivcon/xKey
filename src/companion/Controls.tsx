import { useRef, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronDown,
  Check,
  X,
  FileUp,
  Smartphone,
  Wallet,
  ScanLine,
  Send,
  RefreshCw,
  FlaskConical,
  ShieldCheck,
  ArrowRightLeft,
} from 'lucide-react';
import type { TranslationFn } from '../contexts/LanguageContext';

type Option = { value: string; label: string; disabled?: boolean; detail?: string };
// Entry hints only select UI. Unknown and repeated values use the default tab.
export function initialView(search: string) {
  const values = new URLSearchParams(search).getAll('view');
  const view = values.length === 1 ? values[0] : '';
  const tab = view === 'verify' ? 2 : ['receive', 'send', 'sync'].includes(view) ? 1 : 0;
  return { tab, history: view === 'history', receive: view === 'receive' };
}

export function Choice({
  title,
  value,
  items,
  onPick,
  compact = false,
  icon,
  close,
}: {
  title: string;
  value: string;
  items: Option[];
  onPick: (v: string) => void;
  compact?: boolean;
  icon?: ReactNode;
  close: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = items.find((item) => item.value === value)?.label;
  return (
    <div className={compact ? 'compact' : 'choice'}>
      {!compact && <span className="caption">{title}</span>}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={title + ' · ' + label}
        className="selector"
        onClick={() => {
          dialog.current?.showModal();
          dialog.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
        }}
      >
        {icon}
        <span dir="auto">{label}</span>
        <ChevronDown size={16} />
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div>
          <div className="modalTitle">
            <strong>{title}</strong>
            <button type="button" aria-label={close} onClick={() => dialog.current?.close()}>
              <X size={19} />
            </button>
          </div>
          <div className={compact ? 'choices languages' : 'choices'}>
            {items.map((o) => (
              <button
                type="button"
                dir="auto"
                key={o.value}
                disabled={o.disabled}
                aria-pressed={o.value === value}
                onClick={() => {
                  dialog.current?.close();
                  onPick(o.value);
                }}
              >
                <span>
                  {o.label}
                  {o.detail && <small dir="ltr">{o.detail}</small>}
                </span>
                {value === o.value && <Check size={18} />}
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </div>
  );
}
export function Guide({ t }: { t: TranslationFn }) {
  const ref = useRef<HTMLDialogElement>(null);
  const chapters = [
    [Smartphone, 'handbook.start', ['pq.scope', 'handbook.proof', 'handbook.exportKey', 'handbook.restore']],
    [Wallet, 'activation.activate', ['activation.need', 'activation.scan', 'companion.warning']],
    [ScanLine, 'companion.prepare', ['companion.signHelp', 'handbook.chain']],
    [Send, 'companion.verify', ['companion.sendHelp', 'companion.risk']],
    [ArrowRightLeft, 'companion.swap', ['companion.swapHelp']],
    [
      RefreshCw,
      'companion.rotationLabel',
      ['companion.rotation', 'companion.rotated', 'companion.lifetime', 'companion.revokeEffect'],
    ],
    [FlaskConical, 'companion.sandbox', ['companion.demo']],
    [ShieldCheck, 'handbook.safety', ['handbook.caution', 'handbook.mainnet', 'handbook.stop']],
  ] as const;
  return (
    <>
      <button className="guideBtn" type="button" onClick={() => ref.current?.showModal()}>
        <BookOpen size={18} />
        {t('handbook.title')}
      </button>
      <dialog
        ref={ref}
        className="book"
        aria-label={t('handbook.title')}
        onClick={(e) => {
          if (e.target === ref.current) ref.current.close();
        }}
      >
        <div>
          <div className="modalTitle">
            <BookOpen size={21} />
            <strong>{t('handbook.title')} · Companion</strong>
            <button aria-label={t('common.close')} onClick={() => ref.current?.close()}>
              <X size={19} />
            </button>
          </div>
          <div className="chapters">
            {chapters.map(([Icon, title, keys], i) => (
              <details key={title} open={i === 0}>
                <summary>
                  <Icon size={19} />
                  <span>{t(title)}</span>
                  <ChevronDown size={16} />
                </summary>
                {keys.map((key) => (
                  <p key={key}>{t(key)}</p>
                ))}
              </details>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
export function Upload({ label, load }: { label: string; load: (f: File) => void }) {
  return (
    <label className="upload">
      <FileUp size={18} />
      <span>{label} · JSON</span>
      <input
        type="file"
        accept=".json,application/json"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) load(file);
          e.target.value = '';
        }}
      />
    </label>
  );
}
