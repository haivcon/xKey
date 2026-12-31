import { useLayoutEffect, useRef, useState } from 'react';
import { ActivationSteps } from './ActivationSteps';
import { PQFrames } from './qr/PQFrames';
import { PQCold } from './PQCold';
import type { Sync } from '../features/pq/v2';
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
import { HandbookButton } from './Handbook';

const field =
  'mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-surface-100 outline-none focus:border-brand-500';
const button =
  'min-h-11 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50';
const blank: Transfer = { account: '', recipient: '', amount: '', nonce: '', deadline: '' };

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
  const [identity, setIdentity] = useState<Identity>();
  const [scheme, setScheme] = useState<Scheme>(schemes[0]);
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
  const session = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const control = new AbortController();
    session.current = control;
    listKeys(decoy)
      .then((items) => {
        if (!control.signal.aborted) setKeys(items);
      })
      .catch(() => setStatus('error'));
    const cancel = () => control.abort();
    window.addEventListener('xkey-autolock-fired', cancel);
    return () => {
      window.removeEventListener('xkey-autolock-fired', cancel);
      cancel();
    };
  }, [decoy, vault]);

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
      if (op === 'create') job = { ...base, op, scheme };
      else if (op === 'verify') {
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
      setPacket(result.packet || '');
      setPacketChain(op === 'transfer' || op === 'execute' ? chain : undefined);
      if (op === 'transfer') {
        setTransfer(blank);
        setChain(MAINNET);
      }
      setStatus(
        {
          attest: 'signed',
          backup: 'saved',
          proof: 'verified',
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

  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-3 rounded-xl border border-surface-700 bg-surface-900 p-3 text-sm text-white sm:p-4"
    >
      <legend className={standalone ? 'sr-only' : 'px-1 font-semibold'}>{t('pq.title')}</legend>
      <div className="flex items-center gap-2">
        <Notice variant="warning">{t('pq.scope')}</Notice>
        <HandbookButton page="pq" />
      </div>
      {!identity && <ActivationSteps t={t} step={0} />}
      <label className="block">
        {t('pq.algorithm')}
        <select
          aria-label={t('pq.algorithm')}
          className={field}
          value={scheme}
          onChange={(e) => setScheme(e.target.value as Scheme)}
        >
          {schemes.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <button className={button + ' w-full'} onClick={() => run('create')}>
        {t('pq.create')}
      </button>
      {!!keys.length && (
        <select
          className={field}
          value={selected}
          aria-label={t('pq.choose')}
          onChange={(e) => {
            setPacket('');
            setIdentity(undefined);
            setSelected('');
            setReview(undefined);
            setTransfer(blank);
            setChain(MAINNET);
            void run('open', e.target.value);
          }}
        >
          <option disabled value="">
            {t('pq.choose')}
          </option>
          {keys.map((k) => (
            <option key={k} value={k}>
              {k.slice(-12)}
            </option>
          ))}
        </select>
      )}
      <p role="status" className="text-sm font-semibold">
        {busy ? t('pq.busy') : status && t('pq.' + status)}
      </p>
      <details className="space-y-3 rounded-xl border border-surface-700 bg-surface-800 p-3">
        <summary className="cursor-pointer font-semibold text-surface-100 marker:text-brand-400">
          {t('activation.backup')} · V5
        </summary>
        <div className="flex items-center gap-2">
          <Notice variant="warning">{t('pq.hint')}</Notice>
          <HandbookButton page="files" />
        </div>
        <PasswordInput
          className={field}
          autoComplete="new-password"
          placeholder={t('settings.backupPassword')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {identity && (
          <>
            <PasswordInput
              className={field}
              autoComplete="new-password"
              placeholder={t('pq.repeat')}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            <button
              className={button}
              disabled={!isBackupPasswordAcceptable(password) || password !== confirm}
              onClick={() => run('backup')}
            >
              {t('pq.backup')}
            </button>
          </>
        )}
        <input
          className={field}
          dir="ltr"
          maxLength={66}
          placeholder={t('pq.expected')}
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
        />
        <label className="block">
          {t('pq.files')} (.xkpq)
          <input type="file" className={field} onChange={(e) => setFile(e.target.files?.[0])} />
        </label>
        <button className={button} disabled={!file || !password || !expected} onClick={() => run('restore')}>
          {t('pq.restore')}
        </button>
      </details>
      {identity && (
        <PQCold
          proofReady={proofReady}
          makeProof={() => run('proof')}
          key={selected + chain}
          identity={identity}
          chain={chain}
          field={field}
          vault={vault}
          decoy={decoy}
          choices={keys.filter((k) => k !== selected)}
          sign={(request, digest, next) => run('execute', selected, { request, digest, next })}
        >
          <div className="space-y-2">
            <p>{t('pq.fingerprint')}</p>
            <p dir="ltr" className="break-all select-text font-mono text-xs">
              {identity.scheme} · {fingerprint(identity)}
            </p>
            <div className="flex flex-wrap gap-2">
              <button className={button} onClick={() => run('proof')}>
                {t('activation.make')}
              </button>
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
            </div>
          </div>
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
              <PQFrames text={packet} t={t} />
              <div>
                <button
                  className={button}
                  onClick={() =>
                    saveTextFile('xKey-' + crypto.randomUUID() + '.json', 'application/json', packet).catch(
                      () => setStatus('error')
                    )
                  }
                >
                  {t('pq.packet')}
                </button>
              </div>
            </div>
          )}
        </PQCold>
      )}

      <details className="space-y-3 rounded-xl border border-surface-700 bg-surface-800 p-3">
        <summary className="cursor-pointer font-semibold text-surface-100 marker:text-brand-400">
          {t('pq.vault')}
        </summary>
        <p className="text-xs">{t('pq.vaultHint')}</p>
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
        {identity && (
          <button className={button} disabled={!walletFile} onClick={() => run('attest')}>
            {t('pq.attest')}
          </button>
        )}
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
        <button
          className={button}
          disabled={!signature || !walletFile || !trusted}
          onClick={() => run('verify')}
        >
          {t('pq.verify')}
        </button>
        {validFile && <Notice variant="success">{t('pq.matched')}</Notice>}
      </details>
      {identity && (
        <details className="space-y-3 rounded-xl border border-surface-700 bg-surface-800 p-3">
          <summary className="cursor-pointer font-semibold text-surface-100 marker:text-brand-400">
            {t('pq.transfer')}
          </summary>
          <HandbookButton page="layer" />
          <label className="block">
            {t('createWallet.network')}
            {review ? (
              <strong className="block" dir="ltr">
                {chain === MAINNET ? t('pq.mainnet') : t('pq.testnet')}
              </strong>
            ) : (
              <select
                className={field}
                value={chain}
                onChange={(e) => {
                  setChain(e.target.value === String(MAINNET) ? MAINNET : TESTNET);
                  setTransfer(blank);
                  setStatus('');
                  setPacket('');
                }}
              >
                <option value={TESTNET}>{t('pq.testnet')}</option>
                <option value={MAINNET}>{t('pq.mainnet')}</option>
              </select>
            )}
          </label>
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
              className={button}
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
              <button className={button} onClick={() => setReview(undefined)}>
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
        </details>
      )}
    </fieldset>
  );
}
