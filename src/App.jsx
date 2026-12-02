import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LandingPage from "./Component/LandingPage";
import Auth from "./Component/Auth";
import PasswordHistoryModal from "./Component/PasswordHistoryModal";
import LockScreenModal from "./Component/LockScreenModal";
import VaultExportModal from "./Component/VaultExportModal";
import AuditLogModal from "./Component/AuditLogModal";
import EmergencyKitModal from "./Component/EmergencyKitModal";
import SiteLogo from "./Component/SiteLogo";
import { encryptCredential, decryptCredential, encryptCustomFields, decryptCustomFields, clearCachedVaultKey, deriveVaultKey } from "./utils/cryptoVault";
import { clearCsrfToken, secureFetch, setCsrfToken } from "./utils/csrf";
import { getAutoLockTimeoutMinutes, setAutoLockTimeoutMinutes } from "./utils/pinAuth";
import { checkPasswordBreach } from "./utils/breachCheck";
import { logAuditEvent, AUDIT_CATEGORIES, AUDIT_EVENT_TYPES } from "./utils/auditLogger";
import { useSmoothScroll } from "./hooks/useSmoothScroll";

const CATEGORIES = ["Personal", "Finance", "Work", "Developer"];
const CUSTOM_FIELD_PRESETS = [
  { label: "API Key", isSecret: true },
  { label: "PIN", isSecret: true },
  { label: "Security Question", isSecret: false },
  { label: "Recovery Code", isSecret: true },
];
const initialForm = { service: "", category: "Personal", username: "", password: "", note: "", favorite: false, customFields: [] };
const POPULAR_SERVICES = ["Netflix", "Stripe", "Notion", "YouTube", "Google", "GitHub", "Amazon", "Facebook", "Instagram", "Microsoft"];
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000/api/passwords";
const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL ?? "http://localhost:3000/api/auth";

function splitCustomFields(customFields = []) {
  const fields = Array.isArray(customFields) ? customFields : [];
  const noteField = fields.find((field) => field && (field.id === "note" || field.label === "Note"));
  const extraFields = fields.filter((field) => field && field !== noteField);
  return {
    note: typeof noteField?.value === "string" ? noteField.value : "",
    extraFields: extraFields.map((field) => ({
      id: field.id || crypto.randomUUID(),
      label: typeof field.label === "string" ? field.label : "",
      value: typeof field.value === "string" ? field.value : "",
      isSecret: Boolean(field.isSecret),
    })),
  };
}

function passwordStrength(value) {
  if (!value) return "";
  if (value.length < 10 || !/[A-Z]/.test(value) || !/[0-9]/.test(value)) return "Weak";
  return "Strong";
}

function getTrashDaysRemaining(item) {
  const purgeMs = item?.purgeAt
    ? new Date(item.purgeAt).getTime()
    : item?.deletedAt
      ? new Date(item.deletedAt).getTime() + 30 * 24 * 60 * 60 * 1000
      : null;
  if (!purgeMs || Number.isNaN(purgeMs)) return 30;
  return Math.max(0, Math.ceil((purgeMs - Date.now()) / (24 * 60 * 60 * 1000)));
}

async function normalizeEncryptedCredential(item, vaultKey) {
  const password = await decryptCredential(item.password, vaultKey);
  const history = Array.isArray(item.history)
    ? await Promise.all(item.history.map(async (entry) => ({
      password: await decryptCredential(entry.password, vaultKey),
      changedAt: entry.changedAt,
    })))
    : [];
  const customFields = Array.isArray(item.customFields) ? await decryptCustomFields(item.customFields, vaultKey) : [];
  const { note } = splitCustomFields(customFields);
  const service = typeof item.site === "string" && item.site.trim()
    ? item.site.trim()
    : typeof item.service === "string" && item.service.trim()
      ? item.service.trim()
      : "Untitled account";
  return {
    ...item,
    service,
    username: typeof item.username === "string" ? item.username : "",
    password: typeof password === "string" ? password : "",
    favorite: Boolean(item.favorite),
    history,
    category: item.tag === "Development" ? "Developer" : (item.tag || "Personal"),
    note,
    customFields,
  };
}

function getServicePresentation(value = "") {
  const raw = value.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.hostname.includes(".")) {
      const host = url.hostname.replace(/^www\./i, "").toLowerCase();
      const brands = { "youtube.com": "YouTube", "youtu.be": "YouTube", "google.com": "Google", "github.com": "GitHub", "netflix.com": "Netflix", "amazon.com": "Amazon", "notion.so": "Notion", "notion.site": "Notion", "stripe.com": "Stripe" };
      const label = brands[host] || host.split(".")[0].replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
      return { label, detail: host };
    }
  } catch { /* Keep non-URL service names as entered. */ }
  return { label: raw || "Untitled account", detail: "Saved login" };
}

export function HighlightMatch({ text = "", query = "", className = "search-highlight" }) {
  if (!text) return null;
  const trimmed = typeof query === "string" ? query.trim() : "";
  if (!trimmed) return <>{text}</>;

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = String(text).split(regex);
  const lowerQuery = trimmed.toLowerCase();

  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === lowerQuery ? (
          <mark key={i} className={className}>
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

function AuthOverlay({ open, mode, onClose, onAuthenticated }) {
  if (!open) return null;
  return <div className="auth-overlay"><div className="auth-overlay-card"><Auth key={mode} initialMode={mode} onClose={onClose} onAuthenticated={onAuthenticated} /></div></div>;
}

function App() {
  const [credentials, setCredentials] = useState([]);
  const [trashedCredentials, setTrashedCredentials] = useState([]);
  const [trashNotice, setTrashNotice] = useState(null);
  const [confirmPermanentId, setConfirmPermanentId] = useState(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const trashNoticeTimerRef = useRef(null);
  const [session, setSession] = useState({ user: null, token: null });
  const [vaultKey, setVaultKey] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState("login");
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [emergencyKitOpen, setEmergencyKitOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [vaultError, setVaultError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");

  // Lenis smooth scrolling — activated globally
  useSmoothScroll();
  const [weakOnly, setWeakOnly] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerClosing, setDrawerClosing] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [editingId, setEditingId] = useState(null);
  const [currentPasswordConfirmation, setCurrentPasswordConfirmation] = useState("");
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState("");
  const [credentialFormError, setCredentialFormError] = useState("");
  const [revealed, setRevealed] = useState({});
  const [expandedFields, setExpandedFields] = useState({});
  const [drawerSecretVisible, setDrawerSecretVisible] = useState({});
  const togglingFavoritesRef = useRef(new Set());
  const [copied, setCopied] = useState("");
  const showLanding = !session.user;
  const [isVaultLocked, setIsVaultLocked] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [breachScan, setBreachScan] = useState(null);
  const [isScanningBreaches, setIsScanningBreaches] = useState(false);
  const [selectedHistoryAccount, setSelectedHistoryAccount] = useState(null);
  const [autoLockMinutes, setAutoLockMinutes] = useState(() => getAutoLockTimeoutMinutes());
  // BUG #2 FIX: Track whether we are still checking the session cookie on mount.
  // This prevents the landing page from flashing before the /me check completes.
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const clipboardTimerRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const [clipboardCountdown, setClipboardCountdown] = useState(null);
  const [clipboardClearedStatus, setClipboardClearedStatus] = useState(false);
  const [mobileVaultMenuOpen, setMobileVaultMenuOpen] = useState(false);
  const searchRef = useRef(null);

  const isTrashView = category === "Trash";

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const source = isTrashView ? trashedCredentials : credentials;
    const matched = source.filter((item) => {
      const matchesCategory = isTrashView || category === "All" || (category === "Favorites" ? Boolean(item.favorite) : item.category === category);
      const fieldLabels = (item.customFields || []).map((field) => field.label || "").join(" ");
      return matchesCategory && (isTrashView || !weakOnly || passwordStrength(item.password) === "Weak") && (!term || `${item.service} ${item.username} ${item.category} ${fieldLabels}`.toLowerCase().includes(term));
    });
    if (isTrashView) return matched;
    return [...matched].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
  }, [credentials, trashedCredentials, category, query, weakOnly, isTrashView]);

  const searchSuggestions = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const source = isTrashView ? trashedCredentials : credentials;

    return source
      .filter((item) => {
        const service = (item.service || "").toLowerCase();
        const username = (item.username || "").toLowerCase();
        const itemCategory = (item.category || "").toLowerCase();
        return service.includes(term) || username.includes(term) || itemCategory.includes(term);
      })
      .slice(0, 6);
  }, [credentials, trashedCredentials, query, isTrashView]);

  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [serviceSuggestionIndex, setServiceSuggestionIndex] = useState(0);
  const [serviceSuggestionsDismissed, setServiceSuggestionsDismissed] = useState(false);

  function handleSearchKeyDown(event) {
    if (!searchSuggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestion((index) => (index + 1) % searchSuggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion((index) => (index - 1 + searchSuggestions.length) % searchSuggestions.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const suggestion = searchSuggestions[activeSuggestion];
      if (suggestion) setQuery(suggestion.service || suggestion.username);
    } else if (event.key === "Escape") {
      setQuery("");
      setActiveSuggestion(0);
    }
  }

  const weakCount = credentials.filter((item) => passwordStrength(item.password) === "Weak").length;
  const strongCount = credentials.filter((item) => passwordStrength(item.password) === "Strong").length;
  const editingCredential = credentials.find((item) => item.id === editingId);
  const isChangingPassword = Boolean(editingCredential && editingCredential.password !== form.password);
  const passwordGroups = useMemo(() => {
    const groups = new Map();
    credentials.forEach((item) => {
      if (item.password) groups.set(item.password, (groups.get(item.password) || 0) + 1);
    });
    return groups;
  }, [credentials]);
  const reusedCount = credentials.filter((item) => item.password && passwordGroups.get(item.password) > 1).length;
  const categoryCounts = useMemo(() => {
    const counts = {
      All: credentials.length,
      Favorites: credentials.filter((item) => Boolean(item.favorite)).length,
    };
    ["Finance", "Work", "Personal", "Developer"].forEach((cat) => {
      counts[cat] = credentials.filter((item) => (item.category || "").toLowerCase() === cat.toLowerCase()).length;
    });
    return counts;
  }, [credentials]);
  const healthScore = credentials.length
    ? Math.max(0, Math.round(100 - (weakCount / credentials.length) * 45 - (reusedCount / credentials.length) * 35))
    : 100;
  const credentialFingerprint = credentials.map(({ id, password }) => `${id}:${password}`).join("\u0000");
  const breachScanComplete = breachScan?.fingerprint === credentialFingerprint;
  const breachResults = breachScanComplete ? breachScan.results : {};
  const breachedCount = Object.values(breachResults).filter((result) => result.pwned).length;
  const breachCheckHadErrors = Object.values(breachResults).some((result) => result.error);

  async function scanVaultForBreaches() {
    if (!credentials.length || isScanningBreaches) return;
    setIsScanningBreaches(true);
    setVaultError("");
    try {
      const results = await Promise.all(credentials.map(async (item) => [item.id, await checkPasswordBreach(item.password)]));
      setBreachScan({ fingerprint: credentialFingerprint, results: Object.fromEntries(results) });
    } catch {
      setVaultError("The breach check could not finish. Please try again.");
    } finally {
      setIsScanningBreaches(false);
    }
  }

  const authHeaders = useCallback((json = false) => {
    return {
      ...(json ? { "Content-Type": "application/json" } : {}),
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
    };
  }, [session.token]);

  function openAuth(mode = "login") {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }

  function handleAuthenticated(data) {
    setSession({ user: data.user, token: data.token || null });
    setVaultKey(data.vaultKey);
    setAuthModalOpen(false);
    setVaultError("");
    setIsLoading(true);
    setIsVaultLocked(false);
    setIsRestoringSession(false);
    localStorage.setItem("passvault_user", JSON.stringify(data.user));
  }

  async function handleLogout() {
    try { await secureFetch(`${AUTH_API_URL}/logout`, { method: "POST", headers: authHeaders() }); } catch { /* Local lock still completes if the server is offline. */ }
    localStorage.removeItem("passvault_user");
    clearCachedVaultKey();
    clearCsrfToken();
    setSession({ user: null, token: null });
    setVaultKey(null);
    setCredentials([]);
    setTrashedCredentials([]);
    setRevealed({});
    setExpandedFields({});
    setDrawerSecretVisible({});
    if (trashNoticeTimerRef.current) window.clearTimeout(trashNoticeTimerRef.current);
    setTrashNotice(null);
    setConfirmPermanentId(null);
    setConfirmEmptyTrash(false);
    setVaultError("");
    setIsVaultLocked(false);
    setMobileVaultMenuOpen(false);
  }

  // BUG #2 FIX: On every page load/refresh, silently try GET /api/auth/me.
  // If the HttpOnly cookie is still valid, restore the user session without
  // forcing them back to the landing page. The vault key is NOT restored
  // (it only lives in RAM) — so we show the LockScreenModal for re-entry.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`${AUTH_API_URL}/me`, {
          method: "GET",
          credentials: "include",
        });
        if (response.ok) {
          const data = await response.json();
          if (!cancelled && data?.user) {
            // Restore CSRF token from the /me response
            if (data.csrfToken) setCsrfToken(data.csrfToken);
            // Session cookie is valid — restore user identity but vault key is gone (page refresh).
            // Show vault locked screen so user re-enters master password.
            setSession({ user: { ...data.user, vaultSalt: data.vaultSalt }, token: null });
            setIsVaultLocked(true);
          }
        }
        // If the /me call fails (401) — no valid cookie — show the landing page as normal.
      } catch {
        // Network error or backend offline — stay on landing page.
      } finally {
        if (!cancelled) setIsRestoringSession(false);
      }
    })();
    return () => { cancelled = true; };
  }, []); // Run ONCE on mount only

  const lockVault = useCallback(() => {
    if (!session.user) return;
    logAuditEvent(session.user?.email, {
      type: AUDIT_EVENT_TYPES.LOCK_VAULT,
      title: 'Vault Locked',
      description: 'Vault manually or automatically locked.',
      severity: 'info',
      category: AUDIT_CATEGORIES.AUTH,
    });
    // Keep the in-memory key and decrypted records available for the
    // configured quick PIN. A PIN is only a local gate; it cannot recreate
    // a key that has already been discarded. A page refresh still clears
    // the key and correctly requires the master password.
    setRevealed({});
    setExpandedFields({});
    setDrawerSecretVisible({});
    setQuery("");
    setHealthOpen(false);
    if (trashNoticeTimerRef.current) window.clearTimeout(trashNoticeTimerRef.current);
    setTrashNotice(null);
    setConfirmPermanentId(null);
    setConfirmEmptyTrash(false);
    setIsVaultLocked(true);
  }, [session.user]);

  // Called by LockScreenModal when user re-enters their master password after
  // a page refresh. Validate the derived key against stored ciphertext before
  // unlocking; PBKDF2 can derive a key from any input, including a wrong one.
  const handleUnlockWithMasterPassword = useCallback(async (masterPassword) => {
    const key = await deriveVaultKey(masterPassword, session.user.email, session.user.vaultSalt);
    let response;
    try {
      response = await secureFetch(API_BASE_URL, {
        headers: authHeaders(),
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new Error("The vault API did not respond within 15 seconds. Check that the backend is running, then try again.", { cause: error });
      }
      throw new Error("Could not connect to the vault API. Check that the backend is running.", { cause: error });
    }
    if (!response.ok) {
      let detail = "";
      try {
        const body = await response.json();
        detail = typeof body?.message === "string" ? body.message : "";
      } catch {
        // Keep the status based message when the server did not return JSON.
      }
      if (response.status === 401) {
        throw new Error("Your session expired. Log out and sign in again.");
      }
      throw new Error(detail || `Could not verify your vault (API ${response.status}).`);
    }
    const items = await response.json();
    if (!Array.isArray(items)) {
      throw new Error("The vault API returned an unexpected response. Check the backend and try again.");
    }
    const encryptedItem = items.find((item) => typeof item.password === "string" && item.password.startsWith("enc:v2:"));
    if (encryptedItem) {
      const decryptedPassword = await decryptCredential(encryptedItem.password, key);
      if (decryptedPassword === "[Decryption Failed]") {
        throw new Error("Incorrect master password.");
      }
    }
    setVaultKey(key);
    setIsLoading(true);
    setIsVaultLocked(false);
  }, [session.user, authHeaders]);

  // Called by LockScreenModal when user unlocks with PIN (vault key already in RAM).
  const handlePinUnlock = useCallback(() => {
    setIsVaultLocked(false);
  }, []);

  function updateAutoLockMinutes(value) {
    const minutes = Number(value);
    setAutoLockMinutes(minutes);
    setAutoLockTimeoutMinutes(minutes);
  }

  useEffect(() => {
    if (!session.user || !vaultKey || isVaultLocked || autoLockMinutes <= 0) return undefined;
    let timer;
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lockVault, autoLockMinutes * 60 * 1000);
    };
    const events = ["pointerdown", "keydown", "mousemove", "scroll", "touchstart"];
    events.forEach((event) => window.addEventListener(event, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      window.clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, resetTimer));
    };
  }, [session.user, vaultKey, isVaultLocked, autoLockMinutes, lockVault]);

  useEffect(() => {
    if (!session.user || !vaultKey) return undefined;
    let cancelled = false;
    Promise.all([
      secureFetch(API_BASE_URL, { headers: authHeaders() }).then(async (response) => {
        if (response.status === 401) throw new Error("Your session expired. Please sign in again.");
        if (!response.ok) throw new Error(`Could not load your vault (${response.status}).`);
        return response.json();
      }),
      secureFetch(`${API_BASE_URL}/trash`, { headers: authHeaders() })
        .then(async (response) => (response.ok ? response.json() : []))
        .catch(() => []),
    ])
      .then(async ([activeItems, trashedItems]) => {
        if (!Array.isArray(activeItems)) throw new Error("The vault API returned an unexpected response.");
        const [normalizedActive, normalizedTrash] = await Promise.all([
          Promise.all(activeItems.map((item) => normalizeEncryptedCredential(item, vaultKey))),
          Promise.all((Array.isArray(trashedItems) ? trashedItems : []).map((item) => normalizeEncryptedCredential(item, vaultKey))),
        ]);
        return [normalizedActive, normalizedTrash];
      })
      .then(([normalizedActive, normalizedTrash]) => {
        if (!cancelled) {
          setCredentials(normalizedActive);
          setTrashedCredentials(normalizedTrash);
        }
      })
      .catch((error) => { if (!cancelled) setVaultError(error.message); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [session.user, session.token, vaultKey, authHeaders]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") { closeDrawer(); setMobileVaultMenuOpen(false); }
      const target = document.activeElement;
      const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName) || target?.isContentEditable;
      if (event.key === "/" && !isTyping) {
        event.preventDefault(); searchRef.current?.focus();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); searchRef.current?.focus();
      }
      const hasModalOpen = isVaultLocked || authModalOpen || exportModalOpen || isAuditLogOpen || emergencyKitOpen || Boolean(selectedHistoryAccount);
      if (!showLanding && !isTyping && !hasModalOpen && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "a" && !drawerOpen) {
        openNewCredential();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function openNewCredential() {
    setForm(initialForm); setEditingId(null); setDrawerSecretVisible({}); setCurrentPasswordConfirmation(""); setNewPasswordConfirmation(""); setCredentialFormError(""); setServiceSuggestionIndex(0); setServiceSuggestionsDismissed(false); setDrawerClosing(false); setDrawerOpen(true);
  }

  function openEdit(item) {
    const { note, extraFields } = splitCustomFields(item.customFields);
    setForm({
      service: item.service,
      category: item.category,
      username: item.username,
      password: item.password,
      note: note || item.note || "",
      favorite: Boolean(item.favorite),
      customFields: extraFields,
    });
    setEditingId(item.id); setDrawerSecretVisible({}); setCurrentPasswordConfirmation(""); setNewPasswordConfirmation(""); setCredentialFormError(""); setServiceSuggestionsDismissed(true); setDrawerClosing(false); setDrawerOpen(true);
  }

  function addCustomField(preset = null) {
    setForm((current) => {
      if ((current.customFields || []).length >= 49) return current;
      const newField = {
        id: crypto.randomUUID(),
        label: preset?.label || "",
        value: "",
        isSecret: Boolean(preset?.isSecret),
      };
      return { ...current, customFields: [...(current.customFields || []), newField] };
    });
    setCredentialFormError("");
  }

  function updateCustomField(fieldId, patch) {
    setForm((current) => ({
      ...current,
      customFields: (current.customFields || []).map((field) => (field.id === fieldId ? { ...field, ...patch } : field)),
    }));
    setCredentialFormError("");
  }

  function removeCustomField(fieldId) {
    setForm((current) => ({
      ...current,
      customFields: (current.customFields || []).filter((field) => field.id !== fieldId),
    }));
    setDrawerSecretVisible((current) => {
      const next = { ...current };
      delete next[fieldId];
      return next;
    });
    setCredentialFormError("");
  }

  function closeDrawer() {
    if (!drawerOpen || drawerClosing) return;
    setDrawerClosing(true);
    window.setTimeout(() => {
      setDrawerOpen(false);
      setDrawerClosing(false);
      setDrawerSecretVisible({});
    }, 380);
  }

  const serviceSuggestions = useMemo(() => {
    const term = form.service.trim().toLowerCase();
    if (!term || serviceSuggestionsDismissed) return [];

    const savedServices = credentials.map((item) => item.service).filter(Boolean);
    return [...new Set([...savedServices, ...POPULAR_SERVICES])]
      .filter((service) => service.toLowerCase().includes(term))
      .slice(0, 6);
  }, [credentials, form.service, serviceSuggestionsDismissed]);

  function handleServiceKeyDown(event) {
    if (!serviceSuggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setServiceSuggestionIndex((index) => (index + 1) % serviceSuggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setServiceSuggestionIndex((index) => (index - 1 + serviceSuggestions.length) % serviceSuggestions.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      setForm((value) => ({ ...value, service: serviceSuggestions[serviceSuggestionIndex] }));
      setServiceSuggestionsDismissed(true);
    } else if (event.key === "Escape") {
      setServiceSuggestionIndex(0);
    }
  }

  async function saveCredential(event) {
    event.preventDefault();
    if (!session.user || !vaultKey) {
      setVaultError("Sign in to save credentials to your account.");
      closeDrawer();
      if (session.user) setIsVaultLocked(true);
      return;
    }
    setIsSaving(true);
    setVaultError("");
    try {
      const existing = credentials.find((item) => item.id === editingId);
      const passwordChanged = Boolean(existing && existing.password !== form.password);
      if (passwordChanged && currentPasswordConfirmation !== existing.password) {
        setCredentialFormError("Enter the account's current password to change it.");
        return;
      }
      if (passwordChanged && newPasswordConfirmation !== form.password) {
        setCredentialFormError("Confirm the new password before saving.");
        return;
      }
      setCredentialFormError("");
      const cleanedExtraFields = (form.customFields || [])
        .map((field) => ({
          id: field.id || crypto.randomUUID(),
          label: (field.label || "").trim(),
          value: typeof field.value === "string" ? field.value : "",
          isSecret: Boolean(field.isSecret),
        }))
        .filter((field) => field.label.length > 0 || field.value.length > 0);
      if (cleanedExtraFields.some((field) => !field.label)) {
        setCredentialFormError("Please enter a label for each custom field.");
        return;
      }
      if (cleanedExtraFields.length > 49) {
        setCredentialFormError("You can store up to 49 custom fields per credential.");
        return;
      }
      const id = editingId || crypto.randomUUID();
      const normalizedNote = form.note.trim();
      const plainCustomFields = [
        ...(normalizedNote ? [{ id: "note", label: "Note", value: normalizedNote, isSecret: false }] : []),
        ...cleanedExtraFields,
      ];
      const customFields = plainCustomFields.length
        ? await encryptCustomFields(plainCustomFields, vaultKey)
        : [];
      const payload = {
        id,
        site: form.service.trim(),
        username: form.username.trim(),
        password: await encryptCredential(form.password, vaultKey),
        favorite: Boolean(form.favorite),
        tag: form.category === "Developer" ? "Development" : form.category,
        customFields,
        history: passwordChanged
          ? await Promise.all([
            { password: existing.password, changedAt: new Date().toISOString() },
            ...(existing.history || []),
          ].slice(0, 50).map(async (entry) => ({
            password: await encryptCredential(entry.password, vaultKey),
            changedAt: entry.changedAt,
          })))
          : (existing?.history
            ? await Promise.all(existing.history.map(async (entry) => ({
              password: await encryptCredential(entry.password, vaultKey),
              changedAt: entry.changedAt,
            })))
            : []),
      };
      const history = passwordChanged
        ? [{ password: existing.password, changedAt: new Date().toISOString() }, ...(existing.history || [])].slice(0, 50)
        : (existing?.history || []);
      const response = await secureFetch(editingId ? `${API_BASE_URL}/${encodeURIComponent(id)}` : API_BASE_URL, {
        method: editingId ? "PUT" : "POST",
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (response.status === 401) throw new Error("Your session expired. Please sign in again.");
      if (!response.ok) throw new Error("The database could not save this credential.");
      setCredentials((items) => editingId
        ? items.map((item) => item.id === id ? { ...item, ...form, note: normalizedNote, site: payload.site, tag: payload.tag, favorite: payload.favorite, customFields: plainCustomFields, history } : item)
        : [...items, { ...form, note: normalizedNote, id, site: payload.site, tag: payload.tag, customFields: plainCustomFields, favorite: payload.favorite, history: [] }]);
      logAuditEvent(session.user?.email, {
        type: editingId ? AUDIT_EVENT_TYPES.CREDENTIAL_UPDATE : AUDIT_EVENT_TYPES.CREDENTIAL_CREATE,
        title: editingId ? 'Credential Updated' : 'Credential Added',
        description: `${editingId ? 'Updated' : 'Added'} login record for "${form.service}".`,
        severity: 'success',
        category: AUDIT_CATEGORIES.VAULT,
      });
      setCurrentPasswordConfirmation("");
      setNewPasswordConfirmation("");
      closeDrawer();
      setForm(initialForm);
    } catch (error) {
      setVaultError(error.message);
    } finally {
      setIsSaving(false);
    }

  }

  function openHistory(item) {
    setSelectedHistoryAccount({ ...item, site: item.service });
  }

  function restoreHistoricalPassword(accountId, historicalPassword) {
    const account = credentials.find((item) => item.id === accountId);
    if (!account) return;
    openEdit(account);
    setForm((value) => ({ ...value, password: historicalPassword }));
    setSelectedHistoryAccount(null);
    setCredentialFormError("");
  }

  async function clearPasswordHistory(accountId) {
    const account = credentials.find((item) => item.id === accountId);
    if (!account) return;
    setVaultError("");
    try {
      const response = await secureFetch(`${API_BASE_URL}/${encodeURIComponent(accountId)}`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({
          id: account.id,
          site: account.service,
          username: account.username,
          password: await encryptCredential(account.password, vaultKey),
          favorite: Boolean(account.favorite),
          tag: account.category === "Developer" ? "Development" : account.category,
          customFields: await encryptCustomFields(account.customFields || [], vaultKey),
          history: [],
        }),
      });
      if (!response.ok) throw new Error("The database could not clear this password history.");
      const updated = { ...account, history: [] };
      setCredentials((items) => items.map((item) => item.id === accountId ? updated : item));
      setSelectedHistoryAccount(updated);
    } catch (error) {
      setVaultError(error.message);
    }
  }

  function generatePassword() {
    const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%";
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    setForm((value) => ({ ...value, password: Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("") }));
    setCurrentPasswordConfirmation("");
    setNewPasswordConfirmation("");
    setCredentialFormError("");
  }

  const clearClipboardImmediately = useCallback(async () => {
    try {
      await navigator.clipboard.writeText("");
    } catch {
      // Ignore clipboard permission errors
    }
    if (countdownIntervalRef.current) window.clearInterval(countdownIntervalRef.current);
    if (clipboardTimerRef.current) window.clearTimeout(clipboardTimerRef.current);
    setCopied("");
    setClipboardCountdown(null);
    setClipboardClearedStatus(true);
    setTimeout(() => {
      setClipboardClearedStatus(false);
    }, 2000);
  }, []);

  async function copyValue(value, id) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      window.clearTimeout(clipboardTimerRef.current);
      if (countdownIntervalRef.current) window.clearInterval(countdownIntervalRef.current);

      const isPassword = id.includes("password");
      logAuditEvent(session.user?.email, {
        type: isPassword ? AUDIT_EVENT_TYPES.COPY_PASSWORD : AUDIT_EVENT_TYPES.COPY_USERNAME,
        title: isPassword ? 'Password Copied' : 'Credential Copied',
        description: `${isPassword ? 'Password' : 'Value'} copied to clipboard.`,
        severity: 'info',
        category: AUDIT_CATEGORIES.CLIPBOARD,
      });
      if (isPassword) {
        setClipboardClearedStatus(false);
        setClipboardCountdown(30);

        let remaining = 30;
        countdownIntervalRef.current = window.setInterval(async () => {
          remaining -= 1;
          if (remaining <= 0) {
            window.clearInterval(countdownIntervalRef.current);
            try {
              if (!navigator.clipboard.readText || (await navigator.clipboard.readText()) === value) {
                await navigator.clipboard.writeText("");
              }
            } catch {
              // Clipboard permissions may prevent clearing.
            }
            setCopied("");
            setClipboardCountdown(null);
            setClipboardClearedStatus(true);
            setTimeout(() => setClipboardClearedStatus(false), 2000);
          } else {
            setClipboardCountdown(remaining);
          }
        }, 1000);
      } else {
        clipboardTimerRef.current = window.setTimeout(async () => {
          try {
            if (!navigator.clipboard.readText || (await navigator.clipboard.readText()) === value) {
              await navigator.clipboard.writeText("");
            }
          } catch {
            // Ignore clipboard read denial
          }
          setCopied("");
        }, 30000);
      }
    } catch {
      setVaultError("Clipboard access was blocked by your browser.");
    }
  }

  async function removeCredential(id) {
    setVaultError("");
    const target = credentials.find((item) => item.id === id);
    try {
      const response = await secureFetch(`${API_BASE_URL}/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders() });
      if (!response.ok) throw new Error("The database could not move this credential to Trash.");
      const payload = await response.json().catch(() => ({}));
      const deletedAt = payload.deletedAt || new Date().toISOString();
      const purgeAt = payload.purgeAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      setCredentials((items) => items.filter((item) => item.id !== id));
      if (target) {
        setTrashedCredentials((items) => [{ ...target, deletedAt, purgeAt }, ...items.filter((item) => item.id !== id)]);
      }
      if (trashNoticeTimerRef.current) window.clearTimeout(trashNoticeTimerRef.current);
      setTrashNotice({ id, label: getServicePresentation(target?.service).label });
      trashNoticeTimerRef.current = window.setTimeout(() => setTrashNotice(null), 8000);
      logAuditEvent(session.user?.email, {
        type: AUDIT_EVENT_TYPES.CREDENTIAL_TRASH,
        title: 'Moved to Trash',
        description: `Moved "${target?.service || id}" to Trash (30-day recovery window).`,
        severity: 'warning',
        category: AUDIT_CATEGORIES.VAULT,
      });
    } catch (error) {
      setVaultError(error.message);
    }
  }

  async function restoreCredential(id) {
    setVaultError("");
    const target = trashedCredentials.find((item) => item.id === id);
    try {
      const response = await secureFetch(`${API_BASE_URL}/${encodeURIComponent(id)}/restore`, { method: "POST", headers: authHeaders() });
      if (!response.ok) throw new Error("The database could not restore this credential.");
      setTrashedCredentials((items) => items.filter((item) => item.id !== id));
      if (target) {
        const restored = { ...target, deletedAt: null, purgeAt: null };
        setCredentials((items) => [...items, restored].sort((a, b) => (a.service || "").localeCompare(b.service || "")));
      }
      setConfirmPermanentId((current) => (current === id ? null : current));
      setTrashNotice((current) => (current?.id === id ? null : current));
      logAuditEvent(session.user?.email, {
        type: AUDIT_EVENT_TYPES.CREDENTIAL_RESTORE,
        title: 'Credential Restored',
        description: `Restored "${target?.service || id}" from Trash.`,
        severity: 'success',
        category: AUDIT_CATEGORIES.VAULT,
      });
    } catch (error) {
      setVaultError(error.message);
    }
  }

  async function permanentlyDeleteCredential(id) {
    setVaultError("");
    const target = trashedCredentials.find((item) => item.id === id);
    try {
      const response = await secureFetch(`${API_BASE_URL}/${encodeURIComponent(id)}?permanent=true`, { method: "DELETE", headers: authHeaders() });
      if (!response.ok) throw new Error("The database could not permanently delete this credential.");
      setTrashedCredentials((items) => items.filter((item) => item.id !== id));
      setConfirmPermanentId(null);
      logAuditEvent(session.user?.email, {
        type: AUDIT_EVENT_TYPES.CREDENTIAL_DELETE,
        title: 'Credential Permanently Deleted',
        description: `Permanently deleted "${target?.service || id}" from Trash.`,
        severity: 'danger',
        category: AUDIT_CATEGORIES.VAULT,
      });
    } catch (error) {
      setVaultError(error.message);
    }
  }

  async function toggleFavorite(item) {
    if (!item || togglingFavoritesRef.current.has(item.id)) return;
    togglingFavoritesRef.current.add(item.id);
    const nextFavorite = !item.favorite;
    setVaultError("");
    setCredentials((items) => items.map((entry) => (entry.id === item.id ? { ...entry, favorite: nextFavorite } : entry)));
    try {
      const response = await secureFetch(`${API_BASE_URL}/${encodeURIComponent(item.id)}/favorite`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({ favorite: nextFavorite }),
      });
      if (response.status === 401) throw new Error("Your session expired. Please sign in again.");
      if (!response.ok) throw new Error("Could not update favorite status.");
      logAuditEvent(session.user?.email, {
        type: AUDIT_EVENT_TYPES.CREDENTIAL_UPDATE,
        title: nextFavorite ? 'Credential Pinned' : 'Credential Unpinned',
        description: `${nextFavorite ? 'Pinned' : 'Unpinned'} "${item.service}" ${nextFavorite ? 'to' : 'from'} Favorites.`,
        severity: 'info',
        category: AUDIT_CATEGORIES.VAULT,
      });
    } catch (error) {
      setCredentials((items) => items.map((entry) => (entry.id === item.id ? { ...entry, favorite: !nextFavorite } : entry)));
      setVaultError(error.message);
    } finally {
      togglingFavoritesRef.current.delete(item.id);
    }
  }

  async function emptyTrash() {
    setVaultError("");
    try {
      const response = await secureFetch(`${API_BASE_URL}/trash/empty`, { method: "DELETE", headers: authHeaders() });
      if (!response.ok) throw new Error("The database could not empty Trash.");
      const count = trashedCredentials.length;
      setTrashedCredentials([]);
      setConfirmEmptyTrash(false);
      setConfirmPermanentId(null);
      logAuditEvent(session.user?.email, {
        type: AUDIT_EVENT_TYPES.CREDENTIAL_DELETE,
        title: 'Trash Emptied',
        description: `Permanently deleted ${count} credential${count === 1 ? "" : "s"} from Trash.`,
        severity: 'danger',
        category: AUDIT_CATEGORIES.VAULT,
      });
    } catch (error) {
      setVaultError(error.message);
    }
  }

  // BUG #2 FIX: While checking the session cookie on mount, show a minimal loading
  // indicator to prevent the landing page from incorrectly flashing for logged-in users.
  if (isRestoringSession) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "#0b0f17", color: "#a0aec0", fontFamily: "system-ui, sans-serif", fontSize: "1rem", letterSpacing: "0.05em" }}>
        <span style={{ opacity: 0.7 }}>Restoring session…</span>
      </div>
    );
  }

  if (showLanding) {
    return <><div className="landing-page-view dark min-h-screen bg-[#0b0f17] text-white">
      <header className="landing-return-header"><a href="#home">PassVault <small>personal vault</small></a><button type="button" onClick={() => openAuth("login")}>Sign in</button></header>
      <LandingPage onOpenAuth={openAuth} />
    </div><AuthOverlay open={authModalOpen} mode={authModalMode} onClose={() => setAuthModalOpen(false)} onAuthenticated={handleAuthenticated} /></>;
  }

  return (
    <div className="replica-app">
      <header className="replica-header">
        <div className="replica-header-inner">
          <a className="replica-brand" href="#vault" aria-label="PassVault home"><span>PassVault</span><small>personal vault</small></a>
          <div className="replica-header-actions">
            <button className="export-vault-button" onClick={() => setExportModalOpen(true)} title="Export encrypted backup (.passvault) or plain CSV">
              <svg className="h-3.5 w-3.5 inline mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" style={{ display: 'inline', verticalAlign: 'text-bottom' }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span>Export</span>
            </button>
            <button className="export-vault-button" onClick={() => setIsAuditLogOpen(true)} title="View vault security & access audit log">
              <svg className="h-3.5 w-3.5 inline mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" style={{ display: 'inline', verticalAlign: 'text-bottom' }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span>Audit Log</span>
            </button>
            <button className="export-vault-button" onClick={() => setEmergencyKitOpen(true)} title="Print or view 24-word Emergency Vault Recovery Kit">
              <svg className="h-3.5 w-3.5 inline mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" style={{ display: 'inline', verticalAlign: 'text-bottom' }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <span>Emergency Kit</span>
            </button>
            <button className="add-credential-button" onClick={openNewCredential}>Add credential <kbd>A</kbd></button>
            <button className="lock-vault-button" onClick={lockVault} title="Lock vault now">Lock</button>
            <span className="profile-button" aria-label={`Signed in as ${session.user?.name || session.user?.email}`} title={session.user?.email}><span className="profile-dot" aria-hidden="true">●</span><span className="profile-label">{session.user?.name || session.user?.email}</span></span>
            <button className="logout-button" onClick={handleLogout}>Log out</button>
          </div>

          <div className="mobile-header-actions">
            <button type="button" className="mobile-add-btn" onClick={() => { setMobileVaultMenuOpen(false); openNewCredential(); }}>
              <span>+ Add</span>
            </button>
            <button
              type="button"
              className="mobile-menu-trigger"
              aria-expanded={mobileVaultMenuOpen}
              aria-label={mobileVaultMenuOpen ? "Close vault menu" : "Open vault menu"}
              onClick={() => setMobileVaultMenuOpen((open) => !open)}
            >
              {mobileVaultMenuOpen ? (
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              ) : (
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {mobileVaultMenuOpen && (
          <nav className="mobile-vault-menu" aria-label="Vault tools menu">
            <div className="mobile-vault-menu-user">
              <span className="profile-dot" aria-hidden="true">●</span>
              <span className="truncate">{session.user?.name || session.user?.email}</span>
            </div>
            <div className="mobile-vault-menu-grid">
              <button
                type="button"
                className="mobile-vault-menu-item"
                onClick={() => { setMobileVaultMenuOpen(false); setExportModalOpen(true); }}
              >
                <svg className="h-4 w-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                <span>Export Backup</span>
              </button>
              <button
                type="button"
                className="mobile-vault-menu-item"
                onClick={() => { setMobileVaultMenuOpen(false); setIsAuditLogOpen(true); }}
              >
                <svg className="h-4 w-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Audit Log</span>
              </button>
              <button
                type="button"
                className="mobile-vault-menu-item"
                onClick={() => { setMobileVaultMenuOpen(false); setEmergencyKitOpen(true); }}
              >
                <svg className="h-4 w-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span>Emergency Kit</span>
              </button>
            </div>
            <div className="mobile-vault-menu-split">
              <button type="button" onClick={() => { setMobileVaultMenuOpen(false); lockVault(); }}>
                Lock Vault
              </button>
              <button type="button" onClick={() => { setMobileVaultMenuOpen(false); void handleLogout(); }}>
                Log out
              </button>
            </div>
          </nav>
        )}
      </header>

      <main id="vault" className="replica-main">
        <section className="replica-intro">
          <h1>Your saved accounts</h1>
          <p>Passwords are encrypted in your browser before sync. Service names and usernames help organize your vault.</p>
        </section>

        <section className="vault-summary" aria-label="Vault password summary">
          <div className="summary-counts"><span className="strong-count">{strongCount} strong</span><b>·</b><span className="weak-count">{weakCount} weak</span><b>·</b><span className={`breached-count${breachedCount ? " has-breaches" : ""}`}>{breachScanComplete && !breachCheckHadErrors ? `${breachedCount} breached` : breachScanComplete ? "Some checks failed" : "Breach check not run"}</span></div>
          <div className="summary-actions">
            <button className="summary-review" onClick={() => setHealthOpen((value) => !value)} title="Score based on password strength and reuse">Strength &amp; reuse {healthScore}% <span aria-hidden="true">›</span></button>
            <button className="summary-review breach-scan-button" disabled={isScanningBreaches || !credentials.length} onClick={scanVaultForBreaches}>{isScanningBreaches ? "Scanning…" : breachScanComplete ? "Rescan breaches" : "Scan for breaches"}</button>
            <button className="summary-review" disabled={!weakCount} onClick={() => setWeakOnly((value) => !value)}>{weakOnly ? "Show all" : weakCount ? `Review ${weakCount} weak` : "No weak passwords"}<span aria-hidden="true">›</span></button>
          </div>
        </section>
        {healthOpen && (
          <section className="health-dashboard" aria-label="Password health dashboard">
            <div><strong>{healthScore}%</strong><span>Overall health</span></div>
            <div><strong>{weakCount}</strong><span>Weak passwords</span></div>
            <div><strong>{reusedCount}</strong><span>Reused passwords</span></div>
            <div><strong>{breachScanComplete && !breachCheckHadErrors ? breachedCount : "—"}</strong><span>{breachScanComplete && !breachCheckHadErrors ? "Known breaches" : "Breach status · scan to check"}</span></div>
            <label>Auto-lock
              <select value={autoLockMinutes} onChange={(event) => updateAutoLockMinutes(event.target.value)}>
                <option value="0">Off</option>
                <option value="1">1 minute</option>
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
              </select>
            </label>
          </section>
        )}

        <div className="list-toolbar">
          <div className="quick-search">
            <label className="search-box"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg><input ref={searchRef} value={query} onChange={(event) => { setQuery(event.target.value); setActiveSuggestion(0); }} onKeyDown={handleSearchKeyDown} placeholder="Search by name, username or service..." aria-label="Search credentials" aria-autocomplete="list" aria-controls="quick-search-suggestions" aria-expanded={searchSuggestions.length > 0} /><kbd>/</kbd></label>
            {searchSuggestions.length > 0 && (
              <div id="quick-search-suggestions" className="quick-search-suggestions" role="listbox">
                {searchSuggestions.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={index === activeSuggestion}
                    className={index === activeSuggestion ? "active" : ""}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    onClick={() => { setQuery(item.service || item.username); searchRef.current?.focus(); }}
                  >
                    <SiteLogo site={item.service} size="sm" className="suggestion-icon" />
                    <span className="suggestion-copy"><strong><HighlightMatch text={item.service || "Untitled account"} query={query} /></strong><small><HighlightMatch text={item.username || "No username"} query={query} /></small></span>
                    <span className="suggestion-status">Saved</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <nav className="category-tabs" aria-label="Filter by category">
            {["All", "Favorites", "Finance", "Work", "Personal", "Developer"].map((value) => {
              const count = categoryCounts[value] ?? 0;
              return (
                <button
                  key={value}
                  className={`${value === "Favorites" ? "favorites-tab " : ""}${category === value && !weakOnly ? "active" : ""}`.trim()}
                  onClick={() => { setCategory(value); setWeakOnly(false); setConfirmEmptyTrash(false); setConfirmPermanentId(null); }}
                >
                  {value === "Favorites" ? "★ Favorites" : value} <span>({count})</span>
                </button>
              );
            })}
            <button
              className={`trash-tab${isTrashView ? " active" : ""}`}
              onClick={() => { setCategory("Trash"); setWeakOnly(false); setConfirmEmptyTrash(false); setConfirmPermanentId(null); }}
            >
              Trash <span>({trashedCredentials.length})</span>
            </button>
          </nav>
        </div>

        <section className="credential-list" aria-label={isTrashView ? "Trashed credentials" : "Saved credentials"}>
          {isTrashView && (
            <div className="trash-banner">
              <span>Items in Trash are permanently removed after 30 days. Restore any item before it expires.</span>
              {trashedCredentials.length > 0 && (
                <div className="trash-banner-actions">
                  {confirmEmptyTrash ? (
                    <>
                      <button type="button" className="trash-confirm-btn" onClick={() => { void emptyTrash(); }}>
                        Confirm empty ({trashedCredentials.length})
                      </button>
                      <button type="button" className="trash-cancel-btn" onClick={() => setConfirmEmptyTrash(false)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="empty-trash-button" onClick={() => setConfirmEmptyTrash(true)}>
                      Empty Trash
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          <div className={`credential-list-head${isTrashView ? " trash-head" : ""}`}>
            <span>Service &amp; name</span>
            <span>Username or email</span>
            <span>Password</span>
            <span>{isTrashView ? "Recovery" : "Status"}</span>
            <span>Actions</span>
          </div>
          {vaultError && <div className="vault-message" role="alert">{vaultError}{vaultError.includes("session expired") && <button onClick={() => { void handleLogout(); }}>Sign in again</button>}</div>}
          {isLoading && <div className="empty-list">Loading credentials from your account…</div>}
          {!isLoading && filtered.length === 0 ? (
            isTrashView ? (
              trashedCredentials.length ? (
                <div className="empty-list">No trashed credentials match this search. <button className="clear-filters-button" onClick={() => setQuery("")}>Clear search</button></div>
              ) : (
                <div className="empty-list">Trash is empty. Deleted credentials stay here for 30 days before permanent removal.</div>
              )
            ) : credentials.length ? (
              <div className="empty-list">No credentials match these filters. <button className="clear-filters-button" onClick={() => { setQuery(""); setCategory("All"); setWeakOnly(false); }}>Clear filters</button></div>
            ) : (
              <div className="empty-state"><div className="empty-state-icon" aria-hidden="true">✳</div><h2>Your vault starts here</h2><p>Add a login to get started. Passwords are encrypted in your browser before they sync to your account.</p><button className="add-credential-button" onClick={openNewCredential}>Add your first credential <span aria-hidden="true">→</span></button></div>
            )
          ) : !isLoading && filtered.map((item) => {
            const strength = passwordStrength(item.password);
            const service = getServicePresentation(item.service);
            const breachResult = breachResults[item.id];
            const daysLeft = isTrashView ? getTrashDaysRemaining(item) : 0;
            const { note: itemNote, extraFields } = splitCustomFields(item.customFields);
            const resolvedNote = itemNote || item.note || "";
            const totalDetailsCount = extraFields.length + (resolvedNote ? 1 : 0);
            const isExpanded = Boolean(expandedFields[item.id]);
            return <article className={`credential-row${isTrashView ? " trashed-row" : ""}${item.favorite && !isTrashView ? " is-favorite" : ""}`} key={item.id}>
              <div className="service-cell">
                <SiteLogo site={item.service} size="md" className="service-icon" />
                <div>
                  <div className="service-title-line">
                    <strong title={item.service}><HighlightMatch text={service.label} query={query} /></strong>
                    {item.favorite && !isTrashView && <span className="pinned-badge" title="Pinned to Favorites">★ Pinned</span>}
                  </div>
                  <small>
                    <HighlightMatch text={item.category} query={query} /> · <HighlightMatch text={service.detail} query={query} />
                    {totalDetailsCount > 0 && !isTrashView && (
                      <>
                        {" · "}
                        <button
                          type="button"
                          className="details-toggle-link"
                          onClick={() => setExpandedFields((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                          aria-expanded={isExpanded}
                        >
                          {isExpanded ? "Hide fields ▴" : `${extraFields.length ? `${extraFields.length} custom field${extraFields.length === 1 ? "" : "s"}` : "Note"}${extraFields.length && resolvedNote ? " + note" : ""} ▾`}
                        </button>
                      </>
                    )}
                  </small>
                </div>
              </div>
              <div className="username-cell"><span title={item.username}><HighlightMatch text={item.username} query={query} /></span><button className="icon-action inline-copy" aria-label="Copy username" title="Copy username" onClick={() => copyValue(item.username, `${item.id}-user`)}>{copied === `${item.id}-user` ? "✓" : "▢"}</button></div>
              <div className="password-cell"><span>{revealed[item.id] ? item.password : "•".repeat(Math.min(Math.max(item.password.length, 8), 16))}</span><button className="icon-action" aria-label={revealed[item.id] ? "Hide password" : "Reveal password"} title={revealed[item.id] ? "Hide password" : "Reveal password"} onClick={() => setRevealed((value) => ({ ...value, [item.id]: !value[item.id] }))}>{revealed[item.id] ? "◉" : "◌"}</button><button className="icon-action" aria-label="Copy password" title="Copy password" onClick={() => copyValue(item.password, `${item.id}-password`)}>{copied === `${item.id}-password` ? "✓" : "▢"}</button></div>
              {isTrashView ? (
                <>
                  <div className="credential-status">
                    <span className={`trash-expiry-tag${daysLeft <= 5 ? " expiring-soon" : ""}`}>
                      {daysLeft === 0 ? "Expires today" : `${daysLeft}d left`}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button type="button" className="restore-action" onClick={() => { void restoreCredential(item.id); }} title="Restore credential to vault">Restore</button>
                    {confirmPermanentId === item.id ? (
                      <button type="button" className="trash-confirm-btn" onClick={() => { void permanentlyDeleteCredential(item.id); }} title="Confirm permanent deletion">Confirm</button>
                    ) : (
                      <button type="button" className="icon-action delete-action" aria-label="Delete permanently" title="Delete permanently" onClick={() => setConfirmPermanentId(item.id)}>×</button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="credential-status"><span className={`strength-tag ${strength.toLowerCase()}`}>{strength}</span><span className={`breach-tag${breachResult?.pwned ? " breached" : ""}`}>{breachResult?.error ? "Check failed" : breachResult ? breachResult.pwned ? "Breached" : "No match" : "Not checked"}</span></div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className={`icon-action favorite-action${item.favorite ? " is-active" : ""}`}
                      aria-label={item.favorite ? "Unpin from Favorites" : "Pin to Favorites"}
                      aria-pressed={Boolean(item.favorite)}
                      title={item.favorite ? "Unpin from Favorites" : "Pin to Favorites"}
                      onClick={() => { void toggleFavorite(item); }}
                    >
                      {item.favorite ? "★" : "☆"}
                    </button>
                    <button className="icon-action" aria-label={`View password history${item.history?.length ? ` (${item.history.length} previous versions)` : ""}`} title={`${item.history?.length || 0} previous versions`} onClick={() => openHistory(item)}>↺{item.history?.length ? <sup>{item.history.length}</sup> : null}</button>
                    <button className="icon-action" aria-label="Edit credential" title="Edit credential" onClick={() => openEdit(item)}>✎</button>
                    <button className="icon-action delete-action" aria-label="Move to Trash" title="Move to Trash (30-day recovery)" onClick={() => removeCredential(item.id)}>×</button>
                  </div>
                  {isExpanded && totalDetailsCount > 0 && (
                    <div className="credential-details-panel">
                      {extraFields.map((field) => {
                        const revealKey = `${item.id}-field-${field.id}`;
                        const copyKey = field.isSecret ? `${item.id}-field-password-${field.id}` : `${item.id}-field-${field.id}`;
                        const isFieldRevealed = Boolean(revealed[revealKey]);
                        return (
                          <div className="detail-field-row" key={field.id}>
                            <span className="detail-field-label">
                              <HighlightMatch text={field.label || "Field"} query={query} />
                              {field.isSecret && <em className="detail-secret-badge">Secret</em>}
                            </span>
                            <span className="detail-field-value">
                              {field.isSecret && !isFieldRevealed ? "•".repeat(Math.min(Math.max((field.value || "").length, 8), 16)) : (field.value || "—")}
                            </span>
                            <div className="detail-field-actions">
                              {field.isSecret && (
                                <button
                                  type="button"
                                  className="icon-action"
                                  aria-label={isFieldRevealed ? `Hide ${field.label}` : `Reveal ${field.label}`}
                                  title={isFieldRevealed ? "Hide value" : "Reveal value"}
                                  onClick={() => setRevealed((prev) => ({ ...prev, [revealKey]: !prev[revealKey] }))}
                                >
                                  {isFieldRevealed ? "◉" : "◌"}
                                </button>
                              )}
                              {field.value && (
                                <button
                                  type="button"
                                  className="icon-action"
                                  aria-label={`Copy ${field.label}`}
                                  title={`Copy ${field.label}`}
                                  onClick={() => copyValue(field.value, copyKey)}
                                >
                                  {copied === copyKey ? "✓" : "▢"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {resolvedNote && (
                        <div className="detail-field-row detail-note-row">
                          <span className="detail-field-label">Note</span>
                          <span className="detail-field-value">{resolvedNote}</span>
                          <div className="detail-field-actions">
                            <button
                              type="button"
                              className="icon-action"
                              aria-label="Copy note"
                              title="Copy note"
                              onClick={() => copyValue(resolvedNote, `${item.id}-note`)}
                            >
                              {copied === `${item.id}-note` ? "✓" : "▢"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </article>;
          })}
        </section>
      </main>

      <footer className="replica-footer"><span>PassVault — Hand-crafted personal credential manager</span><span>Clipboard clears after 30 seconds&nbsp;&nbsp; Press <kbd>/</kbd> to search&nbsp;&nbsp; Press <kbd>A</kbd> to add account</span></footer>

      {/* Floating Trash Undo Notification */}
      {trashNotice && (
        <div className="trash-undo-pill" role="status" aria-live="polite">
          <span>Moved <strong>{trashNotice.label}</strong> to Trash · 30-day recovery</span>
          <button
            type="button"
            className="trash-undo-btn"
            onClick={() => { void restoreCredential(trashNotice.id); }}
          >
            Undo
          </button>
          <button
            type="button"
            className="trash-undo-close"
            aria-label="Dismiss notification"
            onClick={() => setTrashNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* Floating Clipboard Auto-Clear Countdown Pill */}
      {(clipboardCountdown !== null || clipboardClearedStatus) && (
        <div className="clipboard-floating-pill" role="status" aria-live="polite">
          {clipboardClearedStatus ? (
            <div className="clipboard-pill-content cleared">
              <span className="pill-icon">✓</span>
              <span className="pill-text">Clipboard securely cleared</span>
            </div>
          ) : (
            <div className="clipboard-pill-content active">
              <span className="pill-pulse-dot" />
              <span className="pill-icon">🔒</span>
              <span className="pill-text">
                Clipboard clears in <strong>{clipboardCountdown}s</strong>…
              </span>
              <button
                type="button"
                className="pill-clear-btn"
                onClick={clearClipboardImmediately}
                title="Clear clipboard now"
              >
                Clear Now
              </button>
            </div>
          )}
        </div>
      )}

      <PasswordHistoryModal
        isOpen={Boolean(selectedHistoryAccount)}
        onClose={() => setSelectedHistoryAccount(null)}
        account={selectedHistoryAccount}
        onRestorePassword={restoreHistoricalPassword}
        onClearHistory={clearPasswordHistory}
      />

      <VaultExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        credentials={credentials}
        vaultKey={vaultKey}
        userEmail={session.user?.email || "user"}
      />

      <AuditLogModal
        isOpen={isAuditLogOpen}
        onClose={() => setIsAuditLogOpen(false)}
        userEmail={session.user?.email || "user"}
      />

      <EmergencyKitModal
        isOpen={emergencyKitOpen}
        onClose={() => setEmergencyKitOpen(false)}
        userEmail={session.user?.email || "user@example.com"}
        vaultSalt={session.user?.vaultSalt || ""}
        authToken={session.token}
      />

      {drawerOpen && <div className={`drawer-scrim${drawerClosing ? " is-closing" : ""}`} onMouseDown={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
        <aside className={`credential-drawer${drawerClosing ? " is-closing" : ""}`} role="dialog" aria-modal="true" aria-labelledby="drawer-title">
          <div className="drawer-heading"><h2 id="drawer-title">{editingId ? "Edit credential" : "Add new credential"}</h2><button aria-label="Close" onClick={closeDrawer}>×</button></div>
          <form className="credential-form" onSubmit={saveCredential}>
            <label className="service-field">
              Service or website
              <input
                autoFocus
                required
                value={form.service}
                onChange={(event) => { setForm({ ...form, service: event.target.value }); setServiceSuggestionIndex(0); setServiceSuggestionsDismissed(false); }}
                onKeyDown={handleServiceKeyDown}
                placeholder="e.g. Netflix, Stripe, Notion"
                role="combobox"
                aria-autocomplete="list"
                aria-controls="service-suggestions"
                aria-expanded={serviceSuggestions.length > 0}
              />
              {serviceSuggestions.length > 0 && (
                <div id="service-suggestions" className="service-suggestions" role="listbox">
                  {serviceSuggestions.map((service, index) => (
                    <button
                      key={service}
                      type="button"
                      role="option"
                      aria-selected={index === serviceSuggestionIndex}
                      className={index === serviceSuggestionIndex ? "active" : ""}
                      onMouseEnter={() => setServiceSuggestionIndex(index)}
                      onClick={() => { setForm((value) => ({ ...value, service })); setServiceSuggestionsDismissed(true); }}
                    >
                      <SiteLogo site={service} size="sm" className="suggestion-icon" />
                      <span>{service}</span>
                    </button>
                  ))}
                </div>
              )}
            </label>
            <fieldset>
              <legend>Category &amp; Pin</legend>
              <div className="form-categories-row">
                <div className="form-categories">{CATEGORIES.map((value) => <button type="button" key={value} className={form.category === value ? "selected" : ""} onClick={() => setForm({ ...form, category: value })}>{value}</button>)}</div>
                <button
                  type="button"
                  className={`drawer-favorite-toggle${form.favorite ? " selected" : ""}`}
                  aria-pressed={Boolean(form.favorite)}
                  onClick={() => setForm((current) => ({ ...current, favorite: !current.favorite }))}
                >
                  {form.favorite ? "★ Pinned" : "☆ Pin"}
                </button>
              </div>
            </fieldset>
            <label>Username or email<input required value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="name@domain.com or handle" /></label>
            <label>Password<div className="password-entry"><input type="password" autoComplete={editingId ? "current-password" : "new-password"} required value={form.password} onChange={(event) => { setForm({ ...form, password: event.target.value }); setCurrentPasswordConfirmation(""); setNewPasswordConfirmation(""); setCredentialFormError(""); }} placeholder="Enter or generate" /><button type="button" onClick={generatePassword}>Generate</button></div>{form.password && <small className="password-tip">Tip: generated passphrases are 18 characters with high entropy.</small>}</label>
            {isChangingPassword && <div className="password-confirmation-fields">
              <label>Current password<input type="password" autoComplete="current-password" required value={currentPasswordConfirmation} onChange={(event) => { setCurrentPasswordConfirmation(event.target.value); setCredentialFormError(""); }} placeholder="Enter the current account password" /></label>
              <label>Confirm new password<input type="password" autoComplete="new-password" required value={newPasswordConfirmation} onChange={(event) => { setNewPasswordConfirmation(event.target.value); setCredentialFormError(""); }} placeholder="Re-enter the new password" /></label>
            </div>}
            <label>Optional note<input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="General note or hint" /></label>
            <fieldset className="custom-fields-section">
              <div className="custom-fields-header">
                <legend>Custom fields (encrypted)</legend>
                <button type="button" className="add-custom-field-btn" onClick={() => addCustomField()}>
                  + Add field
                </button>
              </div>
              <div className="custom-field-presets">
                {CUSTOM_FIELD_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="custom-field-preset-chip"
                    onClick={() => addCustomField(preset)}
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
              {(form.customFields || []).length > 0 && (
                <div className="custom-fields-list">
                  {(form.customFields || []).map((field, index) => {
                    const isVisible = Boolean(drawerSecretVisible[field.id]);
                    return (
                      <div className="custom-field-editor" key={field.id}>
                        <div className="custom-field-top">
                          <input
                            type="text"
                            maxLength={128}
                            value={field.label}
                            onChange={(event) => updateCustomField(field.id, { label: event.target.value })}
                            placeholder={`Field ${index + 1} label (e.g. API Key)`}
                            aria-label={`Custom field ${index + 1} label`}
                          />
                          <button
                            type="button"
                            className={`secret-toggle-btn${field.isSecret ? " active" : ""}`}
                            aria-pressed={Boolean(field.isSecret)}
                            title={field.isSecret ? "Masked as secret" : "Shown as plain text"}
                            onClick={() => updateCustomField(field.id, { isSecret: !field.isSecret })}
                          >
                            {field.isSecret ? "🔒 Secret" : "Text"}
                          </button>
                          <button
                            type="button"
                            className="remove-custom-field-btn"
                            aria-label={`Remove field ${field.label || index + 1}`}
                            title="Remove field"
                            onClick={() => removeCustomField(field.id)}
                          >
                            ×
                          </button>
                        </div>
                        <div className="custom-field-value-row">
                          <input
                            type={field.isSecret && !isVisible ? "password" : "text"}
                            maxLength={10000}
                            value={field.value}
                            onChange={(event) => updateCustomField(field.id, { value: event.target.value })}
                            placeholder="Field value"
                            aria-label={`Custom field ${index + 1} value`}
                          />
                          {field.isSecret && (
                            <button
                              type="button"
                              className="reveal-custom-field-btn"
                              aria-label={isVisible ? "Hide field value" : "Reveal field value"}
                              onClick={() => setDrawerSecretVisible((prev) => ({ ...prev, [field.id]: !prev[field.id] }))}
                            >
                              {isVisible ? "Hide" : "Show"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </fieldset>
            {credentialFormError && <p className="credential-form-error" role="alert">{credentialFormError}</p>}
            <div className="drawer-actions"><button type="button" className="cancel-button" onClick={closeDrawer}>Cancel</button><button type="submit" className="save-button" disabled={isSaving}>{isSaving ? "Saving…" : "Save to vault"}</button></div>
          </form>
        </aside>
      </div>}
      {/* BUG #2 FIX: LockScreenModal re-derives vault key after F5 refresh instead of full logout */}
      <LockScreenModal
        isOpen={isVaultLocked}
        user={session.user}
        hasVaultKey={Boolean(vaultKey)}
        onUnlock={handlePinUnlock}
        onUnlockWithMasterPassword={handleUnlockWithMasterPassword}
        onLogout={handleLogout}
        onTimeoutChange={updateAutoLockMinutes}
      />
      <AuthOverlay open={authModalOpen && !isVaultLocked} mode={authModalMode} onClose={() => { if (!isVaultLocked) setAuthModalOpen(false); }} onAuthenticated={handleAuthenticated} />
    </div>
  );
}

export default App;
