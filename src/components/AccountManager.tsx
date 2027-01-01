import { useEffect, useRef, useState } from 'react';
import { HandbookButton } from './Handbook';
import { Preferences } from '@capacitor/preferences';

import { formatEther } from 'ethers';
import { Search, ArrowDownToLine, ArrowUpRight, RefreshCw } from 'lucide-react';
import { encryptVaultEnvelope, decryptVaultEnvelope } from '../utils/crypto/vaultEnvelope';
import { persistAndVerify } from '../utils/storage/verifiedPersistence';
import { inspectLink, originalAddress } from '../features/pq/accountLink';
import { check, type Identity } from '../features/pq/protocol';
import { useT } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { PQFrames, PQScan, control } from './qr/PQFrames';
import { PQStep } from './PQSelector';
import Notice from './shared/Notice';
import { CompanionLink } from './CompanionLink';

export type ManagerSend = { expectedAccount: string; link: string; deadline: string };
type Props = { identity: Identity; selected: string; vault: string; decoy: boolean;
  proof: string; exported: boolean; advance?: number; onAdvance: () => void;
  onSend: (binding: ManagerSend) => void;
  go: (task: 'menu' | 'backup' | 'proof') => void };

export function AccountManager({identity, selected, vault, decoy, go, proof, exported, advance, onAdvance, onSend}: Props) {
  const t = useT();
  const { privacyMode } = useTheme();
  const key = `xkey_link_196_v2_${decoy ? 'd' : 'm'}_${selected}`;
  const context = `setting:${key}` as const;
  const [saved, setSaved] = useState<number>();
  const [link, setLink] = useState('');
  const activeSession = useRef(false);
  const [candidate, preview] = useState('');
  const [error, fail] = useState(false);
  const [saving, wait] = useState(false);
  const [now, tick] = useState(() => Math.floor(Date.now()/1000));
  const [view, show] = useState<'setup'|'find'|'sync'|'receive'>('setup');
  const account = originalAddress(identity);
  useEffect(() => {
    let active = true;
    activeSession.current = true;
    const stop = () => { active = false; activeSession.current = false; };
    window.addEventListener('xkey-autolock-fired', stop);
    void Preferences.get({key}).then(async ({value}) => {
      // Older bookmarks included a QR. Never restore it as a session selection.
      const data = value ? JSON.parse(await decryptVaultEnvelope(value, vault, context)) : {step:1};
      check(Number.isInteger(data.step) && data.step >= 1 && data.step <= 7);
      if (active) setSaved(data.step);
    }).catch(() => { if (active) fail(true); });
    const timer = window.setInterval(() => tick(Math.floor(Date.now()/1000)), 1000);
    return () => { stop(); window.removeEventListener('xkey-autolock-fired', stop); window.clearInterval(timer); };
  }, [key, context, vault]);
  async function save(step: number) {
    if (!saved || saving || !activeSession.current) return;
    wait(true);
    try {
      const value = await encryptVaultEnvelope(JSON.stringify({step}), vault, context);
      if (!activeSession.current) return;
      await persistAndVerify(value, {write: v => Preferences.set({key,value:v}), read: async () => (await Preferences.get({key})).value});
      if (!activeSession.current) return;
      setSaved(step); preview(''); fail(false); onAdvance?.();
    } catch { fail(true); } finally { wait(false); }
  }
  function scan(raw: string) {
    preview('');
    setLink('');
    try {
      const next = inspectLink(raw, identity);
      if (linked) check(Number(next.deadline) >= Number(linked.deadline) && BigInt(next.nonce) >= BigInt(linked.nonce));
      preview(raw); fail(false);
    } catch { fail(true); }
  }
  function current(raw?: string) {
    try { return raw ? inspectLink(raw, identity, now) : undefined; } catch { return undefined; }
  }
  const linked = current(link);
  const proposed = current(candidate);
  const status = proposed || linked;
  const step = advance ?? saved ?? 1;
  function selectAccount(send: boolean) {
    try {
      const raw = send ? link : candidate;
      const status = inspectLink(raw, identity);
      if (send) onSend({expectedAccount: status.account, deadline: status.deadline, link: raw});
      else {
        setLink(raw);
        show('setup');
        preview('');
        void save(7);
      }
    } catch { setLink(''); fail(true); }
  }
  const labels = ['activation.key','activation.backup','activation.proof','activation.scan','journey.gas','slip.title','activation.sync'];
  const hints = ['pqUi.localOnly','journey.verify','pqUi.proof','activation.share','companion.confirmAccount','journey.wait','pqUi.in'];
  const scanning = view === 'sync' || view === 'find' || (view === 'setup' && step === 7 && !linked);
  return <fieldset disabled={saving || !saved} className="min-w-0 space-y-3 border-b border-surface-700 pb-3 [overflow-wrap:anywhere]">
    <legend className="font-semibold">{t('pq.account')} · V2 · {t('pq.mainnet')} (196)</legend>
    <p>{t('journey.original')} <HandbookButton page="layer" /></p>
    <p dir="ltr" className="font-mono text-xs select-text">{account}</p>
    <Notice variant="warning">{t('activation.unknown')} {t('journey.unverified')} {t('journey.rotation')}</Notice>
    {!status && <p>{t('pqUi.noUpdate')}</p>}
    <p>{t('journey.singleDevice')}</p>
    <div className="flex flex-wrap gap-2 empty:hidden">
      <CompanionLink view={view === 'find' ? 'find' : view === 'sync' || step === 7 ? 'sync' : 'activate'} />
      <CompanionLink view="receive" />
      <CompanionLink view="send" />
      <CompanionLink view="history" />
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      {([['sync','activation.sync',RefreshCw],['setup','pqUi.setup',RefreshCw],['find','journey.find',Search],['receive','journey.receive',ArrowDownToLine]] as const).map(([v,k,Icon]) =>
        <button type="button" className={control + (v==='sync' && !status ? ' border-brand-500 bg-brand-500/10' : '')} key={v} disabled={v==='receive'} aria-pressed={view===v}
          onClick={()=>{show(v);preview('');fail(false);}}><Icon size={16} aria-hidden="true"/>{t(k)}</button>)}
      <button type="button" className={control} disabled={!linked} onClick={()=>selectAccount(true)}><ArrowUpRight size={16} aria-hidden="true"/>{t('pq.transfer')}</button>
    </div>
    {exported && <p>{t('pqUi.exportOnly')} {t('journey.verify')}</p>}
    {proof && <p>{t('pqUi.proofOnly')}</p>}
    {view === 'setup' && <>
      <PQStep current={step} total={7}/>
      <p>{t('journey.guidance')}</p>
      <details><summary className="cursor-pointer py-2">{t('pqUi.setup')}</summary>
      <ol className="flex flex-wrap gap-2">{labels.map((label,i) => <li key={label}>
        <button className={control} type="button" aria-current={step===i+1?'step':undefined}
          onClick={()=>void save(i+1)}>{i+1}. {t(label)}</button>
      </li>)}</ol></details>
      <p role="status">{t('pqUi.local')} · <bdi>{selected.slice(-12)}</bdi>
        {exported && <> · {t('pq.backup')} ✓</>}{proof && <> · {t('activation.make')} ✓</>}</p>
      <strong aria-live="polite">{t(labels[step-1])}</strong><p>{t(hints[step-1])}</p>
      <HandbookButton page={step===2?'files':step<5?'pq':'layer'} />
      {(step <= 3 || (step===4 && !proof)) && <button type="button" className={control} onClick={()=>go(step===1?'menu':step===2?'backup':'proof')}>
        {t(step===1?'pqUi.changeKey':step===2?'pq.backup':'activation.make')}</button>}
      {step===4 && proof && <><p>{t('pqUi.scanReturn')}</p><PQFrames text={proof} t={t}/></>}
      {step===5 && <><p dir="ltr">{account}</p><p>{t('companion.relay')} · {t('pq.mainnet')} (196)</p></>}
      {step===6 && <p>Companion · {t('companion.receipt')}</p>}
      <div className="flex flex-wrap gap-2">{[-1,1].map(n=><button key={n} type="button" className={control}
        disabled={step+n<1 || step+n>7} onClick={()=>void save(step+n)}>{t(n<0?'pq.prev':step===6?'activation.sync':step===5?'companion.receipt':'pq.next')}</button>)}</div>
    </>}
    {view === 'find' && <><p>{t('pqUi.scanReturn')}</p><PQFrames text={JSON.stringify(identity)} t={t}/></>}
    {scanning && !proposed && <><p>Companion · {t('activation.sync')} · xKey · {t('pqUi.in')}</p><PQScan key={view} t={t} onRead={scan}/></>}
    {error && <p role="alert">{t('pq.error')}</p>}
    {(candidate && !proposed || link && !linked) && <p role="alert">{t('activation.sync')} · {t('journey.expired')}</p>}
    {status && <div className="space-y-2">
      <p>{t('journey.unverified')} · Companion · <bdi>{new Date((Number(status.deadline)-900)*1000).toLocaleString()}</bdi></p>
      <p>{t('pq.deadline')} · <bdi>{new Date(Number(status.deadline)*1000).toISOString()}</bdi></p>
      {!privacyMode && <bdi>{formatEther(status.balance)} OKB</bdi>}
      <p dir="ltr">{status.account}</p><p dir="ltr">{status.keyHash}</p>
      {proposed && <><button type="button" className={control} onClick={()=>selectAccount(false)}>{t('companion.confirmAccount')} · {t('common.confirm')}</button>
        <button type="button" className={control} onClick={()=>preview('')}>{t('common.cancel')}</button></>}
    </div>}
    {/* The offline link is unsigned. Only Companion can check the current controller. */}
    <p>{t('journey.receive')} · Companion · {t('activation.sync')} · {t('journey.unverified')}</p>
  </fieldset>;
}
