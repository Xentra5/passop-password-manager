import { useState, useEffect, useCallback } from 'react';
import SiteLogo from './SiteLogo';

export default function PasswordHistoryModal({
  isOpen,
  onClose,
  account,
  onRestorePassword,
  onClearHistory,
}) {
  const [revealedVersions, setRevealedVersions] = useState({});
  const [copiedKey, setCopiedKey] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const handleClose = useCallback(() => {
    setConfirmClear(false);
    setRevealedVersions({});
    setCopiedKey(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  const handleMouseMove = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  }, []);

  if (!isOpen || !account) return null;

  const accountSite = account.site || account.service || 'Saved account';
  const currentPassword = account.password || '';
  const history = account.history || [];

  const toggleReveal = (key) => {
    setRevealedVersions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const copyToClipboard = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const formatDate = (isoString) => {
    if (!isoString) return 'Previous version';
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Previous version';
    }
  };

  const handleRestore = (historicalPassword) => {
    if (onRestorePassword) {
      onRestorePassword(account.id, historicalPassword);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 overflow-y-auto animate-audit-backdrop"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-history-title"
    >
      <div
        onMouseMove={handleMouseMove}
        onClick={(e) => e.stopPropagation()}
        className="obsidian-modal-dialog relative w-full max-w-lg rounded-2xl border border-white/[0.09] text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.1)] my-auto overflow-hidden animate-audit-modal"
        style={{
          background:
            'radial-gradient(560px circle at var(--spot-x, 50%) var(--spot-y, 18%), rgba(255, 255, 255, 0.032), transparent 72%), #09090b',
        }}
      >
        {/* Top Specular Edge Hairline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 shadow-inner">
              <SiteLogo site={accountSite} size="md" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="password-history-title"
                  className="text-xl sm:text-[22px] font-normal tracking-[-0.02em] text-zinc-50 leading-none"
                  style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
                >
                  Password History
                </h2>
                <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-300">
                  {history.length} {history.length === 1 ? 'version' : 'versions'}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] text-zinc-400">
                {accountSite} · {account.username || 'No username'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="ek-btn-muted flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-xs transition-all duration-150 hover:border-zinc-600 hover:bg-white/[0.07] active:scale-95"
            title="Close (Esc)"
            aria-label="Close modal"
          >
            <kbd className="border-0 bg-transparent p-0 font-mono text-[10px] text-zinc-500">ESC</kbd>
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {/* Current Active Password Card */}
          <div className="rounded-xl border border-zinc-800/90 border-l-2 border-l-zinc-200 bg-[#0d0d10] p-3.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Current Active Password
              </span>
              <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-300">
                Live
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-medium text-zinc-100 truncate max-w-[290px]">
                {revealedVersions.current ? currentPassword : '••••••••••••••••'}
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleReveal('current')}
                  className="ek-btn-muted rounded-md border border-zinc-800 bg-[#121215] p-1.5 transition-colors duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f]"
                  title={revealedVersions.current ? 'Hide password' : 'Reveal password'}
                  aria-label={revealedVersions.current ? 'Hide current password' : 'Reveal current password'}
                >
                  {revealedVersions.current ? (
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                    </svg>
                  ) : (
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => copyToClipboard(currentPassword, 'current')}
                  className="ek-btn-secondary inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#121215] px-2 py-1.5 transition-colors duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f]"
                  title="Copy current password"
                >
                  {copiedKey === 'current' ? (
                    <svg className="h-3.5 w-3.5 text-zinc-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Previous Passwords Timeline */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                Previous Versions Timeline
              </span>
              {history.length > 0 && onClearHistory && (
                <div className="flex items-center gap-1.5">
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClear(false);
                          onClearHistory(account.id);
                        }}
                        className="ek-btn-compact ek-btn-danger rounded-md border border-rose-500/35 bg-rose-950/40 px-2.5 py-1 font-medium transition-colors hover:bg-rose-900/50"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="ek-btn-compact ek-btn-muted rounded-md border border-zinc-800 bg-[#101013] px-2 py-1 font-medium hover:border-zinc-600"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="ek-btn-compact ek-btn-danger rounded-md border border-zinc-800 bg-[#101013] px-2.5 py-1 font-medium transition-colors hover:border-rose-500/40 hover:bg-rose-950/30"
                    >
                      Clear History
                    </button>
                  )}
                </div>
              )}
            </div>

            {history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-[#070709] py-8 px-4 text-center text-xs text-zinc-400">
                <p className="font-medium text-zinc-300">No previous passwords archived yet.</p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Whenever you rotate or update this password, the prior version is automatically encrypted and stored here.
                </p>
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {history.map((hist, index) => {
                  const versionKey = `hist-${index}`;
                  const isRevealed = Boolean(revealedVersions[versionKey]);
                  const isCopied = copiedKey === versionKey;

                  return (
                    <div
                      key={index}
                      style={{ '--ek-delay': `${Math.min(index * 28, 220)}ms` }}
                      className="vault-modal-row flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-[#0d0d10] p-3 text-xs transition-colors duration-150 hover:border-zinc-600 hover:bg-[#121216]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-medium text-zinc-300">
                          Version {history.length - index}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {formatDate(hist.changedAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-zinc-200 truncate max-w-[230px]">
                          {isRevealed ? hist.password : '••••••••••••••••'}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleReveal(versionKey)}
                            className="ek-btn-muted rounded-md border border-zinc-800 bg-[#121215] p-1.5 transition-colors hover:border-zinc-600 hover:bg-[#1a1a1f]"
                            title={isRevealed ? 'Hide password' : 'Reveal password'}
                            aria-label={isRevealed ? 'Hide historical password' : 'Reveal historical password'}
                          >
                            {isRevealed ? (
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                              </svg>
                            ) : (
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                              </svg>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => copyToClipboard(hist.password, versionKey)}
                            className="ek-btn-muted rounded-md border border-zinc-800 bg-[#121215] p-1.5 transition-colors hover:border-zinc-600 hover:bg-[#1a1a1f]"
                            title="Copy previous password"
                            aria-label="Copy previous password"
                          >
                            {isCopied ? (
                              <svg className="h-3.5 w-3.5 text-zinc-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            ) : (
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                              </svg>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRestore(hist.password)}
                            className="ek-btn-compact ek-btn-primary rounded-md border border-[#f4f4f5] bg-[#f4f4f5] px-2.5 py-1 font-semibold transition-all duration-150 hover:bg-white active:scale-95"
                            title="Restore this version as active password"
                          >
                            Restore
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex justify-end border-t border-white/[0.06] pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="ek-btn-secondary rounded-lg border border-zinc-800 bg-[#121215] px-4 py-2 text-xs font-medium transition-colors duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
