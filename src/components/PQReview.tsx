import { formatEther, keccak256 } from 'ethers';
import { schemes } from '../features/pq/protocol';
import { nft721, nft1155, describe, type Sync } from '../features/pq/v2';
import type { TranslationFn } from '../contexts/LanguageContext';
import Notice from './shared/Notice';

export function PQReview({
  s,
  t,
  privateBalance = false,
}: {
  s: Sync;
  t: TranslationFn;
  privateBalance?: boolean;
}) {
  const a = s.action;
  return (
    <div className="space-y-3 text-sm">
      <Notice variant="warning">{t('companion.warning')}</Notice>
      <dl className="space-y-2">
        {[
          [t('createWallet.network'), s.chainId === 196 ? t('pq.mainnet') : t('pq.testnet')],
          [t('pq.account'), s.account],
          ...(['status', 'message'].includes(a.kind) ? [] : [[t('companion.relay'), s.relay]]),
          [t(s.deployed ? 'companion.controller' : 'pq.fingerprint'), schemes[s.scheme] + ' · ' + s.keyHash],
          [t('createWallet.balance'), privateBalance ? '••••••' : formatEther(s.balance) + ' OKB'],
        ].map(([name, val]) => (
          <div key={name}>
            <dt className="text-xs font-semibold">{name}</dt>
            <dd className="break-all font-mono" dir="ltr">
              {val}
            </dd>
          </div>
        ))}
      </dl>
      {!['status', 'message'].includes(a.kind) && <p>{t('journey.feeUnknown')}</p>}
      <TechnicalDetails label={t('activation.details')} collapsible={false}>
        <dl className="space-y-2">
          {[
            [t('companion.rotations'), s.epoch],
            ...(a.kind === 'message' ? [] : [[t('pq.nonce'), s.nonce]]),
            ...(['status', 'message', 'revokeMessages'].includes(a.kind)
              ? [['ERC-1271 · messageNonce', s.messageNonce]]
              : []),
            [t('pq.deadline'), s.deadline + ' · ' + new Date(Number(s.deadline) * 1000).toISOString()],
          ].map(([name, val]) => (
            <div key={name}>
              <dt className="text-xs font-semibold">{name}</dt>
              <dd className="break-all font-mono" dir="ltr">
                {val}
              </dd>
            </div>
          ))}
        </dl>
      </TechnicalDetails>
      <strong>{t(s.deployed ? 'companion.deployed' : 'companion.missing')}</strong>
      {s.deployed && s.epoch !== '0' && <Notice variant="warning">{t('companion.rotated')} {t('journey.rotation')}</Notice>}
      {a.kind === 'revokeMessages' ? (
        <Notice variant="danger">
          <strong>{t('companion.revoke')}</strong>
          <p>{t('companion.revokeEffect')}</p>
          <p dir="ltr">
            {s.messageNonce} → {String(BigInt(s.messageNonce) + 1n)}
          </p>
        </Notice>
      ) : a.kind === 'status' ? null : a.kind === 'prepareRotation' ? (
        <Notice variant="warning">{t('companion.rotation')}</Notice>
      ) : a.kind === 'rotate' ? (
        <Notice variant="danger">
          {t('companion.newKey')} · {schemes[a.scheme]}
          <p className="break-all" dir="ltr">
            {a.keyHash}
          </p>
        </Notice>
      ) : a.kind === 'message' ? (
        <p className="break-all" dir="ltr">
          ERC-1271 · {a.hash}
          <span className="block" dir="auto">
            {t('companion.lifetime')}
          </span>
        </p>
      ) : (
        a.calls.map((c, i) => {
          const decoded = describe(c);
          const nft = decoded?.name === nft721 ? 'ERC-721' : decoded?.name === nft1155 ? 'ERC-1155' : '';
          return (
            <section key={i} className="rounded-xl border border-brand-500/40 p-3 space-y-1 break-all">
              <strong dir="ltr">
                #{i + 1} · {nft && nft + ' · '}
                {decoded?.name || c.data.slice(0, 10)}
              </strong>
              <p dir="ltr">{c.target}</p>
              <p>{formatEther(c.value)} OKB</p>
              {decoded?.args.map((arg, j) => (
                <p dir="ltr" key={j}>
                  {nft && j === 2
                    ? t('companion.tokenId') + ' · '
                    : nft && j === 1
                    ? t('pq.recipient') + ' · '
                    : decoded.name.startsWith('swapExactTokensForTokens(') && j === 1
                    ? t('companion.minimum') + ' · '
                    : /^\d+$/.test(arg)
                    ? t('companion.units') + ' · '
                    : ''}
                  {arg}
                </p>
              ))}
              {c.data !== '0x' && (
                <>
                  <p dir="ltr" className="font-mono text-xs">
                    {c.data}
                  </p>
                  <p dir="ltr" className="text-xs">
                    Keccak256 · {keccak256(c.data)}
                  </p>
                </>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

function TechnicalDetails({
  label,
  collapsible,
  children,
}: {
  label: string;
  collapsible: boolean;
  children: import('react').ReactNode;
}) {
  if (!collapsible) return <>{children}</>;
  return (
    <details>
      <summary className="cursor-pointer font-semibold">{label}</summary>
      {children}
    </details>
  );
}
