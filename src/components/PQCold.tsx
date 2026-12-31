import { useTheme } from '../contexts/ThemeContext';
import { readKey } from '../features/pq/keyStore';
import PQWorker from '../workers/pq.worker?worker&inline';
import { useEffect, useState } from 'react';
import { ZeroHash } from 'ethers';
import {
  check,
  MAINNET,
  type Chain,
  type Identity,
  fingerprint,
  schemes,
  MAX_FILE,
} from '../features/pq/protocol';
import { mainnetFactory, checkSync, approval, predict, describe, type Sync } from '../features/pq/v2';
import { useT } from '../contexts/LanguageContext';
import { PQFrames, PQScan, control } from './qr/PQFrames';
import { ActivationSteps } from './ActivationSteps';
import { PQReview } from './PQReview';
import Notice from './shared/Notice';

export function PQCold({
  proofReady,
  makeProof,
  children,
  identity,
  chain,
  sign,
  choices,
  vault,
  decoy,
  field,
}: {
  children: import('react').ReactNode;
  proofReady: boolean;
  makeProof: () => void;
  identity: Identity;
  chain: Chain;
  vault: string;
  decoy: boolean;
  choices: string[];
  sign: (request: Sync, digest: string, next?: string) => void;
  field: string;
}) {
  const t = useT();
  const { privacyMode } = useTheme();
  const [showKey, show] = useState(false);
  const [testFactory, setFactory] = useState('');
  const factory = chain === MAINNET ? mainnetFactory : testFactory;
  const [source, setState] = useState<Sync>();
  const [error, setError] = useState(false);
  const [text, setText] = useState('');
  const [original, setOriginal] = useState('');
  const [match, setMatch] = useState('');
  const [next, selectNext] = useState('');
  const [accepted, setAccepted] = useState(false);
  const keyHash = fingerprint(identity);
  const [candidate, setCandidate] = useState<{ id: string; identity: Identity }>();
  useEffect(() => {
    if (!next || source?.action.kind !== 'prepareRotation') return;
    const worker = new PQWorker();
    let done = false;
    const stop = () => {
      done = true;
      worker.terminate();
    };
    const fail = () => {
      if (!done) setError(true);
      stop();
    };
    worker.onmessage = ({ data }) => {
      if (done) return;
      try {
        check(data?.identity && fingerprint(data.identity) !== keyHash);
        setCandidate({ id: next, identity: data.identity });
        stop();
      } catch {
        fail();
      }
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    window.addEventListener('xkey-autolock-fired', stop);
    void readKey(decoy, next)
      .then((sealed) => {
        if (!done) worker.postMessage({ op: 'open', sealed, decoy, vault });
      })
      .catch(fail);
    return () => {
      window.removeEventListener('xkey-autolock-fired', stop);
      stop();
    };
  }, [next, source, keyHash, vault, decoy]);
  const state: Sync | undefined =
    source?.action.kind === 'prepareRotation' && candidate && candidate.id === next
      ? {
          ...source,
          action: {
            kind: 'rotate',
            scheme: schemes.indexOf(candidate.identity.scheme),
            keyHash: fingerprint(candidate.identity),
          },
        }
      : source;
  const scheme = schemes.indexOf(identity.scheme);
  let predicted = '';
  if (factory)
    try {
      predicted = predict(factory, chain, scheme, keyHash, ZeroHash);
    } catch {
      predicted = '';
    }
  function load(raw: string) {
    setState(undefined);
    setOriginal('');
    setMatch('');
    selectNext('');
    setCandidate(undefined);
    setAccepted(false);
    setError(false);
    try {
      check(raw.length <= MAX_FILE);
      const s: Sync = JSON.parse(raw);
      setText('');
      checkSync(s, chain);
      check(s.action.kind !== 'rotate');
      if (s.action.kind !== 'status') check(s.keyHash === keyHash && s.scheme === scheme);
      if ('calls' in s.action) s.action.calls.forEach(describe);
      setState(s);
    } catch {
      setError(true);
    }
  }
  const a = state?.action;
  const challenge =
    a?.kind === 'rotate'
      ? ''
      : a?.kind === 'message'
      ? a.hash
      : a &&
        'calls' in a &&
        a.calls.some((c) => !describe(c) || (c.data !== '0x' && !describe(c)?.name.startsWith('transfer(')))
      ? checkSyncSafe(state)
      : '';
  function checkSyncSafe(s?: Sync) {
    try {
      return s ? checkSync(s, chain) : '';
    } catch {
      return 'expired';
    }
  }
  const digest = checkSyncSafe(state);
  const matches =
    state &&
    state.scheme === scheme &&
    state.keyHash === keyHash &&
    (state.epoch !== '0' || state.account.toLowerCase() === predicted.toLowerCase());
  return (
    <>
      {chain === MAINNET && (
        <ActivationSteps t={t} step={matches && state?.deployed ? 4 : proofReady ? 3 : predicted ? 2 : 1} />
      )}
      {chain === MAINNET && predicted && !state && (
        <div className="space-y-1">
          <strong>{t('pq.account')}</strong>
          <div className="break-all font-mono text-xs" dir="ltr">
            {predicted}
          </div>
          <Notice variant="warning">{t('activation.unknown')}</Notice>
        </div>
      )}
      {children}
      <details className="space-y-3 rounded-xl border border-surface-700 bg-surface-800 p-3">
        <summary className="cursor-pointer font-semibold text-surface-100 marker:text-brand-400">
          {t('activation.sign')} · V2
        </summary>
        <Notice variant="warning">{t('companion.risk')}</Notice>
        <p>{t(chain === 196 ? 'pq.mainnet' : 'pq.testnet')}</p>
        <details onToggle={(e) => show(e.currentTarget.open)}>
          <summary className="cursor-pointer font-semibold marker:text-brand-400">
            {t('activation.link')}
          </summary>
          {showKey && <PQFrames t={t} text={JSON.stringify(identity)} />}
        </details>
        <details open={chain !== MAINNET}>
          <summary className="cursor-pointer font-semibold">{t('activation.details')}</summary>
          <label className="block">
            {t('companion.factory')} · CREATE2
            <input
              className={field}
              dir="ltr"
              readOnly={chain === MAINNET}
              value={factory}
              maxLength={42}
              onChange={(e) => setFactory(e.target.value)}
            />
          </label>
        </details>
        {chain === MAINNET || state
          ? null
          : factory && (
              <p className="break-all">
                {predicted || t('pq.error')} · {t('activation.unknown')}
              </p>
            )}
        <PQScan t={t} onRead={load} />
        <textarea
          autoComplete="off"
          spellCheck={false}
          aria-label={t('companion.packet')}
          className={field}
          dir="ltr"
          value={text}
          maxLength={MAX_FILE}
          placeholder={t('companion.packet')}
          onChange={(e) => {
            setState(undefined);
            setText(e.target.value);
          }}
        />
        <button type="button" className={control} onClick={() => load(text)}>
          {t('activation.sync')}
        </button>
        {error && <Notice variant="danger">{t('pq.error')}</Notice>}
        {state && (
          <>
            <PQReview t={t} s={state} privateBalance={privacyMode} />
            {!state.deployed &&
              matches &&
              chain === MAINNET &&
              (proofReady ? (
                <Notice variant="warning">{t('activation.share')}</Notice>
              ) : (
                <button type="button" className={control} onClick={makeProof}>
                  {t('activation.make')}
                </button>
              ))}
            {!matches && <Notice variant="danger">{t('companion.otherKey')}</Notice>}
            {state.deployed && a?.kind !== 'status' && (
              <>
                <p dir="ltr" className="break-all font-mono text-xs">
                  {a?.kind === 'prepareRotation' ? null : digest === 'expired' ? t('pq.error') : digest}
                </p>
                {source?.action.kind === 'prepareRotation' && (
                  <>
                    {a?.kind === 'rotate' && <Notice variant="warning">{t('companion.rotation')}</Notice>}
                    <label>
                      {t('pq.choose')} · {t('companion.newKey')}
                      <select
                        className={field}
                        value={next}
                        onChange={(e) => {
                          setCandidate(undefined);
                          selectNext(e.target.value);
                          setAccepted(false);
                          setError(false);
                        }}
                      >
                        <option value="" disabled>
                          {t('pq.choose')}
                        </option>
                        {choices.map((k) => (
                          <option key={k} value={k}>
                            {k.slice(-12)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {state.epoch !== '0' && (
                  <label className="block">
                    {t('companion.confirmAccount')}
                    <input
                      autoComplete="off"
                      spellCheck={false}
                      dir="ltr"
                      className={field}
                      maxLength={42}
                      value={original}
                      onChange={(e) => {
                        setOriginal(e.target.value.trim());
                        setAccepted(false);
                      }}
                    />
                  </label>
                )}
                {challenge && (
                  <label className="block">
                    {t('companion.compare')}
                    <input
                      className={field}
                      dir="ltr"
                      value={match}
                      maxLength={66}
                      onChange={(e) => setMatch(e.target.value)}
                    />
                  </label>
                )}
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    disabled={a?.kind === 'prepareRotation'}
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                  />
                  {a?.kind === 'rotate' ? t('companion.compare') : t('companion.warning')}
                </label>
                <button
                  type="button"
                  className={control}
                  disabled={
                    !accepted ||
                    a?.kind === 'prepareRotation' ||
                    (a?.kind === 'rotate' && !next) ||
                    (!!challenge && match !== challenge) ||
                    digest === 'expired' ||
                    (state.epoch !== '0'
                      ? original.toLowerCase() !== state.account.toLowerCase()
                      : !!factory && predicted !== state.account)
                  }
                  onClick={() => {
                    try {
                      sign(state, approval(state, identity, chain), a?.kind === 'rotate' ? next : undefined);
                      setState(undefined);
                      setText('');
                    } catch {
                      setError(true);
                    }
                  }}
                >
                  {t('companion.sign')}
                </button>
              </>
            )}
          </>
        )}
      </details>
    </>
  );
}
