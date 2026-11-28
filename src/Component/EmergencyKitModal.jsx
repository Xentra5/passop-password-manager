import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  generate24WordRecoveryKey,
  validateRecoveryKey,
  createEmergencyRescueBlob,
  deriveRawVaultKeyBytes,
  generateEmergencyKitText,
} from '../utils/recoveryKit';
import { generateQRCodeSVG } from '../utils/qrcode';
import { secureFetch } from '../utils/csrf';
import { logAuditEvent, AUDIT_CATEGORIES, AUDIT_EVENT_TYPES } from '../utils/auditLogger';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL ?? 'http://localhost:3000/api/auth';

export default function EmergencyKitModal({
  isOpen,
  onClose,
  userEmail = 'user@example.com',
  vaultSalt = '',
  authToken = null,
}) {
  const [activeTab, setActiveTab] = useState('kit'); // 'kit' | 'verify'
  const [recoveryKeyData, setRecoveryKeyData] = useState(null); // { words, keyString, entropyHex }
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavedToBackend, setIsSavedToBackend] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [masterPasswordInput, setMasterPasswordInput] = useState('');
  const [showWords, setShowWords] = useState(true);
  const [copiedWords, setCopiedWords] = useState(false);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyResult, setVerifyResult] = useState(null); // { valid: boolean, message: string }

  // Generate key on first open if not generated yet
  useEffect(() => {
    if (isOpen && !recoveryKeyData) {
      void handleGenerateNewKey();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleMouseMove = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  }, []);

  async function handleGenerateNewKey() {
    setIsGenerating(true);
    setSaveError('');
    setIsSavedToBackend(false);
    try {
      const data = await generate24WordRecoveryKey();
      setRecoveryKeyData(data);
    } catch (err) {
      console.error('Failed to generate recovery key:', err);
      setSaveError('Failed to generate cryptographic recovery key.');
    } finally {
      setIsGenerating(false);
    }
  }

  // QR Code payload
  const qrSvgString = useMemo(() => {
    if (!recoveryKeyData || !userEmail) return '';
    const payload = JSON.stringify({
      app: 'PassVault',
      email: userEmail,
      salt: vaultSalt || 'default',
      v: '1',
    });
    return generateQRCodeSVG(payload, { size: 140, color: '#0f172a', bg: '#ffffff', margin: 2 });
  }, [recoveryKeyData, userEmail, vaultSalt]);

  // Copy 24 words
  const handleCopyWords = async () => {
    if (!recoveryKeyData) return;
    try {
      await navigator.clipboard.writeText(recoveryKeyData.keyString);
      setCopiedWords(true);
      setTimeout(() => setCopiedWords(false), 2500);
      logAuditEvent(userEmail, {
        type: AUDIT_EVENT_TYPES.COPY_PASSWORD,
        title: 'Emergency Recovery Key Copied',
        description: '24-word recovery key was copied to clipboard.',
        severity: 'warning',
        category: AUDIT_CATEGORIES.SECURITY,
      });
    } catch {
      // Fallback
    }
  };

  // Download .txt backup
  const handleDownloadTxt = () => {
    if (!recoveryKeyData) return;
    const txtContent = generateEmergencyKitText({
      email: userEmail,
      accountSalt: vaultSalt,
      words: recoveryKeyData.words,
      createdAt: new Date(),
    });

    const blob = new Blob([txtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PassVault-Emergency-Kit-${userEmail.replace(/[^a-zA-Z0-9]/g, '_')}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Native Print / Save as PDF
  const handlePrint = () => {
    window.print();
  };

  // Save / Register rescue blob on the server
  const handleSaveToVault = async (e) => {
    e?.preventDefault();
    if (!masterPasswordInput) {
      setSaveError('Enter your master password to wrap and activate your emergency rescue key.');
      return;
    }
    if (!recoveryKeyData) return;

    setIsSaving(true);
    setSaveError('');

    try {
      // 1. Derive raw 32-byte vault key
      const rawVaultBytes = await deriveRawVaultKeyBytes(
        masterPasswordInput,
        userEmail,
        vaultSalt || 'default'
      );

      // 2. Wrap into rescue blob with 24-word key
      const rescueBlob = await createEmergencyRescueBlob(
        rawVaultBytes,
        recoveryKeyData.keyString,
        vaultSalt || 'default'
      );

      // 3. Save to backend
      const headers = {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      };
      const res = await secureFetch(`${AUTH_API_URL}/emergency-kit`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ emergencyRescueBlob: rescueBlob }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save emergency kit to server.');
      }

      setIsSavedToBackend(true);
      setMasterPasswordInput('');

      logAuditEvent(userEmail, {
        type: AUDIT_EVENT_TYPES.EMERGENCY_KIT_CREATED,
        title: 'Emergency Recovery Kit Activated',
        description: 'New 24-word emergency rescue key generated and registered with vault.',
        severity: 'success',
        category: AUDIT_CATEGORIES.SECURITY,
      });
    } catch (err) {
      console.error('Error saving recovery kit:', err);
      setSaveError(err.message || 'Verification failed. Incorrect master password.');
    } finally {
      setIsSaving(false);
    }
  };

  // Test / Verify input words
  const handleVerify = async (e) => {
    e.preventDefault();
    setVerifyResult(null);
    if (!verifyInput.trim()) return;

    const res = await validateRecoveryKey(verifyInput);
    if (!res.valid) {
      setVerifyResult({ valid: false, message: res.error || 'Invalid recovery key.' });
      return;
    }

    if (recoveryKeyData && res.entropyHex === recoveryKeyData.entropyHex) {
      setVerifyResult({
        valid: true,
        message: '✓ Perfect match! This 24-word key matches your currently generated kit.',
      });
    } else {
      setVerifyResult({
        valid: true,
        message: '✓ Checksum valid! This is a structurally correct 24-word BIP-39 recovery key.',
      });
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 overflow-y-auto animate-audit-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergency-kit-title"
    >
      {/* ─── Printable Document (Only shown when printing via @media print) ─── */}
      <div className="hidden print:block print:w-full print:max-w-4xl print:p-8 print:bg-white print:text-black">
        <div className="border-4 border-slate-900 p-8 rounded-lg">
          <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4 mb-6">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                PASSVAULT EMERGENCY RECOVERY KIT
              </h1>
              <p className="text-sm font-semibold text-slate-600 mt-1">
                Zero-Knowledge Cryptographic Backup Sheet
              </p>
            </div>
            <div className="text-right text-xs text-slate-600 font-mono">
              <p>CONFIDENTIAL</p>
              <p>{new Date().toLocaleDateString()}</p>
            </div>
          </div>

          <div className="bg-zinc-100 border border-zinc-400 p-3 rounded mb-6 text-xs text-zinc-900">
            <strong>CRITICAL SECURITY INSTRUCTION:</strong> Keep this sheet in a fireproof safe, bank deposit box, or trusted physical location. Anyone with access to this sheet and your email address can recover your encrypted vault.
          </div>

          <div className="grid grid-cols-2 gap-4 mb-6 text-xs border border-slate-300 p-4 rounded bg-slate-50 font-mono">
            <div>
              <span className="text-slate-500 block uppercase">Account Email</span>
              <span className="font-bold text-slate-900 text-sm">{userEmail}</span>
            </div>
            <div>
              <span className="text-slate-500 block uppercase">Account Identifier / Salt</span>
              <span className="font-bold text-slate-900 text-sm break-all">{vaultSalt || 'Registered'}</span>
            </div>
          </div>

          <div className="mb-6">
            <h2 className="text-sm font-bold uppercase text-slate-900 tracking-wider mb-3">
              24-Word Cryptographic Emergency Recovery Key
            </h2>
            <div className="grid grid-cols-4 gap-2 font-mono text-sm">
              {recoveryKeyData?.words.map((word, idx) => (
                <div
                  key={idx}
                  className="border border-slate-300 rounded p-2 flex items-center bg-white shadow-sm"
                >
                  <span className="text-slate-400 text-xs w-6 mr-1">{String(idx + 1).padStart(2, '0')}.</span>
                  <span className="font-bold text-slate-900">{word}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-6 border-t-2 border-slate-200 pt-6">
            {qrSvgString && (
              <div
                className="w-28 h-28 border border-slate-300 p-1 rounded"
                dangerouslySetInnerHTML={{ __html: qrSvgString }}
              />
            )}
            <div className="text-xs text-slate-600 space-y-1">
              <p className="font-bold text-slate-900">How to Recover Your Vault:</p>
              <p>1. Open the PassVault sign-in screen on any device.</p>
              <p>2. Select &ldquo;Forgot Master Password? Recover with Emergency Kit&rdquo;.</p>
              <p>3. Enter your account email and the 24 words in the exact sequence above.</p>
              <p>4. Set a new master password. Your vault will be decrypted and safely re-secured.</p>
            </div>
          </div>

          <div className="border-t border-slate-300 mt-8 pt-4 text-center text-[10px] text-slate-400 font-mono">
            Generated with PassVault WebCrypto AES-256-GCM • PassVault does not retain a copy of your recovery key.
          </div>
        </div>
      </div>

      {/* ─── Screen Modal Dialog (Hidden on print) ─── */}
      <div
        onMouseMove={handleMouseMove}
        onClick={(e) => e.stopPropagation()}
        className="emergency-kit-dialog relative w-full max-w-2xl rounded-2xl border border-white/[0.09] text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.1)] my-auto overflow-hidden animate-audit-modal print:hidden"
        style={{
          background:
            'radial-gradient(620px circle at var(--spot-x, 50%) var(--spot-y, 18%), rgba(255, 255, 255, 0.032), transparent 72%), #09090b',
        }}
      >
        {/* Top Specular Edge Hairline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        {/* 1. Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-100 shadow-inner">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
              </svg>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="emergency-kit-title"
                  className="text-xl sm:text-[22px] font-normal tracking-[-0.02em] text-zinc-50 leading-none"
                  style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
                >
                  Emergency Vault Recovery Kit
                </h2>
                <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-300">
                  Zero-Knowledge
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Offline cryptographic recovery sheet if your master password is lost
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-xs text-zinc-400 transition-all duration-150 hover:border-zinc-600 hover:bg-white/[0.07] hover:text-white active:scale-95"
            title="Close (Esc)"
            aria-label="Close modal"
          >
            <kbd className="border-0 bg-transparent p-0 font-mono text-[10px] text-zinc-500">ESC</kbd>
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 2. Segmented Navigation Bar */}
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-white/[0.015] px-5 py-2.5 sm:px-6">
          <div className="inline-flex rounded-lg border border-zinc-800/90 bg-[#0d0d10] p-0.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'kit'}
              onClick={() => setActiveTab('kit')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150 ${activeTab === 'kit'
                  ? 'ek-btn-primary bg-zinc-100 text-zinc-950 shadow-sm'
                  : 'ek-btn-muted text-zinc-400 hover:text-zinc-200'
                }`}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.9">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span>Recovery Sheet</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'verify'}
              onClick={() => setActiveTab('verify')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150 ${activeTab === 'verify'
                  ? 'ek-btn-primary bg-zinc-100 text-zinc-950 shadow-sm'
                  : 'ek-btn-muted text-zinc-400 hover:text-zinc-200'
                }`}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.9">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>Verify Words</span>
            </button>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            <span className={`h-1.5 w-1.5 rounded-full ${isSavedToBackend ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
            {isSavedToBackend ? 'Rescue Blob Synced' : 'AES-256-GCM · Local Keygen'}
          </span>
        </div>

        {/* Body Content */}
        <div className="p-5 sm:p-6">
          {/* Tab 1: Recovery Kit Preview & Actions */}
          {activeTab === 'kit' && (
            <div className="space-y-4">
              {/* Offline Storage Notice */}
              <div className="flex items-start gap-2.5 rounded-lg border border-zinc-800/90 border-l-2 border-l-zinc-300 bg-[#101013] px-3.5 py-2.5 text-xs text-zinc-300 leading-relaxed">
                <svg className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
                <p>
                  <strong className="font-semibold text-zinc-100">Store offline only:</strong>{' '}
                  Print or transcribe these 24 words into a physical safe or deposit box. PassVault never stores this phrase and cannot reset it for you.
                </p>
              </div>

              {/* Principal Metadata Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 rounded-lg border border-zinc-800/80 bg-[#0d0d10]">
                <div className="px-3.5 py-2.5">
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    Account Email
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-xs font-medium text-zinc-100">
                    {userEmail}
                  </span>
                </div>
                <div className="px-3.5 py-2.5">
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    Account Salt / ID
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-xs font-medium text-zinc-200">
                    {vaultSalt || 'Active'}
                  </span>
                </div>
              </div>

              {/* 24-Word Cryptographic Grid */}
              <div className="rounded-xl border border-zinc-800/90 bg-[#060608] p-3.5">
                <div className="mb-3 flex items-center justify-between border-b border-zinc-800/70 pb-2.5">
                  <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                    24-Word Emergency Sequence
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowWords(!showWords)}
                      className="ek-btn-compact ek-btn-secondary inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#101013] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors duration-150 hover:border-zinc-600 hover:text-white"
                    >
                      {showWords ? 'Hide Words' : 'Show Words'}
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateNewKey}
                      disabled={isGenerating}
                      className="ek-btn-compact ek-btn-secondary inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#101013] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-colors duration-150 hover:border-zinc-500 hover:bg-zinc-800/70 hover:text-white disabled:opacity-50"
                    >
                      <svg className={`h-3 w-3 ${isGenerating ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>Regenerate</span>
                    </button>
                  </div>
                </div>

                {isGenerating ? (
                  <div className="py-10 text-center font-mono text-xs text-zinc-400 animate-pulse">
                    Generating 256-bit BIP-39 recovery entropy…
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 font-mono text-xs">
                    {recoveryKeyData?.words.map((word, idx) => (
                      <div
                        key={idx}
                        style={{ '--ek-delay': `${Math.min(idx * 12, 240)}ms` }}
                        className="emergency-kit-word-tile group flex items-center justify-between rounded-md border border-zinc-800/80 bg-[#101013] px-2.5 py-1.5 select-all transition-all duration-150 hover:border-zinc-600 hover:bg-[#16161a]"
                      >
                        <span className="mr-1.5 select-none text-[10px] tabular-nums text-zinc-500 group-hover:text-zinc-400">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-medium tracking-tight text-zinc-100">
                          {showWords ? word : '••••••'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="ek-btn-primary inline-flex items-center gap-1.5 rounded-lg border border-[#f4f4f5] bg-[#f4f4f5] px-3.5 py-2 text-xs font-semibold text-[#09090b] shadow-sm transition-all duration-150 hover:bg-white hover:-translate-y-px active:translate-y-0 active:scale-[0.98]"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                    </svg>
                    <span>Print / Save PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyWords}
                    className="ek-btn-secondary inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#121215] px-3 py-2 text-xs font-medium text-zinc-200 transition-all duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f] hover:text-white active:scale-[0.98]"
                  >
                    {copiedWords ? (
                      <>
                        <svg className="h-3.5 w-3.5 text-zinc-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span>Copied</span>
                      </>
                    ) : (
                      <span>Copy 24 Words</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="ek-btn-secondary inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#121215] px-3 py-2 text-xs font-medium text-zinc-200 transition-all duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f] hover:text-white active:scale-[0.98]"
                  >
                    <span>Download .txt</span>
                  </button>
                </div>

                {isSavedToBackend && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-1 text-xs font-medium text-zinc-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Active on Vault
                  </span>
                )}
              </div>

              {/* Activation Card */}
              {!isSavedToBackend && (
                <form
                  onSubmit={handleSaveToVault}
                  className="rounded-xl border border-zinc-800/90 bg-[#0f0f12] p-4 text-xs space-y-3"
                >
                  <div>
                    <h3 className="font-semibold text-zinc-100">Activate Rescue Key for This Vault</h3>
                    <p className="mt-0.5 text-[11px] text-zinc-400 leading-relaxed">
                      Confirm your master password once so PassVault can wrap and store your emergency rescue blob in zero-knowledge mode.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      placeholder="Enter current Master Password"
                      value={masterPasswordInput}
                      onChange={(e) => setMasterPasswordInput(e.target.value)}
                      className="ek-mono-input flex-1 rounded-lg border border-zinc-800 bg-[#08080a] px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-500 transition-colors focus:border-zinc-400 focus:outline-none focus:ring-2 focus:ring-white/10"
                      required
                    />
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="ek-btn-primary shrink-0 rounded-lg border border-zinc-200 bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition-all duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-50"
                    >
                      {isSaving ? 'Activating…' : 'Activate Key'}
                    </button>
                  </div>

                  {saveError && (
                    <p className="text-rose-400 text-xs font-medium" role="alert">{saveError}</p>
                  )}
                </form>
              )}
            </div>
          )}

          {/* Tab 2: Test & Verify Words */}
          {activeTab === 'verify' && (
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Verify that the 24 words you printed or transcribed match a valid BIP-39 SHA-256 checksum before storing your physical sheet.
              </p>

              <form onSubmit={handleVerify} className="space-y-3">
                <textarea
                  rows={4}
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                  placeholder="Paste or type your 24 words separated by spaces..."
                  className="w-full rounded-xl border border-zinc-800 bg-[#060608] p-3.5 font-mono text-xs text-zinc-100 placeholder-zinc-500 transition-colors focus:border-zinc-400 focus:outline-none focus:ring-2 focus:ring-white/10"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    className="ek-btn-primary rounded-lg border border-[#f4f4f5] bg-[#f4f4f5] px-4 py-2 text-xs font-semibold text-[#09090b] transition-all duration-150 hover:bg-white active:scale-[0.98]"
                  >
                    Verify Checksum
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyInput(recoveryKeyData?.keyString || '');
                      setVerifyResult(null);
                    }}
                    className="ek-btn-secondary rounded-md border border-zinc-800 bg-[#101013] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white"
                  >
                    Paste Active Generated Key
                  </button>
                </div>
              </form>

              {verifyResult && (
                <div
                  className={`flex items-center gap-2 rounded-xl border p-3 text-xs font-medium ${verifyResult.valid
                      ? 'border-emerald-500/25 bg-emerald-950/25 text-emerald-300'
                      : 'border-rose-500/30 bg-rose-950/30 text-rose-300'
                    }`}
                >
                  {verifyResult.message}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
