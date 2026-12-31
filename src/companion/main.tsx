import { useState, useEffect, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CheckCircle2,
  FlaskConical,
  ScanLine,
  Send,
  Wallet,
  ShieldCheck,
  ArrowUpRight,
  Sun,
  Moon,
} from 'lucide-react';
import { formatEther, isHexString, parseEther, parseUnits } from 'ethers';
import { LANGUAGES, defaultLocale, isSupportedLanguage, loadLocale, type LocaleValue } from '../locales';
import type { TranslationFn } from '../contexts/LanguageContext';
import { PQScan, PQFrames, control } from '../components/qr/PQFrames';
import { PQReview } from '../components/PQReview';
import { check, schemes, fingerprint, MAINNET, MAX_FILE } from '../features/pq/protocol';
import {
  predict,
  token,
  mainnetFactory,
  mainnetRouter,
  nft721,
  nft1155,
  address,
  checkSync,
  describe,
  type Action,
  type Sync,
  type Call,
} from '../features/pq/v2';
import {
  connect,
  read,
  fromState,
  sync,
  review,
  verifyProof,
  proofKey,
  deployment,
  submit,
  demo,
  explorer,
  rpc,
} from './network';
import './site.css';

const field =
  'block mt-1 w-full rounded-lg border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 px-3 py-2 text-base font-normal text-surface-900 dark:text-surface-100';
const primary =
  'rounded-lg bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-500 disabled:opacity-50';
const panel =
  'space-y-4 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 p-4 sm:p-6';
const tabs = ['companion.create', 'companion.calls', 'companion.verify', 'Sandbox'] as const;
const icons = [Wallet, ScanLine, Send, FlaskConical];
const fallback = navigator.language.split('-')[0];
type Reviewed = Awaited<ReturnType<typeof review>>;
function Input({
  label,
  value,
  set,
  maxLength = 78,
}: {
  label: string;
  value: string;
  set: (s: string) => void;
  maxLength?: number;
}) {
  return (
    <label className="block min-w-0 text-sm font-semibold">
      {label}
      <input
        autoComplete="off"
        spellCheck={false}
        dir="ltr"
        className={field}
        maxLength={maxLength}
        value={value}
        onChange={(e) => set(e.target.value.trim())}
      />
    </label>
  );
}
function Info({ children }: { children: ReactNode }) {
  return <div className="break-all rounded-xl bg-brand-500/10 p-3 text-sm leading-relaxed">{children}</div>;
}
function App() {
  const [lang, language] = useState(isSupportedLanguage(fallback) ? fallback : 'en');
  const [locale, setLocale] = useState(defaultLocale);
  useEffect(() => {
    let active = true;
    loadLocale(lang).then((l) => {
      if (active) setLocale(l);
    });
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    return () => {
      active = false;
    };
  }, [lang]);
  const t: TranslationFn = (key) =>
    String(
      key
        .split('.')
        .reduce<LocaleValue>(
          (v, k) => (v && typeof v === 'object' && !Array.isArray(v) ? v[k] : undefined),
          locale
        ) ?? key
    );
  const [dark, theme] = useState(true);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('theme-light', !dark);
  }, [dark]);
  const [tab, select] = useState(0);
  const [wallet, setWallet] = useState('');
  const factory = mainnetFactory;
  const [account, setAccount] = useState('');
  const [scheme, setScheme] = useState(0);
  const [proof, setProof] = useState('');
  const [keyHash, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [pendingAccount, setPendingAccount] = useState('');
  const [tx, setTx] = useState('');
  const [busy, wait] = useState(false);
  const [state, setState] = useState<Awaited<ReturnType<typeof read>>>();
  const [request, setRequest] = useState<Sync>();
  const [packet, setPacket] = useState('');
  const [verified, setVerified] = useState<Reviewed>();
  const [mode, setMode] = useState('OKB');
  const [calls, setCalls] = useState<Call[]>([]);
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [data, setData] = useState('');
  const [recipient, setRecipient] = useState('');

  const [result, setResult] = useState('');
  const lock = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    setStatus('');
    try {
      await fn();
    } catch {
      setStatus(t('common.error') + ' · X Layer / OKX Wallet');
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function reset() {
    setStatus('');
    setRequest(undefined);
    setVerified(undefined);
    setResult('');
    setState(undefined);
  }
  function changeTab(next: number) {
    reset();
    select(next);
    setPacket('');
    setCalls([]);
    setTarget('');
    setRecipient('');
    setData('');
    setAmount('');
    setMode('OKB');
  }
  function parsePublic(raw: string) {
    reset();
    try {
      setProof('');
      check(raw.length <= MAX_FILE);
      if (JSON.parse(raw).type === 'xkey-proof-v1') {
        const key = proofKey(raw);
        setScheme(key.scheme);
        setKey(key.keyHash);
        setProof(raw);
        return;
      }
      check(raw.length < 4500);
      const key = JSON.parse(raw);
      check(Object.keys(key).length === 2);
      setKey(fingerprint(key));
      setScheme(schemes.indexOf(key.scheme));
    } catch {
      setKey('');
      setStatus(t('common.error'));
    }
  }
  let predicted = '';
  try {
    predicted = predict(factory, MAINNET, scheme, keyHash);
  } catch {
    predicted = '';
  }
  async function send(transaction: Parameters<typeof submit>[0], refresh = '') {
    check(wallet);
    setTx(await submit(transaction, wallet));
    setPendingAccount(refresh);
  }
  function call(): Call {
    const to = address(target);
    if (mode === 'OKB') return { target: to, value: parseEther(amount).toString(), data: '0x' };
    if (mode === 'ERC-721' || mode === 'ERC-1155') {
      check(/^(0|[1-9]\d{0,77})$/.test(data));
      const fields = [address(account), address(recipient), data];
      return {
        target: to,
        value: '0',
        data:
          mode === 'ERC-721'
            ? token.encodeFunctionData(nft721, fields)
            : token.encodeFunctionData(nft1155, [...fields, parseUnits(amount, 0), '0x']),
      };
    }
    if (mode === 'Calldata') {
      check(isHexString(data, true) && data.length >= 10);
      return { target: to, value: parseEther(amount || '0').toString(), data };
    }
    return {
      target: to,
      value: '0',
      data:
        mode === 'mint(address)'
          ? token.encodeFunctionData(mode, [address(recipient)])
          : token.encodeFunctionData(mode, [address(recipient), parseUnits(amount, 0)]),
    };
  }
  function action(): Action {
    if (mode === 'revokeMessages') return { kind: 'revokeMessages' };
    if (mode === 'Uniswap V2') {
      check(!calls.length);
      const asset = address(target),
        out = address(recipient),
        input = parseUnits(amount, 0),
        minimum = parseUnits(data, 0);
      return {
        kind: 'batch',
        calls: [
          { target: asset, value: '0', data: token.encodeFunctionData('approve', [mainnetRouter, input]) },
          {
            target: mainnetRouter,
            value: '0',
            data: token.encodeFunctionData('swapExactTokensForTokens', [
              input,
              minimum,
              [asset, out],
              address(account),
              Math.floor(Date.now() / 1000) + 900,
            ]),
          },
        ],
      };
    }
    if (mode === 'rotate') return { kind: 'prepareRotation' };
    if (mode === 'ERC-1271') return { kind: 'message', hash: data };
    const list = target || !calls.length ? [...calls, call()] : calls;
    return { kind: list.length > 1 ? 'batch' : 'execute', calls: list };
  }
  function signed(raw: string) {
    reset();
    setPacket(raw);
  }
  const schemeSelect = (i: number, update: (v: number) => void) => (
    <label className="block text-sm font-semibold">
      {t('pq.algorithm')}
      <select
        className={field}
        value={i}
        onChange={(e) => {
          reset();
          update(Number(e.target.value));
        }}
      >
        {schemes.map((s, j) => (
          <option key={s} value={j}>
            {s}
          </option>
        ))}
      </select>
    </label>
  );
  const accountInput = (
    <Input
      label={t('pq.account')}
      value={account}
      set={(v) => {
        reset();
        setAccount(v);
      }}
      maxLength={42}
    />
  );
  const enabled = !!wallet && !busy;
  return (
    <main className="min-h-screen bg-surface-50 text-surface-900 dark:bg-surface-950 dark:text-surface-100">
      <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xl font-bold">
            <ShieldCheck className="text-brand-500" />
            xKey
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button aria-label={t('settings.tabGeneral')} className={control} onClick={() => theme(!dark)}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <select
              aria-label={t('settings.language')}
              className={control}
              value={lang}
              onChange={(e) => {
                if (isSupportedLanguage(e.target.value)) language(e.target.value);
              }}
            >
              {LANGUAGES.map((l) => (
                <option className="bg-white text-surface-900" value={l.code} key={l.code}>
                  {l.nativeName}
                </option>
              ))}
            </select>
            <button
              className={primary}
              disabled={busy}
              title={wallet}
              onClick={() => run(async () => setWallet(await connect()))}
            >
              {wallet ? wallet.slice(0, 6) + '…' + wallet.slice(-4) : t('companion.connect')}
            </button>
          </div>
        </header>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-brand-600 dark:text-brand-300">{t('pq.mainnet')}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">{t('companion.title')}</h1>
          <p className="text-sm">{t('companion.risk')}</p>
        </div>
        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tabs.map((key, i) => {
            const Icon = icons[i];
            return (
              <button
                key={key}
                disabled={busy}
                aria-pressed={i === tab}
                className={(i === tab ? primary : control) + ' flex items-center justify-center gap-2'}
                onClick={() => changeTab(i)}
              >
                <Icon size={18} className="shrink-0" />
                {i === 3 ? 'Sandbox · 60s' : t(key)}
              </button>
            );
          })}
        </nav>
        {tx && (
          <Info>
            <a className="underline" href={explorer(tx)} target="_blank" rel="noreferrer">
              {tx}
              <ArrowUpRight size={16} className="inline" />
            </a>
            <button
              className={control}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const receipt = await rpc('eth_getTransactionReceipt', [tx]);
                  if (!receipt) {
                    setStatus(t('companion.receipt') + ' …');
                    return;
                  }
                  check(receipt.transactionHash === tx && receipt.status === '0x1');

                  if (pendingAccount) {
                    const current = await read(pendingAccount);
                    check(current.deployed);
                    changeTab(1);
                    setAccount(pendingAccount);
                    setState(current);
                    setRequest(
                      fromState(pendingAccount, { kind: 'status' }, current.scheme, current.keyHash, current)
                    );
                    setPendingAccount('');
                  }
                  setStatus('✓ ' + t('companion.receipt') + ' #' + BigInt(receipt.blockNumber));
                })
              }
            >
              {t('companion.receipt')}
            </button>
          </Info>
        )}
        <div role="status" className="break-words text-sm font-semibold">
          {busy ? '…' : status}
        </div>
        <fieldset
          disabled={busy}
          className="grid min-w-0 gap-4 md:grid-cols-2"
          onChangeCapture={() => {
            if (tab === 1) setRequest(undefined);
          }}
        >
          {tab === 0 && (
            <>
              <section className={panel}>
                <h2 className="text-lg font-bold">01 · CREATE2</h2>
                <Info>
                  {t('companion.factory')} · <span dir="ltr">{factory}</span>
                </Info>
                {schemeSelect(scheme, (v) => {
                  setProof('');
                  setScheme(v);
                })}
                <Input
                  label={t('pq.fingerprint')}
                  value={keyHash}
                  set={(v) => {
                    reset();
                    setKey(v);
                    setProof('');
                  }}
                  maxLength={66}
                />
                <PQScan
                  t={t}
                  onRead={(raw) => {
                    if (!lock.current) parsePublic(raw);
                  }}
                />
                <label className="block text-sm">
                  {t('pq.proof')} · xkey-proof-v1
                  <input
                    type="file"
                    className={field}
                    accept=".json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        void run(async () => {
                          check(file.size <= MAX_FILE);
                          parsePublic(await file.text());
                        });
                    }}
                  />
                </label>
              </section>
              <section className={panel}>
                <h2 className="text-lg font-bold">02 · {t('pq.account')}</h2>
                <Info>{t('companion.warning')}</Info>
                {!predicted && (
                  <>
                    <ol className="space-y-3 text-sm">
                      {['companion.connect', 'pq.fingerprint', 'companion.read'].map((k, i) => (
                        <li key={k}>
                          {i + 1} · {t(k)}
                        </li>
                      ))}
                    </ol>
                    <button className={control} onClick={() => changeTab(3)}>
                      Sandbox ↗
                    </button>
                  </>
                )}
                {predicted && (
                  <>
                    <p className="break-all font-mono" dir="ltr">
                      {predicted}
                    </p>
                    <button
                      className={control}
                      onClick={() =>
                        run(async () => {
                          reset();
                          await deployment(scheme, keyHash);
                          const live = await read(predicted);
                          if (live.deployed && live.epoch === '0')
                            check(live.scheme === scheme && live.keyHash === keyHash.toLowerCase());
                          setState(live);
                          setAccount(predicted);
                          setRequest(fromState(predicted, { kind: 'status' }, scheme, keyHash, live));
                        })
                      }
                    >
                      {t('companion.read')}
                    </button>
                    {state && (
                      <Info>
                        {t(state.deployed ? 'companion.deployed' : 'companion.missing')} ·{' '}
                        {formatEther(state.balance)} OKB{' '}
                        {state.deployed && (
                          <p>
                            {t('companion.controller')} · {schemes[state.scheme]} · {state.keyHash} ·{' '}
                            {t('companion.rotations')} {state.epoch}
                          </p>
                        )}
                      </Info>
                    )}
                    {state?.deployed && state.epoch !== '0' && <Info>{t('companion.rotated')}</Info>}
                    {state?.deployed &&
                      (state.keyHash !== keyHash.toLowerCase() || state.scheme !== scheme) && (
                        <Info>{t('companion.otherKey')}</Info>
                      )}
                    {request && <PQFrames text={JSON.stringify(request)} t={t} />}
                    {state && !state.deployed && !proof && <Info>{t('pq.proof')} · xkey-proof-v1</Info>}
                    {state && !state.deployed && (
                      <button
                        disabled={!enabled || !proof}
                        className={primary}
                        onClick={() =>
                          run(async () => {
                            const transaction = await deployment(scheme, keyHash, proof);
                            await send(transaction, predicted);
                            reset();
                          })
                        }
                      >
                        {t('companion.create')}
                      </button>
                    )}
                    {state?.deployed && (
                      <button className={primary} onClick={() => changeTab(1)}>
                        {t('companion.calls')}
                      </button>
                    )}
                  </>
                )}
              </section>
            </>
          )}
          {tab === 1 && (
            <>
              <section className={panel}>
                {accountInput}
                <Info>{t('companion.policy')}</Info>
                {wallet && (
                  <Info>
                    {t('companion.relay')} · {wallet}
                  </Info>
                )}
                <button
                  type="button"
                  className={control}
                  onClick={() =>
                    run(async () => {
                      reset();
                      const live = await read(account);
                      setState(live);
                      if (live.deployed)
                        setRequest(fromState(account, { kind: 'status' }, scheme, keyHash, live));
                    })
                  }
                >
                  {t('companion.read')}
                </button>
                {state && (
                  <Info>
                    {t(state.deployed ? 'companion.deployed' : 'companion.missing')} ·{' '}
                    {formatEther(state.balance)} OKB{' '}
                    {state.deployed && (
                      <p>
                        {t('companion.controller')} · {schemes[state.scheme]} · {state.keyHash}
                        <br />
                        {t('companion.rotations')} {state.epoch} · {t('pq.nonce')} {state.nonce} · ERC-1271 ·
                        messageNonce {state.messageNonce}
                      </p>
                    )}
                  </Info>
                )}
                <select
                  className={field}
                  aria-label={t('companion.calls')}
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value);
                    setData('');
                    setAmount('');
                    setRecipient('');
                    setTarget('');
                  }}
                >
                  {[
                    'OKB',
                    'transfer',
                    'ERC-721',
                    'ERC-1155',
                    'approve',
                    'mint(address)',
                    'Calldata',
                    'Uniswap V2',
                    'revokeMessages',
                    'rotate',
                    'ERC-1271',
                  ].map((name) => (
                    <option
                      key={name}
                      value={name}
                      disabled={
                        calls.length > 0 &&
                        ['rotate', 'ERC-1271', 'revokeMessages', 'Uniswap V2'].includes(name)
                      }
                    >
                      {name === 'revokeMessages'
                        ? t('companion.revoke')
                        : name === 'rotate'
                        ? t('companion.newKey')
                        : name}
                    </option>
                  ))}
                </select>
                {mode === 'revokeMessages' ? (
                  <Info>{t('companion.revokeEffect')}</Info>
                ) : mode === 'Uniswap V2' ? (
                  <>
                    <Info>Uniswap V2 · Router02 · {mainnetRouter}</Info>
                    <Input label={t('companion.inputAsset')} value={target} set={setTarget} maxLength={42} />
                    <Input label={t('companion.units')} value={amount} set={setAmount} />
                    <Input
                      label={t('companion.outputAsset')}
                      value={recipient}
                      set={setRecipient}
                      maxLength={42}
                    />
                    <Input label={t('companion.minimum')} value={data} set={setData} />
                  </>
                ) : mode === 'rotate' ? (
                  <Info>{t('companion.rotation')}</Info>
                ) : mode === 'ERC-1271' ? (
                  <Input label="ERC-1271 · bytes32" value={data} set={setData} maxLength={66} />
                ) : (
                  <>
                    <Input
                      label={mode === 'OKB' ? t('pq.recipient') : '0x'}
                      value={target}
                      set={setTarget}
                      maxLength={42}
                    />
                    {mode === 'Calldata' ? (
                      <Input label="Calldata · 0x" value={data} set={setData} maxLength={8194} />
                    ) : (
                      mode !== 'OKB' && (
                        <Input
                          label={mode === 'approve' ? 'approve(address) · 0x' : t('pq.recipient')}
                          value={recipient}
                          set={setRecipient}
                          maxLength={42}
                        />
                      )
                    )}
                    {(mode === 'ERC-721' || mode === 'ERC-1155') && (
                      <Input label={t('companion.tokenId')} value={data} set={setData} maxLength={78} />
                    )}
                    {mode !== 'mint(address)' && mode !== 'ERC-721' && (
                      <Input
                        label={['OKB', 'Calldata'].includes(mode) ? t('pq.amount') : t('companion.units')}
                        value={amount}
                        set={setAmount}
                      />
                    )}
                    <button
                      className={control}
                      disabled={calls.length >= 16}
                      onClick={() =>
                        run(async () => {
                          const c = call();
                          describe(c);
                          setCalls([...calls, c]);
                          setTarget('');
                          setAmount('');
                          setRecipient('');
                          setData('');
                          setRequest(undefined);
                        })
                      }
                    >
                      {t('companion.add')} · {calls.length}/16
                    </button>
                    {calls.map((c, i) => (
                      <p key={i} className="break-all text-xs">
                        #{i + 1} · {c.target} · {formatEther(c.value)} OKB · {c.data.slice(0, 10)}
                      </p>
                    ))}
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={primary}
                    onClick={() =>
                      run(async () => {
                        setRequest(undefined);
                        if (!wallet && mode !== 'ERC-1271') {
                          setWallet(await connect());
                          return;
                        }
                        setState(undefined);
                        const s = await sync(account, action(), scheme, keyHash, wallet);
                        check(s.deployed);
                        setRequest(s);
                      })
                    }
                  >
                    {!wallet && mode !== 'ERC-1271' ? t('companion.connect') : t('pq.review')}
                  </button>
                  <button className={control} onClick={() => changeTab(1)}>
                    {t('companion.reset')}
                  </button>
                </div>
              </section>
              <section className={panel}>
                {request ? (
                  <>
                    <PQReview s={request} t={t} />
                    {request.action.kind !== 'status' && request.action.kind !== 'prepareRotation' && (
                      <p dir="ltr" className="break-all font-mono text-xs">
                        {checkSync(request, MAINNET, Number(request.deadline) - 900)}
                      </p>
                    )}
                    <PQFrames text={JSON.stringify(request)} t={t} />
                    <textarea
                      className={field}
                      aria-label={t('companion.packet')}
                      readOnly
                      value={JSON.stringify(request)}
                    />
                  </>
                ) : (
                  <Info>{t('companion.warning')}</Info>
                )}
              </section>
            </>
          )}
          {tab === 2 && (
            <>
              <section className={panel}>
                <Info>{t('companion.warning')}</Info>

                <PQScan
                  t={t}
                  onRead={(raw) => {
                    if (!lock.current) signed(raw);
                  }}
                />
                <textarea
                  aria-label={t('companion.packet')}
                  dir="ltr"
                  className={field}
                  rows={5}
                  placeholder={t('companion.packet')}
                  value={packet}
                  maxLength={MAX_FILE}
                  onChange={(e) => signed(e.target.value.trim())}
                />
                <input
                  type="file"
                  aria-label={t('pq.packet')}
                  className={field}
                  accept=".json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      void run(async () => {
                        check(f.size <= MAX_FILE);
                        signed(await f.text());
                      });
                  }}
                />
                <button
                  className={primary}
                  onClick={() =>
                    run(async () => {
                      setVerified(undefined);
                      if (JSON.parse(packet).type === 'xkey-proof-v1') {
                        setStatus('✓ ' + t('pq.verified') + ' · ' + (await verifyProof(packet)));
                        return;
                      }
                      setVerified(await review(packet));
                    })
                  }
                >
                  {t('companion.verify')}
                </button>
              </section>
              <section className={panel}>
                {verified ? (
                  <>
                    <Info>✓ {t('companion.simulated')}</Info>
                    {verified.s ? (
                      <PQReview s={verified.s} t={t} />
                    ) : (
                      <div className="break-all">
                        {Object.entries(verified.legacy!).map(([k, v]) => (
                          <p key={k}>
                            {t(
                              k === 'keyHash' ? 'pq.fingerprint' : k === 'scheme' ? 'pq.algorithm' : 'pq.' + k
                            )}{' '}
                            · {String(v)}
                          </p>
                        ))}
                      </div>
                    )}
                    {verified.message ? (
                      <textarea className={field} readOnly aria-label="ERC-1271" value={verified.message} />
                    ) : (
                      <button
                        className={primary}
                        disabled={!enabled || (!!verified.s && address(verified.s.relay) !== wallet)}
                        onClick={() =>
                          run(async () => {
                            const fresh = await review(packet);
                            check(
                              !fresh.message &&
                                fresh.tx.data === verified.tx.data &&
                                fresh.tx.to === verified.tx.to
                            );
                            if (fresh.s) check(address(fresh.s.relay) === wallet);
                            await send(fresh.tx, fresh.s?.account);
                            setVerified(undefined);
                            setPacket('');
                          })
                        }
                      >
                        {t('companion.send')}
                      </button>
                    )}
                  </>
                ) : (
                  <p>{t('companion.risk')}</p>
                )}
              </section>
            </>
          )}
          {tab === 3 && (
            <>
              <section className={panel}>
                <h2 className="text-lg font-bold">Sandbox · X Layer</h2>
                <Info>{t('companion.demo')}</Info>
                {schemeSelect(scheme, setScheme)}
                <button
                  className={primary}
                  onClick={() =>
                    run(async () => {
                      setResult('');
                      const start = performance.now();
                      const proof = await demo(schemes[scheme]);
                      setResult(proof + ' · ' + ((performance.now() - start) / 1000).toFixed(1) + ' s');
                    })
                  }
                >
                  {t('pq.proof')} · eth_call
                </button>
              </section>
              <section className={panel}>
                <h2 className="text-lg font-bold">{t('pq.mainnet')}</h2>
                {result ? (
                  <>
                    <CheckCircle2 className="text-emerald-500" />
                    <p>{t('pq.verified')}</p>
                    <Info>{result}</Info>
                  </>
                ) : (
                  <Info>{t('companion.demo')}</Info>
                )}
              </section>
            </>
          )}
        </fieldset>
        <footer className="flex flex-wrap justify-between gap-3 border-t border-surface-300 pt-4 text-sm dark:border-surface-700">
          <a href="https://web3.okx.com/vi/explorer" target="_blank" rel="noreferrer">
            OKX Explorer ↗
          </a>
          <a href="https://github.com/haivcon/xKey" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </footer>
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
