import {
  BookOpen, Wallet, Sparkles, ShieldCheck, Archive, RotateCcw, Globe, KeyRound,
  Network, Files, ShieldAlert, CircleHelp, BookText, QrCode, ScanLine, Wrench,
  Fingerprint, LockKeyhole, FileCheck, FileSignature, FileSearch, FolderInput,
} from 'lucide-react';
import type en from '../../locales/en';
import type { TranslationFn } from '../../contexts/LanguageContext';
import { schemes } from '../pq/protocol';

type Key = { [N in keyof typeof en]: `${N}.${keyof typeof en[N] & string}` }[keyof typeof en];
type Topic = {
  title: Key;
  icon: typeof BookOpen;
  path?: readonly Key[];
  flow?: readonly (readonly [typeof BookOpen, Key])[];
  sections: readonly (readonly [Key, Key])[];
  warning?: Key;
  related: readonly string[];
};

const pqPath: Key[] = ['actionBar.advancedTools', 'advancedTools.section_safety', 'pq.title'];
const dataPath: Key[] = ['settings.title', 'settings.tabData'];

// Labels and instructions shared with the controls keep the guide aligned with the installed app.
const topics = {
  start: {
    title: 'handbook.start', icon: BookOpen,
    sections: [
      ['home.title', 'home.welcomeDesc'],
      ['createWallet.title', 'createWallet.generateExplain'],
      ['actionBar.importFiles', 'home.importVaultFilesDesc'],
      ['actionBar.exportBackup', 'actionBar.exportBackupDesc'],
    ],
    warning: 'handbook.caution', related: ['wallet', 'security', 'backup'],
  },
  wallet: {
    title: 'handbook.wallet', icon: Wallet, path: ['createWallet.title'],
    flow: [[Wallet, 'createWallet.tabGenerate'], [KeyRound, 'createWallet.bulkGenerateBtn'], [Archive, 'actionBar.exportBackup']],
    sections: [
      ['createWallet.tabGenerate', 'createWallet.generateInfo'],
      ['createWallet.tabManual', 'handbook.manual'],
      ['createWallet.tabAdvancedEntropy', 'createWallet.advancedEntropyInfo'],
      ['createWallet.tabHdTree', 'createWallet.hdTreeDesc'],
      ['actionBar.selectWallets', 'actionBar.selectWalletsDesc'],
    ],
    warning: 'createWallet.hdTreeWarning', related: ['vanity', 'backup', 'tools'],
  },
  vanity: {
    title: 'createWallet.vanityTitle', icon: Sparkles, path: ['createWallet.title', 'createWallet.tabVanity'],
    sections: [
      ['createWallet.tabVanity', 'handbook.vanity'],
      ['createWallet.vanityPrefix', 'createWallet.vanityPrefixHint'],
      ['createWallet.vanitySuffix', 'createWallet.vanitySuffixHint'],
      ['createWallet.vanityExtraCaptureTitle', 'createWallet.vanityExtraCaptureDesc'],
      ['createWallet.vanityThermalProtection', 'createWallet.vanityThermalProtectionDesc'],
    ],
    warning: 'createWallet.vanityHeatDesc', related: ['wallet', 'backup'],
  },
  security: {
    title: 'settings.tabSecurity', icon: ShieldCheck, path: ['settings.title', 'settings.tabSecurity'],
    sections: [
      ['settings.pinLockTitle', 'settings.pinLockDesc'],
      ['deviceUnlock.unlockButton', 'deviceUnlock.readyBody'],
      ['settings.sensitivePinTitle', 'handbook.protect'],
      ['settings.autoLock', 'settings.autoLockDesc'],
      ['settings.clipboardClear', 'settings.clipboardDesc'],
      ['settings.disableSecretCopy', 'settings.disableSecretCopyDesc'],
    ],
    related: ['safety', 'backup'],
  },
  backup: {
    title: 'settings.backupTitle', icon: Archive, path: dataPath,
    flow: [[LockKeyhole, 'settings.backupPassword'], [Archive, 'settings.exportBackup'], [FileCheck, 'advancedTools.verify']],
    sections: [
      ['settings.createBackup', 'handbook.backup'],
      ['settings.backupHistoryTitle', 'settings.backupHistoryDesc'],
      ['advancedTools.verify', 'advancedTools.verifyDesc'],
      ['pq.files', 'pq.scope'],
    ],
    warning: 'settings.passwordWarning', related: ['restore', 'files', 'shamir'],
  },
  restore: {
    title: 'restore.title', icon: RotateCcw, path: ['actionBar.importFiles', 'restore.title'],
    flow: [[LockKeyhole, 'settings.backupPassword'], [FileSearch, 'restore.previewOnly'], [FolderInput, 'restore.title']],
    sections: [
      ['restore.title', 'restore.desc'],
      ['restore.previewOnly', 'handbook.preview'],
      ['restore.merge', 'restore.mergeHelp'],
      ['restore.updateMissingSensitive', 'restore.updateMissingSensitiveHelp'],
      ['restore.replace', 'restore.replaceHelp'],
    ],
    warning: 'brand.restoreNote', related: ['backup', 'files', 'faq'],
  },
  networks: {
    title: 'settings.okxGuideTitle', icon: Globe,
    sections: [
      ['createWallet.network', 'settings.okxGuideStep2'],
      ['createWallet.address', 'handbook.chain'],
      ['advancedTools.detect', 'advancedTools.detectDesc'],
    ],
    warning: 'handbook.caution', related: ['layer', 'wallet'],
  },
  pq: {
    title: 'handbook.pq', icon: KeyRound, path: pqPath,
    flow: [[KeyRound, 'pq.create'], [Fingerprint, 'pq.fingerprint'], [Archive, 'pq.backup']],
    sections: [
      ['pq.create', 'pq.algorithm'],
      ['pq.fingerprint', 'pq.hint'],
      ['pq.proof', 'handbook.proof'],
      ['pq.backup', 'handbook.exportKey'],
      ['pq.files', 'handbook.restore'],
      ['keyHealth.pqInfoTitle', 'keyHealth.pqInfoBody'],
    ],
    warning: 'pq.scope', related: ['files', 'layer', 'glossary'],
  },
  layer: {
    title: 'handbook.layer', icon: Network, path: [...pqPath, 'pq.transfer'],
    sections: [
      ['pq.testnet', 'pq.test'],
      ['pq.review', 'pq.deadline'],
      ['pq.packet', 'pq.share'],
    ],
    warning: 'handbook.mainnet', related: ['pq', 'glossary'],
  },
  files: {
    title: 'handbook.files', icon: Files, path: pqPath,
    flow: [[Archive, 'pq.original'], [FileSignature, 'pq.sidecar'], [Fingerprint, 'pq.expected']],
    sections: [
      ['pq.original', 'actionBar.exportBackupDesc'],
      ['pq.vault', 'pq.vaultHint'],
      ['pq.sidecar', 'handbook.verify'],
      ['pq.files', 'pq.hint'],
      ['pq.backup', 'handbook.exportKey'],
      ['pq.restore', 'handbook.restore'],
    ],
    warning: 'pq.scope', related: ['backup', 'restore', 'pq'],
  },
  qr: {
    title: 'qrTransfer.title', icon: ScanLine, path: dataPath,
    flow: [[LockKeyhole, 'qrTransfer.passwordPlaceholder'], [QrCode, 'qrTransfer.generateBtn'], [ScanLine, 'actionBar.qrReceive']],
    sections: [
      ['actionBar.qrReceive', 'qrTransfer.step1'],
      ['qrTransfer.title', 'qrTransfer.step2'],
      ['qrTransfer.passwordBtn', 'qrTransfer.step3'],
      ['qrTransfer.scanGuideTitle', 'qrTransfer.scanStep2'],
    ],
    warning: 'qrTransfer.securityNote', related: ['shamir', 'backup'],
  },
  shamir: {
    title: 'shamir.title', icon: QrCode, path: dataPath,
    sections: [
      ['shamir.sectionTitle', 'shamir.sectionDesc'],
      ['shamir.create', 'shamir.singleWalletDesc'],
      ['shamir.printShareTitle', 'shamir.desc'],
      ['shamir.restoreTitle', 'shamir.warning'],
    ],
    related: ['qr', 'backup'],
  },
  tools: {
    title: 'advancedTools.title', icon: Wrench, path: ['actionBar.advancedTools'],
    sections: [
      ['advancedTools.verify', 'advancedTools.verifyDesc'],
      ['advancedTools.compare', 'advancedTools.compareDesc'],
      ['advancedTools.normalize', 'advancedTools.normalizeDesc'],
      ['advancedTools.merge', 'advancedTools.mergeDesc'],
      ['advancedTools.export', 'advancedTools.exportDesc'],
      ['advancedTools.tag', 'advancedTools.tagDesc'],
    ],
    warning: 'exportCSV.sensitiveWarning', related: ['backup', 'networks', 'pq'],
  },
  safety: {
    title: 'handbook.safety', icon: ShieldAlert,
    sections: [
      ['createWallet.privateKey', 'walletCard.pkWarning'],
      ['actionBar.exportCSV', 'exportCSV.sensitiveWarning'],
      ['restore.openedExternal', 'restore.openedExternalWarning'],
      ['pq.transfer', 'pq.share'],
    ],
    warning: 'handbook.caution', related: ['security', 'faq'],
  },
  faq: {
    title: 'handbook.faq', icon: CircleHelp,
    sections: [
      ['handbook.lost', 'settings.passwordWarning'],
      ['handbook.mismatch', 'handbook.stop'],
      ['restore.merge', 'restore.mergeHelp'],
      ['pq.files', 'pq.scope'],
      ['shamir.restoreTitle', 'shamir.warning'],
    ],
    related: ['restore', 'files', 'glossary'],
  },
  glossary: {
    title: 'handbook.glossary', icon: BookText,
    sections: [
      ['createWallet.seedPhrase', 'handbook.seed'],
      ['createWallet.privateKey', 'walletCard.pkWarning'],
      ['createWallet.tabAdvancedEntropy', 'handbook.entropy'],
      ['restore.containerHash', 'handbook.hash'],
      ['pq.nonce', 'handbook.nonce'],
    ],
    related: ['wallet', 'pq'],
  },
} as const satisfies Record<string, Topic>;

export type Chapter = keyof typeof topics;
export type Page = Chapter | 'index';
export const chapters = Object.keys(topics) as Chapter[];

export function article(id: Chapter, t: TranslationFn) {
  const topic: Topic & { related: readonly Chapter[] } = topics[id];
  const sections = topic.sections.map(([key, body]) => ({
    label: t(key),
    text: body === 'pq.algorithm' ? [t(body), ...schemes].join(' · ') : t(body),
  }));
  const path = topic.path?.map(key => t(key)) ?? [];
  const flow = topic.flow?.map(([icon, key]) => ({ icon, label: t(key) })) ?? [];
  const warning = id === 'layer' ? [t('pq.mainnet'), t('handbook.mainnet')].join(' · ')
    : topic.warning ? t(topic.warning) : '';
  const title = t(topic.title);
  const content = [title, ...path, ...flow.map(s => s.label), ...sections.flatMap(s => [s.label, s.text]), warning].join(' ');
  return { id, title, icon: topic.icon, sections, path, flow, warning, related: topic.related, content };
}

export function searchText(value: string) {
  // Fold Latin accents (including Vietnamese đ), preserving marks in other scripts.
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .normalize('NFC').replace(/[-‐‑–]/g, ' ');
}
