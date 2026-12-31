import { Check } from 'lucide-react';
import type { TranslationFn } from '../contexts/LanguageContext';

export function ActivationSteps({ t, step }: { t: TranslationFn; step: number }) {
  return (
    <ol className="activation-steps flex flex-wrap gap-2 text-xs font-semibold" aria-live="polite">
      {['key', 'address', 'proof', 'activation', 'ready'].map((name, index) => (
        <li
          key={name}
          aria-current={index === step ? 'step' : undefined}
          className={
            'flex items-center gap-1 rounded-lg px-2 py-1.5 ' +
            (index === step ? 'bg-brand-500/15 text-brand-400' : 'bg-surface-800 text-surface-300')
          }
        >
          {index < step ? <Check size={14} aria-hidden="true" /> : <span>{index + 1}</span>}
          {t('activation.' + name)}
        </li>
      ))}
    </ol>
  );
}
