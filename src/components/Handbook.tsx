import { createContext, useContext, useLayoutEffect, useEffect, useRef, useState } from 'react';
import { Preferences } from '@capacitor/preferences';
import { ArrowLeft, BookOpen, Bookmark, ChevronRight, CircleHelp, Search, X } from 'lucide-react';
import { useLanguage, useT } from '../contexts/LanguageContext';
import { article, chapters, searchText, type Chapter, type Page } from '../features/handbook/catalog';
import { hapticTap } from '../utils/haptics';
import Notice from './shared/Notice';

export const OpenHandbook = createContext<((page: Page) => void) | null>(null);

export function HandbookButton({ page = 'index' }: { page?: Page }) {
  const open = useContext(OpenHandbook);
  const t = useT();
  if (!open) return null;
  const index = page === 'index';
  const label = index ? t('handbook.title') : [t('handbook.title'), article(page, t).title].join(' · ');
  return (
    <button type="button" aria-label={label} title={label}
      onClick={() => { hapticTap(); open(page); }}
      className={index
        ? 'glass-card flex w-full items-center gap-3 p-4 text-start text-base font-bold text-white hover:bg-surface-800'
        : 'inline-flex shrink-0 items-center justify-center rounded-full p-3 text-brand-300 hover:bg-brand-500/10'}>
      {index ? <>
        <BookOpen className="h-6 w-6 text-brand-300" />
        <span className="flex-1">{label}</span>
        <ChevronRight className="h-5 w-5 text-surface-400" />
      </> : <CircleHelp className="h-5 w-5" />}
    </button>
  );
}

// Only public chapter identifiers may be persisted. Neither queries nor reading history are saved.
const bookmarkKey = 'xkey_handbook_bookmarks';
function useBookmarks() {
  const [ids, setIds] = useState<Chapter[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    Preferences.get({ key: bookmarkKey }).then(({ value }) => {
      const data: unknown = JSON.parse(value ?? '[]');
      if (active && Array.isArray(data)) setIds(chapters.filter(id => data.includes(id)));
    }).catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function toggle(id: Chapter) {
    if (busy) return;
    setBusy(true);
    const next = ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
    try {
      await Preferences.set({ key: bookmarkKey, value: JSON.stringify(next) });
      setIds(next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return { ids, busy, failed, toggle };
}

const iconButton = 'rounded-full p-3 text-surface-200 hover:bg-surface-800';
type Props = { page: Page; navigate: (page: Page | null) => void; onBack: () => void };

export default function Handbook({ page, navigate, onBack }: Props) {
  const { lang, t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const { ids, busy, failed, toggle } = useBookmarks();
  const current = page === 'index' ? null : article(page, t);
  const terms = searchText(query).trim().split(/\s+/);
  const entries = chapters
    .filter(id => current ? current.related.includes(id) : !savedOnly || ids.includes(id))
    .map(id => article(id, t))
    .filter(item => {
      if (current || !query.trim()) return true;
      const content = searchText(item.content);
      return terms.every(term => content.includes(term));
    });

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, [page]);

  return (
    <dialog ref={dialog} aria-labelledby="handbook-title" dir={lang === 'ar' ? 'rtl' : 'ltr'}
      onCancel={event => { event.preventDefault(); onBack(); }}
      onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab') event.stopPropagation();
      }}
      className="app-scaled-icons m-auto w-full max-w-xl overflow-hidden rounded-2xl border border-surface-700 bg-surface-900 p-0 text-surface-100 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center gap-2 border-b border-surface-700 p-3">
          {current ? <button type="button" className={iconButton} aria-label={t('common.back')}
            onClick={onBack}><ArrowLeft className="h-5 w-5 rtl:rotate-180" /></button>
            : <BookOpen className="h-6 w-6 shrink-0 text-brand-300" />}
          <h2 ref={heading} tabIndex={-1} id="handbook-title" className="min-w-0 flex-1 break-words text-lg font-bold text-white outline-none">
            {t('handbook.title')}
          </h2>
          {current && <button type="button" disabled={busy} aria-label={t('handbook.saved')}
            aria-pressed={ids.includes(current.id)} onClick={() => void toggle(current.id)}
            className={iconButton + ' disabled:opacity-50'}>
            <Bookmark className={ids.includes(current.id) ? 'h-5 w-5 fill-current text-brand-300' : 'h-5 w-5'} />
          </button>}
          <button type="button" className={iconButton} aria-label={t('common.close')}
            onClick={() => navigate(null)}><X className="h-5 w-5" /></button>
        </header>
        {failed && <p role="alert" className="warning-note p-3 text-sm">{t('handbook.failed')}</p>}
        <div key={page} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain break-words p-4 text-start">
          {current ? <>
            <article className="space-y-4">
              <div className="flex items-center gap-3">
                <current.icon className="h-6 w-6 shrink-0 text-brand-300" />
                <h3 className="min-w-0 text-lg font-bold text-white">{current.title}</h3>
              </div>
              {!!current.path.length && <ol className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-500/10 p-3 text-sm font-semibold text-brand-200">
                {current.path.map((name, i) => <li key={name} className="flex min-w-0 items-center gap-2">
                  {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 rtl:rotate-180" />}
                  <span className="min-w-0">{name}</span>
                </li>)}
              </ol>}
              {current.warning && <Notice variant="warning" className="text-sm">{current.warning}</Notice>}
              {(page === 'pq' || page === 'layer' || page === 'files') && <>
                <Notice variant="warning">{t('journey.singleDevice')}</Notice>
                {[
                  ['pqUi.setup', 'pqUi.localOnly', 'journey.verify', 'activation.share', 'journey.gas', 'journey.wait'],
                  ['journey.find', 'journey.original', 'journey.rotation', 'activation.unknown', 'journey.unverified'],
                  ['pq.transfer', 'companion.signHelp', 'pqUi.reviewRequest', 'companion.warning', 'companion.sendHelp'],
                ].map(([title, ...steps]) => <details key={title} open={title === (page === 'layer' ? 'pq.transfer' : 'pqUi.setup')}>
                  <summary className="cursor-pointer py-3 font-semibold marker:text-brand-400">{t(title)}</summary>
                  <ol className="list-decimal space-y-2 ps-5">{steps.map(key => <li key={key}>{t(key)}</li>)}</ol>
                </details>)}
              </>}
              {!!current.flow.length && <ol className="flex gap-2 rounded-xl border border-surface-700 bg-surface-800/50 p-3">
                {current.flow.map(({ icon: Icon, label }, i) => <li key={label} className="relative min-w-0 flex-1 text-center">
                  {i > 0 && <ChevronRight className="absolute start-0 top-2 h-4 w-4 -translate-x-1/2 text-surface-400 rtl:translate-x-1/2 rtl:rotate-180" />}
                  <span className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-brand-500/10 text-brand-300">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="block text-xs font-medium text-surface-200">{label}</span>
                </li>)}
              </ol>}
              {current.sections.map(({ label, text }) => <section key={label} className="space-y-1">
                <h4 className="text-base font-semibold text-white">{label}</h4>
                <p className="text-base leading-relaxed text-surface-300">{text}</p>
              </section>)}
            </article>
            <h3 className="border-t border-surface-700 pt-4 text-sm font-semibold text-surface-400">{t('handbook.related')}</h3>
          </> : <>
            <label className="flex items-center gap-2 rounded-xl border border-surface-700 bg-surface-950/50 px-3 focus-within:border-brand-400">
              <Search className="h-5 w-5 shrink-0 text-surface-400" />
              <input type="search" value={query} onChange={e => setQuery(e.target.value)}
                maxLength={100} autoComplete="off" spellCheck={false} aria-label={t('handbook.search')}
                placeholder={t('handbook.search')} className="min-w-0 flex-1 bg-transparent py-3 text-base text-white outline-none" />
            </label>
            <button type="button" aria-pressed={savedOnly} onClick={() => setSavedOnly(!savedOnly)}
              className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold ${savedOnly ? 'bg-brand-500 text-white' : 'bg-surface-800 text-surface-200'}`}>
              <Bookmark className="h-4 w-4" />{t('handbook.saved')} · {ids.length}
            </button>
          </>}
          {!entries.length && <p role="status" className="p-4 text-center text-sm text-surface-300">{t('handbook.empty')}</p>}
          <ul className="divide-y divide-surface-700 rounded-xl border border-surface-700 bg-surface-800/50">
            {entries.map(({ id, title, icon: Icon }) => <li key={id}>
              <button type="button" onClick={() => navigate(id)}
                className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-start text-sm font-semibold text-white hover:bg-brand-500/10">
                <Icon className="h-5 w-5 shrink-0 text-brand-300" />
                <span className="min-w-0 flex-1">{title}</span>
                {ids.includes(id) && <Bookmark className="h-4 w-4 shrink-0 fill-current text-brand-300" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-surface-400 rtl:rotate-180" />
              </button>
            </li>)}
          </ul>
        </div>
      </div>
    </dialog>
  );
}
