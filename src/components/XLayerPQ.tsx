import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AccountManager, type ManagerSend } from './AccountManager';
import { checkManagerSend } from '../features/pq/accountLink';
import {
  ArrowLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  KeyRound,
  FileCheck,
  FileSignature,
  Send,
  QrCode,
  ScanLine,
  ShieldCheck,
  HardDriveDownload,
} from 'lucide-react';
import { LocalKeyChoice, PQSelector, PQStep } from './PQSelector';
import { PQFrames } from './qr/PQFrames';
import { PQCold } from './PQCold';
import { mainnetFactory, type Sync } from '../features/pq/v2';
import { Preferences } from '@capacitor/preferences';
import { useConfirm } from '../contexts/ConfirmContext';
import { useT } from '../contexts/LanguageContext';
import { requireSensitiveAction } from '../features/security/sensitiveActions';
import { isBackupPasswordAcceptable } from '../utils/backup/backupPasswordPolicy';
import { saveTextFile } from '../utils/fileSaver';
import { addKey, listKeys, readKey } from '../features/pq/keyStore';
import {
  check,
  fingerprint,
  MAX_FILE,
  schemes,
  MAINNET,
  TESTNET,
  type Chain,
  transferDetails,
  type Identity,
  type Scheme,
  type Transfer,
} from '../features/pq/protocol';
import PQWorker from '../workers/pq.worker?worker&inline';
import type { Job, Result } from '../features/pq/engine';
import PasswordInput from './shared/PasswordInput';
import Notice from './shared/Notice';
import { CompanionLink } from './CompanionLink';
import { HandbookButton } from './Handbook';

const field =
  'mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-surface-100 outline-none focus:border-brand-500';
const button =
  'min-h-11 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50';
const blank: Transfer = { account: '', recipient: '', amount: '', nonce: '', deadline: '' };

const tasks = {
  create: [Plus, 'pqUi.newKey'],
  restore: [RotateCcw, 'pq.restore'],
  open: [KeyRound, 'pqUi.openExisting'],
  verify: [FileCheck, 'pq.verify'],
  backup: [HardDriveDownload, 'pq.backup'],
  proof: [ShieldCheck, 'activation.make'],
  public: [QrCode, 'activation.link'],
  sync: [ScanLine, 'activation.sign'],
  transfer: [Send, 'pq.transfer'],
  attest: [FileSignature, 'pq.attest'],
} as const;
type Task = keyof typeof tasks;
const secondary = 'min-h-11 rounded-xl border border-surface-700 px-3 py-2 hover:bg-surface-800';
export default function XLayerPQ({
  standalone = false,
  vault,
  decoy,
  lockKey,
}: {
  standalone?: boolean;
  vault: string;
  decoy: boolean;
  lockKey: string;
}) {
  const t = useT();
  const ask = useConfirm();
  const [keys, setKeys] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [send, setSend] = useState<ManagerSend>();
  const [exported, setExported] = useState(false);
  const [proof, setProof] = useState('');
  const [advance, setAdvance] = useState<number>();
  const [identity, setIdentity] = useState<Identity>();
  const [scheme, setScheme] = useState<Scheme>();
  const [task, setTask] = useState<Task | 'menu' | 'tools'>('menu');
  const [pending, pick] = useState('');
  const [chosen, choose] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(task);
  useLayoutEffect(() => {
    if (previous.current !== task) {
      previous.current = task;
      heading.current?.focus();
      heading.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [task]);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [expected, setExpected] = useState('');
  const [file, setFile] = useState<File>();
  const [walletFile, setWalletFile] = useState<File>();
  const [signature, setSignature] = useState<File>();
  const [trusted, setTrusted] = useState('');
  const [validFile, setValidFile] = useState(false);
  const [chain, setChain] = useState<Chain>(MAINNET);
  const [transfer, setTransfer] = useState(blank);
  const [review, setReview] = useState<{ transfer: Transfer; digest: string }>();
  const [packetChain, setPacketChain] = useState<Chain>();
  const [packet, setPacket] = useState('');
  const proofReady = packet.includes('xkey-proof-v1');
  const outputRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (packet) outputRef.current?.scrollIntoView({ block: 'nearest' });
  }, [packet]);

  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useCallback((to: typeof task) => {
    setSend(undefined);
    setPacketChain(undefined);
    setChain(MAINNET);
    setTask(to);
    setStatus('');
    setPacket('');
    setReview(undefined);
    setTransfer(blank);
    choose(false);
    pick('');
    setScheme(undefined);
    setPassword('');
    setConfirm('');
    setFile(undefined);
    setExpected('');
    setWalletFile(undefined);
    setSignature(undefined);
    setValidFile(false);
    setTrusted('');
    if (to === 'menu') {
      setExported(false);
      setProof('');
      setAdvance(undefined);
      setIdentity(undefined);
      setSelected('');
    }
  }, []);
  const session = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const control = new AbortController();
    session.current = control;
    listKeys(decoy)
      .then((items) => {
        if (!control.signal.aborted) setKeys(items);
      })
      .catch(() => { if (!control.signal.aborted) setStatus('error'); });
    const cancel = () => {
      control.abort();
      navigate('menu');
      setKeys([]);
      setBusy(false);
    };
    window.addEventListener('xkey-autolock-fired', cancel);
    return () => {
      window.removeEventListener('xkey-autolock-fired', cancel);
      cancel();
    };
  }, [decoy, vault, lockKey, navigate]);

  const run = async (
    op: Job['op'],
    key = selected,
    signed?: { request: Sync; digest: string; next?: string }
  ) => {
    const signal = session.current!.signal;
    if (busy || signal.aborted) return;
    setBusy(true);
    setValidFile(false);
    setStatus('');
    setPacket('');

    try {
      if (
        op === 'execute' &&
        chain === MAINNET &&
        (!(await ask(t('companion.risk'), { danger: true, confirmText: t('companion.sign') })) ||
          signal.aborted)
      )
        return;
      if (op === 'transfer' && chain === MAINNET) {
        if (!(await ask(t('pq.main'), { danger: true, confirmText: t('pq.transfer') })) || signal.aborted)
          return;
      }
      if (op !== 'open' && op !== 'verify') {
        const allowed = await requireSensitiveAction({
          action: op === 'backup' ? 'backup.export' : `pq.${op}`,
          reason: t(op === 'execute' ? 'companion.sign' : 'pq.' + op),
        });
        if (!allowed || signal.aborted) return;
      }
      const base = { vault, decoy };
      let job: Job;
      if (op === 'create') {
        check(scheme);
        job = { ...base, op, scheme };
      } else if (op === 'verify') {
        check(walletFile && signature && signature.size <= MAX_FILE);
        job = {
          op,
          file: await signature.text(),
          walletFile,
          expected: trusted.trim(),
        };
      } else if (op === 'restore') {
        check(file && file.size <= MAX_FILE);
        job = { ...base, op, file: await file.text(), expected: expected.trim(), password };
      } else {
        const sealed = await readKey(decoy, key);
        if (op === 'execute') {
          check(signed);
          if (send) {
            check(identity && key === selected && chain === MAINNET);
            checkManagerSend(signed.request, send.expectedAccount, send.link, identity);
          }
          if (signed.request.action.kind === 'rotate')
            check(signed.next && signed.next !== key && keys.includes(signed.next));
          job = {
            ...base,
            op,
            sealed,
            chainId: chain,
            nextSealed: signed.next ? await readKey(decoy, signed.next) : undefined,
            request: signed.request,
            approvedDigest: signed.digest,
          };
        } else if (op === 'transfer') {
          check(review);
          job = {
            ...base,
            op,
            sealed,
            chainId: chain,
            transfer: review.transfer,
            approvedDigest: review.digest,
          };
        } else if (op === 'attest') {
          check(walletFile);
          job = { ...base, op, sealed, walletFile };
        } else if (op === 'backup') {
          check(isBackupPasswordAcceptable(password) && password === confirm);
          job = { ...base, op, sealed, password };
        } else job = { ...base, op, sealed };
      }
      signal.throwIfAborted();
      const worker = new PQWorker();
      const result = await new Promise<Result>((resolve, reject) => {
        const stop = () => {
          signal.removeEventListener('abort', stop);
          reject();
        };
        signal.addEventListener('abort', stop, { once: true });
        worker.onerror = stop;
        worker.onmessageerror = stop;
        worker.onmessage = (e) => {
          signal.removeEventListener('abort', stop);
          if (e.data) resolve(e.data);
          else reject();
        };
        worker.postMessage(job);
      }).finally(() => worker.terminate());
      signal.throwIfAborted();
      if (send) {
        check(identity && signed && op === 'execute' && result.packet);
        const returned = JSON.parse(result.packet);
        check(returned.type === 'xkey-exec-v2' && JSON.stringify(returned.request) === JSON.stringify(signed.request));
        checkManagerSend(returned.request, send.expectedAccount, send.link, identity);
      }
      if (op === 'verify') {
        setValidFile(true);
        return;
      }
      if (result.sealed) {
        key = await addKey(decoy, result.sealed);
        signal.throwIfAborted();
        setKeys((items) => Array.from(new Set([...items, key])));
        setTransfer(blank);
        setChain(MAINNET);
      } else if (op !== 'open') {
        check(identity && fingerprint(result.identity) === fingerprint(identity));
      }
      if (result.backup) {
        const locked = (await Preferences.get({ key: lockKey })).value === 'true';
        signal.throwIfAborted();
        if (locked && !(await ask(t('pq.confirmExport'), { danger: true }))) return;
        signal.throwIfAborted();
        await saveTextFile(
          'xKey-PQ-' + crypto.randomUUID() + (op === 'attest' ? '.xksig' : '.xkpq'),
          'application/octet-stream',
          result.backup
        );
      }
      signal.throwIfAborted();
      setIdentity(result.identity);
      setSelected(key);
      if (op === 'backup' && result.backup) {
        setExported(true);
        setAdvance(3);
        setTask('tools');
      }
      if (op === 'proof' && result.packet) {
        setProof(result.packet);
        setAdvance(4);
      }
      if (op === 'create' || op === 'restore' || op === 'open') {
        setAdvance(op === 'open' ? undefined : 2);
        setTask('tools');
        setFile(undefined);
        setExpected('');
      }
      setPacket(result.packet || '');
      setPacketChain(op === 'transfer' || op === 'execute' ? chain : undefined);
      if (op === 'transfer') {
        setTransfer(blank);
        setChain(MAINNET);
      }
      setStatus(
        {
          attest: 'signed',
          backup: '',
          proof: result.packet ? 'verified' : 'error',
          create: 'created',
          restore: 'restored',
          transfer: '',
          execute: '',
          open: '',
        }[op]
      );
      setReview(undefined);
    } catch {
      if (!signal.aborted) setStatus('error');
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        setPassword('');
        setConfirm('');
      }
    }
  };

  const home = task === 'menu' || task === 'tools';
  function action(id: Task, primary = false) {
    const [Icon, key] = tasks[id];
    return (
      <button
        type="button"
        data-task={id}
        className={'flex w-full items-center gap-3 rounded-xl border p-3 text-start hover:border-brand-500 hover:bg-brand-500/10 ' +
          (primary ? 'border-brand-500 bg-brand-500/10' : 'border-surface-700')}
        onClick={() => navigate(id)}
      >
        <Icon size={20} className="shrink-0 text-brand-400" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <strong className="block">{t(key)}{id === 'restore' && ' V5'}</strong>
          <span className="text-surface-300">{t('pqUi.' + id)}</span>
        </span>
        <ChevronRight aria-hidden="true" size={16} className="shrink-0 rtl:rotate-180" />
      </button>
    );
  }
  return (
    <fieldset
      disabled={busy}
      className="pq-offline min-w-0 space-y-3 rounded-xl border border-surface-700 bg-surface-900 p-3 text-sm text-surface-100 sm:p-4"
    >
      <legend className={standalone ? 'sr-only' : 'px-1 font-semibold'}>{t('pq.title')}</legend>
      {task === 'menu' && <div className="flex flex-wrap gap-2 empty:hidden"><CompanionLink qr /></div>}
      {task === 'restore' && <CompanionLink view="find" />}
      {task === 'proof' && <CompanionLink view="activate" />}
      {packet && task === 'sync' && packetChain === MAINNET && !proofReady && <CompanionLink view="verify" />}
      <div className="flex items-center gap-2">
        <Notice variant="warning">{t('pq.scope')}</Notice>
        <HandbookButton page={task === 'sync' ? 'layer' : 'pq'} />
      </div>

      {!home && (
        <button
          type="button"
          className={secondary + ' flex items-center gap-2'}
          onClick={() => navigate(identity ? 'tools' : 'menu')}
        >
          <ArrowLeft size={18} aria-hidden="true" className="rtl:rotate-180" />
          {t('pqUi.menu')}
        </button>
      )}
      <h3 tabIndex={-1} ref={heading} className="text-base font-semibold">
        {home ? t('pqUi.menu') : t(tasks[task][1])}
      </h3>
      <p role="status" className="text-sm font-semibold">
        {busy ? t('pq.busy') : status && t('pq.' + status)}
      </p>
      {identity && (
        <div className="border-s-2 border-brand-500 ps-3">
          <p>
            {t('pqUi.local')} · <bdi>{selected.slice(-12)}</bdi>
          </p>{' '}
          <strong><bdi>{identity.scheme}</bdi></strong>
          <p>{t('pq.fingerprint')}</p>
          <p dir="ltr" className="break-all select-text font-mono text-xs">{fingerprint(identity)}</p>
          <button type="button" className={secondary + ' mt-2 flex items-center gap-2'} onClick={() => navigate('menu')}>
            <KeyRound size={20} aria-hidden="true" /> {t('pqUi.changeKey')}
          </button>
        </div>
      )}
      {home && <h4 className="font-semibold">{t('pqUi.basic')}</h4>}
      {identity && task === 'tools' && <AccountManager key={selected} selected={selected} identity={identity}
        decoy={decoy} vault={vault} go={navigate} exported={exported} proof={proof} advance={advance}
        onAdvance={() => setAdvance(undefined)} onSend={binding => {
          navigate('sync');
          setSend(binding);
        }} />}
      {send && <div className="space-y-2">
        <strong>{t('pq.transfer')} · {t('pq.mainnet')} (196)</strong>
        <p className="break-all font-mono" dir="ltr">{send.expectedAccount}</p>
        <Notice variant="warning">{t('journey.unverified')} {t('journey.rotation')}</Notice>
        <p>{t(packet ? 'companion.sendHelp' : 'companion.signHelp')}</p>
      </div>}
      {(task === 'proof' || task === 'public') && <p>{t('journey.singleDevice')}</p>}
      {task === 'menu' ? (
        <>
          {!keys.length && <p>{t('pqUi.empty')}</p>}
          {keys.length > 0 && action('open', true)}
          <div className="grid gap-2 sm:grid-cols-2">
            {action('create', !keys.length)}
            {action('restore')}
          </div>
          <details>
            <summary className="cursor-pointer py-3 font-semibold marker:text-brand-400">{t('pqUi.advanced')}</summary>
            {action('verify')}
          </details>
        </>
      ) : task === 'tools' ? (
        <>
          <section className="space-y-2">
            <h4 className="font-semibold">{t('pqUi.setup')}</h4>
            <p className="text-surface-300">{t('pqUi.localOnly')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {action('backup')}
              {action('proof')}
            </div>
          </section>
          <section className="space-y-2">
            <h4 className="font-semibold">{t('pqUi.daily')}</h4>
            {action('sync')}
            {action('public')}
          </section>
          <details>
            <summary className="cursor-pointer py-3 font-semibold marker:text-brand-400">{t('pqUi.advanced')}</summary>
            <p>{t('journey.rotation')}</p>
            <button type="button" className={secondary} onClick={() => navigate('menu')}>
              {t('pqUi.changeKey')} · {t('pqUi.other')}
            </button>
            {action('attest')}
            {action('transfer')}
            <p>{t('companion.factory')} · {t('pq.mainnet')} (196)</p>
            <p dir="ltr" className="break-all select-text font-mono text-xs">{mainnetFactory}</p>
          </details>
        </>
      ) : !packet && !(task === 'sync' && chosen) ? (
        <p className="text-surface-300">{t('pqUi.' + task)}</p>
      ) : null}
      {task === 'create' && (
        <>
          <p>{t('pqUi.localOnly')}</p>
          <PQSelector<Scheme>
            label={t('pq.algorithm')}
            options={schemes.map((value) => ({
              value, title: value, note: t(value === 'ML-DSA-65' ? 'pqUi.mlNote' : 'pqUi.slhNote'),
            }))}
            value={scheme}
            onChange={setScheme}
          />
          <button disabled={!scheme} className={button + ' w-full'} onClick={() => run('create')}>
            {t('pq.create')}
          </button>
        </>
      )}
      {task === 'open' && (
        <>
          <LocalKeyChoice label={t('pqUi.local')} keys={keys} value={pending} onChange={pick} />
          <button className={button} disabled={!pending} onClick={() => void run('open', pending)}>
            {t('pq.choose')}
          </button>
        </>
      )}
      {(task === 'backup' || task === 'restore') && (
        <div key={task} className="space-y-3">
          {' '}
          <div className="flex items-center gap-2">
            <Notice variant="warning">{t('pq.hint')}</Notice>
            <HandbookButton page="files" />
          </div>
          {task === 'restore' && (
            <>
              <p>{t('handbook.restore')}</p>
              <label className="block">
                V5 (.xkpq){' '}
                <input type="file" className={field} onChange={(e) => setFile(e.target.files?.[0])} />
              </label>
              <label className="block">
                {t('pq.expected')}{' '}
                <input
                  className={field}
                  dir="ltr"
                  maxLength={66}
                  placeholder={t('pq.expected')}
                  value={expected}
                  onChange={(e) => setExpected(e.target.value)}
                />
              </label>
            </>
          )}
          <div>
            {t('settings.backupPassword')}{' '}
            <PasswordInput
              aria-label={t('settings.backupPassword')}
              className={field}
              autoComplete="new-password"
              placeholder={t('settings.backupPassword')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {task === 'backup' ? (
            <>
              <div>
                {t('pq.repeat')}{' '}
                <PasswordInput
                  aria-label={t('pq.repeat')}
                  className={field}
                  autoComplete="new-password"
                  placeholder={t('pq.repeat')}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
              {confirm && password !== confirm && <p role="alert">{t('pqUi.mismatch')}</p>}{' '}
              <button
                className={button}
                disabled={!isBackupPasswordAcceptable(password) || password !== confirm}
                onClick={() => run('backup')}
              >
                {t('pq.backup')}
              </button>
            </>
          ) : (
            <button
              className={button}
              disabled={!file || !password || !expected}
              onClick={() => run('restore')}
            >
              {t('pq.restore')}
            </button>
          )}
        </div>
      )}
      {(task === 'transfer' || task === 'sync') && !review && !packet && (
        <>
          <p>{t('pqUi.network')}</p>
          <PQSelector<Chain>
            label={t('createWallet.network')}
            value={chosen ? chain : undefined}
            options={[
              ...(!send ? [{ value: TESTNET, title: t('pq.testnet'), note: t('pqUi.test') } as const] : []),
              { value: MAINNET, title: t('pq.mainnet'), note: t('pqUi.real') },
            ]}
            onChange={(value) => {
              setChain(value);
              choose(true);
              setTransfer(blank);
              setStatus('');
              setPacket('');
            }}
          />
        </>
      )}
      {identity && task === 'public' && (
        <>
          <p>{t('pqUi.scanReturn')}</p>
          <PQFrames t={t} text={JSON.stringify(identity)} />{' '}
          <button
            className={button}
            onClick={() =>
              saveTextFile(
                'xKey-' + fingerprint(identity) + '.json',
                'application/json',
                JSON.stringify(identity)
              ).catch(() => setStatus('error'))
            }
          >
            {t('pq.public')}
          </button>
        </>
      )}
      {identity && task === 'proof' && !packet && (
        <>
          <p>{t('handbook.proof')}</p>{' '}
          <button className={button} onClick={() => run('proof')}>
            {t('activation.make')}
          </button>
        </>
      )}
      {identity && task === 'sync' && chosen && !packet && (
        <PQCold
          send={send}
          makeProof={() => run('proof')}
          key={selected + chain + (send?.expectedAccount ?? '')}
          identity={identity}
          chain={chain}
          field={field}
          vault={vault}
          decoy={decoy}
          choices={keys.filter((k) => k !== selected)}
          sign={(request, digest, next) => run('execute', selected, { request, digest, next })}
        />
      )}
      {packet && (
        <div ref={outputRef} className="space-y-2">
          {packetChain && (
            <p className="font-semibold">
              {t(packet.includes('xkey-exec-v2') ? 'companion.sign' : 'pq.transfer')} ·{' '}
              {t(packetChain === MAINNET ? 'pq.mainnet' : 'pq.testnet')}
            </p>
          )}
          <Notice variant="warning">
            {t(
              proofReady
                ? 'activation.share'
                : packet.includes('xkey-exec-v2')
                ? 'companion.warning'
                : 'pq.share'
            )}
          </Notice>
          <p>{t(proofReady ? 'pqUi.proofOnly' : 'journey.signed')}</p>
          {task === 'sync' && !proofReady && packetChain && (
            <strong role="status">{t('pqUi.signedReturn')}</strong>
          )}
          <p>{t('pqUi.scanReturn')}</p>
          <PQFrames text={packet} t={t} />
          {(proofReady || send) && <button type="button" className={secondary} onClick={() => navigate('tools')}>
            {t(proofReady ? 'pqUi.continueTask' : 'pqUi.menu')}
          </button>}
          <div>
            <button
              className={button}
              onClick={() =>
                saveTextFile('xKey-' + crypto.randomUUID() + '.json', 'application/json', packet).catch(() =>
                  setStatus('error')
                )
              }
            >
              {t('pq.packet')}
            </button>
          </div>
        </div>
      )}
      {(task === 'verify' || task === 'attest') && (
        <div key={task} className="space-y-3">
          <h4>{t('pq.vault')}</h4>
          <p>{t('handbook.verify')}</p> <p className="text-xs">{t('pq.vaultHint')}</p>
          <label className="block">
            {t('pq.original')}
            <input
              type="file"
              className={field}
              onChange={(e) => {
                setValidFile(false);
                setStatus('');
                setWalletFile(e.target.files?.[0]);
              }}
            />
          </label>
          {task === 'attest' ? (
            <button className={button} disabled={!walletFile} onClick={() => run('attest')}>
              {t('pq.attest')}
            </button>
          ) : (
            <>
              {' '}
              <label className="block">
                {t('pq.sidecar')}
                <input
                  type="file"
                  className={field}
                  onChange={(e) => {
                    setValidFile(false);
                    setSignature(e.target.files?.[0]);
                  }}
                />
              </label>
              <label className="block">
                {t('pq.expected')}{' '}
                <input
                  className={field}
                  dir="ltr"
                  maxLength={66}
                  placeholder={t('pq.expected')}
                  value={trusted}
                  onChange={(e) => {
                    setValidFile(false);
                    setTrusted(e.target.value);
                  }}
                />
              </label>{' '}
              <button
                className={button}
                disabled={!signature || !walletFile || !trusted}
                onClick={() => run('verify')}
              >
                {t('pq.verify')}
              </button>
              {validFile && <Notice variant="success">{t('pq.matched')}</Notice>}
            </>
          )}
        </div>
      )}
      {identity && task === 'transfer' && chosen && !packet && (
        <div className="space-y-3">
          <PQStep current={review ? 2 : 1} total={2} /> <HandbookButton page="layer" />
          {review && (
            <div>
              {t('createWallet.network')}{' '}
              <strong className="block" dir="ltr">
                {chain === MAINNET ? t('pq.mainnet') : t('pq.testnet')}
              </strong>
            </div>
          )}{' '}
          {chain === MAINNET && <Notice variant="danger">{t('pq.main')}</Notice>}
          <Notice variant="warning">{t('pq.test')}</Notice>
          {(Object.keys(blank) as (keyof Transfer)[]).map((name) => (
            <label className="block break-all" key={name}>
              {t('pq.' + name)}
              {review ? (
                <strong dir="ltr" className="block">
                  {review.transfer[name]}
                </strong>
              ) : (
                <input
                  className={field}
                  dir="ltr"
                  maxLength={78}
                  value={transfer[name]}
                  onChange={(e) => {
                    setPacket('');
                    setTransfer({ ...transfer, [name]: e.target.value });
                  }}
                />
              )}
            </label>
          ))}
          {!review && (
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setPacket('');
                setTransfer({ ...transfer, deadline: String(Math.floor(Date.now() / 1000) + 900) });
              }}
            >
              {t('pq.expires')}
            </button>
          )}
          {review && (
            <p className="text-xs break-all" dir="ltr">
              {new Date(Number(review.transfer.deadline) * 1000).toISOString()}
            </p>
          )}
          {review ? (
            <div className="flex gap-2">
              <button className={secondary} onClick={() => setReview(undefined)}>
                {t('common.cancel')}
              </button>
              <button className={button} onClick={() => run('transfer')}>
                {t('pq.transfer')}
              </button>
            </div>
          ) : (
            <button
              className={button}
              onClick={() => {
                try {
                  const { digest } = transferDetails(identity, transfer, chain);
                  setReview({ transfer, digest });
                  heading.current?.focus();
                  setStatus('');
                  setPacket('');
                } catch {
                  setStatus('error');
                }
              }}
            >
              {t('pq.review')}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}
