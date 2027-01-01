import { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock3, Download, RotateCw, XCircle } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { TranslationFn } from '../contexts/LanguageContext';
import { explorer } from './network';
import { lookupReceipt, type Receipt, type Submission } from './receipt';

export function ReceiptCard({
  hash,
  expected,
  t,
  onSync,
  onReceipt,
  busy,
}: {
  hash: string;
  expected?: Submission;
  t: TranslationFn;
  onSync?: (result: Receipt) => void;
  busy?: boolean;
  onReceipt?: (result: Receipt) => void;
}) {
  const [result, setResult] = useState<Receipt>();
  const [error, setError] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let stopped = false,
      attempts = 0;
    let timer: number | undefined;
    async function poll() {
      try {
        const item = await lookupReceipt(hash, expected);
        if (stopped) return;
        if (item) setResult(item);
        else if (++attempts < 12) timer = window.setTimeout(poll, 5000);
        else setTimedOut(true);
        setError(false);
      } catch {
        if (!stopped) setError(true);
      } finally {
        if (!stopped) setLoading(false);
      }
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [hash, expected, retry]);
  useEffect(() => {
    if (result) onReceipt?.(result);
  }, [result, onReceipt]);
  const url = explorer(hash);
  const state = error ? 'error' : !result ? 'pending' : result.success ? 'success' : 'failed';
  const Icon = state === 'pending' ? Clock3 : state === 'success' ? CheckCircle2 : XCircle;
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
    );
    link.download = 'xKey-196-' + hash + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <section className="tx-slip" data-state={state}>
      <div className="tx-head">
        <div>
          <small>{t('pq.mainnet')}</small>
          <h2>{t('slip.title')}</h2>
        </div>
        <strong aria-live="polite">
          <Icon size={20} />
          {timedOut ? `${t('pqUi.noUpdate')} · ${t('journey.timeout')}` : t('slip.' + state)}
        </strong>
      </div>
      <div className="tx-body">
        <div>
          {result && (
            <dl className="tx-stats">
              <div>
                <dt>{t('slip.block')}</dt>
                <dd dir="ltr">#{result.block}</dd>
              </div>
              <div>
                <dt>{t('slip.value')}</dt>
                <dd dir="ltr">{result.outerValueOKB} OKB</dd>
              </div>
              <div>
                <dt>{t('slip.fee')}</dt>
                <dd dir="ltr">{result.feeOKB} OKB</dd>
              </div>
            </dl>
          )}
          <dl className="tx-data">
            {result?.created && (
              <div className="tx-account">
                <dt>
                  {t('pq.account')} · {result.created.scheme}
                </dt>
                <dd dir="ltr">{result.created.account}</dd>
              </div>
            )}
            <div>
              <dt>{t('slip.hash')}</dt>
              <dd dir="ltr">{hash}</dd>
            </div>
            {result && (
              <>
                <div>
                  <dt>{t('slip.sender')}</dt>
                  <dd dir="ltr">{result.sender}</dd>
                </div>
                <div>
                  <dt>{t(result.created ? 'companion.factory' : 'slip.to')}</dt>
                  <dd dir="ltr">{result.target}</dd>
                </div>
              </>
            )}
          </dl>
        </div>
        <a className="tx-qr" target="_blank" rel="noreferrer" href={url}>
          <QRCodeSVG value={url} size={156} marginSize={4} />
          <span>
            OKX Explorer <ArrowUpRight size={16} />
          </span>
        </a>
      </div>
      <div className="tx-actions">
        {result && (
          <button onClick={download}>
            <Download size={17} />
            JSON
          </button>
        )}
        {result && !expected && <button onClick={() => window.print()}>PDF</button>}
        {result && expected && (
          <a href={'?tx=' + hash} target="_blank" rel="noreferrer">
            {t('slip.title')} ↗
          </a>
        )}
        {!result || (onSync && result.success) ? (
          <button
            className="primary"
            disabled={busy || loading}
            onClick={() => {
              if (result && onSync) onSync(result);
              else {
                setLoading(true);
                setTimedOut(false);
                setRetry((n) => n + 1);
              }
            }}
          >
            <RotateCw size={16} />
            {t(result ? 'activation.sync' : 'journey.retry')}
          </button>
        ) : null}
      </div>
    </section>
  );
}
