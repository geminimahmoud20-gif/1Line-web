import { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { persistDemands } from '../utils/demandStorage';
import { MEGA_PROJECTS, tagDemoProject } from '../data/projectsData';
import { INITIAL_LEADS } from '../data/mockData';
import { DEMO_PROPERTIES, DEMO_DEMANDS, tagDemoProperty, tagDemoDemand, isRealItem } from '../data/demoData';

const CATALOG_LIVE_KEY = 'oneline_catalog_live';
const SYNC_ISSUES_KEY = 'oneline_property_sync_issues';
const readCatalogLive = () => {
  try { return localStorage.getItem(CATALOG_LIVE_KEY) === '1'; } catch { return false; }
};
import {
  saveLead,
  subscribeToLeads,
  searchLeads,
  subscribeToDemands,
  subscribeToPublicDemands,
  isFirebaseActive,
  updateLeadField,
  deleteLeads,
  saveDemand,
  updateDemandStatus,
  deleteDemandDoc,
  subscribeToCatalog,
  upsertCatalogItem,
  patchCatalogItem,
  stampSubmitter,
  upsertCatalogItems,
  currentApprover,
  currentLeadManager,
  importLeads,
  fetchLeadById,
  deleteCatalogItem,
  syncPendingLeads,
  subscribeToSettings,
  logAuditEvent
} from '../firebaseLazy';
import { playNotificationChime } from '../utils/notificationHub';
import { sanitizeObject, normalizePhoneNumber } from '../utils/securityShield';
import { withoutContactFields } from '../utils/leadContactFields';
import { identifyVisitor, getCurrentSessionJourney, getAttributionData, getFirstTouch } from '../utils/visitorTracker';
import { isPersonValue } from '../utils/assignees';
import { routeLeadAutomatically } from '../utils/leadRoutingEngine';
import { foldIncomingLead } from '../utils/dedupePlan';
import { isRecordArray, readStoredJson, rememberMyDemand } from '../utils/browserStorage';
import { normalizeAreaKey } from '../utils/areasData';
import { statusStamp } from '../utils/propertyStatus';
import { enqueuePendingLead, pendingLeadCount } from '../utils/leadQueue';
import { isLocked, isOfflineReady } from '../utils/offlineSession';
import { track, propertyFacts, analyticsVisitorId } from '../utils/analytics';
import { requestDocId } from '../utils/requestId';
import { fetchPublicCatalog, mergeCatalog, PUBLIC_CATALOG_REFRESH_MS, PUBLIC_CATALOG_RETRY_MS } from '../utils/publicCatalog';
import { applySiteSettings, SITE_SETTINGS_KEY } from '../utils/siteSettings';
import { applyDevelopers } from '../utils/developers';
import { usePreferences } from './PreferencesContext';
import { demandEditStamp } from '../utils/publishApproval';
import { stageHistoryAfter, initialStageHistory } from '../utils/stageHistory';
import { changeEntry } from '../utils/leadChangeLog';
import { getActorName, getActorUid, visitFieldsOf } from '../utils/actorName';
import { checkStageChange } from '../utils/stageGate';
import { assignmentEvent, propertyEditEvent } from '../utils/auditEvents';
import { useUIModal } from './UIModalContext';
import { conflictText } from '../utils/leadSave';
import { tidyListing } from '../utils/listingSpelling';
import { findPotentialDuplicateListing, listingDiffPatch } from '../utils/listingDedupe';
import { isAccountLead, isListedOnSite } from '../utils/crmLeadViews';
import { listingCreatedLeadPatch, initialStatusFor } from '../utils/leadPipeline';
import { loadAssignedAgentMap } from '../services/propertyPrivate';

// ── Browser cache of leads/demands ───────────────────────────────────────────
// The cache keeps only what this device created (a visitor's own requests, offline drafts).
// Leads that came from Firestore (_cloud, set by the snapshot below) are CRM data with client contacts: they live in
// memory only and are dropped on sign-out, so a shared computer keeps no client list.
const SAMPLE_LEAD_IDS = new Set(INITIAL_LEADS.map((l) => String(l.id)));
const LEAD_CACHE_VERSION_KEY = 'oneline_crm_leads_v';
const LEAD_CACHE_VERSION = '2';
const isCloudLead = (l) => Boolean(l?._cloud);
const persistLeads = (list) => {
  try {
    localStorage.setItem('oneline_crm_leads', JSON.stringify(list.filter((l) => !isCloudLead(l))));
    localStorage.setItem(LEAD_CACHE_VERSION_KEY, LEAD_CACHE_VERSION);
  } catch { /* storage full or blocked — cloud copy is the source of truth */ }
};
// Caches written before v2 may hold a whole CRM client list; they can't be told apart from a
// visitor's own requests, so they are discarded once.
const readLeadCache = () => {
  try {
    if (localStorage.getItem(LEAD_CACHE_VERSION_KEY) !== LEAD_CACHE_VERSION) {
      localStorage.removeItem('oneline_crm_leads');
      localStorage.setItem(LEAD_CACHE_VERSION_KEY, LEAD_CACHE_VERSION);
      return [];
    }
  } catch { return []; }
  return readStoredJson('oneline_crm_leads', [], isRecordArray);
};
const PropertiesContext = createContext(null);

const LEADS_PAGE = 150;

export function PropertiesProvider({ children }) {
  const { lang, soundEnabled } = usePreferences();
  const { triggerToast } = useUIModal();

  // Properties State
  // Demo listings (isDemo) only fill an empty catalog. Once the real catalog has loaded on this
  // device (CATALOG_LIVE_KEY), demos are never re-added — and the cloud snapshot prunes them.
  const [properties, setProperties] = useState(() => {
    const catalogLive = readCatalogLive();
    const stored = readStoredJson('oneline_properties', DEMO_PROPERTIES, isRecordArray);
    if (Array.isArray(stored) && stored.length > 0) {
      const validStored = stored.filter(p => p && typeof p === 'object' && p.id).map(tagDemoProperty);
      if (catalogLive) {
        const realOnly = validStored.filter(isRealItem);
        return realOnly.length > 0 ? realOnly : validStored;
      }
      const existingIds = new Set(validStored.map(p => String(p.id)));
      const missing = DEMO_PROPERTIES.filter(p => !existingIds.has(String(p.id)));
      return missing.length > 0 ? [...validStored, ...missing] : (validStored.length > 0 ? validStored : DEMO_PROPERTIES);
    }
    return DEMO_PROPERTIES;
  });

  // Synced after each render; handlers also set it immediately so back-to-back updates see each other
  const propertiesRef = useRef(properties);
  useEffect(() => { propertiesRef.current = properties; }, [properties]);

  // Which listings have their own responsible agent (property_private, staff only): a new lead about
  // that unit routes straight to them, bypassing the usual auto-routing tiers.
  const assignedAgentMapRef = useRef(new Map());
  useEffect(() => {
    let alive = true;
    loadAssignedAgentMap().then((m) => { if (alive && m) assignedAgentMapRef.current = m; });
    return () => { alive = false; };
  }, []);

  const persistProperties = (list) => {
    try { localStorage.setItem('oneline_properties', JSON.stringify(list)); } catch { /* quota / private mode */ }
  };

  // Listings saved here but not in the database: { [id]: reason }. Shown on the CRM row with a
  // retry, so a refused write isn't only a toast that disappears.
  const [syncIssues, setSyncIssues] = useState(() => {
    const v = readStoredJson(SYNC_ISSUES_KEY, {}, (x) => x && typeof x === 'object' && !Array.isArray(x));
    return v && typeof v === 'object' ? v : {};
  });
  const markSync = useCallback((id, reason) => {
    if (id === undefined || id === null) return;
    setSyncIssues((prev) => {
      const key = String(id);
      if (!reason && !(key in prev)) return prev;
      if (reason && prev[key] === reason) return prev;
      const next = { ...prev };
      if (reason) next[key] = reason; else delete next[key];
      try { localStorage.setItem(SYNC_ISSUES_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);

  // The approval stamp the cloud save added (src/utils/publishApproval.js), copied onto this
  // device's copy so the CRM shows «بانتظار موافقة المدير العام» right away
  const applyApproval = useCallback((collectionName, saved) => {
    if (!saved?.id) return;
    const keys = ['approval', 'submittedAt', 'approvedAt', 'rejectedAt'];
    const fields = Object.fromEntries(keys.filter((k) => k in saved).map((k) => [k, saved[k]]));
    const mapOne = (p) => (String(p.id) === String(saved.id) ? { ...p, ...fields } : p);
    if (collectionName !== 'properties') return; // projects: see withProjectApproval
    setProperties((prev) => {
      const updated = prev.map(mapOne);
      try { localStorage.setItem('oneline_properties', JSON.stringify(updated)); } catch { /* quota / private mode */ }
      return updated;
    });
  }, []);

  // Cloud write results → one honest toast. Local state is already updated, so the UI never waits.
  const reportCatalogSync = useCallback((promise, id, collectionName = 'properties') => {
    Promise.resolve(promise).then((res) => {
      if (collectionName === 'properties') markSync(id, res?.ok ? null : (res?.reason || 'error'));
      if (res?.ok) {
        if (res.item) applyApproval(collectionName, res.item);
        if (res.item?.approval === 'pending') {
          triggerToast(lang === 'ar'
            ? 'اتحفظ، وهيظهر على الموقع بعد موافقة المدير العام'
            : 'Saved. It goes on the site once the general manager approves it', 'info');
        }
        return;
      }
      const isAr = lang === 'ar';
      if (res?.reason === 'too-large' && collectionName === 'properties') {
        const filtered = propertiesRef.current.filter((p) => String(p.id) !== String(id));
        propertiesRef.current = filtered;
        setProperties(filtered);
        persistProperties(filtered);
      }
      const msg = res?.reason === 'too-large'
        ? (isAr ? 'لم يُحفظ على السحابة: حجم البيانات/الصور المضمّنة أكبر من الحد المسموح (1MB). تم إلغاء التسجيل المحلي؛ ارفع الصور كروابط أو قلل حجمها.' : 'Not saved: item exceeds 1MB Firestore limit. Local record reverted.')
        : res?.reason === 'permission-denied'
          ? (isAr ? 'تم الحفظ على هذا الجهاز فقط — حسابك لا يملك صلاحية النشر السحابي.' : 'Saved on this device only — no cloud permission.')
          : (isAr ? 'تم الحفظ على هذا الجهاز فقط — تعذّر النشر السحابي، أعد المحاولة عند توفر الاتصال.' : 'Saved on this device only — cloud sync failed.');
      triggerToast(msg, 'error');
    }).catch(() => {});
  }, [lang, triggerToast, markSync, applyApproval]);

  const ownerListedRef = useRef(() => {}); // set below, once the clients' own save exists
  const handleUpdateProperty = useCallback((id, updatedData) => {
    const current = propertiesRef.current.find((p) => String(p.id) === String(id));
    if (!current) return;
    const patch = { ...updatedData, ...statusStamp(current, updatedData) };
    const merged = { ...current, ...patch };
    const updated = propertiesRef.current.map((p) => (String(p.id) === String(id) ? merged : p));
    propertiesRef.current = updated; // back-to-back updates (slot reordering) must see each other
    setProperties(updated);
    persistProperties(updated);
    const edit = propertyEditEvent(current, patch);
    if (edit) logAuditEvent(edit).catch(() => {});
    reportCatalogSync(patchCatalogItem('properties', id, patch, merged), id);
    if (!isListedOnSite(current) && isListedOnSite(merged)) ownerListedRef.current(merged);
  }, [reportCatalogSync]);

  /** Sends this device's copy of a listing again (after a refused or offline save) */
  const retryPropertySync = useCallback((id) => {
    const item = propertiesRef.current.find((p) => String(p.id) === String(id));
    if (item) reportCatalogSync(upsertCatalogItem('properties', item), item.id);
  }, [reportCatalogSync]);

  /** Drops a listing that only ever existed on this device (the database is not touched) */
  const discardLocalProperty = useCallback((id) => {
    const updated = propertiesRef.current.filter((p) => String(p.id) !== String(id));
    propertiesRef.current = updated;
    setProperties(updated);
    persistProperties(updated);
    markSync(id, null);
  }, [markSync]);

  /**
   * File import: new and updated properties in one go (one batched cloud write, one result).
   * items: full property objects; an id that exists is replaced by the merged version.
   * Resolves to the cloud result so the import screen can report it.
   */
  const handleImportProperties = useCallback(async (items = []) => {
    const byId = new Map(propertiesRef.current.map((p) => [String(p.id), p]));
    const merged = items.map((item) => ({ ...(byId.get(String(item.id)) || {}), ...item, isDemo: false }));
    const changed = new Set(merged.map((p) => String(p.id)));
    const updated = [...merged.filter((p) => !byId.has(String(p.id))), ...propertiesRef.current.map((p) => (changed.has(String(p.id)) ? merged.find((m) => String(m.id) === String(p.id)) : p))];
    propertiesRef.current = updated;
    setProperties(updated);
    persistProperties(updated);
    return upsertCatalogItems('properties', merged);
  }, []);

  const handleDeleteProperty = useCallback((id) => {
    const updated = propertiesRef.current.filter((p) => p.id !== id);
    propertiesRef.current = updated; // back-to-back updates (slot reordering) must see each other
    setProperties(updated);
    persistProperties(updated);
    // Only bundled samples need a tombstone to stay gone; everything else is deleted outright
    const isSample = DEMO_PROPERTIES.some((p) => String(p.id) === String(id));
    reportCatalogSync(deleteCatalogItem('properties', id, { keepTombstone: isSample }));
  }, [reportCatalogSync]);

  // Mega Projects State
  const [projects, setProjects] = useState(() => {
    const stored = readStoredJson('oneline_mega_projects', MEGA_PROJECTS, isRecordArray);
    if (Array.isArray(stored) && stored.length > 0) {
      // Untouched sample copies saved earlier are refreshed to the current sample text; a sample
      // saved to the cloud from the CRM comes back as a real project (isDemo: false)
      const freshSample = new Map(MEGA_PROJECTS.map((p) => [String(p.id), p]));
      const validStored = stored
        .filter(p => p && typeof p === 'object' && p.id)
        .map((p) => (tagDemoProject(p).isDemo ? freshSample.get(String(p.id)) || p : p));
      const existingIds = new Set(validStored.map(p => p.id));
      const missing = MEGA_PROJECTS.filter(p => p && !existingIds.has(p.id));
      if (missing.length > 0) {
        const merged = [...validStored, ...missing];
        try { localStorage.setItem('oneline_mega_projects', JSON.stringify(merged)); } catch { /* storage unavailable */ }
        return merged;
      }
      return validStored.length > 0 ? validStored : MEGA_PROJECTS;
    }
    return MEGA_PROJECTS;
  });

  const projectsRef = useRef(projects);
  useEffect(() => { projectsRef.current = projects; }, [projects]);

  const persistProjects = (list) => {
    try { localStorage.setItem('oneline_mega_projects', JSON.stringify(list)); } catch { /* quota / private mode */ }
  };
  // Same as applyApproval, for projects (declared after their state)
  const withProjectApproval = useCallback((promise) => Promise.resolve(promise).then((res) => {
    const saved = res?.item;
    if (saved?.id) {
      setProjects((prev) => {
        const updated = prev.map((p) => (String(p.id) === String(saved.id)
          ? { ...p, approval: saved.approval, submittedAt: saved.submittedAt, approvedAt: saved.approvedAt, rejectedAt: saved.rejectedAt }
          : p));
        try { localStorage.setItem('oneline_mega_projects', JSON.stringify(updated)); } catch { /* quota / private mode */ }
        return updated;
      });
    }
    return res;
  }), []);

  const handleAddProject = useCallback((newProj) => {
    const updated = [newProj, ...projectsRef.current];
    projectsRef.current = updated;
    setProjects(updated);
    persistProjects(updated);
    reportCatalogSync(withProjectApproval(upsertCatalogItem('projects', newProj)), newProj.id, 'projects');
    triggerToast(lang === 'ar' ? 'تم إضافة المشروع' : 'Project added', 'success');
  }, [lang, triggerToast, reportCatalogSync, withProjectApproval]);

  const handleUpdateProject = useCallback((id, updatedData) => {
    const current = projectsRef.current.find((p) => p.id === id);
    if (!current) return;
    const merged = { ...current, ...updatedData };
    const updated = projectsRef.current.map((p) => (p.id === id ? merged : p));
    projectsRef.current = updated;
    setProjects(updated);
    persistProjects(updated);
    reportCatalogSync(withProjectApproval(upsertCatalogItem('projects', merged)), id, 'projects');
    triggerToast(lang === 'ar' ? 'تم تحديث بيانات المشروع' : 'Project updated', 'success');
  }, [lang, triggerToast, reportCatalogSync, withProjectApproval]);

  const handleDeleteProject = useCallback((id) => {
    const updated = projectsRef.current.filter((p) => p.id !== id);
    projectsRef.current = updated;
    setProjects(updated);
    persistProjects(updated);
    const isSample = MEGA_PROJECTS.some((p) => String(p.id) === String(id));
    reportCatalogSync(deleteCatalogItem('projects', id, { keepTombstone: isSample }));
    triggerToast(lang === 'ar' ? 'تم حذف المشروع' : 'Project deleted', 'info');
  }, [lang, triggerToast, reportCatalogSync]);

  // Cloud catalog: cloud docs override the bundled seed by id, tombstones remove items,
  // cloud-only items (added in the CRM) go first. Visitors read the shared CDN copy
  // (/api/catalog, no Firestore reads per visit); the CRM asks for the live listener.
  const [liveCatalog, setLiveCatalog] = useState(false);
  // Set once the demands state exists (below): hands the cached public demands to it
  const applyPublicDemandsRef = useRef(null);
  // Listing ids the live listener says the database holds (null until it has answered)
  const [cloudPropertyIds, setCloudPropertyIds] = useState(null);
  // Set when the CRM's full live listener is denied (e.g. stale/missing staff permissions): the
  // screen keeps showing whatever it had cached instead of every unit, with nothing to say why.
  const [catalogLiveError, setCatalogLiveError] = useState(false);
  const requestLiveCatalog = useCallback(() => setLiveCatalog(true), []);
  useEffect(() => {
    // pruneDemos: once the database holds real items of this kind, the bundled samples go away.
    // markLive: remember it for the next visit (listings only: the first paint reads it).
    const applyCloud = (setter, storageKey, pruneDemos = false, markLive = pruneDemos) => (cloudDocs, { complete = false } = {}) => {
      if (!Array.isArray(cloudDocs) || cloudDocs.length === 0) return;
      const liveDocs = cloudDocs.filter((d) => !d.deleted);
      if (markLive && liveDocs.length > 0) {
        try { localStorage.setItem(CATALOG_LIVE_KEY, '1'); } catch { /* storage unavailable */ }
      }
      setter((prev) => {
        const next = mergeCatalog(prev, cloudDocs, { pruneDemos, complete });
        try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
        return next;
      });
    };
    const applyProperties = applyCloud(setProperties, 'oneline_properties', true);
    // Sample projects used to stay next to real ones until each was deleted by hand
    const applyProjects = applyCloud(setProjects, 'oneline_mega_projects', true, false);
    let unsubs = [];
    // siteOnly: a visitor whose /api/catalog failed reads the listings on the site straight from
    // the database (all a visitor may read); the CRM's live listener reads everything
    const goLive = (siteOnly = false) => {
      unsubs = [
        subscribeToCatalog('properties', (docs) => {
          setCatalogLiveError(false);
          applyProperties(docs);
          if (Array.isArray(docs)) setCloudPropertyIds(new Set(docs.filter((d) => !d.deleted).map((d) => String(d.id))));
        }, { siteOnly, onError: () => { if (!siteOnly) setCatalogLiveError(true); } }),
        subscribeToCatalog('projects', applyProjects),
        // The site settings travel with the cached catalog; without it (CRM, local dev) read them directly
        subscribeToSettings(SITE_SETTINGS_KEY, applySiteSettings)
      ];
    };
    if (liveCatalog) {
      goLive();
      return () => unsubs.forEach((u) => u?.());
    }
    let cancelled = false;
    let retry = null;
    const load = () => fetchPublicCatalog().then((res) => {
      if (cancelled || unsubs.length) return;
      // The catalog could not answer: keep what this device already shows (its saved copy) and ask once more
      // in a minute. No direct database reads per visitor (see utils/publicCatalog).
      if (res?.failed) {
        if (!retry) retry = setTimeout(() => { retry = null; load(); }, PUBLIC_CATALOG_RETRY_MS);
        return;
      }
      if (!res) {
        goLive(true);
        // No cached copy to take the demands from: a visitor listens to the published ones directly
        unsubs.push(subscribeToPublicDemands((list) => applyPublicDemandsRef.current?.(list)));
        return;
      }
      applyProperties(res.properties, { complete: res.complete });
      applyProjects(res.projects);
      applySiteSettings(res.site);
      if (res.developers) applyDevelopers(res.developers);
      // Visitors read the published demands from the same cached copy (no listener per visit)
      if (Array.isArray(res.demands)) applyPublicDemandsRef.current?.(res.demands);
    });
    load();
    const timer = setInterval(() => {
      if (!unsubs.length && document.visibilityState === 'visible') load();
    }, PUBLIC_CATALOG_REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); clearTimeout(retry); unsubs.forEach((u) => u?.()); };
  }, [liveCatalog]);

  // Favorites State
  const [favorites, setFavorites] = useState(() => {
    const raw = readStoredJson('oneline_favorites', [], Array.isArray);
    return Array.isArray(raw) ? raw.filter(id => typeof id === 'string' || typeof id === 'number') : [];
  });

  const toggleFavorite = useCallback((propertyId) => {
    if (!favorites.includes(propertyId)) {
      track('favorite_added', propertyFacts(properties.find((p) => p.id === propertyId) || { id: propertyId }));
    }
    setFavorites((prev) => {
      const exists = prev.includes(propertyId);
      const updated = exists ? prev.filter((id) => id !== propertyId) : [...prev, propertyId];
      localStorage.setItem('oneline_favorites', JSON.stringify(updated));
      triggerToast(
        exists 
          ? (lang === 'ar' ? 'تمت الإزالة من المفضلة' : 'Removed from favorites')
          : (lang === 'ar' ? 'تمت الإضافة إلى المفضلة' : 'Saved to favorites'),
        'success'
      );
      return updated;
    });
  }, [lang, triggerToast, favorites, properties]);

  const clearFavorites = useCallback((silent = false) => {
    setFavorites([]);
    localStorage.removeItem('oneline_favorites');
    if (!silent) {
      triggerToast(lang === 'ar' ? 'تم مسح قائمة المفضلة' : 'Favorites cleared', 'info');
    }
  }, [lang, triggerToast]);

  const restoreFavorites = useCallback((newFavs = []) => {
    if (Array.isArray(newFavs)) {
      const sanitized = newFavs.filter(id => typeof id === 'string' || typeof id === 'number');
      setFavorites(sanitized);
      try {
        localStorage.setItem('oneline_favorites', JSON.stringify(sanitized));
      } catch { /* storage unavailable */ }
    }
  }, []);

  // Compare List State (Up to 4 properties)
  const [compareList, setCompareList] = useState([]);

  const toggleCompare = useCallback((property) => {
    setCompareList((prev) => {
      const exists = prev.some((p) => p.id === property.id);
      if (exists) {
        triggerToast(lang === 'ar' ? 'تمت الإزالة من قائمة المقارنة' : 'Removed from comparison', 'info');
        return prev.filter((p) => p.id !== property.id);
      }
      if (prev.length >= 4) {
        triggerToast(lang === 'ar' ? 'يمكنك مقارنة 4 عقارات كحد أقصى' : 'Max 4 properties for comparison', 'error');
        return prev;
      }
      triggerToast(lang === 'ar' ? 'تمت الإضافة إلى قائمة المقارنة' : 'Added to comparison', 'success');
      return [...prev, property];
    });
    if (!compareList.some((p) => p.id === property.id) && compareList.length < 4) track('compare_added', propertyFacts(property));
  }, [lang, triggerToast, compareList]);

  const addToCompare = useCallback((property) => {
    if (!compareList.some((p) => p.id === property.id) && compareList.length < 4) track('compare_added', propertyFacts(property));
    setCompareList((prev) => {
      if (prev.some((p) => p.id === property.id)) return prev;
      if (prev.length >= 4) {
        triggerToast(lang === 'ar' ? 'يمكنك مقارنة 4 عقارات كحد أقصى' : 'Max 4 properties for comparison', 'error');
        return prev;
      }
      triggerToast(lang === 'ar' ? 'تمت الإضافة إلى قائمة المقارنة' : 'Added to comparison', 'success');
      return [...prev, property];
    });
  }, [lang, triggerToast, compareList]);

  const removeCompare = useCallback((propertyId) => {
    setCompareList((prev) => prev.filter((p) => p.id !== propertyId));
  }, []);

  const clearCompare = useCallback(() => {
    setCompareList([]);
  }, []);

  // CRM Leads State
  const [leads, setLeads] = useState(() => {
    // Sample leads and cloud leads cached by older versions are dropped (see persistLeads)
    const cached = readLeadCache().filter((l) => l && typeof l === 'object' && !SAMPLE_LEAD_IDS.has(String(l.id)) && !isCloudLead(l));
    if (cached.length > 0) return cached;
    // In dev mode when offline or testing without cloud leads, populate INITIAL_LEADS so CRM deal flows can be tested
    if (import.meta.env?.DEV) return INITIAL_LEADS;
    return [];
  });
  const leadsRef = useRef(leads);
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  // Demands State
  const [demands, setDemands] = useState(() => {
    // Demo demands (isDemo) are labelled in the UI and excluded from counts/totals;
    // the first real snapshot from Firestore replaces them.
    const stored = readStoredJson('oneline_demands', DEMO_DEMANDS, isRecordArray);
    const valid = Array.isArray(stored) ? stored.filter(d => d && typeof d === 'object').map(tagDemoDemand) : DEMO_DEMANDS;
    return valid.length > 0 ? valid : DEMO_DEMANDS;
  });
  const demandsRef = useRef(demands);
  useEffect(() => { demandsRef.current = demands; }, [demands]);

  // Add New Lead Handler
  const handleAddNewLead = useCallback(async (leadData, extraData, sourceLabel) => {
    let rawLead = leadData;
    if (typeof leadData === 'string' && extraData && typeof extraData === 'object') {
      rawLead = {
        ...extraData,
        type: extraData.type || leadData,
        source: sourceLabel || extraData.source || 'Direct Entry'
      };
    }

    const cleanData = sanitizeObject(rawLead || leadData);
    const normalizedName = (cleanData.name || cleanData.clientName || '').trim();
    const rawPhone = cleanData.phone || cleanData.whatsapp || '';
    const rawWhatsapp = cleanData.whatsapp || cleanData.phone || '';
    const normalizedPropertyType = cleanData.propertyType || cleanData.details?.propertyType || cleanData.targetType || cleanData.type || 'residential';
    // No area picked stays empty: defaulting to New Sohag counted unknown leads there
    const rawArea = cleanData.area || cleanData.details?.area || cleanData.location || '';
    const normalizedArea = normalizeAreaKey(rawArea);

    const standardizedData = {
      ...cleanData,
      name: normalizedName || 'عميل مسجل',
      phone: rawPhone,
      whatsapp: rawWhatsapp,
      propertyType: normalizedPropertyType,
      area: normalizedArea,
      // Phones live in lead_contacts only; a form that copies its whole state into details must
      // not put them back on the lead, which read-only roles can see.
      details: {
        ...withoutContactFields(cleanData.details),
        propertyType: normalizedPropertyType,
        area: normalizedArea
      }
    };

    // A unit with its own assigned agent routes any interest in it straight to them, skipping the
    // usual VIP/commercial/geo/round-robin tiers (routeLeadAutomatically passes through a lead that
    // already has an owner).
    const interestPropertyId = standardizedData.propertyId || standardizedData.details?.propertyId;
    if (!standardizedData.assignedTo || standardizedData.assignedTo === 'Unassigned' || standardizedData.assignedTo === 'غير محدد') {
      const unitAgent = interestPropertyId ? assignedAgentMapRef.current.get(String(interestPropertyId)) : null;
      // One person (`user:<uid>`) is not a team: a client stored under it would show in nobody's queue
      if (unitAgent && !isPersonValue(unitAgent)) standardizedData.assignedTo = unitAgent;
    }

    const incomingPhone = normalizePhoneNumber(rawPhone || rawWhatsapp);
    const actorUid = getActorUid();
    if (!actorUid) identifyVisitor(standardizedData);
    const sessionJourney = getCurrentSessionJourney();

    if (soundEnabled) {
      playNotificationChime();
    }

    // Compute the lead synchronously from the latest list (a setState updater may run later,
    // which previously left finalLead null and skipped the cloud save).
    const buildNextLeads = (prev) => {
      let finalLead;
      let archivedOther = null;
      // Only a team member's list holds the CRM's clients
      const teamList = prev.some(isCloudLead);
      // A known phone with another OPEN request folds into it automatically (utils/dedupePlan.js:
      // foldIncomingLead) — the same safe merge staff already trigger by hand («دمج كل المكرر»),
      // just applied the moment the duplicate appears, instead of waiting for someone to notice.
      // A broker's own deal never folds: his number carries several open deals for different
      // clients at once, on purpose (src/utils/brokerFile.js), not a duplicate of one request.
      const previous = incomingPhone && !standardizedData.brokerId
        ? prev.find((l) => !l.brokerId && normalizePhoneNumber(l.phone || l.whatsapp) === incomingPhone)
        : null;
      const nowIso = new Date().toISOString();
      const attribution = getAttributionData();
      const { status: incomingStatus, ...restStandardized } = standardizedData;
      const startStatus = initialStatusFor(standardizedData.type);
      const effectiveStatus = (incomingStatus && incomingStatus !== 'new') ? incomingStatus : startStatus;
      const effectiveBudget = standardizedData.budget || standardizedData.details?.budget || standardizedData.propertyPrice || '';
      const rawNewLead = {
        id: 'lead-' + Date.now(),
        timestamp: new Date().toISOString(),
        version: 1,
        name: standardizedData.name,
        phone: standardizedData.phone,
        whatsapp: standardizedData.whatsapp,
        email: standardizedData.email || '',
        source: standardizedData.source || 'website',
        type: standardizedData.type || 'buyer',
        area: standardizedData.area || '',
        propertyType: standardizedData.propertyType || 'apartment',
        notes: standardizedData.notes || '',
        // Unset until someone on the team judges it; defaulting to 'hot' inflated the hot count
        temperature: standardizedData.temperature || '',
        // The broker's own deal (src/utils/brokerFile.js): links back to his profile lead, his number
        // reused on purpose — never the real client's, which he keeps to himself
        brokerId: standardizedData.brokerId || null,
        assignedTo: standardizedData.assignedTo || 'Unassigned',
        nextFollowUpAt: standardizedData.nextFollowUpAt || null,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastActivityAt: nowIso,
        followUp: 'Pending Contact',
        stageHistory: initialStageHistory(nowIso, effectiveStatus),
        activityLogs: [{
          timestamp: nowIso,
          action: actorUid ? 'اتضاف من الفريق' : 'تسجيل العميل لأول مرة عبر المنصة',
          ...(actorUid ? { agent: getActorName() } : {})
        }],
        ...visitFieldsOf(actorUid, { journey: sessionJourney, attribution, firstTouch: getFirstTouch(), visitorId: analyticsVisitorId() }),
        ...restStandardized,
        status: effectiveStatus,
        budget: effectiveBudget,
        ...(previous && teamList ? { returningClient: true, previousLeadId: String(previous.id), previousRequest: String(previous.type || '') } : {})
      };

      // 🤖 Automated Lead Routing & Round-Robin Load Balance
      // A visitor's page knows nobody's load, so it does not rotate: the server picks (api/lead.js, api/assign.js)
      const rotation = { rotate: teamList };
      const newLead = routeLeadAutomatically(rawNewLead, prev, null, rotation);

      const fold = foldIncomingLead(previous, newLead, nowIso);
      if (fold && !teamList) {
        // A visitor: only this device's own list folds. The request itself is sent as it is and the server joins it to
        // the client's open file; the folded copy would arrive as the earlier request over again.
        const mine = fold.archivedOtherId ? [fold.lead, ...prev.filter((l) => l.id !== fold.archivedOtherId)] : prev.map((l) => (l.id === fold.lead.id ? fold.lead : l));
        return { updated: mine, finalLead: newLead, archivedOther: null };
      }
      if (fold) {
        // A fresh file won't need routing beyond what it inherited; only route if it's still
        // Unassigned after the merge (e.g. neither side had an owner yet)
        const merged = (!fold.lead.assignedTo || fold.lead.assignedTo === 'Unassigned')
          ? routeLeadAutomatically(fold.lead, prev, null, rotation)
          : fold.lead;

        finalLead = merged;
        if (!fold.archivedOtherId) {
          // The existing file absorbed this request; nothing new to insert
          const updated = prev.map((l) => (l.id === merged.id ? merged : l));
          return { updated, finalLead, archivedOther: null };
        }
        // This request became the kept file; the older one is archived under it (never deleted)
        archivedOther = { id: fold.archivedOtherId, isArchived: true, mergedInto: String(merged.id), archivedAt: nowIso };
        const updated = [merged, ...prev.map((l) => (l.id === fold.archivedOtherId ? { ...l, ...archivedOther } : l))];
        return { updated, finalLead, archivedOther };
      }

      finalLead = newLead;
      const updated = [newLead, ...prev];
      return { updated, finalLead, archivedOther };
    };

    const { updated: nextLeads, finalLead, archivedOther } = buildNextLeads(leadsRef.current);
    // The site's own figure: a client the team typed in did not come from a form
    if (finalLead && !actorUid) {
      const form = String(sourceLabel || finalLead.source || 'website').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'website';
      const sent = (id) => track('lead_submitted', { form, leadId: id || finalLead.id, ...(isAccountLead(finalLead) ? { account: true } : {}) });
      // The id the server files it under (api/lead.js), so the visitor's record points at the real client
      requestDocId(finalLead).then(sent, () => sent(''));
    }
    leadsRef.current = nextLeads;
    setLeads(nextLeads);
    persistLeads(nextLeads);

    if (isFirebaseActive() && finalLead) {
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      // The team's device keeps its own changes in order (services/offlineWrites.js), so an edit made to this client
      // before the connection returns is not overwritten by a queued first copy
      const teamDevice = isOfflineReady() && !isLocked();
      if (offline && teamDevice) triggerToast(lang === 'ar' ? 'اتسجل على الجهاز، وهيترفع أول ما النت يرجع.' : 'Saved on this device. It uploads when you are back online.', 'info');
      if (offline && !teamDevice) {
        enqueuePendingLead(finalLead);
        triggerToast(lang === 'ar' ? 'تم حفظ الطلب محلياً دون اتصال وسيتم رفعه تلقائياً فور توفر الإنترنت 📶' : 'Saved offline! Will sync automatically when connected.', 'info');
      } else {
        // Save in the background: Firestore's addDoc waits for a server ack, which can hang on a
        // weak connection, so the visitor's confirmation must not depend on it.
        saveLead(finalLead)
          .then((saved) => {
            // The server (api/lead.js) folded this into a still-open request of the same client's own
            // phone number — the visitor filled a form before, and this one is not a second, separate file.
            if (saved?.duplicate) {
              triggerToast(lang === 'ar' ? 'عندك طلب سابق عندنا، هنتواصل معاك قريب 📞' : 'You already have a request with us — we\'ll be in touch soon.', 'info');
            }
          })
          .catch((err) => {
            // e.g. the Firebase chunk itself failed to download — keep the lead for the next visit
            console.error('Firebase save lead error:', err);
            enqueuePendingLead(finalLead);
          });
        // The rare case where this request itself became the kept file: the older one it absorbed
        // still has its own cloud document, which needs the same archive flags written onto it
        if (archivedOther) {
          const { id: otherId, ...otherFields } = archivedOther;
          updateLeadField(otherId, otherFields, { base: leadsRef.current.find((l) => l.id === otherId) || null, live: true }).catch((err) => console.error('Firebase archive merged-duplicate error:', err));
        }
      }
    }

    return finalLead;
  }, [soundEnabled, lang, triggerToast]);

  // Offline queue recovery: upload on reconnect and tell the visitor
  useEffect(() => {
    const handleOnline = async () => {
      if (pendingLeadCount() === 0 || !isFirebaseActive()) return;
      try {
        const synced = await syncPendingLeads();
        if (synced > 0) {
          triggerToast(lang === 'ar' ? `تمت مزامنة ${synced} طلبات مسجلة دون اتصال بنجاح! 📶` : `Synced ${synced} offline leads!`, 'success');
        }
      } catch (err) {
        console.error('Offline queue sync error:', err);
      }
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [lang, triggerToast]);

  // Demands Handlers
  const handleAddPublicDemand = useCallback(async (newDemand, opts = {}) => {
    const sanitizedDemand = sanitizeObject(newDemand);
    const incomingPhone = normalizePhoneNumber(sanitizedDemand.phone || sanitizedDemand.whatsapp || '');
    const existingActive = incomingPhone
      ? demandsRef.current.find((d) => d && ['pending', 'published'].includes(d.status || 'published')
          && normalizePhoneNumber(d.phone || d.whatsapp || '') === incomingPhone)
      : null;

    const targetDemandId = existingActive ? existingActive.id : sanitizedDemand.id;
    if (existingActive) {
      const nowIso = new Date().toISOString();
      const refreshFields = {
        ...(sanitizedDemand.text_ar ? { text_ar: sanitizedDemand.text_ar } : {}),
        ...(sanitizedDemand.area ? { area: sanitizedDemand.area, area_ar: sanitizedDemand.area_ar || existingActive.area_ar } : {}),
        ...(sanitizedDemand.type ? { type: sanitizedDemand.type } : {}),
        ...(sanitizedDemand.budget ? { budget: sanitizedDemand.budget } : {}),
        ...(sanitizedDemand.paymentMethod ? { paymentMethod: sanitizedDemand.paymentMethod } : {}),
        ...(sanitizedDemand.urgency ? { urgency: sanitizedDemand.urgency } : {}),
        updatedAt: nowIso
      };
      setDemands((prev) => {
        const updated = prev.map((d) => (d.id === existingActive.id ? { ...d, ...refreshFields } : d));
        persistDemands(updated);
        return updated;
      });
      if (isFirebaseActive()) {
        updateDemandStatus(existingActive.id, refreshFields);
      }
    } else {
      rememberMyDemand(sanitizedDemand);
      setDemands((prev) => {
        const updated = [sanitizedDemand, ...prev];
        persistDemands(updated);
        return updated;
      });
      if (isFirebaseActive()) {
        saveDemand(sanitizedDemand);
      }
    }

    handleAddNewLead({
      name: sanitizedDemand.clientName || 'مشتري عقار',
      phone: sanitizedDemand.phone,
      whatsapp: sanitizedDemand.whatsapp,
      source: opts.leadSource || 'طلب شراء عقار (مراجعة الإدارة)',
      notes: `طلب شراء جديد: ${sanitizedDemand.text_ar || ''} | الميزانية: ${sanitizedDemand.budget} ج.م | المنطقة: ${sanitizedDemand.area_ar || sanitizedDemand.area}`,
      // 'buyer_demand_quiz' (a completed «رشح لي عقاري» with nothing matching): utils/leadPipeline
      // starts it further along the board, at «مؤهل», instead of the cold default
      type: opts.leadType || 'buyer_demand',
      status: 'new',
      details: {
        demandId: targetDemandId,
        budget: sanitizedDemand.budget,
        propertyType: sanitizedDemand.type,
        area: sanitizedDemand.area,
        ...(opts.matchAnswers ? { matchAnswers: opts.matchAnswers } : {})
      }
    });
  }, [handleAddNewLead]);

  // Only the general manager publishes a buyer request (src/utils/publishApproval.js; the rules
  // enforce it too): a staff member's «نشر» or edit to a published text waits for approval.
  const demandStampFor = useCallback(async (current, updates) => {
    let isManager = false;
    try { isManager = Boolean((await currentApprover())?.isManager); } catch { /* offline: treat as staff */ }
    const next = demandEditStamp(current, updates, { isManager });
    if (!isManager && updates?.status === 'published' && next.status !== 'published') {
      triggerToast(lang === 'ar' ? 'اتحفظ، وهيتنشر على الموقع بعد موافقة المدير العام' : 'Saved. It is published once the general manager approves it', 'info');
    }
    return next;
  }, [lang, triggerToast]);

  const handleAddAdminDemand = useCallback(async (demandPayload) => {
    const sanitizedPayload = sanitizeObject(await demandStampFor(null, demandPayload));
    setDemands((prev) => {
      const updated = [sanitizedPayload, ...prev];
      persistDemands(updated);
      return updated;
    });
    if (isFirebaseActive()) {
      saveDemand(sanitizedPayload);
    }
  }, [demandStampFor]);

  const handleApproveDemand = useCallback(async (demandId) => {
    const current = demandsRef.current.find((d) => d.id === demandId);
    if ((await demandStampFor(current, { status: 'published' })).status !== 'published') return;
    setDemands((prev) => {
      const updated = prev.map(d => d.id === demandId ? { 
        ...d, 
        status: 'published', 
        approvedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      } : d);
      const sorted = [...updated].sort((a, b) => {
        const timeA = new Date(a.approvedAt || a.createdAt || a.timestamp || 0).getTime();
        const timeB = new Date(b.approvedAt || b.createdAt || b.timestamp || 0).getTime();
        return timeB - timeA;
      });
      persistDemands(sorted);
      return sorted;
    });
    if (isFirebaseActive()) {
      updateDemandStatus(demandId, { status: 'published', approvedAt: new Date().toISOString() });
    }
  }, [demandStampFor]);

  const handleUpdateDemand = useCallback(async (demandId, rawUpdates) => {
    const updatedData = await demandStampFor(demandsRef.current.find((d) => d.id === demandId), rawUpdates);
    setDemands((prev) => {
      const updated = prev.map(d => d.id === demandId ? { ...d, ...updatedData } : d);
      persistDemands(updated);
      return updated;
    });
    if (isFirebaseActive()) {
      updateDemandStatus(demandId, updatedData);
    }
  }, [demandStampFor]);

  const handleDeleteDemand = useCallback((demandId) => {
    setDemands((prev) => {
      const updated = prev.filter(d => d.id !== demandId);
      persistDemands(updated);
      return updated;
    });
    if (isFirebaseActive()) {
      deleteDemandDoc(demandId);
    }
  }, []);

  const handleUnpublishDemand = useCallback((demandId) => {
    setDemands((prev) => {
      const updated = prev.map(d => d.id === demandId ? { ...d, status: 'pending' } : d);
      persistDemands(updated);
      return updated;
    });
    if (isFirebaseActive()) {
      updateDemandStatus(demandId, { status: 'pending' });
    }
  }, []);

  // true once a signed-in staff account's own demand list arrived: the shared public copy must not replace it
  const staffDemandsLive = useRef(false);
  useEffect(() => {
    applyPublicDemandsRef.current = (list) => {
      if (staffDemandsLive.current) return;
      const valid = list.filter((d) => d && typeof d === 'object').map(tidyListing);
      const time = (d) => new Date(d?.approvedAt || d?.createdAt || d?.timestamp || 0).getTime();
      setDemands(valid.length ? [...valid].sort((a, b) => time(b) - time(a)) : DEMO_DEMANDS);
    };
  }, []);
  // Firebase Real-time subscriptions
  useEffect(() => {
    if (isFirebaseActive()) {
      const unsubDemands = subscribeToDemands((cloudDemands, meta) => {
        if (meta?.cleared) { staffDemandsLive.current = false; setDemands(DEMO_DEMANDS); return; }
        if (!meta?.isPublic) staffDemandsLive.current = true;
        // No published demands yet → show the labelled samples (also clears a signed-out staff list)
        if (meta?.isPublic && !meta.fromCache && cloudDemands?.length === 0) {
          setDemands(DEMO_DEMANDS);
          return;
        }
        if (cloudDemands && cloudDemands.length > 0) {
          const valid = cloudDemands.filter(d => d && typeof d === 'object').map(tidyListing);
          if (meta?.fromCache) {
            // Cache-only snapshot: add/refresh, never shrink the list to this device's pending writes
            setDemands((prev) => {
              const ids = new Set(valid.map((d) => String(d.id)));
              return [...valid, ...prev.filter((d) => !ids.has(String(d.id)))];
            });
            return;
          }
          const sorted = [...valid].sort((a, b) => {
            const timeA = new Date(a?.approvedAt || a?.createdAt || a?.timestamp || 0).getTime();
            const timeB = new Date(b?.approvedAt || b?.createdAt || b?.timestamp || 0).getTime();
            return timeB - timeA;
          });
          setDemands(sorted);
        }
      }, 100, { guestsFromCatalog: true });
      return () => {
        if (unsubDemands) unsubDemands();
      };
    }
  }, []);

  // CRM leads: the newest `leadsWindow` live (a bigger window on "load more"); any older client is
  // reached through searchAllLeads. Leads found by a search stay in the list (flag _searched)
  // when the live window refreshes.
  const [leadsWindow, setLeadsWindow] = useState(LEADS_PAGE);
  const [leadsHasMore, setLeadsHasMore] = useState(() => (isFirebaseActive() ? null : false)); // null until the server has answered: nobody knows yet if these are all
  const [leadsError, setLeadsError] = useState('');
  useEffect(() => {
    if (!isFirebaseActive()) return undefined;
      const unsubLeads = subscribeToLeads((cloudLeads, meta) => {
        if (meta?.error) { setLeadsError(meta.error); if (leadsWindow > LEADS_PAGE) setLeadsHasMore(true); return; }
        if (meta?.signedOut) {
          // Signed out: drop every CRM lead from memory, keep only this device's own requests
          setLeadsError('');
          setLeadsHasMore(null);
          setLeads((prev) => prev.filter((l) => !isCloudLead(l)));
          return;
        }
        if (!meta?.fromCache) setLeadsError('');
        // A server snapshot is the full list for this role — empty included (an agent's empty queue)
        if (cloudLeads && (cloudLeads.length > 0 || !meta?.fromCache)) {
          const valid = cloudLeads.filter(l => l && typeof l === 'object').map((l) => ({ ...l, _cloud: true }));
          if (meta?.fromCache) {
            // Cache-only snapshot (offline / first paint): merge, never shrink the list to it
            setLeads((prev) => {
              const byId = new Map(prev.map((l) => [String(l.id), l]));
              valid.forEach((l) => byId.set(String(l.id), { ...byId.get(String(l.id)), ...l }));
              const fresh = valid.filter((l) => !prev.some((p) => String(p.id) === String(l.id)));
              return [...fresh, ...prev.map((p) => byId.get(String(p.id)))];
            });
          } else {
            setLeadsHasMore(valid.length >= leadsWindow);
            setLeads((prev) => {
              const ids = new Set(valid.map((l) => String(l.id)));
              return [...valid, ...prev.filter((l) => l._searched && !ids.has(String(l.id)))];
            });
          }
        }
      }, leadsWindow);
    return () => { if (unsubLeads) unsubLeads(); };
  }, [leadsWindow]);

  /** One page more, or up to `to` clients at once (each step reads the whole window again, so one big step costs less) */
  const loadMoreLeads = useCallback((to) => {
    if (navigator.onLine !== false) setLeadsHasMore(null); // not known again until the server answers
    setLeadsWindow((w) => Math.max(w + LEADS_PAGE, Number(to) || 0));
  }, []);

  /** Keeps a client opened from outside the loaded list (a link, a task) in it, so its edits start from a real copy */
  const keepLead = useCallback((lead) => {
    if (!lead?.id) return;
    const add = (prev) => (prev.some((l) => String(l.id) === String(lead.id)) ? prev : [...prev, { ...lead, _cloud: true, _searched: true }]);
    leadsRef.current = add(leadsRef.current);
    setLeads(add);
  }, []);

  /** Finds clients outside the loaded list (phone in any format, or the start of the name) */
  const searchAllLeads = useCallback(async (term) => {
    const res = await searchLeads(term);
    if (res?.ok && res.leads.length) {
      setLeads((prev) => {
        const byId = new Map(prev.map((l) => [String(l.id), l]));
        const added = res.leads.filter((l) => !byId.has(String(l.id))).map((l) => ({ ...l, _cloud: true, _searched: true }));
        return [...prev, ...added];
      });
    }
    return res || { ok: false, error: 'error' };
  }, []);

  // CRM Leads Handlers
  const handleUpdateLead = useCallback(async (id, requestedFields, expectedVersion = null) => {
    // `_undo` marks the Undo button's change; it is never saved
    // `_logAction` is a caller's own wording for the activity log («اتصال بالعميل»); it is never saved either
    const { _undo: isUndo, _logAction: logAction, ...changed } = requestedFields || {};
    const updatedFields = changed;
    const nowIso = new Date().toISOString();
    let current = leadsRef.current.find((l) => l.id === id);
    // The list holds the newest clients only. An older one is read first, so the stage lock, its history and
    // its log work for it too
    if (!current && isFirebaseActive() && navigator.onLine !== false) {
      const older = (await fetchLeadById(id).catch(() => null))?.lead;
      if (older) current = { ...older, _searched: true };
    }

    // Backup concurrency check when called directly without CrmAdminPanel's conflict modal wrapper
    if (
      expectedVersion !== null && expectedVersion !== undefined &&
      current && current.version != null &&
      Number(current.version) !== Number(expectedVersion) &&
      !isUndo && updatedFields.version == null
    ) {
      triggerToast(
        lang === 'ar'
          ? 'تم تعديل بيانات العميل من مستخدم آخر. حدّث الصفحة أو أعد فتح الملف.'
          : 'This client was modified by someone else. Please refresh or reopen.',
        'error'
      );
      return false;
    }

    // The stage lock: every stage change in the CRM comes through here. It needs a logged activity outcome, a
    // reason for a negative one, and a manager to go back (utils/stageGate)
    if (current && updatedFields.status && updatedFields.status !== (current.status || 'new') && !isUndo) {
      let isManager = false;
      try { isManager = Boolean(await currentLeadManager()); } catch { /* offline: treat as staff */ }
      const gate = checkStageChange(current, updatedFields, { isManager });
      if (!gate.ok) {
        triggerToast(gate.message, 'error');
        return false;
      }
    }

    // First reply time: set once, the first time the lead leaves 'new' or someone contacts it (never on Undo)
    const extra = {};
    if (current && !current.firstContactedAt && !isUndo) {
      const s = updatedFields.status;
      if ((s && s !== 'new') || updatedFields.lastContactedAt) {
        extra.firstContactedAt = updatedFields.lastContactedAt || nowIso;
      }
    }
    if (isUndo && current) {
      if (updatedFields.status && updatedFields.status !== 'closed' && current.status === 'closed' && updatedFields.closedAt === undefined) {
        extra.closedAt = null;
      }
      if (updatedFields.status === 'new' && current.status && current.status !== 'new' && updatedFields.firstContactedAt === undefined) {
        const fc = Date.parse(current.firstContactedAt || '');
        const su = Date.parse(current.statusUpdatedAt || '');
        if (!Number.isNaN(fc) && !Number.isNaN(su) && Math.abs(fc - su) <= 5000) {
          extra.firstContactedAt = null;
        }
      }
    }

    // Who held the client and who has it now, for the audit log (deferred until save succeeds)
    const reassigned = assignmentEvent(current, updatedFields);
    // When the lead entered each stage (the lead itself keeps only its current one)
    if (current && updatedFields.status) {
      const history = stageHistoryAfter(current, updatedFields.status, nowIso);
      // Undo brings its own: the stage it takes back never happened
      if (history && !(isUndo && updatedFields.stageHistory)) extra.stageHistory = history;
    }
    // When a deal is won, for this month's commission figures
    if (updatedFields.status === 'closed' && current?.status !== 'closed' && !updatedFields.closedAt && !isUndo) {
      extra.closedAt = nowIso;
    }

    // Prepare linked public demand lifecycle sync (executed only after save succeeds)
    const linkedDemandId = current?.details?.demandId;
    let demandSync = null;
    if (linkedDemandId && updatedFields.status && updatedFields.status !== current.status) {
      const FINAL_LOST_REASONS = new Set(['bought_elsewhere', 'not_serious', 'wrong_number', 'changed_mind']);
      const reason = updatedFields.lostReason || current.lostReason;
      if (updatedFields.status === 'closed' || (updatedFields.status === 'lost' && FINAL_LOST_REASONS.has(reason))) {
        demandSync = { id: linkedDemandId, patch: { status: 'archived', archivedAt: nowIso } };
      } else if (['closed', 'lost'].includes(current.status) && !['closed', 'lost', 'inactive'].includes(updatedFields.status)) {
        const linked = demandsRef.current.find((d) => d.id === linkedDemandId);
        if (linked?.status === 'archived') {
          demandSync = { id: linkedDemandId, patch: { status: 'pending', archivedAt: null } };
        }
      }
    }
    // The activity log is saved with the lead (it used to live only in this browser).
    // Callers that build their own log entry pass activityLogs themselves.
    const entry = updatedFields.activityLogs ? null : changeEntry({ ...updatedFields, _logAction: logAction }, current || {}, { agent: getActorName(), nowIso });
    const activityLogs = updatedFields.activityLogs || (entry ? [entry, ...(current?.activityLogs || [])].slice(0, 100) : null);

    const nextVersion = updatedFields.version != null ? updatedFields.version : (Number(current?.version) || 0) + 1;

    const enrichedFields = {
      ...updatedFields,
      ...extra,
      ...(activityLogs ? { activityLogs } : {}),
      version: nextVersion,
      updatedAt: nowIso,
      // Undo puts the old time back, so a client nobody touched does not look busy
      lastActivityAt: isUndo && 'lastActivityAt' in updatedFields ? updatedFields.lastActivityAt : nowIso
    };

    // Optimistic update: the UI changes now and Firestore saves in the background.
    // Firestore only resolves once the server acks — on a weak connection the old
    // "await first" version left the kanban card unmoved while the caller had already
    // shown "moved successfully". On a real failure only the changed fields roll back.
    const previousValues = {};
    if (current) Object.keys(enrichedFields).forEach((k) => { previousValues[k] = current[k]; });

    const applyToLeads = (mutate) => setLeads((prev) => {
      const updated = prev.map((l) => (l.id === id ? mutate(l) : l));
      persistLeads(updated);
      leadsRef.current = updated;
      return updated;
    });

    const runPostSaveEffects = () => {
      if (reassigned) logAuditEvent(reassigned).catch(() => {});
      if (demandSync) handleUpdateDemand(demandSync.id, demandSync.patch).catch(() => {});
    };

    applyToLeads((l) => ({ ...l, ...enrichedFields }));

    if (isFirebaseActive()) {
      updateLeadField(id, enrichedFields, { base: current || null, live: Boolean(current) && !current._searched }).then((saved) => {
        if (saved?.conflict) {
          // Nothing was written: show the colleague's version, and say whose it is
          applyToLeads((l) => ({ ...l, ...previousValues, ...saved.saved }));
          triggerToast(lang === 'ar' ? conflictText(saved.conflict) : `${saved.conflict.by || 'A colleague'} changed this first, so your edit was not saved. This is the latest version.`, 'error');
          return;
        }
        if (saved !== false) {
          runPostSaveEffects();
          return;
        }
        // Don't rollback mock leads or local development items
        const isMock = String(id).startsWith('lead-') || String(id).startsWith('mock-');
        if (isMock) {
          runPostSaveEffects();
          return;
        }
        applyToLeads((l) => ({ ...l, ...previousValues }));
        triggerToast(
          lang === 'ar'
            ? 'تعذر حفظ التعديل في Firebase فتم التراجع عنه. تأكد من الاتصال وصلاحية حسابك.'
            : 'Could not save to Firebase — the change was reverted. Check your connection and permissions.',
          'error'
        );
      }).catch(() => {});
    } else {
      runPostSaveEffects();
    }

    return true;
  }, [lang, triggerToast, handleUpdateDemand]);

  const handleAddProperty = useCallback((rawProp) => {
    const { _allowMultipleForLead, _openExisting, suggestedId: _suggestedId, ...newProp } = rawProp || {};
    const existingById = propertiesRef.current.find((p) => String(p.id) === String(newProp.id));
    if (existingById) {
      const diff = listingDiffPatch(existingById, newProp);
      if (Object.keys(diff).length > 0) handleUpdateProperty(existingById.id, diff);
      return;
    }
    if (!_allowMultipleForLead && newProp.sourceLeadId) {
      const dup = findPotentialDuplicateListing(propertiesRef.current, newProp);
      if (dup) {
        const diff = listingDiffPatch(dup, newProp);
        if (Object.keys(diff).length > 0) handleUpdateProperty(dup.id, diff);
        return;
      }
    }
    const updated = [newProp, ...propertiesRef.current];
    propertiesRef.current = updated; // back-to-back updates (slot reordering) must see each other
    setProperties(updated);
    persistProperties(updated);
    reportCatalogSync(upsertCatalogItem('properties', newProp), newProp.id);
    // Who added it (staff-only document: the listing itself is public)
    stampSubmitter(newProp.id);

    if (isListedOnSite(newProp)) ownerListedRef.current(newProp);
  }, [reportCatalogSync, handleUpdateProperty]);

  // The owner's lead card moves itself to «معروض للبيع» the moment their unit actually goes live - waiting for
  // someone to also log a viewing/offer outcome by hand would leave it stuck behind the stage lock (utils/stageGate)
  // even though the unit being listed is already stronger proof than that. Live means on the site: a unit saved by
  // someone who can't publish waits for approval, and the card moves when it is approved.
  useEffect(() => {
    ownerListedRef.current = async (prop) => {
      if (!prop.sourceLeadId || !(await currentApprover().catch(() => null))?.isManager) return;
      const sellerLead = leadsRef.current.find((l) => String(l.id) === String(prop.sourceLeadId))
        || (await fetchLeadById(prop.sourceLeadId).catch(() => null))?.lead;
      const patch = listingCreatedLeadPatch(sellerLead);
      if (patch) handleUpdateLead(sellerLead.id, patch);
    };
  }, [handleUpdateLead]);

  const handleDeleteLead = useCallback(async (idOrIds) => {
    const ids = Array.isArray(idOrIds) ? idOrIds.map(String) : [String(idOrIds)];
    if (ids.length === 0) return true;

    const previousLeads = leadsRef.current;
    const idsSet = new Set(ids);
    const updated = previousLeads.filter((l) => !idsSet.has(String(l.id)));

    // Optimistic update
    setLeads(updated);
    leadsRef.current = updated;
    persistLeads(updated);

    if (isFirebaseActive()) {
      try {
        const messagesOf = previousLeads.filter((l) => idsSet.has(String(l.id)) && l.whatsappMessages)
          .flatMap((l) => [l.id, ...(Array.isArray(l.mergedFrom) ? l.mergedFrom : [])]);
        const ok = await deleteLeads(ids, messagesOf);
        if (!ok) {
          throw new Error('Delete operation rejected by cloud');
        }
      } catch (err) {
        console.error('Firebase delete lead error, rolling back:', err);
        // Rollback state and persistence
        setLeads(previousLeads);
        leadsRef.current = previousLeads;
        persistLeads(previousLeads);
        triggerToast?.(
          lang === 'ar'
            ? 'تعذر حذف العميل من الخادم السحابي، تم التراجع عن العملية.'
            : 'Could not delete lead from server. Action rolled back.',
          'error'
        );
        return false;
      }
    }
    return true;
  }, [lang, triggerToast]);

  // File import of clients: saved straight to the cloud (contacts in lead_contacts); the leads
  // listener brings them into the list. No sound / staff alert per row.
  const handleImportLeads = useCallback((list = []) => importLeads(list), []);

  // { [id]: reason } for every real listing the database doesn't have as saved here
  const unsyncedProperties = useMemo(() => {
    const out = { ...syncIssues };
    if (cloudPropertyIds) {
      for (const p of properties) {
        const key = String(p.id);
        if (!p.isDemo && !cloudPropertyIds.has(key) && !out[key]) out[key] = 'local-only';
      }
      for (const key of Object.keys(out)) {
        if (out[key] === 'local-only' && cloudPropertyIds.has(key)) delete out[key];
      }
    }
    for (const key of Object.keys(out)) {
      if (!properties.some((p) => String(p.id) === key)) delete out[key];
    }
    return out;
  }, [syncIssues, cloudPropertyIds, properties]);

  const value = {
    properties,
    unsyncedProperties,
    cloudPropertyIds,
    catalogLiveError,
    retryPropertySync,
    discardLocalProperty,
    requestLiveCatalog,
    handleAddProperty,
    handleImportProperties,
    handleImportLeads,
    handleUpdateProperty,
    handleDeleteProperty,
    projects,
    handleAddProject,
    handleUpdateProject,
    handleDeleteProject,
    favorites,
    toggleFavorite,
    clearFavorites,
    restoreFavorites,
    compareList,
    toggleCompare,
    addToCompare,
    removeCompare,
    clearCompare,
    leads,
    setLeads,
    leadsHasMore,
    leadsWindow,
    leadsError,
    loadMoreLeads,
    searchAllLeads,
    keepLead,
    handleAddNewLead,
    handleUpdateLead,
    handleDeleteLead,
    demands,
    handleAddPublicDemand,
    handleAddAdminDemand,
    handleApproveDemand,
    handleUpdateDemand,
    handleDeleteDemand,
    handleUnpublishDemand
  };

  return (
    <PropertiesContext.Provider value={value}>
      {children}
    </PropertiesContext.Provider>
  );
}

export function useProperties() {
  const context = useContext(PropertiesContext);
  if (!context) {
    throw new Error('useProperties must be used within a PropertiesProvider');
  }
  return context;
}

export function useOptionalProperties() {
  return useContext(PropertiesContext);
}
