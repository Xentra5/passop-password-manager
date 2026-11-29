import { useState, useEffect, useCallback } from 'react';
import { exportToCSV, exportToEncryptedPassvault } from '../utils/vaultMigration';
import { logAuditEvent, AUDIT_CATEGORIES, AUDIT_EVENT_TYPES } from '../utils/auditLogger';

export default function VaultExportModal({
  isOpen,
  onClose,
  credentials = [],
  vaultKey = null,
  userEmail = 'user',
}) {
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null); // { type: 'success' | 'error', text: '' }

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

  if (!isOpen) return null;

  const count = credentials.length;

  const handleExportPassvault = async () => {
    setStatusMessage(null);
    setIsExporting(true);
    try {
      if (!vaultKey) {
        throw new Error('Vault is locked. Unlock your vault before exporting an encrypted backup.');
      }
      await exportToEncryptedPassvault(credentials, vaultKey);
      logAuditEvent(userEmail, {
        type: AUDIT_EVENT_TYPES.EXPORT_VAULT,
        title: 'Encrypted Vault Backup Exported',
        description: `Exported ${count} credentials to encrypted .passvault backup file.`,
        severity: 'success',
        category: AUDIT_CATEGORIES.VAULT,
      });
      setStatusMessage({
        type: 'success',
        text: `Exported ${count} accounts to an encrypted .passvault archive.`,
      });
      setTimeout(() => {
        onClose();
      }, 1600);
    } catch (err) {
      console.error('Export error:', err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'Failed to export encrypted backup.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCSV = () => {
    setStatusMessage(null);
    try {
      exportToCSV(credentials);
      logAuditEvent(userEmail, {
        type: AUDIT_EVENT_TYPES.EXPORT_VAULT,
        title: 'Plain CSV Vault Exported',
        description: `Exported ${count} credentials to unencrypted CSV spreadsheet.`,
        severity: 'warning',
        category: AUDIT_CATEGORIES.VAULT,
      });
      setStatusMessage({
        type: 'success',
        text: `Exported ${count} accounts to plain CSV.`,
      });
      setTimeout(() => {
        onClose();
      }, 1600);
    } catch (err) {
      console.error('CSV export error:', err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'Failed to export CSV.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 overflow-y-auto animate-audit-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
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
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-100 shadow-inner">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            </div>
            <div>
              <h2
                id="export-modal-title"
                className="text-xl sm:text-[22px] font-normal tracking-[-0.02em] text-zinc-50 leading-none"
                style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
              >
                Export Vault Backup
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Download an encrypted archive or portable spreadsheet of your vault
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ek-btn-muted flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-xs transition-all duration-150 hover:border-zinc-600 hover:bg-white/[0.07] active:scale-95"
            title="Close (Esc)"
            aria-label="Close export dialog"
          >
            <kbd className="border-0 bg-transparent p-0 font-mono text-[10px] text-zinc-500">ESC</kbd>
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Vault Status Strip */}
          <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-[#0d0d10] px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Vault Ready
            </span>
            <span className="font-mono text-xs font-medium text-zinc-100">
              {count} {count === 1 ? 'account' : 'accounts'} queued
            </span>
          </div>

          {/* Status Alert Banner */}
          {statusMessage && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                statusMessage.type === 'success'
                  ? 'border-emerald-500/25 bg-emerald-950/25 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-950/30 text-rose-300'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              ) : (
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Option 1: Encrypted .passvault */}
          <div className="rounded-xl border border-zinc-700/80 border-l-2 border-l-zinc-200 bg-[#0d0d10] p-4 transition-colors duration-150 hover:border-zinc-500">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-100">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-100">Encrypted Backup (.passvault)</span>
                  <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-200">
                    Recommended
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                  Zero-knowledge AES-256-GCM encryption protected with your current vault key. Safe for cloud drives or offline USB storage.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isExporting || count === 0}
              onClick={handleExportPassvault}
              className="ek-btn-primary mt-3.5 flex w-full items-center justify-center gap-2 rounded-lg border border-[#f4f4f5] bg-[#f4f4f5] px-4 py-2 text-xs font-semibold shadow-sm transition-all duration-150 hover:bg-white hover:-translate-y-px active:translate-y-0 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span>{isExporting ? 'Encrypting & Downloading…' : 'Download Encrypted .passvault'}</span>
            </button>
          </div>

          {/* Option 2: Plain CSV */}
          <div className="rounded-xl border border-zinc-800/90 bg-[#0b0b0e] p-4 transition-colors duration-150 hover:border-zinc-700">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-[#121215] text-zinc-300">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-100">Plaintext CSV (.csv)</span>
                  <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Unencrypted
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                  Standard RFC 4180 columns compatible with Excel, Chrome, Bitwarden, and 1Password.
                </p>
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-lg border border-zinc-800/90 border-l-2 border-l-zinc-500 bg-[#101013] px-3 py-2 text-[11px] text-zinc-300">
              <svg className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
              <span>Passwords inside this CSV are unencrypted plaintext. Delete the file once imported.</span>
            </div>

            <button
              type="button"
              disabled={isExporting || count === 0}
              onClick={handleExportCSV}
              className="ek-btn-secondary mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#121215] px-4 py-2 text-xs font-medium transition-all duration-150 hover:border-zinc-600 hover:bg-[#1a1a1f] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span>Download Plain CSV</span>
            </button>
          </div>

          {/* Footer */}
          <div className="flex justify-end border-t border-white/[0.06] pt-4">
            <button
              type="button"
              onClick={onClose}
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
