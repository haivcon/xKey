import { useId } from 'react';
import { useT } from '../contexts/LanguageContext';

export function PQSelector<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; title: string; note?: string }[];
  value?: T;
  onChange: (value: T) => void;
}) {
  const group = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-surface-700 p-3 hover:bg-surface-800 has-checked:border-brand-500 has-checked:bg-brand-500/10"
          >
            <input
              type="radio"
              name={group}
              className="size-4 shrink-0 accent-brand-500"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className="min-w-0">
              <bdi className="block font-semibold">{option.title}</bdi>
              {option.note && <span className="mt-1 block text-start text-surface-300">{option.note}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function LocalKeyChoice({
  label,
  keys,
  value,
  onChange,
}: {
  label: string;
  keys: string[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT();
  return (
    <PQSelector
      label={label}
      options={keys.map((id) => ({
        value: id,
        title: id.slice(id.lastIndexOf('_') + 1),
        note: t('pqUi.local'),
      }))}
      value={value}
      onChange={onChange}
    />
  );
}

export function PQStep({ current, total }: { current: number; total: number }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 text-sm font-semibold text-surface-200" aria-live="polite">
      {t('pqUi.step', { current, total })}
      <div aria-hidden="true" className="flex flex-1 gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={'h-1 flex-1 rounded-full ' + (i + 1 === current ? 'bg-brand-500' : 'bg-surface-700')}
          />
        ))}
      </div>
    </div>
  );
}
