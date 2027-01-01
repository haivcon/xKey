import { useEffect, useRef, useState, useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { animatedFrames, Assembler } from '../../features/pq/frames';
import type { TranslationFn } from '../../contexts/LanguageContext';

export const control =
  'rounded-lg border border-brand-500/40 px-3 py-2 font-semibold text-sm text-brand-400 hover:bg-brand-500/10 disabled:opacity-50';

export function PQFrames({ text, t }: { text: string; t: TranslationFn }) {
  const frames = useMemo(() => animatedFrames(text), [text]);
  const [playing, setPlaying] = useState(true);
  const [i, set] = useState(0);
  const index = i % frames.length;
  useEffect(() => {
    if (!playing || frames.length === 1) return;
    const timer = setInterval(() => set((v) => (v + 1) % frames.length), 112);
    return () => clearInterval(timer);
  }, [frames, playing]);
  return (
    <div className="space-y-2">
      <QRCodeSVG className="mx-auto h-auto max-w-full" value={frames[index]} size={360} marginSize={4} />
      {frames.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            className={control}
            onClick={() => {
              setPlaying(false);
              set((index + frames.length - 1) % frames.length);
            }}
          >
            {t('pq.prev')} · {t('pqUi.frame')}
          </button>
          <span dir="ltr" className="tabular-nums">
            {index + 1} / {frames.length}
          </span>
          <button
            type="button"
            className={control}
            onClick={() => {
              setPlaying(false);
              set((index + 1) % frames.length);
            }}
          >
            {t('pq.next')} · {t('pqUi.frame')}
          </button>
          <button type="button" className={control} onClick={() => setPlaying(!playing)}>
            {t(playing ? 'createWallet.vanityPause' : 'activation.resume')}
          </button>
        </div>
      )}
    </div>
  );
}

export function PQScan({
  t,
  onRead,
  label,
}: {
  t: TranslationFn;
  label?: string;
  onRead: (raw: string) => void;
}) {
  const [active, start] = useState(false);
  const [status, setStatus] = useState('');
  const [id] = useState(() => 'pq-camera-' + crypto.randomUUID());
  const consume = useRef(onRead);
  consume.current = onRead;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const scanner = new Html5Qrcode(id, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      verbose: false,
    });
    const frames = new Assembler();
    const stop = () => {
      if (scanner.isScanning) void scanner.stop().catch(() => {});
    };
    const cancel = () => {
      stopped = true;
      start(false);
    };
    const details = document.getElementById(id)?.closest('details');
    const toggle = () => {
      if (!details?.open) cancel();
    };
    details?.addEventListener('toggle', toggle);
    window.addEventListener('xkey-autolock-fired', cancel);
    document.addEventListener('visibilitychange', cancel);
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 24, disableFlip: true },
        (raw) => {
          if (stopped) return;
          try {
            const { result, count, total } = frames.accept(raw);
            if (result) {
              stopped = true;
              start(false);
              setStatus('');
              consume.current(result);
            } else setStatus(count + ' / ' + total);
          } catch {
            setStatus(t('pq.error'));
            start(false);
          }
        },
        () => {}
      )
      .then(() => {
        if (stopped) stop();
      })
      .catch(() => {
        if (!stopped) {
          setStatus(t('qrScanner.cameraDenied'));
          start(false);
        }
      });
    return () => {
      stopped = true;
      details?.removeEventListener('toggle', toggle);
      window.removeEventListener('xkey-autolock-fired', cancel);
      document.removeEventListener('visibilitychange', cancel);
      stop();
    };
  }, [active, id, t]);
  return (
    <div className="space-y-2">
      <button
        className={control}
        type="button"
        onClick={() => {
          setStatus('');
          start(!active);
        }}
      >
        {active ? t('common.cancel') : label || t('qrScanner.title')}
      </button>
      {active && <div id={id} className="mx-auto max-w-sm overflow-hidden rounded-xl" />}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
