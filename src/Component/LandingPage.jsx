// ============================================================================
// LANDINGPAGE.JSX - MARKETING & ARCHITECTURE OVERVIEW COMPONENT
// ============================================================================
// This is the public homepage shown when the user is logged out.
// It contains 7 major sections:
//
// 1. HERO SECTION:
//    - Headline, subheadline, trust badges
//    - Primary "Open Vault" and "Simulate Cipher" CTA buttons
//    - 3D Interactive Cryptographic Network Globe with HUD status indicators
//
// 2. CRYPTOGRAPHIC STANDARDS STRIP:
//    - Interactive technology logos (MongoDB, Node.js Crypto, React 19, POSIX, Auditable)
//
// 3. ASYMMETRIC BENTO GRID:
//    - Card 1: Hardware-Grade Envelope Encryption (Macro silicon image with scanline)
//    - Card 2: Live Entropy Analyzer (Real-time Shannon entropy calculation & password meter)
//    - Card 3: Zero Plaintext Ingestion (Visual checklist of security guarantees)
//    - Card 4: Seamless Encrypted State Replication (MongoDB sync badges)
//
// 4. INTERACTIVE LIVE CIPHER SANDBOX:
//    - Type any text -> simulates real-time AES-256-GCM cipher transformation
//    - Copy hexadecimal ciphertext hash to clipboard
//
// 5. ARCHITECTURE THREE-TIER PIPELINE:
//    - Stage 01: Client-Side PBKDF2 local key derivation
//    - Stage 02: AES-256-GCM individual credential envelopes
//    - Stage 03: Blind document storage in MongoDB
//
// 6. PRODUCT CAPABILITIES:
//    - Password health, secret sharing, and vault portability
//
// 7. CLOSING CTA BANNER:
//    - Final call-to-action to register or sign in
// ============================================================================

import { useState, useMemo, useEffect, useRef } from "react";
import {
  ShieldCheck,
  LockKey,
  CheckCircle,
  Copy,
  Terminal,
  Check,
  ArrowRight,
  Lightning,
} from "@phosphor-icons/react";
import { useSpotlight, useScrollReveal, useMagnetic } from "../hooks/useMotion";
import CryptographicNetworkGlobe from "./CryptographicNetworkGlobe";
import HeroVault from "./HeroVault";

// ============================================================================
// HELPER COMPONENT: SpotlightCard
// Creates a card with an ambient radial spotlight that follows the mouse cursor.
// ============================================================================
const SpotlightCard = ({ children, className = "", ...props }) => {
  const cardRef = useSpotlight(); // Hook calculating mouse coordinates relative to the card
  return (
    <div
      ref={cardRef}
      className={`spotlight-card rounded-2xl border border-zinc-800 bg-[#111114] shadow-sm transition-all duration-300 hover:border-zinc-600 hover:shadow-[0_12px_32px_rgba(255,255,255,0.05)] ${className}`}
      {...props}
    >
      <div className="spotlight-card-content h-full w-full">{children}</div>
    </div>
  );
};

// ============================================================================
// HELPER COMPONENT: ScrollRevealSection
// Uses IntersectionObserver to smoothly fade and slide in sections as the user scrolls.
// ============================================================================
const ScrollRevealSection = ({ children, className = "", delayClass = "" }) => {
  const [ref, isVisible] = useScrollReveal({ threshold: 0.12 });
  return (
    <div
      ref={ref}
      className={`reveal-init ${isVisible ? "reveal-active" : ""} ${delayClass} ${className}`}
    >
      {children}
    </div>
  );
};

// ============================================================================
// HELPER FUNCTIONS: Cipher Sandbox Visualization
// ============================================================================
const SANDBOX_PRESETS = [
  { label: "Passphrase", val: "passvault_master_key_2026" },
  { label: "API Token", val: "sk_live_99a4f8b2e7c104d2" },
  { label: "Recovery PIN", val: "8492-1047-3920" },
];

const CIPHER_STAGES = [
  { id: "plaintext", step: "01", label: "Plaintext", detail: "UTF-8 input bytes", duration: 1500 },
  { id: "mixing", step: "02", label: "IV + Key", detail: "96-bit nonce mixed", duration: 1500 },
  { id: "scrambling", step: "03", label: "AES Sweep", detail: "Block cipher + tag", duration: 1350 },
  { id: "sealed", step: "04", label: "Sealed", detail: "Ciphertext ready", duration: 2800 },
];

function generateDemoIvHex() {
  const bytes = new Uint8Array(12);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 43 + 97) & 0xff;
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function buildCipherEnvelope(text, ivHex) {
  const source = text || "passvault";
  let seed = 0x811c9dc5;
  const combined = `${ivHex}:${source}`;
  for (let i = 0; i < combined.length; i++) {
    seed ^= combined.charCodeAt(i);
    seed = Math.imul(seed, 0x01000193) >>> 0;
  }

  const tokens = Array.from(source).map((ch, idx) => {
    const code = (ch.charCodeAt(0) ^ ((seed >>> ((idx % 4) * 8)) + idx * 37 + parseInt(ivHex.slice((idx % 10) * 2, (idx % 10) * 2 + 2) || "5a", 16))) & 0xff;
    return {
      plain: ch === " " ? "·" : ch,
      hex: code.toString(16).padStart(2, "0"),
    };
  });

  const cipherHex = tokens.map((t) => t.hex).join("");
  const paddedCipher = (cipherHex + ivHex + cipherHex).slice(0, 32);
  const tagSeed = ((seed ^ 0x9e3779b9) >>> 0).toString(16).padStart(8, "0");
  const tagHex = `${tagSeed}${ivHex.slice(4, 12)}`;

  return {
    tokens: tokens.slice(0, 16),
    totalChars: text.length,
    ivShort: `${ivHex.slice(0, 8)}…${ivHex.slice(-4)}`,
    tagShort: `${tagHex.slice(0, 8)}…${tagHex.slice(-4)}`,
    digest: `iv:${ivHex.slice(0, 12)} · ct:0x${paddedCipher.slice(0, 20)} · tag:${tagHex.slice(0, 8)}`,
  };
}

// ============================================================================
// MAIN COMPONENT: LandingPage
// Props:
// - onOpenAuth: Callback from App.jsx to open the Login ("login") or Register ("register") modal.
// ============================================================================
const LandingPage = ({ onOpenAuth }) => {
  // --------------------------------------------------------------------------
  // STATE: Live Cipher Sandbox
  // --------------------------------------------------------------------------
  const [inputText, setInputText] = useState(SANDBOX_PRESETS[0].val);
  const [ivHex, setIvHex] = useState(() => generateDemoIvHex());
  const [stageIndex, setStageIndex] = useState(0); // 0..3 -> CIPHER_STAGES
  const [sweepIndex, setSweepIndex] = useState(0); // progressive token scramble index
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const [sandboxVisible, setSandboxVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [copiedCipher, setCopiedCipher] = useState(false);

  const sandboxRef = useRef(null);
  const manualTimersRef = useRef([]);

  const envelope = useMemo(() => buildCipherEnvelope(inputText, ivHex), [inputText, ivHex]);
  const activeStage = reducedMotion ? CIPHER_STAGES[3] : CIPHER_STAGES[stageIndex];
  const isScrambling = activeStage.id === "scrambling";
  const cipherHex = envelope.digest;

  // Detect reduced motion preference & pause animation when scrolled out of view
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setReducedMotion(media.matches);
    syncMotion();
    media.addEventListener?.("change", syncMotion);

    const el = sandboxRef.current;
    const io = el
      ? new IntersectionObserver(([entry]) => setSandboxVisible(entry.isIntersecting), { threshold: 0.18 })
      : null;
    if (el && io) io.observe(el);

    const onVisibility = () => setSandboxVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      media.removeEventListener?.("change", syncMotion);
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Auto-playing 4-stage animation loop
  useEffect(() => {
    if (!isAutoPlaying || !sandboxVisible || reducedMotion) return undefined;

    const current = CIPHER_STAGES[stageIndex];
    let sweepTimer = null;

    if (current.id === "scrambling") {
      const total = Math.max(envelope.tokens.length, 1);
      const stepMs = Math.max(45, Math.floor(960 / total));
      let count = 0;
      sweepTimer = window.setInterval(() => {
        count += 1;
        setSweepIndex(count);
        if (count >= total) {
          window.clearInterval(sweepTimer);
        }
      }, stepMs);
    }

    const nextTimer = window.setTimeout(() => {
      const next = (stageIndex + 1) % CIPHER_STAGES.length;
      if (next === 0) {
        const nextPresetIdx = (SANDBOX_PRESETS.findIndex((p) => p.val === inputText) + 1) % SANDBOX_PRESETS.length;
        setSweepIndex(0);
        setIvHex(generateDemoIvHex());
        setInputText(SANDBOX_PRESETS[nextPresetIdx].val);
      } else if (next === 1) {
        setSweepIndex(0);
        setIvHex(generateDemoIvHex());
      } else if (next === 3) {
        setSweepIndex(envelope.tokens.length);
      }
      setStageIndex(next);
    }, current.duration);

    return () => {
      window.clearTimeout(nextTimer);
      if (sweepTimer) window.clearInterval(sweepTimer);
    };
  }, [stageIndex, isAutoPlaying, sandboxVisible, reducedMotion, envelope.tokens.length, inputText]);

  useEffect(() => {
    return () => {
      manualTimersRef.current.forEach((id) => {
        window.clearTimeout(id);
        window.clearInterval(id);
      });
    };
  }, []);

  // --------------------------------------------------------------------------
  // STATE: Architecture Pipeline Hover
  // --------------------------------------------------------------------------
  const [hoveredStage, setHoveredStage] = useState(null); // Stage 1, 2, or 3 hovered

  // --------------------------------------------------------------------------
  // MOTION HOOKS
  // --------------------------------------------------------------------------
  const primaryCtaRef = useMagnetic({ strength: 6, ease: 0.12 });     // Button pulled towards cursor

  // --------------------------------------------------------------------------
  // HANDLERS: Cipher Sandbox
  // --------------------------------------------------------------------------
  const clearManualTimers = () => {
    manualTimersRef.current.forEach((id) => {
      window.clearTimeout(id);
      window.clearInterval(id);
    });
    manualTimersRef.current = [];
  };

  const runManualCycle = (targetText = inputText) => {
    clearManualTimers();
    setIsAutoPlaying(false);
    setIvHex(generateDemoIvHex());
    setSweepIndex(0);
    setStageIndex(1);

    const tokenCount = Math.max(Array.from(targetText || "passvault").slice(0, 16).length, 1);

    const t1 = window.setTimeout(() => {
      setStageIndex(2);
      let count = 0;
      const stepMs = Math.max(40, Math.floor(820 / tokenCount));
      const ivTimer = window.setInterval(() => {
        count += 1;
        setSweepIndex(count);
        if (count >= tokenCount) {
          window.clearInterval(ivTimer);
        }
      }, stepMs);
      manualTimersRef.current.push(ivTimer);

      const t2 = window.setTimeout(() => {
        setSweepIndex(tokenCount);
        setStageIndex(3);
      }, stepMs * tokenCount + 140);
      manualTimersRef.current.push(t2);
    }, 650);

    manualTimersRef.current.push(t1);
  };

  const handlePresetClick = (val) => {
    setInputText(val);
    runManualCycle(val);
  };

  const handleToggleAutoPlay = () => {
    clearManualTimers();
    setIsAutoPlaying((prev) => {
      const next = !prev;
      if (next) {
        setSweepIndex(0);
        setStageIndex(0);
      }
      return next;
    });
  };

  // Copies the output ciphertext to system clipboard:
  const handleCopyCipher = () => {
    navigator.clipboard.writeText(cipherHex);
    setCopiedCipher(true);
    setTimeout(() => setCopiedCipher(false), 2000);
  };

  // ==========================================================================
  // RENDERED PAGE SECTIONS
  // ==========================================================================
  return (
    <div className="landing-page w-full">
      {/* =====================================================================
          SECTION 1: HERO (Gradient mesh, headline, CTAs, 3D Canvas Globe)
          ===================================================================== */}
      <div className="hero-full-bleed">
        {/* Background ambient texture & colored light blooms */}
        <div className="hero-dot-grid" aria-hidden="true" />
        <div className="hero-bloom-left" aria-hidden="true" />
        <div className="hero-bloom-right" aria-hidden="true" />

        <section className="relative z-10 mx-auto max-w-6xl px-4 pt-16 pb-20 sm:px-6 md:pt-24 md:pb-32">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">

            {/* Left Column: Headlines & Call to Actions */}
            <div className="lg:col-span-7">
              <ScrollRevealSection delayClass="stagger-1">
                {/* Security badge pill */}
                <a
                  href="#architecture"
                  className="hero-eyebrow-pill group inline-flex items-center gap-2.5 rounded-full border border-zinc-800 bg-[#101014] px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors duration-200 hover:border-zinc-600 hover:bg-[#141419]"
                >
                  <span className="hero-eyebrow-dot" aria-hidden="true" />
                  <span className="font-mono text-[10.5px] font-medium text-zinc-200">
                    Cryptographic Key Vault
                  </span>
                  <span className="h-3 w-px bg-zinc-800" aria-hidden="true" />
                  <span className="font-mono text-[10.5px] font-semibold text-zinc-400 transition-colors group-hover:text-zinc-200">
                    AES-256-GCM
                  </span>
                </a>
              </ScrollRevealSection>

              <ScrollRevealSection delayClass="stagger-2">
                <h1 className="hero-headline mt-6 text-4xl sm:text-6xl lg:text-7xl font-bold text-white">
                  Defend your
                  <br className="hidden sm:inline" />{" "}
                  digital identity
                  <br className="hidden sm:inline" />{" "}
                  <span className="hero-gradient-text">
                    with sovereign
                    <br className="hidden sm:inline" />{" "}
                    cryptography.
                  </span>
                </h1>
              </ScrollRevealSection>

              <ScrollRevealSection delayClass="stagger-3">
                <p className="mt-6 max-w-[48ch] text-[17px] leading-[1.65] text-slate-300">
                  Save credentials in a vault that encrypts them in your browser with AES-256-GCM.
                  Your vault key is derived in your browser and kept in memory while the vault is unlocked.
                </p>
              </ScrollRevealSection>

              <ScrollRevealSection delayClass="stagger-4">
                <div className="mt-9 flex flex-wrap items-center gap-4">
                  {/* Primary CTA: Pops open registration modal */}
                  <div ref={primaryCtaRef} className="magnetic-btn">
                    <button
                      type="button"
                      onClick={() => onOpenAuth("register")}
                      className="hero-cta-primary group inline-flex items-center gap-3 rounded-xl px-7 py-4 text-sm font-semibold text-white"
                    >
                      <LockKey size={18} weight="bold" className="transition-transform group-hover:scale-110" />
                      <span>Open Vault</span>
                      <ArrowRight size={15} weight="bold" className="transition-transform group-hover:translate-x-1" />
                    </button>
                  </div>

                  {/* Secondary CTA: Scrolls down to live interactive cipher sandbox */}
                  <a
                    href="#cipher-sandbox"
                    className="hero-cta-secondary group inline-flex items-center gap-2.5 rounded-xl border border-zinc-700 bg-[#111114] px-6 py-4 text-sm font-semibold text-zinc-100 backdrop-blur-sm transition-all hover:bg-zinc-900 hover:border-zinc-500 hover:shadow-md"
                  >
                    <Terminal size={18} weight="bold" className="text-zinc-200 transition-transform group-hover:-rotate-3" />
                    <span>Simulate Cipher</span>
                  </a>
                </div>

                {/* 3 Core Trust Badges */}
                <div className="mt-9 flex flex-wrap items-center gap-6 text-xs font-medium text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck size={15} className="text-zinc-200" weight="fill" />
                    <span>Client-Side AES-GCM</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Lightning size={15} className="text-zinc-200" weight="fill" />
                    <span>Encrypted Before Sync</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle size={15} className="text-zinc-200" weight="fill" />
                    <span>PBKDF2 Key Derivation</span>
                  </div>
                </div>
              </ScrollRevealSection>
            </div>

            {/* Right Column: 3D Cryptographic Network Globe Canvas */}
            <div className="lg:col-span-5">
              <ScrollRevealSection delayClass="stagger-3">
                <div className="hero-globe-wrapper" style={{ position: "relative" }}>
                  <CryptographicNetworkGlobe
                    className=""
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
                  />

                  {/* Spacer to maintain card height for responsive layouts */}
                  <div style={{ height: "420px" }} aria-hidden="true" />

                  {/* Glassmorphic Telemetry HUD pinned to bottom of globe */}
                  <div className="globe-hud" aria-label="Vault telemetry status">
                    <div className="globe-hud-row">
                      <div className="globe-hud-metric">
                        <span className="globe-hud-metric-dot active" />
                        <span>Key derivation: Local</span>
                      </div>
                      <div className="globe-hud-metric">
                        <span className="globe-hud-metric-dot secure" />
                        <span>Encryption: AES-GCM</span>
                      </div>
                      <div className="globe-hud-metric">
                        <span className="globe-hud-metric-dot" style={{ background: "#34d399" }} />
                        <span>Sync: Ciphertext</span>
                      </div>
                    </div>
                  </div>
                </div>
              </ScrollRevealSection>
            </div>

          </div>
        </section>
      </div>

      {/* =====================================================================
          SECTION 2: CRYPTOGRAPHIC STANDARDS & TECHNOLOGY LOGOS STRIP
          ===================================================================== */}
      <section className="border-y border-[#ddd8d0]/80 bg-[#eae6df]/45 py-9 dark:border-white/10 dark:bg-[#0a0e16]/60">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-center text-xs font-semibold uppercase tracking-[0.16em] text-[#857e75] dark:text-[#94a3b8]">
            Engineered on Open Cryptographic Standards
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-8 sm:gap-14">
            {/* MongoDB */}
            <div className="group flex cursor-default items-center gap-2 text-sm font-semibold text-zinc-400 opacity-80 transition-all duration-200 hover:opacity-100 hover:text-white hover:-translate-y-0.5">
              <svg className="h-6 w-6 transition-colors group-hover:text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M17.193 9.555c-1.264-5.58-4.252-7.414-4.573-8.12-.28-.395-.56-.948-.56-.948s-.246.513-.526.908c-.32.707-3.309 2.54-4.574 8.12-1.424 6.273 1.347 11.233 4.708 13.998.14.116.31.282.452.395.14-.113.311-.28.451-.395 3.361-2.765 6.132-7.725 4.708-13.998l-.086.04z" />
              </svg>
              <span>MongoDB</span>
            </div>

            {/* Node.js Crypto */}
            <div className="group flex cursor-default items-center gap-2 text-sm font-semibold text-zinc-400 opacity-80 transition-all duration-200 hover:opacity-100 hover:text-white hover:-translate-y-0.5">
              <svg className="h-6 w-6 transition-colors group-hover:text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 1.25L2 7v10l10 5.75L22 17V7L12 1.25zM12 3.5l7.5 4.3v8.6L12 20.7l-7.5-4.3V7.8L12 3.5z" />
              </svg>
              <span>Node.js Crypto</span>
            </div>

            {/* React 19 */}
            <div className="group flex cursor-default items-center gap-2 text-sm font-semibold text-zinc-400 opacity-80 transition-all duration-200 hover:opacity-100 hover:text-white hover:-translate-y-0.5">
              <svg className="h-6 w-6 transition-colors group-hover:text-white" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="12" r="2.2" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 18c-4.4 0-8-3.6-8-8s3.6-8 8-8 8 3.6 8 8-3.6 8-8 8z" opacity="0.3" />
                <ellipse cx="12" cy="12" rx="10" ry="4.2" fill="none" stroke="currentColor" strokeWidth="1.2" transform="rotate(30 12 12)" />
                <ellipse cx="12" cy="12" rx="10" ry="4.2" fill="none" stroke="currentColor" strokeWidth="1.2" transform="rotate(90 12 12)" />
                <ellipse cx="12" cy="12" rx="10" ry="4.2" fill="none" stroke="currentColor" strokeWidth="1.2" transform="rotate(150 12 12)" />
              </svg>
              <span>React 19</span>
            </div>

            {/* POSIX Crypto */}
            <div className="group flex cursor-default items-center gap-2 text-sm font-semibold text-[#5b564e] dark:text-slate-300 opacity-75 transition-all duration-200 hover:opacity-100 hover:text-[#1f2933] dark:hover:text-white hover:-translate-y-0.5">
              <svg className="h-6 w-6 transition-colors group-hover:text-[#1f2933] dark:group-hover:text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12.002 0c-4.5 0-6.75 3.375-6.75 7.875 0 2.25.75 4.5 1.5 5.625-.75 1.5-2.25 3-2.25 4.5 0 3 3.375 6 7.5 6s7.5-3 7.5-6c0-1.5-1.5-3-2.25-4.5.75-1.125 1.5-3.375 1.5-5.625 0-4.5-2.25-7.875-6.75-7.875z" />
              </svg>
              <span>POSIX Crypto</span>
            </div>

            {/* Auditable Source */}
            <div className="group flex cursor-default items-center gap-2 text-sm font-semibold text-[#5b564e] dark:text-slate-300 opacity-75 transition-all duration-200 hover:opacity-100 hover:text-[#24292f] dark:hover:text-white hover:-translate-y-0.5">
              <svg className="h-6 w-6 transition-colors group-hover:text-[#24292f] dark:group-hover:text-white" viewBox="0 0 24 24" fill="currentColor">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
              <span>Auditable Source</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: HERO VAULT SECURITY EXPERIENCE */}
      <div className="relative overflow-hidden py-4 md:py-8">
        <div
          className="pointer-events-none absolute top-1/2 left-1/4 -translate-y-1/2 -translate-x-1/2 h-80 w-80 rounded-full bg-white/[0.025] blur-[100px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute top-1/2 right-1/4 -translate-y-1/2 translate-x-1/2 h-80 w-80 rounded-full bg-white/[0.025] blur-[100px]"
          aria-hidden="true"
        />
        <div className="hero-vault-heading">
          <span>PRIVATE BY DESIGN</span>
          <h2>Your password is sealed before it leaves<br className="hidden sm:block" /> your device.</h2>
          <p>Encryption happens locally, before anything reaches your vault.</p>
        </div>
        <div className="hero-vault-layout">
          <HeroVault />
          <aside className="hero-vault-info">
            <span className="hero-vault-info-kicker">THE IMPORTANT PART</span>
            <h3>Your database never gets<br /> the key.</h3>
            <p>PassVault encrypts each saved password in your browser. The database stores an encrypted value; the decryption key is derived from your master password and held in browser memory.</p>
            <div className="hero-vault-flow">
              <div><b>01</b><strong>Your device</strong><small>Derive key locally</small></div>
              <i aria-hidden="true">&rarr;</i>
              <div><b>02</b><strong>Encrypted</strong><small>Unreadable payload</small></div>
              <i aria-hidden="true">&rarr;</i>
              <div><b>03</b><strong>Your vault</strong><small>Store ciphertext</small></div>
            </div>
            <div className="hero-vault-callout">
              <span aria-hidden="true">&#8599;</span>
              <p><b>A database copy alone is not your password.</b><br />Your master password is still needed to unlock credentials.</p>
            </div>
            <button type="button" onClick={() => onOpenAuth("register")}>Protect my vault <span aria-hidden="true">&rarr;</span></button>
            <small className="hero-vault-disclaimer">Encryption protects stored data. It cannot protect a device already infected with malware or a vault left unlocked.</small>
          </aside>
        </div>
      </div>

      {/* SECTION: 3D VAULT DEFENSE INTERACTIVE EXPERIENCE (#features anchor) */}

      {/* =====================================================================
          SECTION 4: INTERACTIVE LIVE CIPHER SANDBOX (Auto-playing Pipeline)
          ===================================================================== */}
      <section ref={sandboxRef} id="cipher-sandbox" className="cipher-lab-section border-y border-zinc-800/80 py-20 md:py-28">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <ScrollRevealSection>
            <div className="cipher-lab-heading text-center mx-auto">
              <div className="cipher-lab-kicker mx-auto">
                <span className="cipher-lab-kicker-dot" />
                Animated walkthrough <span aria-hidden="true">·</span> runs locally
              </div>
              <h2 className="mt-3 text-3xl tracking-tight text-white sm:text-5xl">
                A closer look at <em>ciphertext.</em>
              </h2>
              <p className="mt-4 mx-auto max-w-xl text-base text-zinc-400">
                Watch how a plaintext secret combines with a fresh 96-bit nonce and scrambles byte-by-byte into sealed output — or type your own string to test it live.
              </p>
            </div>
          </ScrollRevealSection>

          <ScrollRevealSection delayClass="stagger-2">
            <div className="cipher-lab-shell mx-auto mt-10 max-w-4xl">
              <div className="cipher-lab-rail" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className="cipher-lab-panel">
                <div className="cipher-lab-panel-intro">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="cipher-lab-index">Cipher pipeline</span>
                    <button
                      type="button"
                      onClick={handleToggleAutoPlay}
                      className={`cipher-auto-pill inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs font-medium transition-colors ${
                        isAutoPlaying && !reducedMotion ? "is-running" : ""
                      }`}
                      title={isAutoPlaying ? "Pause auto-playing demo" : "Resume auto-playing demo"}
                    >
                      <span className="cipher-auto-dot" />
                      <span>{isAutoPlaying && !reducedMotion ? "Auto-playing · Pause" : "Paused · Auto"}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {SANDBOX_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handlePresetClick(preset.val)}
                        className={`cipher-lab-preset rounded-lg border px-3 py-1 text-xs font-medium transition-all ${
                          inputText === preset.val ? "is-selected" : ""
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cipher-lab-workspace">
                  {/* 4-Stage Pipeline Indicator Rail */}
                  <div className="cipher-stage-rail" aria-label="Encryption pipeline stages">
                    {CIPHER_STAGES.map((stage, idx) => {
                      const activeIdx = reducedMotion ? 3 : stageIndex;
                      const isActive = idx === activeIdx;
                      const isDone = idx < activeIdx;
                      return (
                        <button
                          key={stage.id}
                          type="button"
                          onClick={() => {
                            clearManualTimers();
                            setIsAutoPlaying(false);
                            if (idx === 1) setIvHex(generateDemoIvHex());
                            setSweepIndex(idx >= 3 ? envelope.tokens.length : idx === 2 ? Math.ceil(envelope.tokens.length / 2) : 0);
                            setStageIndex(idx);
                          }}
                          className={`cipher-stage-pill ${isActive ? "is-active" : isDone ? "is-done" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="cipher-stage-step">
                              {stage.step} · {stage.label}
                            </span>
                            <span className="cipher-stage-dot" />
                          </div>
                          <span className="cipher-stage-detail">{stage.detail}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Input Field */}
                  <div className="cipher-lab-input">
                    <div className="cipher-lab-label-row">
                      <label htmlFor="sandbox-input">
                        01 · Source payload
                      </label>
                      <span className="cipher-lab-counter font-mono">{String(envelope.totalChars).padStart(2, "0")} bytes · UTF-8</span>
                    </div>

                    <div className="cipher-lab-input-row">
                      <input
                        id="sandbox-input"
                        type="text"
                        value={inputText}
                        onChange={(e) => {
                          setInputText(e.target.value);
                          runManualCycle(e.target.value);
                        }}
                        className="cipher-lab-input-field flex-1 rounded-xl border px-4 py-3 font-mono outline-none transition-all"
                        placeholder="Type a sensitive string..."
                      />
                      <button
                        type="button"
                        onClick={() => runManualCycle(inputText)}
                        className="cipher-lab-trigger tactile-btn inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 font-semibold shadow-sm"
                      >
                        <Lightning
                          size={16}
                          weight="fill"
                          className={isScrambling ? "animate-pulse" : ""}
                        />
                        <span>{isScrambling ? "Encrypting…" : "Run preview"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Live Stage 02 & 03: Byte Transformation Strip */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="cipher-stream-heading">
                        02–03 · Byte transformation stream
                      </span>
                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span className={`cipher-nonce-pill ${activeStage.id === "mixing" ? "is-highlighted" : ""}`}>
                          iv: {envelope.ivShort}
                        </span>
                        <span className={`cipher-nonce-pill ${activeStage.id === "sealed" ? "is-highlighted" : ""}`}>
                          tag: {envelope.tagShort}
                        </span>
                      </div>
                    </div>

                    <div className="cipher-token-strip" aria-live="off">
                      {envelope.tokens.map((tok, i) => {
                        const effectiveSweep = reducedMotion ? envelope.tokens.length : sweepIndex;
                        const isSealedOrDone = activeStage.id === "sealed" || (activeStage.id === "scrambling" && i < effectiveSweep);
                        const isFrontier = activeStage.id === "scrambling" && i === effectiveSweep;
                        return (
                          <span
                            key={i}
                            className={`cipher-token-cell ${
                              isFrontier
                                ? "is-frontier"
                                : isSealedOrDone
                                  ? "is-cipher"
                                  : ""
                            }`}
                          >
                            {isSealedOrDone || isFrontier ? tok.hex : tok.plain}
                          </span>
                        );
                      })}
                      {envelope.totalChars > envelope.tokens.length && (
                        <span className="cipher-token-cell is-more">
                          +{envelope.totalChars - envelope.tokens.length}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Stage 04: Output Terminal Box */}
                  <div className={`cipher-lab-output relative overflow-hidden rounded-2xl border p-5 text-white transition-all duration-300 ${
                    isScrambling || activeStage.id === "sealed" ? "is-ready" : ""
                  }`}>
                    <div className="cipher-stream-scan" />

                    <div className="cipher-lab-output-head flex items-center justify-between border-b pb-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className={`h-2 w-2 rounded-full ${activeStage.id === "sealed" ? "bg-white" : "bg-zinc-500"}`} />
                        <span className="font-mono font-medium">
                          {activeStage.id === "plaintext"
                            ? "Awaiting nonce mix…"
                            : activeStage.id === "mixing"
                              ? "Combining 96-bit IV + vault key…"
                              : activeStage.id === "scrambling"
                                ? "Scrambling payload blocks…"
                                : "04 · Sealed ciphertext envelope"}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyCipher}
                        className="cipher-copy-btn tactile-btn flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all"
                        aria-label="Copy cipher output"
                      >
                        {copiedCipher ? (
                          <>
                            <Check size={15} weight="bold" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={15} />
                            <span>Copy Output</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="cipher-lab-hash mt-4 overflow-x-auto font-mono tracking-wide transition-all">
                      <span className={isScrambling || activeStage.id === "sealed" ? "font-semibold" : ""}>
                        {cipherHex}
                      </span>
                    </div>

                    <div className="cipher-lab-meta mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
                        <span>Visual demo only · live vault credentials use WebCrypto PBKDF2 + AES-256-GCM</span>
                      </div>
                      <span className="font-mono text-xs uppercase tracking-wider text-zinc-400">
                        Client-side · Zero Network
                      </span>
                    </div>
                  </div>

                  <div className="cipher-lab-footer flex flex-wrap items-center justify-between gap-2 pt-1.5">
                    <span><span className="cipher-lab-footer-mark">↗</span> Demo only · no vault data is persisted</span>
                    <button
                      type="button"
                      onClick={() => onOpenAuth("register")}
                      className="font-semibold hover:underline"
                    >
                      Store credentials in your secure vault →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </ScrollRevealSection>
        </div>
      </section>

      {/* =====================================================================
          SECTION 5: PROTOCOL PIPELINE (Life of a Packet: 3 Stages)
          ===================================================================== */}
      <section id="architecture" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28">
        <ScrollRevealSection>
          <div className="mb-14 max-w-2xl">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
              Execution Pipeline
            </span>
            <h2 className="mt-2 font-['Space_Grotesk'] text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Cryptographic Protocol Pipeline
            </h2>
            <p className="mt-3 text-base text-zinc-400">
              How PassVault isolates your credentials between your device and MongoDB persistence.
            </p>
          </div>
        </ScrollRevealSection>

        <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch">
          {/* Stage 1: Key Derivation */}
          <ScrollRevealSection delayClass="stagger-1">
            <div
              onMouseEnter={() => setHoveredStage(1)}
              onMouseLeave={() => setHoveredStage(null)}
              className={`group relative h-full rounded-2xl border p-7 transition-all duration-300 ${
                hoveredStage === 1
                  ? "border-zinc-500 bg-[#141417] shadow-lg -translate-y-1"
                  : "border-zinc-800 bg-[#111114] shadow-sm hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-zinc-300">STAGE 01</span>
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[10px] font-bold text-zinc-200">
                  CLIENT
                </span>
              </div>
              <h3 className="mt-4 font-['Space_Grotesk'] text-xl font-bold text-white">
                Local Key Derivation
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                Your master password passes through client-side PBKDF2 stretching with salted HMAC-SHA-256 iterations to generate unique symmetric keys.
              </p>
            </div>
          </ScrollRevealSection>

          {/* Pipeline Arrow 1→2 */}
          <div className="hidden md:flex items-center justify-center self-center px-1 py-0">
            <span className="pipeline-arrow-connector">
              <svg viewBox="0 0 48 24" width="48" height="24" aria-hidden="true" className="pipeline-arrow-svg">
                <path d="M2 12 H38" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" fill="none" className="pipeline-dash"/>
                <path d="M34 6 L46 12 L34 18" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </span>
          </div>

          {/* Stage 2: Envelope Encryption */}
          <ScrollRevealSection delayClass="stagger-2">
            <div
              onMouseEnter={() => setHoveredStage(2)}
              onMouseLeave={() => setHoveredStage(null)}
              className={`group relative h-full rounded-2xl border p-7 transition-all duration-300 ${
                hoveredStage === 2
                  ? "border-zinc-500 bg-[#141417] shadow-lg -translate-y-1"
                  : "border-zinc-800 bg-[#111114] shadow-sm hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-zinc-300">STAGE 02</span>
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[10px] font-bold text-zinc-200">
                  ENVELOPE
                </span>
              </div>
              <h3 className="mt-4 font-['Space_Grotesk'] text-xl font-bold text-white">
                Envelope Encryption
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                Each site credential is sealed inside an individual authenticated envelope with a freshly computed initialization vector.
              </p>
            </div>
          </ScrollRevealSection>

          {/* Pipeline Arrow 2→3 */}
          <div className="hidden md:flex items-center justify-center self-center px-1 py-0">
            <span className="pipeline-arrow-connector">
              <svg viewBox="0 0 48 24" width="48" height="24" aria-hidden="true" className="pipeline-arrow-svg">
                <path d="M2 12 H38" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" fill="none" className="pipeline-dash"/>
                <path d="M34 6 L46 12 L34 18" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </span>
          </div>

          {/* Stage 3: Blind Document Storage */}
          <ScrollRevealSection delayClass="stagger-3">
            <div
              onMouseEnter={() => setHoveredStage(3)}
              onMouseLeave={() => setHoveredStage(null)}
              className={`group relative h-full rounded-2xl border p-7 transition-all duration-300 ${
                hoveredStage === 3
                  ? "border-zinc-500 bg-[#141417] shadow-lg -translate-y-1"
                  : "border-zinc-800 bg-[#111114] shadow-sm hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-zinc-300">STAGE 03</span>
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[10px] font-bold text-zinc-200">
                  STORAGE
                </span>
              </div>
              <h3 className="mt-4 font-['Space_Grotesk'] text-xl font-bold text-white">
                Blind Document Storage
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                MongoDB receives and indexes only the encrypted payload and metadata. Decryption is mathematically impossible on the server.
              </p>
            </div>
          </ScrollRevealSection>
        </div>
      </section>

      {/* =====================================================================
          SECTION 6: PRODUCT CAPABILITIES
          ===================================================================== */}
      <section className="border-t border-zinc-800 bg-[#080809] py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <ScrollRevealSection>
            <div className="text-center">
              <span className="inline-block text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
                Included with PassVault
              </span>
              <h2 className="mt-2 font-['Space_Grotesk'] text-2xl font-bold text-white sm:text-3xl">
                More than a place to store passwords
              </h2>
            </div>
          </ScrollRevealSection>

          <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
            {[
              ["01", "Check password health", "Review password strength, reuse, age, and known breaches with the vault health tools."],
              ["02", "Share a secret safely", "Create an encrypted share link with an expiry, view limit, and optional passphrase."],
              ["03", "Bring your vault with you", "Import supported password manager exports and create encrypted JSON backups."],
            ].map(([number, title, description], index) => (
              <ScrollRevealSection key={number} delayClass={index ? "stagger-2" : "stagger-1"}>
                <SpotlightCard className="h-full p-7">
                  <span className="font-mono text-xs font-semibold text-zinc-400">{number} / PASSVAULT</span>
                  <h3 className="mt-5 text-lg font-semibold text-white">{title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-400">{description}</p>
                </SpotlightCard>
              </ScrollRevealSection>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 7: CLOSING CALL-TO-ACTION TERMINAL
          ===================================================================== */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28 text-center">
        <ScrollRevealSection>
          <div className="relative mx-auto max-w-3xl overflow-hidden rounded-3xl border border-zinc-800 bg-[#111114] p-8 sm:p-14 shadow-xl">
            {/* Ambient subtle glow ring */}
            <div
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-48 w-96 rounded-full bg-white/[0.04] blur-3xl"
              aria-hidden="true"
            />

            <span className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-200">
              <span className="beacon-dot h-1.5 w-1.5 rounded-full bg-white"></span>
              PRIVATE BY DESIGN
            </span>

            <h2 className="mt-5 font-['Space_Grotesk'] text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Take custody of your passwords today.
            </h2>
            <p className="mt-4 max-w-xl mx-auto text-base text-zinc-400">
              Encrypt credentials in your browser, organize accounts, and keep an encrypted backup under your control.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
              {/* Button to open registration */}
              <button
                type="button"
                onClick={() => onOpenAuth("register")}
                className="tactile-btn cta-primary-glow rounded-xl bg-white px-8 py-3.5 text-sm font-bold text-black shadow-md transition-all hover:bg-zinc-200 hover:scale-[1.03] active:scale-[0.98]"
              >
                Open Vault Now
              </button>
              {/* Button to open login */}
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="tactile-btn rounded-xl border border-zinc-700 bg-[#111114] px-7 py-3.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-zinc-900 hover:border-zinc-500 hover:scale-[1.02] active:scale-[0.98]"
              >
                Sign in to Existing Vault
              </button>
            </div>
          </div>
        </ScrollRevealSection>
      </section>
    </div>
  );
};

export default LandingPage;
