import { useCallback, useState, useEffect, useRef, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { encodeLink } from '../features/pq/accountLink';
import { createRoot } from 'react-dom/client';
import {
  CheckCircle2,
  FlaskConical,
  ScanLine,
  Send,
  Wallet,
  ShieldCheck,
  Languages,
  KeyRound,
  Fingerprint,
  ArrowRightLeft,
  QrCode,
  LockKeyhole,

  Sun,
  Moon,
} from 'lucide-react';
import { keccak256, formatEther, isHexString, parseEther, parseUnits } from 'ethers';
import { LANGUAGES, defaultLocale, isSupportedLanguage, loadLocale, type LocaleValue } from '../locales';
import type { TranslationFn } from '../contexts/LanguageContext';
import { PQScan, PQFrames, control } from '../components/qr/PQFrames';
import { ActivationSteps } from '../components/ActivationSteps';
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

} from './network';
import { Choice, Guide, Upload, initialView } from './Controls';
import { ReceiptCard } from './ReceiptCard';
import type { Receipt } from './receipt';
import { loadActivity, recordActivity, remaining, okbError, type Activity } from './history';
import './site.css';
const receiptHash = new URLSearchParams(location.search).get('tx');

const field =
  'block mt-1 w-full rounded-lg border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 px-3 py-2 text-base font-normal text-surface-900 dark:text-surface-100';
const primary =
  'primary rounded-lg bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-500 disabled:opacity-50';
const panel =
  'card space-y-4 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 p-4 sm:p-6';
const tabs = ['activation.activate', 'companion.prepare', 'companion.verify', 'companion.sandbox'] as const;
const icons = [Wallet, ScanLine, Send, FlaskConical];
const readPreference = (key: string) => {
  try {
    return localStorage.getItem('xkey-companion.' + key);
  } catch {
    return null;
  }
};
function remember(key: string, v: string) {
  try {
    localStorage.setItem('xkey-companion.' + key, v);
  } catch {
    /* Optional preference storage */
  }
}
const requested = location.hash.slice(1);
const fallback = isSupportedLanguage(requested)
  ? requested
  : readPreference('language') || navigator.language.split('-')[0];
const operations = [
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
];
const actionLabels: Record<string, string> = {
  transfer: 'companion.transfer',
  approve: 'companion.approve',
  'mint(address)': 'companion.mint',
  Calldata: 'companion.calldata',
  'Uniswap V2': 'companion.swap',
  revokeMessages: 'companion.revoke',
  rotate: 'companion.rotationLabel',
  'ERC-1271': 'companion.message',
};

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
  return <div className="info">{children}</div>;
}
function App() {
  const [lang, language] = useState(isSupportedLanguage(fallback) ? fallback : 'en');
  const [locale, setLocale] = useState(defaultLocale);
  useEffect(() => {
    let active = true;
    loadLocale(lang).then((l) => {
      if (active) setLocale(l);
    });
    remember('language', lang);
    if (isSupportedLanguage(location.hash.slice(1))) history.replaceState(null, '', location.pathname + location.search);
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
  const [dark, theme] = useState(() => {
    const saved = readPreference('theme');
    const hint = new URLSearchParams(location.search).get('theme');
    if (saved === 'light' || saved === 'dark') return saved === 'dark';
    return hint === 'light' || hint === 'dark'
      ? hint === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    remember('theme', dark ? 'dark' : 'light');
  }, [dark]);
  const [entry] = useState(() => initialView(location.search));
  const [tab, select] = useState<number>(entry.tab);
  const [now, tick] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => tick(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [wallet, setWallet] = useState('');
  const factory = mainnetFactory;
  const [account, setAccount] = useState('');
  const [scheme, setScheme] = useState(0);
  const [proof, setProof] = useState('');
  const [keyHash, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [tx, setTx] = useState<Activity>();
  const activation = useRef<{ submission: Activity; scheme: number; keyHash: string } | undefined>(undefined);
  const [lookup, setLookup] = useState('');
  const [manual, setManual] = useState('');
  const [rows, setRows] = useState<Activity[]>([]);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    const refresh = () => {
      const items = wallet ? loadActivity(wallet) : [];
      setRows(items ?? []);
      setStorageError(!items);
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [wallet]);
  const persist = useCallback((item: Activity) => {
    const saved = recordActivity(item);
    const items = loadActivity(item.sender);
    setRows(items ?? []);
    setStorageError(!saved || !items);
  }, []);
  const settled = useCallback((receipt: Receipt) => {
    if (tx && tx.hash === receipt.hash && tx.sender === wallet)
      persist({ ...tx, state: receipt.success ? 'success' : 'failed' });
  }, [tx, wallet, persist]);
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
  const session = useRef(0);
  const lock = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    const generation = session.current;
    lock.current = true;
    wait(true);
    setStatus('');
    try {
      await fn();
    } catch (error) {
      const key = error instanceof Error ? error.message : '';
      setStatus(t(['journey.invalidAmount','journey.invalidRecipient','journey.expired','journey.gasMismatch'].includes(key) ? key : 'common.error'));
    } finally {
      if (generation !== session.current) {
        reset(); setPacket(''); setProof(''); setAccount(''); setTx(undefined); setWallet('');
        setStatus(t('journey.gasMismatch'));
      }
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
    setTx(undefined);
    setManual('');
    setProof('');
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
  async function refreshAccount(index: number, hash: string) {
    const target = predict(factory, MAINNET, index, hash);
    await deployment(index, hash);
    const live = await read(target);
    if (live.deployed && live.epoch === '0')
      check(live.scheme === index && live.keyHash === hash.toLowerCase());
    const snapshot = fromState(target, { kind: 'status' }, index, hash, live);
    setAccount(target);
    setRequest(snapshot);
    setState(live);
  }
  async function parsePublic(raw: string) {
    setTx(undefined); setManual(''); setAccount('');
    reset();
    try {
      setProof('');
      check(raw.length <= MAX_FILE);
      if (JSON.parse(raw).type === 'xkey-proof-v1') {
        const key = proofKey(raw);
        if (keyHash && (scheme !== key.scheme || keyHash.toLowerCase() !== key.keyHash)) {
          setStatus(t('companion.otherKey'));
          return;
        }
        setScheme(key.scheme);
        setKey(key.keyHash);
        await verifyProof(raw);
        setProof(raw);
        return refreshAccount(key.scheme, key.keyHash);
      }
      check(raw.length < 4500);
      const key = JSON.parse(raw);
      check(Object.keys(key).length === 2);
      const hash = fingerprint(key);
      const index = schemes.indexOf(key.scheme);
      setKey(hash);
      setScheme(index);
      return refreshAccount(index, hash);
    } catch {
      setStatus(t('pq.error'));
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
    const hash = await submit(transaction, wallet, verified?.s?.deadline);
    const item: Activity = { hash, sender: wallet, target: transaction.to,
      inputHash: keccak256(transaction.data), account: refresh || transaction.to, state: 'submitted' };
    setManual('');
    activation.current = transaction.to === factory ? { submission: item, scheme, keyHash: keyHash.toLowerCase() } : undefined;
    setTx(item);
    setStatus(t('journey.submitted') + ' · ' + hash);
    persist(item);
  }
  function call(): Call {
    if (mode === 'OKB') {
      const error = okbError(target, amount);
      if (error) throw Error(error);
    }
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
    setTx(undefined); setManual('');
    reset();
    setPacket(raw);
  }
  const schemeSelect = (i: number, update: (v: number) => void) => (
    <Choice
      title={t('pq.algorithm')}
      close={t('common.close')}
      icon={<KeyRound size={17} />}
      value={String(i)}
      items={schemes.map((label, j) => ({
        value: String(j),
        label,
        detail: 'NIST FIPS ' + (j === 0 ? '204' : '205'),
      }))}
      onPick={(v) => {
        reset();
        update(Number(v));
      }}
    />
  );
  const accountInput = (
    <Input
      label={t('pq.account')}
      value={account}
      set={(v) => {
        reset();
        setCalls([]); setTarget(''); setRecipient(''); setAmount(''); setData('');
        setTx(undefined); setManual(''); setAccount(v);
      }}
      maxLength={42}
    />
  );
  const enabled = !!wallet && !busy;
  const seconds = request ? remaining(request, now) : 0;
  const signedSeconds = verified?.s ? remaining(verified.s, now) : undefined;
  const linkable = request?.deployed && request.action.kind === 'status' && request.epoch === '0'
    && request.account === predict(factory, MAINNET, request.scheme, request.keyHash);
  function clearWalletContext() {
    changeTab(tab);
    setAccount('');
    setKey('');
    setLookup('');
  }
  async function reconnect() {
    try {
      const next = await connect();
      if (wallet && wallet !== next) clearWalletContext();
      setWallet(next);
    } catch {
      setWallet(''); clearWalletContext(); throw Error('journey.gasMismatch');
    }
  }
  useEffect(() => {
    const provider = window.okxwallet;
    function invalidate() {
      session.current++;
      setKey(''); setLookup('');
      setCalls([]); setTarget(''); setRecipient(''); setAmount(''); setData(''); setAccount('');
      setStatus('');
      setWallet(''); setRequest(undefined); setVerified(undefined); setPacket('');
      setTx(undefined); setManual(''); setState(undefined); setProof('');
    }
    if (!wallet) return;
    provider?.on?.('accountsChanged', invalidate);
    provider?.on?.('chainChanged', invalidate);
    return () => {
      provider?.removeListener?.('accountsChanged', invalidate);
      provider?.removeListener?.('chainChanged', invalidate);
    };
  }, [wallet]);
  return (
    <main className="workspace">
      <div className="shell">
        <header>
          <a href="/" className="brand" title={`${t('common.back')} · xKey`} aria-label={`${t('common.back')} · xKey`} rel="noreferrer">
            <span>
              <LockKeyhole size={20} />
            </span>
            xKey <small>Companion</small>
          </a>
          <div className="tools">
            <Choice
              compact
              title={t('settings.language')}
              close={t('common.close')}
              icon={<Languages size={17} />}
              value={lang}
              items={LANGUAGES.map((l) => ({ value: l.code, label: l.nativeName }))}
              onPick={(v) => {
                if (isSupportedLanguage(v)) language(v);
              }}
            />
            <button
              className="toggle"
              title={t(dark ? 'settings.lightMode' : 'settings.darkMode')}
              aria-label={t(dark ? 'settings.lightMode' : 'settings.darkMode')}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            {!receiptHash && <button
              className={primary + ' wallet'}
              disabled={busy}
              title={wallet}
              onClick={() => run(reconnect)}
            >
              <Wallet size={18} />
              {wallet ? wallet.slice(0, 6) + '…' + wallet.slice(-4) : t('companion.connect')}
            </button>}
          </div>
        </header>
        {receiptHash ? (isHexString(receiptHash,32) ? <ReceiptCard hash={receiptHash} t={t}/> : <Info>{t('slip.error')}</Info>) : <>
        <div className="intro">
          <div>
            <div className="network">
              <i />
              {t('pq.mainnet')}
            </div>
            <h1>{t('companion.title')}</h1>
            <p>{t('companion.risk')}</p>
          </div>
          <Guide t={t} />
        </div>
        <nav>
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
                {t(key)}
              </button>
            );
          })}
        </nav>
        {(tab === 0 || (tab === 1 && state?.deployed && request?.action.kind === 'status')) && (
          <ActivationSteps
            t={t}
            step={
              state?.deployed
                ? tab === 1 || (state.scheme === scheme && state.keyHash === keyHash.toLowerCase())
                  ? 4
                  : 1
                : proof
                ? 3
                : state
                ? 2
                : predicted
                ? 1
                : 0
            }
          />
        )}

        <details className="min-w-0 space-y-2 [overflow-wrap:anywhere]" open={entry.history || !!manual || !!tx}>
          <summary>{t('journey.activity')} · {t('journey.recover')}</summary>
          <Input label={t('slip.hash')} value={lookup} maxLength={66} set={v=>{setLookup(v);setManual('');}}/>
          <button className={control} disabled={busy || !isHexString(lookup,32)} onClick={()=>{
            changeTab(0); setProof(''); setKey(''); setAccount('');
            const known = rows.find(row=>row.sender===wallet && row.hash.toLowerCase()===lookup.toLowerCase());
            setTx(known); setManual(known ? '' : lookup);
          }}><ScanLine size={16}/>{t('companion.receipt')}</button>
          {!wallet && <p>{t('companion.connect')} · {t('journey.activity')}</p>}
          {rows.filter(row=>row.sender===wallet).map(row=><button key={row.hash} disabled={busy}
            className={control+' w-full flex-wrap break-all'} onClick={()=>{
              changeTab(1); setAccount(row.account); setProof(''); setKey(''); setManual(''); setTx(row);
            }}>
            {t('journey.activity')} · {t(row.target===factory?'activation.activate':'pq.account')} · {t(row.state==='submitted'?'journey.submitted':'slip.'+row.state)}
            <bdi>{row.account}</bdi><bdi>{row.hash}</bdi>
          </button>)}
        </details>
        {storageError && <p role="alert">{t('journey.storage')}</p>}
        {(manual || tx) && <ReceiptCard key={(manual ? 'lookup:' : 'expected:') + (manual || tx!.hash)} expected={tx} hash={manual || tx!.hash} t={t} busy={busy}
          onReceipt={settled} onSync={receipt=>run(async()=>{
            const created = receipt.created;
            const local = activation.current?.submission === tx ? activation.current : undefined;
            const subject = created?.account ?? local?.submission.account ?? receipt.target;
            check(receipt.success && (receipt.target !== factory || !!created || !!local));
            if (!tx) check(!!created);
            if (created) await deployment(schemes.indexOf(created.scheme), created.keyHash);
            if (tx) check(subject === tx.account);
            const live = await read(subject);
            check(live.deployed);
            if (local && !created) check(live.epoch === '0' && live.scheme === local.scheme && live.keyHash === local.keyHash);
            if (created && live.epoch === '0') check(created.keyHash === live.keyHash && created.scheme === schemes[live.scheme]);
            const snapshot = fromState(subject,{kind:'status'},live.scheme,live.keyHash,live);
            changeTab(1); setProof(''); setKey(''); setAccount(subject); setState(live); setRequest(snapshot);
            setStatus(t('slip.success') + ' #' + receipt.block);
          })}/>}

        {linkable && seconds > 0 && request && state?.deployed && state.epoch === '0' &&
          state.keyHash === request.keyHash && state.scheme === request.scheme &&
          request.account === account && <details open={entry.receive} className="break-all">
            <summary>{t('journey.receive')} · {t('pq.mainnet')} (196)</summary>
            <p>{t('companion.controller')} · <bdi>{state.keyHash}</bdi></p>
            <QRCodeSVG size={196} marginSize={4} value={request.account} title={request.account}/>
            <p dir="ltr">{request.account}</p>
          </details>}
        {request && <p role="timer">{seconds ? `${t('journey.remaining')}: ${seconds}` : t('journey.expired')}</p>}
        {tab !== 3 && <Info>{t('journey.gas')} · {wallet || t('companion.connect')} · {t('journey.feeUnknown')}</Info>}
        <div role="status" className="feedback">
          {busy ? '…' : status}
        </div>
        <fieldset
          disabled={busy}
          className="panels"
          onChangeCapture={() => {
            if (tab === 1) setRequest(undefined);
          }}
        >
          {tab === 0 && (
            <>
              <section className={panel}>
                <h2>
                  <Fingerprint />
                  {t('companion.publicKey')} · {t('activation.proof')}
                </h2>
                {!proof && !state?.deployed && <Info>{t('activation.need')}</Info>}
                <PQScan
                  label={!proof && !state?.deployed ? t('activation.scan') : undefined}
                  t={t}
                  onRead={(raw) => {
                    void run(() => parsePublic(raw));
                  }}
                />
                <Upload
                  label={t('companion.load')}
                  load={(file) =>
                    void run(async () => {
                      check(file.size <= MAX_FILE);
                      await parsePublic(await file.text());
                    })
                  }
                />
                <details>
                  <summary>{t('activation.details')}</summary>
                  <Info>
                    {t('companion.factory')} · CREATE2<code dir="ltr">{factory}</code>
                  </Info>
                </details>
                {schemeSelect(scheme, (v) => {
                  setProof('');
                  setAccount(''); setTx(undefined); setManual(''); setScheme(v);
                })}
                <Input
                  label={t('pq.fingerprint')}
                  value={keyHash}
                  set={(v) => {
                    reset();
                    setAccount(''); setTx(undefined); setManual(''); setKey(v);
                    setProof('');
                  }}
                  maxLength={66}
                />
              </section>
              <section className={panel}>
                <h2>
                  <Wallet />
                  {t('pq.account')}
                </h2>
                <Info>{t('companion.warning')}</Info>
                {!predicted && (
                  <>
                    <ol className="steps">
                      {['activation.backup', 'activation.make', 'activation.activate'].map((k, i) => (
                        <li key={k}>
                          <span>{i + 1}</span>
                          {t(k)}
                        </li>
                      ))}
                    </ol>
                    <button className={control} onClick={() => changeTab(3)}>
                      <FlaskConical size={16} /> {t('companion.sandbox')}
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
                          await refreshAccount(scheme, keyHash);
                        })
                      }
                    >
                      {t('activation.sync')}
                    </button>
                    {state && (
                      <Info>
                        {t(state.deployed ? 'companion.deployed' : 'companion.missing')} ·{' '}
                        {formatEther(state.balance)} OKB{' '}
                        {state.deployed && (
                          <details>
                            <summary>{t('activation.details')}</summary>
                            {t('companion.controller')} · {schemes[state.scheme]} · {state.keyHash} ·{' '}
                            {t('companion.rotations')} {state.epoch}
                          </details>
                        )}
                      </Info>
                    )}
                    {state?.deployed && state.epoch !== '0' && <Info>{t('companion.rotated')}</Info>}
                    {state?.deployed &&
                      (state.keyHash !== keyHash.toLowerCase() || state.scheme !== scheme) && (
                        <Info>{t('companion.otherKey')}</Info>
                      )}
                    {state && !state.deployed && !proof && <Info>{t('activation.scan')}</Info>}
                    {proof && !state?.deployed && <Info>✓ {t('activation.verified')} · {t('pqUi.proofOnly')}</Info>}
                    {state && !state.deployed && proof && !wallet && (
                      <button className={primary} onClick={() => run(reconnect)}>
                        {t('companion.connect')}
                      </button>
                    )}
                    {state && !state.deployed && proof && wallet && (
                      <button
                        disabled={!enabled || !proof}
                        className={primary}
                        onClick={() =>
                          run(async () => {
                            const transaction = await deployment(scheme, keyHash, proof);
                            await send(transaction, predicted);
                            setState(undefined); setRequest(undefined); setProof('');
                          })
                        }
                      >
                        {t('activation.activate')}
                      </button>
                    )}
                    {request && Number(request.deadline) <= now && <Info>{t('pq.expires')} · {t('activation.sync')}</Info>}
                    {request?.deployed && Number(request.deadline) > now && request.epoch === '0' && request.account === predicted && request.action.kind === 'status' && request.keyHash === keyHash.toLowerCase() && request.scheme === scheme && (
                      <details open><summary>{t('pq.account')} · V2 · QR</summary>
                        <p>xKey · {t('activation.sync')} · {t('journey.singleDevice')}</p>
                        <PQFrames text={encodeLink(request)} t={t} />
                      </details>
                    )}
                    {request && Number(request.deadline) > now && (
                      <details key={String(state?.deployed)}>
                        <summary>{t('activation.sync')} · QR</summary>
                        <p>{t('pqUi.scanRequest')}</p>
                        <PQFrames text={JSON.stringify(request)} t={t} />
                      </details>
                    )}
                    {state?.deployed && (
                      <button className={primary} onClick={() => changeTab(1)}>
                        {t('companion.prepare')}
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
                <h2>
                  <ArrowRightLeft />
                  {t('companion.prepare')}
                </h2>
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
                  {t('activation.sync')}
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
                <Choice
                  title={t('companion.calls')}
                  close={t('common.close')}
                  icon={<ArrowRightLeft size={17} />}
                  value={mode}
                  items={operations.map((value) => ({
                    value,
                    label: actionLabels[value] ? t(actionLabels[value]) : value,
                    detail:
                      actionLabels[value] && !['rotate', 'revokeMessages'].includes(value)
                        ? value
                        : undefined,
                    disabled:
                      calls.length > 0 &&
                      ['rotate', 'ERC-1271', 'revokeMessages', 'Uniswap V2'].includes(value),
                  }))}
                  onPick={(value) => {
                    setRequest(undefined); setMode(value);
                    setData('');
                    setAmount('');
                    setRecipient('');
                    setTarget('');
                  }}
                />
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
                      label={mode === 'OKB' ? t('pq.recipient') : t('companion.contract')}
                      value={target}
                      set={setTarget}
                      maxLength={42}
                    />
                    {mode === 'Calldata' ? (
                      <Input
                        label={t('companion.calldata') + ' · 0x'}
                        value={data}
                        set={setData}
                        maxLength={8194}
                      />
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
                          await reconnect();
                          return;
                        }
                        setState(undefined);
                        const draft = action();
                          if (mode === 'OKB' && !target && amount) throw Error('journey.invalidRecipient');
                          const s = await sync(account, draft, scheme, keyHash, wallet);
                          checkSync(s, MAINNET);
                        check(s.deployed);
                        setRequest(s);
                      })
                    }
                  >
                    {!wallet && mode !== 'ERC-1271' ? t('companion.connect') : request && !seconds && request.action.kind !== 'status' ? t('journey.regenerate') : t('pq.review')}
                  </button>
                  <button className={control} onClick={() => changeTab(1)}>
                    {t('companion.reset')}
                  </button>
                </div>
              </section>
              <section className={panel}>
                <h2>
                  <QrCode />
                  {t('companion.packet')}
                </h2>
                {request && seconds > 0 ? (
                  <>
                    <PQReview s={request} t={t} />
                    {linkable && <details open><summary>{t('pq.account')} · V2 · QR</summary>
                      <p>xKey · {t('activation.sync')} · {t('journey.singleDevice')}</p>
                      <PQFrames text={encodeLink(request)} t={t}/></details>}
                    {request.epoch !== '0' && <Info>{t('journey.rotation')}</Info>}
                    {request.action.kind !== 'status' && request.action.kind !== 'prepareRotation' && (
                      <p dir="ltr" className="break-all font-mono text-xs">
                        {checkSync(request, MAINNET, Number(request.deadline) - 900)}
                      </p>
                    )}
                    <p>{t('pqUi.scanRequest')}</p>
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
                <h2>
                  <ScanLine />
                  {t('companion.verify')}
                </h2>
                <Info>{t('companion.warning')}</Info>

                <p>{t('pqUi.scanReturn')}</p>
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
                <Upload
                  label={t('companion.load')}
                  load={(f) =>
                    void run(async () => {
                      check(f.size <= MAX_FILE);
                      signed(await f.text());
                    })
                  }
                />
                <button
                  className={primary}
                  onClick={() =>
                    run(async () => {
                      setVerified(undefined);
                      if (JSON.parse(packet).type === 'xkey-proof-v1') {
                        setStatus('✓ ' + t('pq.verified') + ' · ' + t('pqUi.proofOnly') + ' · ' + (await verifyProof(packet)));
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
                <h2>
                  <ShieldCheck />
                  {t('companion.verify')}
                </h2>
                {verified ? (
                  <>
                    <Info>✓ {t('companion.simulated')} · {t('journey.signed')}</Info>
                    {signedSeconds !== undefined && <p role="timer">{signedSeconds ? `${t('journey.remaining')}: ${signedSeconds}` : t('journey.expired')}</p>}
                    {verified.s && !verified.message && verified.s.relay !== wallet && <Info>{t('journey.gasMismatch')} · {verified.s.relay}</Info>}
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
                    {signedSeconds === 0 ? <Info>{t('journey.regenerate')} · {t('companion.prepare')}</Info> : verified.message ? (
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
                <h2>
                  <FlaskConical />
                  {t('companion.sandbox')}
                </h2>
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
        </>}
        {receiptHash && <a className="brand" href="/companion/"><ArrowRightLeft size={16}/>{t('companion.title')}</a>}
        <footer className="flex flex-wrap justify-between gap-3 border-t border-surface-300 pt-4 text-sm dark:border-surface-700">
          <a href="/">{t('common.back')} · xKey</a>
          <a href="https://web3.okx.com/explorer/xlayer" target="_blank" rel="noreferrer">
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
