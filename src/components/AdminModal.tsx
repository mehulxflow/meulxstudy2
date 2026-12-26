import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  PlusCircle,
  RefreshCw,
  Pin,
  Check,
  LoaderCircle,
  Layers,
  Settings,
  Search,
  Trash2,
  Globe,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ShieldCheck,
  KeyRound,
  LogOut,
  HardDrive,
  Download,
  Upload,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import {
  fetchAdminOverview,
  adminPerformBatchAction,
  adminSyncKgsBatch,
  adminUntrackKgsBatch,
  fetchKgsCatalog,
  adminSaveBranding,
  verifyAdminLogin,
  adminSaveSiteLock,
  adminUpdateVisibility,
  fetchIndependentVault,
  saveIndependentModeSetting,
  saveIndependentLectures,
  deleteIndependentVaultItem,
  verifyVaultUrlLive,
  runVaultCleanupLinks,
  importVaultBackupJson,
  type AdminOverviewResponse,
  type KgsCatalogBatchItem,
  type IndependentVaultResponse,
} from '../services/api';
import { ADMIN_PANEL_PASSWORD, verifyAdminPassword } from '../utils/formatters';
import {
  filterAdminBatches,
  summarizeAdminBatches,
  type AdminBatchProviderFilter,
  type AdminBatchStatusFilter,
} from '../utils/adminVisibility';

interface AdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataUpdated: () => void;
}

type AdminSection = 'batches' | 'vault' | 'sync' | 'sitelock' | 'branding';

const ADMIN_SESSION_KEY = 'mehulxstudy_admin_auth_v1';

const SECTION_LABELS: Record<AdminSection, string> = {
  batches: 'Batches Visibility',
  vault: 'Save Links Vault',
  sync: 'KGS Auto-Sync',
  sitelock: 'Website Lock',
  branding: 'Portal Branding',
};

export const AdminModal: React.FC<AdminModalProps> = ({
  isOpen,
  onClose,
  onDataUpdated,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(ADMIN_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [verifyingLogin, setVerifyingLogin] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminSection>('batches');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Batch Visibility Manager State (default tab)
  const [batchProviderFilter, setBatchProviderFilter] =
    useState<AdminBatchProviderFilter>('all');
  const [batchStatusFilter, setBatchStatusFilter] =
    useState<AdminBatchStatusFilter>('all');
  const [batchSearch, setBatchSearch] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Independent Link Vault State
  const [vaultData, setVaultData] = useState<IndependentVaultResponse | null>(null);
  const [vaultSaveMode, setVaultSaveMode] = useState<'single' | 'bulk'>('single');
  const [bulkLinksText, setBulkLinksText] = useState('');
  const [checkingUrlField, setCheckingUrlField] = useState<'yt' | 'server' | 'pdf' | null>(null);
  const [urlCheckFeedback, setUrlCheckFeedback] = useState<{
    field: 'yt' | 'server' | 'pdf';
    ok: boolean;
    message: string;
  } | null>(null);
  const [cleaningLinks, setCleaningLinks] = useState(false);
  const [importingJson, setImportingJson] = useState(false);

  const [courseName, setCourseName] = useState('');
  const [folderName, setFolderName] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemType, setItemType] = useState<'video' | 'note'>('video');
  const [videoLink, setVideoLink] = useState('');
  const [videoLink2, setVideoLink2] = useState('');
  const [pdfLink, setPdfLink] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Website Lock State
  const [lockEnabled, setLockEnabled] = useState(false);
  const [lockCode, setLockCode] = useState('');
  const [savingLock, setSavingLock] = useState(false);

  // KGS Auto-Sync State
  const [syncSubTab, setSyncSubTab] = useState<'tracked' | 'browse'>('tracked');
  const [kgsCatalog, setKgsCatalog] = useState<KgsCatalogBatchItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [lastSyncAt, setLastSyncAt] = useState<string>('');
  const [syncBatchId, setSyncBatchId] = useState('');
  const [syncCustomName, setSyncCustomName] = useState('');
  const [syncingKgs, setSyncingKgs] = useState(false);
  const [syncingBatchId, setSyncingBatchId] = useState<string | null>(null);

  // Branding Form
  const [appName, setAppName] = useState('mehulxstudy');
  const [tagline, setTagline] = useState('Knowledge & Success');
  const [logoUrl, setLogoUrl] = useState('');

  const flashStatus = (message: string, ok = true) => {
    setStatusBanner({ ok, message });
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const loadOverview = async (showSpinner = true) => {
    if (showSpinner && !overview) setLoading(true);
    const data = await fetchAdminOverview();
    if (data) {
      setOverview(data);
      setAppName(data.appSettings.appName || 'mehulxstudy');
      setTagline(data.appSettings.tagline || 'Knowledge & Success');
      setLogoUrl(data.appSettings.logoUrl || '');
      setLockEnabled(Boolean(data.siteLock?.lockEnabled));
      setLockCode(data.siteLock?.lockCode || '');

      if (!courseName && data.courses.length > 0) {
        setCourseName(data.courses[0].courseName);
        if (data.courses[0].folders.length > 0) {
          setFolderName(data.courses[0].folders[0].folderName);
        }
      }
    }
    setLoading(false);
  };

  const loadKgsCatalogData = async (force = false) => {
    setCatalogLoading(true);
    const res = await fetchKgsCatalog(force);
    if (res.catalog.length > 0) {
      setKgsCatalog(res.catalog);
    }
    if (res.lastSahukgsSyncAt) {
      setLastSyncAt(res.lastSahukgsSyncAt);
    }
    setCatalogLoading(false);
  };

  const loadVaultData = async () => {
    const v = await fetchIndependentVault();
    if (v) setVaultData(v);
  };

  useEffect(() => {
    if (isOpen && isAuthenticated) {
      setBatchSearch('');
      setBatchStatusFilter('all');
      setStatusBanner(null);
      loadOverview(true);
      loadVaultData();
      loadKgsCatalogData(false);
    }
  }, [isOpen, isAuthenticated]);

  const batchStats = useMemo(
    () => summarizeAdminBatches(overview?.courses || [], overview?.pinnedCourses || []),
    [overview]
  );

  const filteredBatchesList = useMemo(
    () =>
      filterAdminBatches(overview?.courses || [], {
        provider: batchProviderFilter,
        status: batchStatusFilter,
        query: batchSearch,
        pinnedCourses: overview?.pinnedCourses || [],
      }),
    [overview, batchProviderFilter, batchStatusFilter, batchSearch]
  );

  const catalogById = useMemo(() => {
    const map = new Map<string, KgsCatalogBatchItem>();
    for (const item of kgsCatalog) {
      map.set(String(item.id), item);
    }
    return map;
  }, [kgsCatalog]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return kgsCatalog.slice(0, 80);
    return kgsCatalog
      .filter(
        (b) =>
          String(b.title || '').toLowerCase().includes(q) ||
          String(b.id || '').includes(q)
      )
      .slice(0, 80);
  }, [kgsCatalog, catalogSearch]);

  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setVerifyingLogin(true);
    const validLocal = verifyAdminPassword(passwordInput);
    const validServer = await verifyAdminLogin(passwordInput);
    setVerifyingLogin(false);

    if (validLocal || validServer) {
      setIsAuthenticated(true);
      setPasswordInput('');
      try {
        sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
      } catch {
        // ignore
      }
    } else {
      setLoginError('Wrong password. Please enter the correct admin password.');
    }
  };

  const handleLogoutAdmin = () => {
    setIsAuthenticated(false);
    try {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  // Instant optimistic batch hide/show (no full-modal spinner or scroll jump!)
  const handleToggleBatchVisibility = async (course: {
    id: string;
    courseName: string;
    isHidden?: boolean;
  }) => {
    const nextHidden = !course.isHidden;
    setTogglingId(course.id);

    // Optimistically update UI right away
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            courses: prev.courses.map((item) =>
              item.id === course.id ? { ...item, isHidden: nextHidden } : item
            ),
          }
        : prev
    );

    const ok = await adminUpdateVisibility({
      type: 'batch',
      ids: [course.id],
      courseName: course.courseName,
      hidden: nextHidden,
    });
    setTogglingId(null);

    if (ok) {
      flashStatus(
        nextHidden
          ? `Hidden "${course.courseName}" from the website.`
          : `"${course.courseName}" is now visible on the website.`
      );
      onDataUpdated();
    } else {
      // Revert on failure
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              courses: prev.courses.map((item) =>
                item.id === course.id ? { ...item, isHidden: !nextHidden } : item
              ),
            }
          : prev
      );
      flashStatus('Could not update batch visibility. Please retry.', false);
    }
  };

  const handleBulkBatchVisibility = async (hideAll: boolean) => {
    const ids = filteredBatchesList.map((c) => c.id);
    if (ids.length === 0) return;

    setTogglingId('bulk_batches');
    const idSet = new Set(ids);

    setOverview((prev) =>
      prev
        ? {
            ...prev,
            courses: prev.courses.map((item) =>
              idSet.has(item.id) ? { ...item, isHidden: hideAll } : item
            ),
          }
        : prev
    );

    const ok = await adminUpdateVisibility({
      type: 'batch',
      ids,
      hidden: hideAll,
    });
    setTogglingId(null);

    if (ok) {
      flashStatus(
        hideAll
          ? `Hidden ${ids.length} batches from the website.`
          : `Showing ${ids.length} batches on the website.`
      );
      onDataUpdated();
    } else {
      await loadOverview(false);
      flashStatus('Bulk visibility update failed. Please try again.', false);
    }
  };

  const handleBatchPinToggle = async (targetCourse: string) => {
    const isCurrentlyPinned = overview?.pinnedCourses.includes(targetCourse);
    setOverview((prev) => {
      if (!prev) return prev;
      const nextPinned = isCurrentlyPinned
        ? prev.pinnedCourses.filter((n) => n !== targetCourse)
        : [targetCourse, ...prev.pinnedCourses];
      return { ...prev, pinnedCourses: nextPinned };
    });

    const ok = await adminPerformBatchAction({ action: 'pin', courseName: targetCourse });
    if (ok) {
      flashStatus(
        isCurrentlyPinned ? `Unpinned "${targetCourse}".` : `Pinned "${targetCourse}" to top.`
      );
      onDataUpdated();
    } else {
      await loadOverview(false);
      flashStatus('Could not update pin state.', false);
    }
  };

  const handleSaveSiteLockForm = async (
    e?: React.FormEvent,
    overrideEnabled?: boolean
  ) => {
    if (e) e.preventDefault();
    const targetEnabled =
      overrideEnabled !== undefined ? overrideEnabled : lockEnabled;
    if (targetEnabled && !lockCode.trim()) {
      flashStatus('Please enter a lock code before locking the website.', false);
      return;
    }
    setSavingLock(true);
    const res = await adminSaveSiteLock({
      password: ADMIN_PANEL_PASSWORD,
      lockEnabled: targetEnabled,
      lockCode: lockCode.trim(),
    });
    setSavingLock(false);
    if (res.ok && res.siteLock) {
      setLockEnabled(res.siteLock.lockEnabled);
      setLockCode(res.siteLock.lockCode);
      flashStatus(
        res.siteLock.lockEnabled
          ? `Website locked with code "${res.siteLock.lockCode}".`
          : 'Website lock turned off.'
      );
      await loadOverview(false);
      onDataUpdated();
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseName.trim() || !folderName.trim()) return;
    if (vaultSaveMode === 'single' && !itemName.trim()) return;
    if (vaultSaveMode === 'bulk' && !bulkLinksText.trim()) return;

    setSubmitting(true);
    const res = await saveIndependentLectures({
      courseName: courseName.trim(),
      folderName: folderName.trim(),
      name: itemName.trim(),
      type: itemType,
      videoLink: videoLink.trim(),
      videoLink2: videoLink2.trim(),
      pdfLink: pdfLink.trim(),
      bulkText: vaultSaveMode === 'bulk' ? bulkLinksText.trim() : undefined,
    });
    setSubmitting(false);

    if (res.ok) {
      setItemName('');
      setVideoLink('');
      setVideoLink2('');
      setPdfLink('');
      setBulkLinksText('');
      setUrlCheckFeedback(null);
      flashStatus(`Saved ${res.savedCount || 1} item(s) permanently in your site vault.`);
      await Promise.all([loadOverview(false), loadVaultData()]);
      onDataUpdated();
    } else {
      flashStatus(res.error || 'Could not save link. Check your URL format.', false);
    }
  };

  const handleCheckSingleUrl = async (field: 'yt' | 'server' | 'pdf', url: string) => {
    if (!url.trim()) return;
    setCheckingUrlField(field);
    setUrlCheckFeedback(null);
    const res = await verifyVaultUrlLive(url.trim());
    setCheckingUrlField(null);
    setUrlCheckFeedback({
      field,
      ok: res.ok,
      message: res.message,
    });
    if (res.ok && res.title && !itemName.trim()) {
      setItemName(res.title);
    }
  };

  const handleToggleIndependentMode = async () => {
    const nextMode = !(vaultData?.independentMode ?? true);
    const res = await saveIndependentModeSetting(nextMode);
    if (res.ok) {
      await loadVaultData();
      flashStatus(
        res.independentMode
          ? 'Independent Mode ON — Site no longer depends on sahukgs.com sync.'
          : 'External auto-sync re-enabled.'
      );
    }
  };

  const handleRunCleanupDeadLinks = async () => {
    setCleaningLinks(true);
    const res = await runVaultCleanupLinks();
    setCleaningLinks(false);
    if (res.ok) {
      flashStatus(
        `Cleaned ${res.removedDeadVideoLinks || 0} broken videos, ${res.removedDeadPdfs || 0} dead PDFs, and unwrapped ${res.unwrappedPdfs || 0} links.`
      );
      await Promise.all([loadOverview(false), loadVaultData()]);
      onDataUpdated();
    }
  };

  const handleDeleteVaultItem = async (
    folderKey: string,
    kgsId?: string | number,
    itemNameToDel?: string
  ) => {
    const ok = await deleteIndependentVaultItem({
      folderKey,
      kgsId,
      itemName: itemNameToDel,
    });
    if (ok) {
      flashStatus(`Deleted "${itemNameToDel || 'saved item'}" from vault.`);
      await Promise.all([loadOverview(false), loadVaultData()]);
      onDataUpdated();
    }
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingJson(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importVaultBackupJson(parsed);
      if (res.ok) {
        flashStatus(
          `Imported ${res.importedItems || 0} items across ${res.importedFolders || 0} folders.`
        );
        await Promise.all([loadOverview(false), loadVaultData()]);
        onDataUpdated();
      } else {
        flashStatus('Invalid backup JSON format.', false);
      }
    } catch {
      flashStatus('Could not read JSON file.', false);
    } finally {
      setImportingJson(false);
      e.target.value = '';
    }
  };

  const handleSyncKgs = async (
    e?: React.FormEvent,
    customId?: string,
    customTitle?: string
  ) => {
    if (e) e.preventDefault();
    const targetId = customId !== undefined ? customId : syncBatchId.trim();
    const targetTitle = customTitle !== undefined ? customTitle : syncCustomName.trim();

    setSyncingKgs(true);
    if (targetId) setSyncingBatchId(targetId);

    const res = await adminSyncKgsBatch(targetId || undefined, targetTitle || undefined);

    setSyncingKgs(false);
    setSyncingBatchId(null);

    if (res.ok) {
      if (!customId) {
        setSyncBatchId('');
        setSyncCustomName('');
      }
      setLastSyncAt(res.lastSahukgsSyncAt || new Date().toISOString());
      flashStatus(
        res.message
          ? res.message
          : targetId
          ? `Batch #${targetId} synced.`
          : `Live sync complete (${res.updated || 0} updates).`
      );
      await loadOverview(false);
      onDataUpdated();
    } else {
      flashStatus('Sync failed. Please try again.', false);
    }
  };

  const handleUntrackBatch = async (batchId: string) => {
    const ok = await adminUntrackKgsBatch(batchId);
    if (ok) {
      flashStatus(`Stopped tracking Batch #${batchId}.`);
      await loadOverview(false);
      onDataUpdated();
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await adminSaveBranding({ appName, tagline, logoUrl });
    if (ok) {
      flashStatus('Portal branding updated.');
      await loadOverview(false);
      onDataUpdated();
    }
  };

  const trackedIds = overview?.trackedBatches || [];

  // Password Login Dialog
  if (!isAuthenticated) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin Panel Login"
        className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Admin Panel</h2>
                <p className="text-xs text-slate-500">Enter password to manage batches & vault</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Login"
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="admin-password-input"
                  type="password"
                  autoFocus
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter admin password..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
            </div>

            {loginError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {loginError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyingLogin || !passwordInput.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                <Unlock className="h-4 w-4" />
                <span>{verifyingLogin ? 'Unlocking...' : 'Open Admin Panel'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'batches', label: 'Batches', icon: Layers, count: batchStats.total },
    {
      id: 'vault',
      label: 'Save Links',
      icon: HardDrive,
      count: vaultData?.savedItems.length,
    },
    { id: 'sync', label: 'KGS Sync', icon: RefreshCw, count: trackedIds.length },
    { id: 'sitelock', label: 'Website Lock', icon: Lock },
    { id: 'branding', label: 'Branding', icon: Settings },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Admin Control Panel"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[92vh] sm:h-[86vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean 3-Zone Top Bar */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 py-3.5 shrink-0">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-bold text-slate-900 whitespace-nowrap">Admin Panel</span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-blue-600 truncate">
              {SECTION_LABELS[activeTab]}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {lockEnabled && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 mr-2 whitespace-nowrap">
                <Lock className="h-3.5 w-3.5" />
                <span>Site Locked</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleLogoutAdmin}
              aria-label="Lock Admin Panel"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lock Admin</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Panel"
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 min-h-[38px] min-w-[38px] text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Horizontal Section Nav */}
        <div
          role="tablist"
          aria-label="Admin sections"
          className="flex md:hidden items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 overflow-x-auto shrink-0"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Main Workspace Split: Left Sidebar (Desktop) + Scrollable Content */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <aside className="hidden md:flex w-56 flex-col justify-between border-r border-slate-200 bg-slate-50/70 p-3 shrink-0">
            <nav aria-label="Admin workspace navigation" className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 min-h-[42px] text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          active ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-slate-200 pt-3 px-2 text-xs text-slate-500 space-y-1.5">
              <div className="flex items-center justify-between">
                <span>Visible Batches</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {batchStats.visible}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Hidden Batches</span>
                <span className="font-mono tabular-nums font-semibold text-red-600">
                  {batchStats.hidden}
                </span>
              </div>
            </div>
          </aside>

          {/* Content Area */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white">
            {statusBanner && (
              <div
                role="status"
                className={`border-b px-4 sm:px-6 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 shrink-0 ${
                  statusBanner.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Check className="h-4 w-4 shrink-0" />
                  <span className="truncate">{statusBanner.message}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  aria-label="Dismiss notification"
                  className="text-current opacity-60 hover:opacity-100 p-0.5 shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {loading && !overview ? (
                <div className="flex items-center justify-center py-20 text-sm text-slate-600 gap-2">
                  <LoaderCircle className="h-5 w-5 animate-spin text-blue-600" />
                  <span>Loading admin workspace...</span>
                </div>
              ) : (
                <>
                  {/* 1. BATCHES VISIBILITY (DEFAULT HOME VIEW — NO LECTURE SYSTEM) */}
                  {activeTab === 'batches' && overview && (
                    <div className="space-y-5">
                      {/* Section Heading + Summary Counters */}
                      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Manage Batches Visibility
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            Click any batch toggle to hide or show the entire batch on your main website immediately.
                          </p>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums shrink-0">
                          <span>
                            <strong className="text-slate-900">{batchStats.total}</strong> Total
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700">
                            <strong>{batchStats.visible}</strong> Visible
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-600">
                            <strong>{batchStats.hidden}</strong> Hidden
                          </span>
                        </div>
                      </div>

                      {/* Search + Bulk Actions Row */}
                      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                        <div className="relative flex-1">
                          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            aria-label="Search batches to hide or show"
                            value={batchSearch}
                            onChange={(e) => setBatchSearch(e.target.value)}
                            placeholder="Search batch name (e.g. NCERT, BPSC, Maths, Sachin)..."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 min-h-[44px] text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
                          />
                          {batchSearch && (
                            <button
                              type="button"
                              onClick={() => setBatchSearch('')}
                              aria-label="Clear batch search"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleBulkBatchVisibility(false)}
                            disabled={
                              togglingId === 'bulk_batches' || filteredBatchesList.length === 0
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Eye className="h-4 w-4" />
                            <span>Show Filtered ({filteredBatchesList.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBulkBatchVisibility(true)}
                            disabled={
                              togglingId === 'bulk_batches' || filteredBatchesList.length === 0
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <EyeOff className="h-4 w-4" />
                            <span>Hide Filtered ({filteredBatchesList.length})</span>
                          </button>
                        </div>
                      </div>

                      {/* Segmented Filter Controls */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                          {(
                            [
                              { id: 'all', label: 'All Sources' },
                              { id: 'kgs', label: 'KGS' },
                              { id: 'pwthor', label: 'PWThor' },
                              { id: 'sachin', label: 'Sachin Academy' },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setBatchProviderFilter(tab.id)}
                              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                batchProviderFilter === tab.id
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                          {(
                            [
                              { id: 'all', label: `All (${batchStats.total})` },
                              { id: 'visible', label: `Visible (${batchStats.visible})` },
                              { id: 'hidden', label: `Hidden (${batchStats.hidden})` },
                              { id: 'pinned', label: `Pinned (${batchStats.pinned})` },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setBatchStatusFilter(st.id)}
                              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                batchStatusFilter === st.id
                                  ? 'bg-white text-blue-700 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Clean Data Table / List with Hairline Dividers */}
                      {filteredBatchesList.length === 0 ? (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-10 text-center">
                          <Layers className="mx-auto h-8 w-8 text-slate-400 mb-2" />
                          <p className="text-sm font-semibold text-slate-800">
                            No batches match this filter
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            Try clearing your search or switching status filter back to All.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setBatchSearch('');
                              setBatchProviderFilter('all');
                              setBatchStatusFilter('all');
                            }}
                            className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Reset Filters
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden bg-white">
                          {filteredBatchesList.map((course) => {
                            const isHidden = Boolean(course.isHidden);
                            const isPinned = overview.pinnedCourses.includes(course.courseName);
                            return (
                              <div
                                key={course.id}
                                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 transition-colors ${
                                  isHidden
                                    ? 'bg-red-50/40 hover:bg-red-50/70'
                                    : 'bg-white hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                                    <span className="uppercase font-sans font-semibold text-slate-700">
                                      {course.provider}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{course.subjectCount} Subjects</span>
                                    {course.lectureCount > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{course.lectureCount} Classes</span>
                                      </>
                                    )}
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className={`font-sans font-semibold ${
                                        isHidden ? 'text-red-600' : 'text-emerald-700'
                                      }`}
                                    >
                                      {isHidden ? 'Hidden' : 'Visible'}
                                    </span>
                                  </div>

                                  <h3
                                    className={`text-sm font-semibold mt-0.5 truncate ${
                                      isHidden ? 'text-slate-500 line-through' : 'text-slate-900'
                                    }`}
                                    title={course.courseName}
                                  >
                                    {course.courseName}
                                  </h3>
                                </div>

                                {/* Clear One-Click Controls */}
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleBatchPinToggle(course.courseName)}
                                    aria-label={
                                      isPinned
                                        ? `Unpin ${course.courseName}`
                                        : `Pin ${course.courseName}`
                                    }
                                    aria-pressed={isPinned}
                                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 min-h-[42px] text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                                      isPinned
                                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                    }`}
                                  >
                                    <Pin className="h-3.5 w-3.5" />
                                    <span>{isPinned ? 'Pinned' : 'Pin'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={!isHidden}
                                    aria-label={
                                      isHidden
                                        ? `Show batch ${course.courseName}`
                                        : `Hide batch ${course.courseName}`
                                    }
                                    disabled={togglingId === course.id}
                                    onClick={() => handleToggleBatchVisibility(course)}
                                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 min-h-[42px] min-w-[120px] text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                                      isHidden
                                        ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                        : 'bg-white border-slate-300 text-slate-800 hover:bg-red-50 hover:border-red-300 hover:text-red-700'
                                    }`}
                                  >
                                    {isHidden ? (
                                      <>
                                        <Eye className="h-3.5 w-3.5" />
                                        <span>Show Batch</span>
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className="h-3.5 w-3.5" />
                                        <span>Hide Batch</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. SAVE LINKS VAULT (INDEPENDENT FROM SAHUKGS) */}
                  {activeTab === 'vault' && (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-lg font-bold text-slate-900">
                              Independent Save Links Vault
                            </h2>
                            <span
                              className={`text-xs font-semibold ${
                                vaultData?.independentMode !== false
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              ·{' '}
                              {vaultData?.independentMode !== false
                                ? 'Self-Hosted Mode ON'
                                : 'External Sync ON'}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            Save Unlisted YouTube and Direct Server links directly inside your site with backup & live link checks.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={handleToggleIndependentMode}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 min-h-[42px] text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                            vaultData?.independentMode !== false
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                          }`}
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>
                            {vaultData?.independentMode !== false
                              ? 'Independent Mode: ON'
                              : 'Enable Independent Mode'}
                          </span>
                        </button>
                      </div>

                      {/* Clean Single-Elevation Metric Strip */}
                      {vaultData?.stats && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/60">
                          <div className="p-3.5">
                            <div className="text-xs text-slate-500">Unlisted YouTube</div>
                            <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                              {vaultData.stats.workingYoutubeVideos}
                            </div>
                          </div>
                          <div className="p-3.5">
                            <div className="text-xs text-slate-500">Direct Server Streams</div>
                            <div className="text-lg font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                              {vaultData.stats.workingDirectServerVideos}
                            </div>
                          </div>
                          <div className="p-3.5">
                            <div className="text-xs text-slate-500">Saved Custom Links</div>
                            <div className="text-lg font-bold font-mono tabular-nums text-indigo-700 mt-0.5">
                              {vaultData.stats.customSavedCount}
                            </div>
                          </div>
                          <div className="p-3.5">
                            <div className="text-xs text-slate-500">PDF Handouts / Notes</div>
                            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                              {vaultData.stats.totalNotesAndPdfs}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Maintenance & Backup Actions */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleRunCleanupDeadLinks}
                          disabled={cleaningLinks}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {cleaningLinks ? (
                            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wrench className="h-3.5 w-3.5" />
                          )}
                          <span>Clean Non-Working Links</span>
                        </button>

                        <a
                          href="/api/admin/vault/export"
                          download
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 min-h-[42px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5 text-blue-600" />
                          <span>Export Vault Backup (.json)</span>
                        </a>

                        <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 min-h-[42px] text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                          <Upload className="h-3.5 w-3.5 text-emerald-600" />
                          <span>{importingJson ? 'Importing...' : 'Import Backup (.json)'}</span>
                          <input
                            type="file"
                            accept=".json,application/json"
                            onChange={handleImportBackupFile}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {/* Save Link Form */}
                      <form
                        onSubmit={handleAddSubmit}
                        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              Save Unlisted YouTube & Direct Server Links
                            </h3>
                            <p className="text-xs text-slate-500">
                              Add to any existing batch or create your own batch and subject.
                            </p>
                          </div>
                          <div className="inline-flex rounded-xl bg-slate-100 p-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setVaultSaveMode('single')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                vaultSaveMode === 'single'
                                  ? 'bg-white text-blue-600 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Single Lecture
                            </button>
                            <button
                              type="button"
                              onClick={() => setVaultSaveMode('bulk')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                vaultSaveMode === 'bulk'
                                  ? 'bg-white text-blue-600 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Bulk Paste Links
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor="vault-batch-input"
                              className="block text-xs font-semibold text-slate-700 mb-1"
                            >
                              Batch / Course Name
                            </label>
                            <input
                              id="vault-batch-input"
                              type="text"
                              list="vault-existing-batches"
                              required
                              value={courseName}
                              onChange={(e) => setCourseName(e.target.value)}
                              placeholder="e.g. NCERT Foundation Batch or My Batch"
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                            />
                            <datalist id="vault-existing-batches">
                              {(overview?.courses || []).map((c) => (
                                <option key={c.id} value={c.courseName} />
                              ))}
                            </datalist>
                          </div>

                          <div>
                            <label
                              htmlFor="vault-folder-input"
                              className="block text-xs font-semibold text-slate-700 mb-1"
                            >
                              Subject / Folder Name
                            </label>
                            <input
                              id="vault-folder-input"
                              type="text"
                              list="vault-existing-folders"
                              required
                              value={folderName}
                              onChange={(e) => setFolderName(e.target.value)}
                              placeholder="e.g. Polity by Karan Sir"
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                            />
                            <datalist id="vault-existing-folders">
                              {(
                                overview?.courses.find(
                                  (c) =>
                                    c.courseName.trim().toLowerCase() ===
                                    courseName.trim().toLowerCase()
                                )?.folders || []
                              ).map((f) => (
                                <option key={f.folderKey} value={f.folderName} />
                              ))}
                            </datalist>
                          </div>
                        </div>

                        {vaultSaveMode === 'single' ? (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="sm:col-span-2">
                                <label
                                  htmlFor="vault-item-title"
                                  className="block text-xs font-semibold text-slate-700 mb-1"
                                >
                                  Lecture / PDF Title
                                </label>
                                <input
                                  id="vault-item-title"
                                  type="text"
                                  required
                                  value={itemName}
                                  onChange={(e) => setItemName(e.target.value)}
                                  placeholder="e.g. Lecture 01 || Constitution Basics"
                                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="vault-item-type"
                                  className="block text-xs font-semibold text-slate-700 mb-1"
                                >
                                  Item Type
                                </label>
                                <select
                                  id="vault-item-type"
                                  value={itemType}
                                  onChange={(e) =>
                                    setItemType(e.target.value as 'video' | 'note')
                                  }
                                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white"
                                >
                                  <option value="video">Video Lecture</option>
                                  <option value="note">PDF Note Only (Notes Tab)</option>
                                </select>
                              </div>
                            </div>

                            {itemType === 'video' && (
                              <>
                                <div>
                                  <label
                                    htmlFor="vault-yt-url"
                                    className="block text-xs font-semibold text-slate-700 mb-1"
                                  >
                                    Unlisted YouTube Link
                                  </label>
                                  <div className="flex gap-2">
                                    <input
                                      id="vault-yt-url"
                                      type="text"
                                      value={videoLink}
                                      onChange={(e) => setVideoLink(e.target.value)}
                                      placeholder="https://youtu.be/... or https://www.youtube.com/watch?v=..."
                                      className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleCheckSingleUrl('yt', videoLink)}
                                      disabled={!videoLink.trim() || checkingUrlField === 'yt'}
                                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 shrink-0 whitespace-nowrap"
                                    >
                                      {checkingUrlField === 'yt' ? (
                                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                                      )}
                                      <span>Check Link</span>
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <label
                                    htmlFor="vault-server-url"
                                    className="block text-xs font-semibold text-slate-700 mb-1"
                                  >
                                    Direct Server Stream URL (.m3u8 / .mp4)
                                  </label>
                                  <div className="flex gap-2">
                                    <input
                                      id="vault-server-url"
                                      type="text"
                                      value={videoLink2}
                                      onChange={(e) => setVideoLink2(e.target.value)}
                                      placeholder="https://cdn.example.com/lecture.m3u8 or .mp4"
                                      className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleCheckSingleUrl('server', videoLink2)}
                                      disabled={!videoLink2.trim() || checkingUrlField === 'server'}
                                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 shrink-0 whitespace-nowrap"
                                    >
                                      {checkingUrlField === 'server' ? (
                                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                                      )}
                                      <span>Check Server</span>
                                    </button>
                                  </div>
                                </div>
                              </>
                            )}

                            <div>
                              <label
                                htmlFor="vault-pdf-url"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                Class PDF Notes URL (Optional)
                              </label>
                              <div className="flex gap-2">
                                <input
                                  id="vault-pdf-url"
                                  type="text"
                                  value={pdfLink}
                                  onChange={(e) => setPdfLink(e.target.value)}
                                  placeholder="https://.../notes.pdf"
                                  className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCheckSingleUrl('pdf', pdfLink)}
                                  disabled={!pdfLink.trim() || checkingUrlField === 'pdf'}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 shrink-0 whitespace-nowrap"
                                >
                                  {checkingUrlField === 'pdf' ? (
                                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                                  )}
                                  <span>Check PDF</span>
                                </button>
                              </div>
                            </div>

                            {urlCheckFeedback && (
                              <div
                                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                                  urlCheckFeedback.ok
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : 'border-red-200 bg-red-50 text-red-700'
                                }`}
                              >
                                {urlCheckFeedback.message}
                              </div>
                            )}
                          </>
                        ) : (
                          <div>
                            <label
                              htmlFor="vault-bulk-textarea"
                              className="block text-xs font-semibold text-slate-700 mb-1"
                            >
                              Paste Multiple Unlisted YouTube / Direct Server Links (One per line)
                            </label>
                            <textarea
                              id="vault-bulk-textarea"
                              rows={5}
                              required
                              value={bulkLinksText}
                              onChange={(e) => setBulkLinksText(e.target.value)}
                              placeholder={
                                'Lecture 01 Intro | https://youtu.be/pR-XW770Ju0\nLecture 02 Polity | https://cdn.example.com/polity02.m3u8 | https://cdn.example.com/notes02.pdf'
                              }
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs sm:text-sm font-mono"
                            />
                            <p className="text-xs text-slate-500 mt-1">
                              Format: Title | Video Link | Optional PDF Link (one entry per line).
                            </p>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={submitting}
                          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          <PlusCircle className="h-4 w-4" />
                          <span>
                            {submitting
                              ? 'Saving to Site Vault...'
                              : vaultSaveMode === 'bulk'
                              ? 'Save All Links to Site'
                              : 'Save Permanently in Site'}
                          </span>
                        </button>
                      </form>

                      {/* Saved Links List */}
                      <div className="space-y-3">
                        <h3 className="text-sm font-bold text-slate-900">
                          Your Independently Saved Links ({vaultData?.savedItems.length || 0})
                        </h3>

                        {!vaultData || vaultData.savedItems.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-6 text-center text-xs text-slate-500">
                            No custom links saved yet. Use the form above to permanently save Unlisted YouTube or Direct Server links.
                          </div>
                        ) : (
                          <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 bg-white overflow-hidden">
                            {vaultData.savedItems.map((entry, idx) => {
                              const hasYt = Boolean(
                                entry.item.videoLink &&
                                  (entry.item.videoLink.includes('youtu') ||
                                    entry.item.videoLink.length === 11)
                              );
                              const hasServer = Boolean(
                                entry.item.videoLink2 ||
                                  (entry.item.videoLink && !hasYt && entry.item.type !== 'note')
                              );
                              return (
                                <div
                                  key={`${entry.folderKey}_${entry.item.kgsId || idx}`}
                                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                      <span className="font-semibold text-blue-600">
                                        {entry.courseName}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{entry.folderName}</span>
                                      {hasYt && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-red-700 font-semibold">
                                            Unlisted YouTube
                                          </span>
                                        </>
                                      )}
                                      {hasServer && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-indigo-700 font-semibold">
                                            Direct Server
                                          </span>
                                        </>
                                      )}
                                      {entry.item.pdfLink && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-emerald-700 font-semibold">
                                            PDF Attached
                                          </span>
                                        </>
                                      )}
                                    </div>
                                    <h4 className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                                      {entry.item.name}
                                    </h4>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteVaultItem(
                                        entry.folderKey,
                                        entry.item.kgsId,
                                        entry.item.name
                                      )
                                    }
                                    aria-label={`Delete ${entry.item.name}`}
                                    title="Delete saved item"
                                    className="rounded-lg border border-slate-200 bg-white p-2 min-h-[38px] min-w-[38px] text-red-600 hover:bg-red-50 hover:border-red-200 shrink-0"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 3. KGS AUTO-SYNC */}
                  {activeTab === 'sync' && (
                    <div className="space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <Globe className="h-4 w-4 text-blue-600" />
                            <h2 className="text-lg font-bold text-slate-900">
                              KGS Batch Sync
                            </h2>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                            Manually track or sync KGS batches when needed.
                            {lastSyncAt
                              ? ` Last checked: ${new Date(lastSyncAt).toLocaleTimeString()}`
                              : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSyncKgs()}
                          disabled={syncingKgs}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 shrink-0 whitespace-nowrap"
                        >
                          <RefreshCw className={`h-4 w-4 ${syncingKgs ? 'animate-spin' : ''}`} />
                          <span>{syncingKgs ? 'Syncing...' : 'Sync Tracked Now'}</span>
                        </button>
                      </div>

                      <div className="inline-flex gap-1 p-1 bg-slate-100 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setSyncSubTab('tracked')}
                          className={`py-2 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            syncSubTab === 'tracked'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Tracked Batches ({trackedIds.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSyncSubTab('browse');
                            if (kgsCatalog.length === 0) loadKgsCatalogData(true);
                          }}
                          className={`py-2 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            syncSubTab === 'browse'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Browse Catalog ({kgsCatalog.length || 1143})
                        </button>
                      </div>

                      {syncSubTab === 'tracked' ? (
                        <div className="space-y-4">
                          <form
                            onSubmit={(e) => handleSyncKgs(e)}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
                          >
                            <div className="flex-1">
                              <label
                                htmlFor="kgs-sync-batch-id"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                KGS Batch ID
                              </label>
                              <input
                                id="kgs-sync-batch-id"
                                type="text"
                                value={syncBatchId}
                                onChange={(e) => setSyncBatchId(e.target.value)}
                                placeholder="e.g. 1285, 1265, 330"
                                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                              />
                            </div>
                            <div className="flex-1">
                              <label
                                htmlFor="kgs-sync-custom-title"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                Custom Title (Optional)
                              </label>
                              <input
                                id="kgs-sync-custom-title"
                                type="text"
                                value={syncCustomName}
                                onChange={(e) => setSyncCustomName(e.target.value)}
                                placeholder="Optional custom batch name"
                                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={syncingKgs || !syncBatchId.trim()}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 shrink-0 whitespace-nowrap"
                            >
                              <PlusCircle className="h-3.5 w-3.5" />
                              <span>Track & Sync</span>
                            </button>
                          </form>

                          <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 bg-white overflow-hidden">
                            {trackedIds.map((bId) => {
                              const catItem = catalogById.get(String(bId));
                              const matchedCourse = overview?.courses.find(
                                (c) => c.id === `sr_kgs_${bId}`
                              );
                              const customTitle = overview?.customBatchNames?.[String(bId)];
                              const displayTitle =
                                customTitle ||
                                matchedCourse?.courseName ||
                                catItem?.title ||
                                `KGS Batch #${bId}`;

                              return (
                                <div
                                  key={bId}
                                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
                                      <span className="font-semibold text-blue-600">#{bId}</span>
                                      {matchedCourse && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>{matchedCourse.lectureCount} Classes</span>
                                        </>
                                      )}
                                    </div>
                                    <h4 className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                                      {displayTitle}
                                    </h4>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleSyncKgs(undefined, String(bId))}
                                      disabled={syncingKgs}
                                      aria-label={`Sync Batch #${bId}`}
                                      className="rounded-lg border border-slate-200 bg-white p-2 min-h-[38px] min-w-[38px] text-slate-700 hover:bg-slate-100"
                                    >
                                      <RefreshCw
                                        className={`h-4 w-4 ${
                                          syncingBatchId === String(bId) ? 'animate-spin' : ''
                                        }`}
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUntrackBatch(String(bId))}
                                      aria-label={`Untrack Batch #${bId}`}
                                      className="rounded-lg border border-slate-200 bg-white p-2 min-h-[38px] min-w-[38px] text-red-600 hover:bg-red-50"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="relative">
                            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              aria-label="Search KGS catalog"
                              value={catalogSearch}
                              onChange={(e) => setCatalogSearch(e.target.value)}
                              placeholder="Search any KGS batch..."
                              className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 text-sm"
                            />
                          </div>

                          {catalogLoading && kgsCatalog.length === 0 ? (
                            <div className="flex items-center justify-center py-10 text-xs text-slate-500 gap-2">
                              <LoaderCircle className="h-5 w-5 animate-spin text-blue-600" />
                              <span>Loading KGS batch catalog...</span>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 bg-white overflow-hidden">
                              {filteredCatalog.map((item) => {
                                const idStr = String(item.id);
                                const isTracked = trackedIds.includes(idStr);
                                const isThisSyncing = syncingBatchId === idStr;

                                return (
                                  <div
                                    key={idStr}
                                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-mono text-slate-500">
                                        KGS #{idStr}
                                      </div>
                                      <h4 className="text-sm font-semibold text-slate-900 truncate">
                                        {item.title}
                                      </h4>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => handleSyncKgs(undefined, idStr)}
                                      disabled={syncingKgs}
                                      className={`px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold shrink-0 whitespace-nowrap transition-colors ${
                                        isTracked
                                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                                          : 'bg-blue-600 text-white hover:bg-blue-700'
                                      }`}
                                    >
                                      {isThisSyncing
                                        ? 'Syncing...'
                                        : isTracked
                                        ? 'Tracked'
                                        : 'Track & Sync'}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4. WEBSITE LOCK */}
                  {activeTab === 'sitelock' && (
                    <div className="max-w-lg space-y-5">
                      <div className="border-b border-slate-200 pb-4">
                        <h2 className="text-lg font-bold text-slate-900">Website Lock Code</h2>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          {lockEnabled
                            ? `Site access requires code "${lockCode}".`
                            : 'Protect your entire portal behind an entry code when needed.'}
                        </p>
                      </div>

                      <form onSubmit={(e) => handleSaveSiteLockForm(e)} className="space-y-4">
                        <div>
                          <label
                            htmlFor="site-lock-code-input"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            Access Code
                          </label>
                          <input
                            id="site-lock-code-input"
                            type="text"
                            value={lockCode}
                            onChange={(e) => setLockCode(e.target.value)}
                            placeholder="Enter code (e.g. 7788)..."
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                          />
                        </div>

                        <label
                          htmlFor="site-lock-toggle"
                          className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 cursor-pointer"
                        >
                          <div>
                            <span className="text-xs font-semibold text-slate-900 block">
                              Require Code on Entry
                            </span>
                            <span className="text-xs text-slate-500">
                              Visitors must enter this code before viewing batches
                            </span>
                          </div>
                          <input
                            id="site-lock-toggle"
                            type="checkbox"
                            checked={lockEnabled}
                            onChange={(e) => setLockEnabled(e.target.checked)}
                            className="h-5 w-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                        </label>

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <button
                            type="submit"
                            disabled={savingLock}
                            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Lock className="h-4 w-4" />
                            <span>{savingLock ? 'Saving...' : 'Save Lock Settings'}</span>
                          </button>

                          {lockEnabled && (
                            <button
                              type="button"
                              onClick={() => handleSaveSiteLockForm(undefined, false)}
                              disabled={savingLock}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Unlock className="h-4 w-4" />
                              <span>Unlock Website</span>
                            </button>
                          )}
                        </div>
                      </form>
                    </div>
                  )}

                  {/* 5. PORTAL BRANDING */}
                  {activeTab === 'branding' && (
                    <div className="max-w-lg space-y-5">
                      <div className="border-b border-slate-200 pb-4">
                        <h2 className="text-lg font-bold text-slate-900">Portal Branding</h2>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          Update the site title and tagline shown across your header and footer.
                        </p>
                      </div>

                      <form onSubmit={handleSaveBranding} className="space-y-4">
                        <div>
                          <label
                            htmlFor="branding-app-name"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            Portal Brand Title
                          </label>
                          <input
                            id="branding-app-name"
                            type="text"
                            value={appName}
                            onChange={(e) => setAppName(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="branding-tagline"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            Portal Tagline
                          </label>
                          <input
                            id="branding-tagline"
                            type="text"
                            value={tagline}
                            onChange={(e) => setTagline(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                        >
                          <Check className="h-4 w-4" />
                          <span>Save Branding</span>
                        </button>
                      </form>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
