import {
  auditFileStructuralIntegrity,
  deduplicateFileContent,
  ensureCanonicalFileExtension,
  extractFencedProjectFiles,
  GenesisProjectFile,
  getCustomGeminiKey,
  runSwarmConcurrencyPool,
  selfHealFileWithGemini,
  streamGeminiPromptWithPool,
  synthesizeDeterministicProject,
} from '@/lib/genesisDirectEngine';
import type { GenesisDynamicPlan } from '@/lib/genesisPlanner';
import { toLegacyGenesisManifest } from '@/lib/genesisPlanner';
import {
  extractFilePatchesFromOutput,
  WorkspaceVfs,
} from '@/lib/workspaceVfs';

export interface UserSupabaseConfig {
  url: string;
  anonKey: string;
  connectedAt?: string;
}

const SUPABASE_CFG_PREFIX = 'averia.genesis.supabase.v1.';
const SUPABASE_URL_RE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i;
const SUPABASE_JWT_RE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function validateSupabaseCredentials(
  url: string,
  anonKey: string
): { valid: boolean; cleanUrl: string; cleanKey: string; error?: string } {
  const cleanUrl = (url || '').trim().replace(/\/+$/, '');
  const cleanKey = (anonKey || '').trim();
  if (!cleanUrl || !cleanKey) {
    return { valid: false, cleanUrl, cleanKey, error: 'Invalid Supabase URL or Anon Key' };
  }
  if (!SUPABASE_URL_RE.test(cleanUrl)) {
    return { valid: false, cleanUrl, cleanKey, error: 'Invalid Supabase URL or Anon Key (expected https://<project>.supabase.co)' };
  }
  if (cleanKey.length <= 100 || !SUPABASE_JWT_RE.test(cleanKey)) {
    return { valid: false, cleanUrl, cleanKey, error: 'Invalid Supabase URL or Anon Key (expected valid JWT anon key > 100 chars)' };
  }
  return { valid: true, cleanUrl, cleanKey };
}

export async function verifyAndConnectSupabase(
  url: string,
  anonKey: string
): Promise<{ ok: boolean; config?: UserSupabaseConfig; error?: string }> {
  const check = validateSupabaseCredentials(url, anonKey);
  if (!check.valid) {
    return { ok: false, error: check.error || 'Invalid Supabase URL or Anon Key' };
  }

  try {
    const resp = await fetch(`${check.cleanUrl}/rest/v1/`, {
      method: 'GET',
      headers: {
        apikey: check.cleanKey,
        Authorization: `Bearer ${check.cleanKey}`,
      },
    });
    if (resp.status === 200 || resp.status === 204) {
      return {
        ok: true,
        config: {
          url: check.cleanUrl,
          anonKey: check.cleanKey,
          connectedAt: new Date().toISOString(),
        },
      };
    }
    return {
      ok: false,
      error: `Supabase handshake failed (HTTP ${resp.status}). Verify your Project URL and Anon Key.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: `Supabase connection error: ${err?.message || 'Network unreachable'}`,
    };
  }
}

export function readLocalDataSdkCollections(): Record<string, any[]> {
  const result: Record<string, any[]> = {};
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return result;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith('__averia_localdb_')) continue;
      const parts = k.split('__');
      const col = parts[parts.length - 1];
      if (!col || col === 'current_user') continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        result[col] = parsed;
      }
    }
  } catch {}
  return result;
}

export function clearLocalDataSdkCollection(collection: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    const keysToClear: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('__averia_localdb_') && k.endsWith(`__${collection}`)) {
        keysToClear.push(k);
      }
    }
    for (const k of keysToClear) {
      window.localStorage.setItem(k, '[]');
    }
  } catch {}
}

export async function syncLocalDataSdkToSupabase(
  config: UserSupabaseConfig,
  collectionsToSync: string[] = ['items', 'activity', 'settings']
): Promise<{ syncedTables: string[]; syncedRows: number }> {
  const localData = readLocalDataSdkCollections();
  const syncedTables: string[] = [];
  let syncedRows = 0;

  for (const col of collectionsToSync) {
    const rows = localData[col];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    try {
      const resp = await fetch(`${config.url}/rest/v1/${encodeURIComponent(col)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.anonKey,
          Authorization: `Bearer ${config.anonKey}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
      });
      if (resp.ok) {
        syncedTables.push(col);
        syncedRows += rows.length;
      }
    } catch {}
  }

  return { syncedTables, syncedRows };
}

export function getUserSupabaseConfig(projectId?: string | null): UserSupabaseConfig | null {
  if (typeof window === 'undefined') return null;
  const key = `${SUPABASE_CFG_PREFIX}${projectId || 'default'}`;
  try {
    const raw = window.localStorage.getItem(key) || window.localStorage.getItem(`${SUPABASE_CFG_PREFIX}default`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.url === 'string' && typeof parsed.anonKey === 'string') {
      const check = validateSupabaseCredentials(parsed.url, parsed.anonKey);
      if (!check.valid) return null;
      return {
        url: check.cleanUrl,
        anonKey: check.cleanKey,
        connectedAt: parsed.connectedAt,
      };
    }
  } catch {}
  return null;
}

export function saveUserSupabaseConfig(projectId: string | null | undefined, config: UserSupabaseConfig): void {
  if (typeof window === 'undefined') return;
  const clean: UserSupabaseConfig = {
    url: (config.url || '').trim().replace(/\/+$/, ''),
    anonKey: (config.anonKey || '').trim(),
    connectedAt: config.connectedAt || new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(`${SUPABASE_CFG_PREFIX}${projectId || 'default'}`, JSON.stringify(clean));
    window.localStorage.setItem(`${SUPABASE_CFG_PREFIX}default`, JSON.stringify(clean));
  } catch {}
}

export function clearUserSupabaseConfig(projectId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (projectId) window.localStorage.removeItem(`${SUPABASE_CFG_PREFIX}${projectId}`);
    window.localStorage.removeItem(`${SUPABASE_CFG_PREFIX}default`);
  } catch {}
}

export interface OrchestratorWorkerSpec {
  id: 'architecture_router' | 'data_state' | 'ui_design' | 'primary_views' | 'secondary_views';
  name: string;
  keySlot: number;
  targetFiles: string[];
}

export const ORCHESTRATOR_WORKERS: OrchestratorWorkerSpec[] = [
  {
    id: 'architecture_router',
    name: 'Architecture & Router',
    keySlot: 0,
    targetFiles: ['package.json', 'tsconfig.json', 'vite.config.ts', 'tailwind.config.ts', 'manifest.json', 'src/router.tsx'],
  },
  {
    id: 'data_state',
    name: 'Data & State Layer',
    keySlot: 1,
    targetFiles: ['schema.sql', 'server/index.ts', 'src/lib/dataSdk.ts', 'src/lib/engine.ts'],
  },
  {
    id: 'ui_design',
    name: 'UI Design System',
    keySlot: 2,
    targetFiles: ['index.html', 'src/styles.css', 'src/components/ui.tsx'],
  },
  {
    id: 'primary_views',
    name: 'Primary Views',
    keySlot: 3,
    targetFiles: ['src/pages/HomePage.tsx'],
  },
  {
    id: 'secondary_views',
    name: 'Secondary & Interactive Views',
    keySlot: 4,
    targetFiles: ['src/pages/ExplorePage.tsx', 'src/pages/SettingsPage.tsx', 'src/lib/qaGuard.ts'],
  },
];

export interface OrchestratorProgressEvent {
  workerId: string;
  workerName: string;
  status: 'active' | 'done' | 'failed';
  bytes?: number;
  lines?: number;
  modelUsed?: string;
  detail?: string;
}

export interface OrchestrationResult {
  files: GenesisProjectFile[];
  createdOrUpdatedPaths: string[];
  patchedPaths: string[];
  mode: 'full-swarm' | 'surgical-patch';
  modelsUsed: string[];
  totalBytes: number;
}

function buildDomainSeedData(plan: GenesisDynamicPlan): Record<string, any[]> {
  const domain = (plan.manifest.domain || '').toLowerCase();
  const title = plan.appTitle || 'Averia App';
  const collections = plan.manifest.collections || ['items'];
  const primaryCol = collections[0] || 'items';

  if (plan.manifest.isGame || domain.includes('game')) {
    return {
      scores: [
        { id: 'sc-1', player: 'NovaPilot', score: 2840, difficulty: 'Hard', createdAt: new Date().toISOString() },
        { id: 'sc-2', player: 'CyberDrift', score: 2150, difficulty: 'Normal', createdAt: new Date().toISOString() },
        { id: 'sc-3', player: 'ApexGhost', score: 1790, difficulty: 'Normal', createdAt: new Date().toISOString() },
      ],
    };
  }

  if (domain === 'commerce') {
    return {
      [primaryCol]: [
        { id: 'itm-1', title: `${title} Flagship Edition`, category: 'Featured', price: 149, rating: 4.9, status: 'in_stock', description: 'Flagship release with full telemetry and warranty.' },
        { id: 'itm-2', title: `${title} Pro Kit`, category: 'Pro Gear', price: 229, rating: 4.8, status: 'in_stock', description: 'Complete professional bundle built for daily workflows.' },
        { id: 'itm-3', title: `${title} Compact Studio`, category: 'Essentials', price: 89, rating: 4.7, status: 'in_stock', description: 'Lightweight portable edition for fast setup.' },
        { id: 'itm-4', title: `${title} Precision Dock`, category: 'Accessories', price: 64, rating: 4.9, status: 'in_stock', description: 'High-speed modular accessory with anodized finish.' },
      ],
      cart: [],
      orders: [
        { id: 'ord-1001', orderNumber: '#ORD-1001', total: 149, status: 'Delivered', itemsCount: 1, createdAt: new Date().toISOString() },
      ],
    };
  }

  if (domain === 'portfolio') {
    return {
      [primaryCol]: [
        { id: 'prj-1', title: `${title} Design System`, category: 'Architecture', status: 'Shipped', rating: 5.0, description: 'Token-driven multi-theme UI library and accessibility suite.' },
        { id: 'prj-2', title: 'Realtime Analytics Core', category: 'Full-Stack', status: 'Live', rating: 4.9, description: 'Streaming telemetry dashboard with sub-50ms query updates.' },
        { id: 'prj-3', title: 'Autonomous Workflow Engine', category: 'AI Systems', status: 'Featured', rating: 4.9, description: 'Multi-agent orchestration pipeline with self-healing checks.' },
      ],
    };
  }

  if (domain === 'productivity') {
    return {
      [primaryCol]: [
        { id: 'tsk-1', title: `Launch ${title} core milestone`, category: 'Sprint 1', status: 'in_progress', priority: 'high', description: 'Finalize interactive views and persistent local sync.' },
        { id: 'tsk-2', title: 'Audit route navigation & state', category: 'QA', status: 'todo', priority: 'medium', description: 'Verify every page link and empty-state transition.' },
        { id: 'tsk-3', title: 'Configure workspace export', category: 'Platform', status: 'done', priority: 'low', description: 'Enable instant offline backup and checkpoint restore.' },
      ],
    };
  }

  return {
    [primaryCol]: [
      { id: 'rec-1', title: `${title} Primary Workspace`, category: 'Core', status: 'active', priority: 'high', description: `Interactive module for ${plan.manifest.userGoal.slice(0, 72)}` },
      { id: 'rec-2', title: 'Live Activity Stream', category: 'Analytics', status: 'active', priority: 'medium', description: 'Real-time updates synced to browser IndexedDB & localStorage.' },
      { id: 'rec-3', title: 'Automation & Settings', category: 'System', status: 'ready', priority: 'low', description: 'Zero-config local data layer with optional Supabase bridge.' },
    ],
  };
}

/**
 * Generates a self-contained browser DataSDK script (IndexedDB + localStorage + optional Supabase REST)
 * to inject inside the preview sandbox so every generated app works 100% offline with zero setup.
 */
export function buildZeroConfigDataSdkRuntimeScript(
  plan: GenesisDynamicPlan,
  supabaseConfig?: UserSupabaseConfig | null
): string {
  const slug = (plan.appTitle || 'averia-app').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32) || 'averia_app';
  const seedJson = JSON.stringify(buildDomainSeedData(plan)).replace(/<\//g, '<\\/');
  const sbValid = supabaseConfig ? validateSupabaseCredentials(supabaseConfig.url, supabaseConfig.anonKey).valid : false;
  const sbConfigJson = sbValid && supabaseConfig
    ? JSON.stringify({ url: supabaseConfig.url, anonKey: supabaseConfig.anonKey }).replace(/<\//g, '<\\/')
    : 'null';

  return `<script data-averia-datasdk="true">
(function() {
  var DB_NAME = 'averia_app_db_${slug}';
  var STORE_NAME = 'collections';
  var PREFIX = '__averia_localdb_${slug}__';
  var SEED = ${seedJson};
  var USER_SUPABASE = ${sbConfigJson};
  var _listeners = {};
  var _memCache = {};

  if (USER_SUPABASE) {
    window.__AVERIA_USER_SUPABASE__ = USER_SUPABASE;
  }

  function openIdb() {
    return new Promise(function(resolve) {
      if (typeof indexedDB === 'undefined') return resolve(null);
      try {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function() {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = function() { resolve(req.result); };
        req.onerror = function() { resolve(null); };
      } catch (_) { resolve(null); }
    });
  }

  function idbWrite(col, items) {
    openIdb().then(function(db) {
      if (!db) return;
      try {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(items, col);
      } catch (_) {}
    });
  }

  function getStore(col) {
    if (_memCache[col]) return _memCache[col].slice();
    try {
      var raw = localStorage.getItem(PREFIX + col);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          _memCache[col] = parsed;
          return parsed.slice();
        }
      }
    } catch (_) {}
    if (Array.isArray(SEED[col])) {
      var seeded = SEED[col].map(function(x) { return Object.assign({}, x); });
      _memCache[col] = seeded;
      try { localStorage.setItem(PREFIX + col, JSON.stringify(seeded)); } catch (_) {}
      idbWrite(col, seeded);
      return seeded.slice();
    }
    return [];
  }

  function saveStore(col, items) {
    _memCache[col] = items.slice();
    try { localStorage.setItem(PREFIX + col, JSON.stringify(items)); } catch (_) {}
    idbWrite(col, items);
    if (_listeners[col]) {
      _listeners[col].forEach(function(cb) { try { cb(items.slice()); } catch (_) {} });
    }
    if (_listeners['*']) {
      _listeners['*'].forEach(function(cb) { try { cb({ collection: col, items: items.slice() }); } catch (_) {} });
    }
    try {
      window.dispatchEvent(new CustomEvent('localdb:change', { detail: { collection: col, items: items } }));
      window.dispatchEvent(new CustomEvent('averia:data_change', { detail: { collection: col, items: items } }));
    } catch (_) {}
  }

  // Hydrate cache from IndexedDB asynchronously on boot if localStorage was empty
  openIdb().then(function(db) {
    if (!db) return;
    Object.keys(SEED).forEach(function(col) {
      try {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var req = tx.objectStore(STORE_NAME).get(col);
        req.onsuccess = function() {
          if (Array.isArray(req.result) && req.result.length > 0 && !localStorage.getItem(PREFIX + col)) {
            saveStore(col, req.result);
          }
        };
      } catch (_) {}
    });
  });

  async function supabaseRequest(method, path, body) {
    if (!USER_SUPABASE || !USER_SUPABASE.url || !USER_SUPABASE.anonKey) return null;
    try {
      var resp = await fetch(USER_SUPABASE.url + '/rest/v1/' + path, {
        method: method,
        headers: {
          'Content-Type': 'application/json',
          'apikey': USER_SUPABASE.anonKey,
          'Authorization': 'Bearer ' + USER_SUPABASE.anonKey,
          'Prefer': 'return=representation'
        },
        body: body ? JSON.stringify(body) : undefined
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (_) {
      return null;
    }
  }

  var sdk = {
    mode: USER_SUPABASE ? 'supabase+localdb' : 'localdb',
    seed: SEED,
    find: function(col, filterFn) {
      var items = getStore(col);
      return typeof filterFn === 'function' ? items.filter(filterFn) : items;
    },
    findOne: function(col, filterFn) {
      var items = getStore(col);
      if (typeof filterFn === 'function') return items.find(filterFn) || null;
      if (typeof filterFn === 'string' || typeof filterFn === 'number') {
        return items.find(function(x) { return x.id == filterFn || x._id == filterFn; }) || null;
      }
      return items[0] || null;
    },
    insert: function(col, item) {
      var items = getStore(col);
      var rec = Object.assign({}, item);
      if (!rec.id && !rec._id) rec.id = 'rec_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      if (!rec._id) rec._id = rec.id;
      if (!rec.createdAt) rec.createdAt = new Date().toISOString();
      items.unshift(rec);
      saveStore(col, items);
      return rec;
    },
    delete: function(col, id) {
      var items = getStore(col).filter(function(x) { return x.id != id && x._id != id; });
      saveStore(col, items);
      return { success: true };
    },
    list: async function(col, opts) {
      if (USER_SUPABASE) {
        var remote = await supabaseRequest('GET', encodeURIComponent(col) + '?select=*&limit=100');
        if (Array.isArray(remote)) {
          saveStore(col, remote);
          return remote;
        }
      }
      var items = getStore(col);
      if (opts && opts.search) {
        var q = String(opts.search).toLowerCase();
        items = items.filter(function(x) { return JSON.stringify(x).toLowerCase().indexOf(q) !== -1; });
      }
      if (opts && typeof opts.filter === 'function') items = items.filter(opts.filter);
      if (opts && opts.limit) items = items.slice(0, opts.limit);
      return items;
    },
    get: async function(col, id) {
      return getStore(col).find(function(x) { return x.id == id || x._id == id; }) || null;
    },
    create: async function(col, item) {
      var rec = sdk.insert(col, item);
      if (USER_SUPABASE) {
        var remote = await supabaseRequest('POST', encodeURIComponent(col), rec);
        if (Array.isArray(remote) && remote[0]) return remote[0];
      }
      return rec;
    },
    update: async function(col, id, patch) {
      var items = getStore(col);
      var idx = items.findIndex(function(x) { return x.id == id || x._id == id; });
      if (idx === -1) return null;
      items[idx] = Object.assign({}, items[idx], patch, { updatedAt: new Date().toISOString() });
      saveStore(col, items);
      if (USER_SUPABASE) {
        await supabaseRequest('PATCH', encodeURIComponent(col) + '?id=eq.' + encodeURIComponent(String(id)), patch);
      }
      return items[idx];
    },
    remove: async function(col, id) {
      sdk.delete(col, id);
      if (USER_SUPABASE) {
        await supabaseRequest('DELETE', encodeURIComponent(col) + '?id=eq.' + encodeURIComponent(String(id)));
      }
      return { success: true };
    },
    clear: async function(col) {
      saveStore(col, []);
      if (USER_SUPABASE) {
        await supabaseRequest('DELETE', encodeURIComponent(col) + '?id=not.is.null');
      }
      return { success: true };
    },
    inspectAll: function() {
      var out = {};
      Object.keys(SEED).forEach(function(col) { out[col] = getStore(col); });
      return out;
    },
    search: async function(col, query) {
      return sdk.list(col, { search: query });
    },
    subscribe: function(col, cb) {
      var key = col || '*';
      if (!_listeners[key]) _listeners[key] = [];
      _listeners[key].push(cb);
      return function() {
        _listeners[key] = (_listeners[key] || []).filter(function(fn) { return fn !== cb; });
      };
    },
    cart: {
      list: async function() { return getStore('cart'); },
      add: async function(item, qty) {
        var cart = getStore('cart');
        var q = Number(qty || 1);
        var idx = cart.findIndex(function(c) { return c.itemId == item.id || c.id == item.id; });
        if (idx !== -1) {
          cart[idx] = Object.assign({}, cart[idx], { qty: (cart[idx].qty || 1) + q });
        } else {
          cart.push(Object.assign({}, item, { itemId: item.id, qty: q }));
        }
        saveStore('cart', cart);
        return cart;
      },
      updateQty: async function(id, qty) {
        var cart = getStore('cart');
        var q = Number(qty);
        var next = q <= 0
          ? cart.filter(function(c) { return c.id != id && c.itemId != id; })
          : cart.map(function(c) { return (c.id == id || c.itemId == id) ? Object.assign({}, c, { qty: q }) : c; });
        saveStore('cart', next);
        return next;
      },
      remove: async function(id) {
        var next = getStore('cart').filter(function(c) { return c.id != id && c.itemId != id; });
        saveStore('cart', next);
        return next;
      },
      clear: async function() { saveStore('cart', []); return []; }
    },
    orders: {
      list: async function() { return getStore('orders'); },
      create: async function(payload) {
        var order = sdk.insert('orders', Object.assign({
          orderNumber: '#ORD-' + String(Date.now()).slice(-5),
          status: 'Confirmed'
        }, payload || {}));
        saveStore('cart', []);
        return order;
      }
    },
    auth: {
      signup: async function(email, _password, name, role) {
        var user = { id: 'usr_' + Date.now(), email: email, name: name || (email ? email.split('@')[0] : 'Member'), role: role || 'Member' };
        try { localStorage.setItem(PREFIX + 'current_user', JSON.stringify(user)); } catch (_) {}
        return { success: true, user: user, token: 'local_jwt_' + user.id };
      },
      login: async function(email, _password) {
        var user = { id: 'usr_' + Date.now(), email: email, name: email ? email.split('@')[0] : 'Member', role: 'Member' };
        try { localStorage.setItem(PREFIX + 'current_user', JSON.stringify(user)); } catch (_) {}
        return { success: true, user: user, token: 'local_jwt_' + user.id };
      },
      logout: async function() {
        try { localStorage.removeItem(PREFIX + 'current_user'); } catch (_) {}
        return { success: true };
      },
      me: async function() {
        try {
          var raw = localStorage.getItem(PREFIX + 'current_user');
          return raw ? JSON.parse(raw) : null;
        } catch (_) { return null; }
      },
      isLoggedIn: function() { return !!localStorage.getItem(PREFIX + 'current_user'); },
      getToken: function() { return localStorage.getItem(PREFIX + 'current_user') ? 'local_jwt' : null; }
    }
  };

  window.LocalDB = sdk;
  window.AveriaDB = sdk;
  window.DataSDK = sdk;
  window.AveriaStore = sdk;
})();
</script>`;
}

/**
 * Generates typed `src/lib/dataSdk.ts` source bridging built-in LocalDB/IndexedDB
 * and optional user-provided Supabase credentials seamlessly.
 */
export function buildDataSdkTypeScriptSource(plan: GenesisDynamicPlan): string {
  const seed = buildDomainSeedData(plan);
  return `// Zero-Config Built-In DataSDK for ${plan.appTitle}
// Backed automatically by IndexedDB + localStorage, with optional user Supabase bridge.

export interface DataRecord {
  id: string;
  [key: string]: any;
}

export interface ListOptions {
  search?: string;
  filter?: (item: any) => boolean;
  limit?: number;
}

const DEFAULT_SEEDS: Record<string, DataRecord[]> = ${JSON.stringify(seed, null, 2)};

function getGlobalSdk(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).DataSDK || (window as any).LocalDB || (window as any).AveriaDB || null;
}

class TypedDataSDK {
  async list<T = DataRecord>(collection: string, options?: ListOptions): Promise<T[]> {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.list === 'function') {
      const rows = await bridge.list(collection, options);
      if (Array.isArray(rows) && rows.length > 0) return rows as T[];
    }
    return (DEFAULT_SEEDS[collection] || []) as unknown as T[];
  }

  async get<T = DataRecord>(collection: string, id: string): Promise<T | null> {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.get === 'function') {
      return (await bridge.get(collection, id)) as T | null;
    }
    const items = DEFAULT_SEEDS[collection] || [];
    return (items.find(it => it.id === id) || null) as unknown as T | null;
  }

  async create<T = DataRecord>(collection: string, payload: Partial<T>): Promise<T> {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.create === 'function') {
      return (await bridge.create(collection, payload)) as T;
    }
    return { id: 'rec_' + Date.now(), ...(payload as any) } as T;
  }

  async update<T = DataRecord>(collection: string, id: string, patch: Partial<T>): Promise<T | null> {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.update === 'function') {
      return (await bridge.update(collection, id, patch)) as T | null;
    }
    return null;
  }

  async remove(collection: string, id: string): Promise<boolean> {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.remove === 'function') {
      await bridge.remove(collection, id);
      return true;
    }
    return false;
  }

  subscribe(collection: string, callback: (items: any[]) => void): () => void {
    const bridge = getGlobalSdk();
    if (bridge && typeof bridge.subscribe === 'function') {
      return bridge.subscribe(collection, callback);
    }
    return () => {};
  }

  get cart() {
    const bridge = getGlobalSdk();
    return bridge?.cart || {
      list: async () => [],
      add: async () => [],
      updateQty: async () => [],
      remove: async () => [],
      clear: async () => [],
    };
  }

  get orders() {
    const bridge = getGlobalSdk();
    return bridge?.orders || {
      list: async () => [],
      create: async (p: any) => ({ id: 'ord_' + Date.now(), ...p }),
    };
  }

  get auth() {
    const bridge = getGlobalSdk();
    return bridge?.auth || {
      signup: async (email: string, _pw: string, name?: string) => ({ success: true, user: { id: 'usr_1', email, name: name || 'User' } }),
      login: async (email: string) => ({ success: true, user: { id: 'usr_1', email, name: 'User' } }),
      logout: async () => ({ success: true }),
      me: async () => null,
      isLoggedIn: () => false,
    };
  }
}

export const dataSdk = new TypedDataSDK();
if (typeof window !== 'undefined') {
  (window as any).AveriaStore = (window as any).AveriaStore || dataSdk;
  if ((window as any).__AVERIA_APP__) {
    (window as any).__AVERIA_APP__.register('data', dataSdk);
  }
}
export default dataSdk;
`;
}

function buildWorkerPrompts(
  worker: OrchestratorWorkerSpec,
  plan: GenesisDynamicPlan,
  sharedContract: string
): { system: string; user: string } {
  const routesText = plan.manifest.routes
    .map(r => `  - "${r.route}" -> ${r.componentName} (${r.filePath}) [${r.label}]`)
    .join('\n');
  const secondaryRoutes = plan.manifest.routes.filter(r => r.route !== '/' && r.filePath !== 'src/pages/HomePage.tsx');
  const secondaryList = secondaryRoutes
    .map(r => `${r.componentName} in ${r.filePath} (for "${r.route}")`)
    .join(', ') || 'ExplorePage in src/pages/ExplorePage.tsx, SettingsPage in src/pages/SettingsPage.tsx';

  const rules = `STRICT CODE STANDARDS:
- Output every file using: ===FILE: <path>=== followed by complete code and ===END_FILE===.
- NEVER truncate mid-line, NEVER emit TODO/FIXME/placeholders, NEVER write duplicate top-level declarations.
- MODULAR PAGE RULE: STRICTLY FORBIDDEN to create monolithic files (AppPages.tsx, AllPages.tsx, Views.tsx). Every route/page MUST be its own standalone file in src/pages/<ComponentName>.tsx and MUST be strictly under 250 lines.
- REAL BUSINESS LOGIC RULE: Every form, settings page, inventory action, and checkout flow MUST wire real DataSDK CRUD operations (window.DataSDK.list / create / update / remove or cart/orders) with state re-hydration on mount/refresh — NEVER dummy UI-only state.
- Use valid JSX (className=, never class=) and immutable React state updates.
- NEVER call ReactDOM.render; mount via React 18 createRoot on #app or export components cleanly.
- Use window.DataSDK / window.LocalDB for persistence and window.__AVERIA_NAVIGATE__('/route') for navigation.`;

  const baseHeader = `Project: "${plan.appTitle}" (${plan.manifest.domain})
Goal: ${plan.manifest.userGoal}
Collections: ${plan.manifest.collections.join(', ')}
Routes:\n${routesText}
Contract:\n${sharedContract}`;

  switch (worker.id) {
    case 'architecture_router':
      return {
        system: `You are the Architecture & Router Engineer.\n${rules}\nGenerate complete production files: package.json, tsconfig.json, vite.config.ts, tailwind.config.ts, and src/router.tsx (which maps every route in the contract and never overwrites window.__AVERIA_APP__ if already defined).`,
        user: `${baseHeader}\nOutput package.json, tsconfig.json, vite.config.ts, tailwind.config.ts, and src/router.tsx now.`,
      };
    case 'data_state':
      return {
        system: `You are the Data & State Layer Engineer.\n${rules}\nGenerate schema.sql (PostgreSQL DDL + authentic domain seed rows), server/index.ts (Express REST API), src/lib/dataSdk.ts (typed DataSDK backed by window.DataSDK / window.LocalDB + optional Supabase), and src/lib/engine.ts (${plan.manifest.isGame ? '60FPS game loop, physics & Web Audio synthesizer' : 'domain analytics, filtering, ranking & calculations'}).`,
        user: `${baseHeader}\nOutput schema.sql, server/index.ts, src/lib/dataSdk.ts, and src/lib/engine.ts now.`,
      };
    case 'ui_design':
      return {
        system: `You are the UI Design System Architect.\n${rules}\nGenerate index.html (clean responsive shell with <main id="app" class="flex-1 w-full min-h-screen"></main> and navigation buttons matching the exact routes), src/styles.css (polished theme tokens and custom scrollbars), and src/components/ui.tsx (reusable Button, Card, Modal, Badge, Input, Tabs components exporting named symbols and attaching window.UI).`,
        user: `${baseHeader}\nOutput index.html, src/styles.css, and src/components/ui.tsx now.`,
      };
    case 'primary_views':
      return {
        system: `You are the Primary View Specialist.\n${rules}\nGenerate src/pages/HomePage.tsx (strictly < 250 lines) implementing the primary interactive view for "${plan.manifest.userGoal}". Use React hooks, real DataSDK CRUD persistence with mount re-hydration, responsive Tailwind layout, and zero dead buttons. Export HomePage (named + default) and register window.HomePage & window.__AVERIA_PAGES__['/'] = HomePage.`,
        user: `${baseHeader}\nOutput complete production src/pages/HomePage.tsx (< 250 lines) now.`,
      };
    case 'secondary_views':
      return {
        system: `You are the Secondary & Interactive Views Specialist.\n${rules}\nGenerate EACH secondary route as its own standalone, self-contained file (< 250 lines each): ${secondaryList}. Export each component by name and as default, and register window.<ComponentName> and window.__AVERIA_PAGES__['/<route>'] = <ComponentName>. Also generate src/lib/qaGuard.ts (sanitizeHTML, safeJSONParse, showToast, runHealthCheck).`,
        user: `${baseHeader}\nOutput standalone modular files (${secondaryRoutes.map(r => r.filePath).join(', ') || 'src/pages/ExplorePage.tsx, src/pages/SettingsPage.tsx'}) and src/lib/qaGuard.ts now.`,
      };
  }
}

/**
 * Per-key 60s cooldown registry for HTTP 429 rate-limit responses in the orchestrator.
 */
export const KEY_429_COOLDOWN_MS = 60_000;
export const MAX_429_RETRIES = 3;
const orchestratorKeyCooldowns = new Map<string, number>();

export function putKeyInCooldown(apiKey: string, durationMs = KEY_429_COOLDOWN_MS, now = Date.now()): void {
  if (!apiKey) return;
  orchestratorKeyCooldowns.set(apiKey, now + durationMs);
}

export function isKeyInCooldown(apiKey: string, now = Date.now()): boolean {
  const until = orchestratorKeyCooldowns.get(apiKey);
  if (!until) return false;
  if (now >= until) {
    orchestratorKeyCooldowns.delete(apiKey);
    return false;
  }
  return true;
}

export function getHealthyOrchestratorKeys(availableKeys: string[], now = Date.now()): string[] {
  return availableKeys.filter(k => k && !isKeyInCooldown(k, now));
}

export function clearOrchestratorKeyCooldowns(): void {
  orchestratorKeyCooldowns.clear();
}

function isHttp429Error(err: any): boolean {
  if (!err) return false;
  if (err.status === 429 || err.code === 429) return true;
  const msg = String(err?.message || err || '');
  return /\b429\b|rate\s*limit|too many requests|resource_exhausted/i.test(msg);
}

export async function streamWith429CooldownAndRetry(
  params: Omit<Parameters<typeof streamGeminiPromptWithPool>[0], 'availableKeys'> & {
    availableKeys: string[];
    maxRetries?: number;
    cooldownMs?: number;
    on429Cooldown?: (key: string, retryAttempt: number, nextKey?: string) => void;
  }
): Promise<Awaited<ReturnType<typeof streamGeminiPromptWithPool>>> {
  const {
    availableKeys,
    keySlot = 0,
    maxRetries = MAX_429_RETRIES,
    cooldownMs = KEY_429_COOLDOWN_MS,
    on429Cooldown,
    ...rest
  } = params;

  let slot = Math.max(0, keySlot);
  let retries = 0;

  while (true) {
    const healthy = getHealthyOrchestratorKeys(availableKeys);
    const activePool = healthy.length > 0 ? healthy : availableKeys;
    if (activePool.length === 0) {
      throw new Error('No Gemini API keys available.');
    }

    const selectedIndex = slot % activePool.length;
    const selectedKey = activePool[selectedIndex];

    try {
      return await streamGeminiPromptWithPool({
        ...rest,
        availableKeys: activePool,
        keySlot: selectedIndex,
        failFastOn429: true,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError' || rest.signal?.aborted) {
        throw err;
      }
      if (!isHttp429Error(err)) {
        throw err;
      }

      putKeyInCooldown(selectedKey, cooldownMs);
      const nextHealthy = getHealthyOrchestratorKeys(availableKeys);

      if (retries >= maxRetries || nextHealthy.length === 0) {
        throw err;
      }

      retries++;
      slot = selectedIndex % nextHealthy.length;
      on429Cooldown?.(selectedKey, retries, nextHealthy[slot]);
    }
  }
}

/**
 * Parallel Multi-Agent Synthesizer + Surgical Follow-up Patcher (`genesisOrchestrator`).
 */
export async function orchestrateGenesisBuild(params: {
  plan: GenesisDynamicPlan;
  vfs: WorkspaceVfs;
  sharedContract: string;
  availableKeys: string[];
  preferredModel?: string;
  rawUserPrompt?: string;
  signal?: AbortSignal;
  onWorkerProgress?: (ev: OrchestratorProgressEvent) => void;
  onLog?: (entry: { from: string; to: string; action: string; icon: string }) => void;
}): Promise<OrchestrationResult> {
  const { plan, vfs, sharedContract, availableKeys, preferredModel, rawUserPrompt, signal, onWorkerProgress, onLog } = params;
  const modelsUsed = new Set<string>();
  let totalBytes = 0;
  const createdOrUpdatedPaths = new Set<string>();
  const patchedPaths = new Set<string>();

  const existingFiles = vfs.listFiles();
  const canPatch = plan.manifest.isEditMode && existingFiles.length > 0 && availableKeys.length > 0;

  // ── PATH A: SURGICAL FOLLOW-UP DIFF PATCH MODE ──
  if (canPatch) {
    const targetPaths = plan.manifest.patchTargets.length > 0
      ? plan.manifest.patchTargets
      : ['src/pages/HomePage.tsx'];
    const allowedTargetSet = new Set(targetPaths.map(p => ensureCanonicalFileExtension(p).toLowerCase()));

    const targetFilesContext = targetPaths
      .map(p => {
        const f = vfs.readFile(p);
        return f ? `===EXISTING_FILE: ${f.path}===\n${f.content}\n===END_EXISTING_FILE===` : '';
      })
      .filter(Boolean)
      .join('\n\n');

    onLog?.({
      from: 'Surgical Patcher',
      to: 'Workspace VFS',
      action: `Applying targeted edits to ${targetPaths.length} file(s): ${targetPaths.join(', ')}`,
      icon: '🩹',
    });

    onWorkerProgress?.({
      workerId: 'primary_views',
      workerName: 'Surgical Patcher',
      status: 'active',
      detail: `Patching ${targetPaths.join(', ')}`,
    });

    try {
      const userRequest = rawUserPrompt || plan.manifest.userGoal;
      const res = await streamWith429CooldownAndRetry({
        systemInstruction: `You are a Principal Full-Stack Surgical Patch Engineer.
The user wants to modify or repair an existing project ("${plan.appTitle}") without wiping unrelated files.
CRITICAL PRESERVATION RULES:
- NEVER overwrite appTitle, DB_NAME, DataSDK SEED collections, src/router.tsx, or manifest.json unless explicitly requested.
- Preserve all existing routes, React state context, and currency formatting (e.g. ₹ / INR / $).
Prefer emitting targeted search-and-replace patches using:
===PATCH: <exact-file-path>===
<<<SEARCH
<exact existing lines to replace>
===REPLACE
<new replacement lines>
>>>
===END_PATCH===

If a file needs extensive rewriting or doesn't exist yet, emit ===FILE: <exact-file-path>=== ... ===END_FILE===.
Only touch files needed for the user's request. Maintain valid TypeScript/TSX, balanced braces, and immutable React state.`,
        userPrompt: `User Change / Repair Request: ${userRequest}\n\nExisting Target Files:\n${targetFilesContext}`,
        availableKeys,
        preferredModel,
        keySlot: 0,
        maxOutputTokens: 12288,
        temperature: 0.15,
        signal,
        onChunk: (_d, bytes, full) => {
          totalBytes += bytes;
          onWorkerProgress?.({
            workerId: 'primary_views',
            workerName: 'Surgical Patcher',
            status: 'active',
            bytes,
            lines: full.split('\n').length,
          });
        },
      });

      modelsUsed.add(res.modelUsed);

      const patchBlocks = extractFilePatchesFromOutput(res.text);
      for (const pb of patchBlocks) {
        const canon = ensureCanonicalFileExtension(pb.path).toLowerCase();
        if (/(^|\/)(apppages|allpages|views)\.(tsx|jsx|ts|js)$/i.test(canon)) continue;
        if (!allowedTargetSet.has(canon) && (canon === 'manifest.json' || canon === 'src/router.tsx' || canon.startsWith('src/pages/'))) {
          continue;
        }
        const prevFile = vfs.readFile(pb.path);
        const applied = vfs.patchFile(pb.path, pb.patches);
        if (applied.ok && applied.appliedCount > 0) {
          const patchedFile = vfs.readFile(applied.path);
          if (patchedFile && prevFile) {
            const audit = auditFileStructuralIntegrity(patchedFile, plan.manifest.userGoal, plan.appTitle);
            if (audit.structuredErrors.some(e => e.rule === 'syntax-balance' || e.rule === 'jsx-tag-balance')) {
              // Response Truncation Guard: restore previous working file
              vfs.writeFile(prevFile.path, prevFile.content, prevFile.language);
              continue;
            }
          }
          patchedPaths.add(applied.path);
          createdOrUpdatedPaths.add(applied.path);
        }
      }

      const fullFiles = extractFencedProjectFiles(res.text);
      for (const f of fullFiles) {
        const canon = ensureCanonicalFileExtension(f.path, f.content).toLowerCase();
        if (/(^|\/)(apppages|allpages|views)\.(tsx|jsx|ts|js)$/i.test(canon)) continue;
        // Never overwrite router.tsx, manifest.json, or untouched pages unless explicitly targeted
        if ((canon === 'manifest.json' || canon === 'src/router.tsx' || canon.startsWith('src/pages/')) && !allowedTargetSet.has(canon)) {
          continue;
        }
        // Response Truncation Guard: never overwrite existing working file with truncated/broken output
        const existing = vfs.readFile(f.path);
        if (existing) {
          const audit = auditFileStructuralIntegrity({ path: f.path, content: f.content }, plan.manifest.userGoal, plan.appTitle);
          if (f.content.trim().length < 40 || audit.structuredErrors.some(e => e.rule === 'syntax-balance' || e.rule === 'jsx-tag-balance')) {
            continue;
          }
        }
        const written = vfs.writeFile(f.path, f.content, f.language);
        createdOrUpdatedPaths.add(written.path);
      }

      if (createdOrUpdatedPaths.size > 0) {
        onWorkerProgress?.({
          workerId: 'primary_views',
          workerName: 'Surgical Patcher',
          status: 'done',
          modelUsed: res.modelUsed,
          detail: `Updated ${createdOrUpdatedPaths.size} file(s)`,
        });
        return {
          files: vfs.listFiles(),
          createdOrUpdatedPaths: Array.from(createdOrUpdatedPaths),
          patchedPaths: Array.from(patchedPaths),
          mode: 'surgical-patch',
          modelsUsed: Array.from(modelsUsed),
          totalBytes,
        };
      }
    } catch (patchErr) {
      console.warn('[GenesisOrchestrator] Surgical patch failed, running targeted self-heal on failing files:', patchErr);
    }

    // Never fall through to 5-worker scaffold generator when repairing/editing an existing workspace!
    const legacyManifest = toLegacyGenesisManifest(plan);
    for (const targetPath of targetPaths) {
      const targetFile = vfs.readFile(targetPath);
      if (!targetFile) continue;
      const healed = await selfHealFileWithGemini({
        file: targetFile,
        error: rawUserPrompt || plan.manifest.userGoal,
        userGoal: plan.manifest.userGoal,
        brandTitle: plan.appTitle,
        availableKeys,
        manifest: legacyManifest,
      });
      if (healed && healed.trim().length > 40 && healed !== targetFile.content) {
        vfs.writeFile(targetFile.path, healed, targetFile.language);
        patchedPaths.add(targetFile.path);
        createdOrUpdatedPaths.add(targetFile.path);
      }
    }

    onWorkerProgress?.({
      workerId: 'primary_views',
      workerName: 'Surgical Patcher',
      status: 'done',
      detail: `Preserved existing workspace (${createdOrUpdatedPaths.size} file(s) patched)`,
    });

    return {
      files: vfs.listFiles(),
      createdOrUpdatedPaths: Array.from(createdOrUpdatedPaths),
      patchedPaths: Array.from(patchedPaths),
      mode: 'surgical-patch',
      modelsUsed: Array.from(modelsUsed),
      totalBytes,
    };
  }

  // ── PATH B: SEQUENTIAL FILE-BY-FILE / LAYER-BY-LAYER SYNTHESIS WITH STRICT 1 -> 10 KEY FAILOVER ──
  if (availableKeys.length > 0) {
    let activeKeySlot = 0;

    onLog?.({
      from: 'Genesis Orchestrator',
      to: 'Sequential Layer Builder',
      action: `Building "${plan.appTitle}" sequentially (${ORCHESTRATOR_WORKERS.length} layers, 1 active request at a time)`,
      icon: '🚀',
    });

    for (let wIdx = 0; wIdx < ORCHESTRATOR_WORKERS.length; wIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const worker = ORCHESTRATOR_WORKERS[wIdx];
      onWorkerProgress?.({
        workerId: worker.id,
        workerName: worker.name,
        status: 'active',
        detail: `Step ${wIdx + 1}/${ORCHESTRATOR_WORKERS.length}: Generating ${worker.targetFiles.join(', ')}`,
      });

      const prompts = buildWorkerPrompts(worker, plan, sharedContract);
      try {
        const res = await streamWith429CooldownAndRetry({
          systemInstruction: prompts.system,
          userPrompt: prompts.user,
          availableKeys,
          preferredModel,
          keySlot: activeKeySlot,
          maxRetries: Math.max(MAX_429_RETRIES, availableKeys.length - 1),
          maxOutputTokens: 16384,
          temperature: 0.2,
          signal,
          on429Cooldown: (_failedKey, retryAttempt, nextKey) => {
            const nextIdx = nextKey ? availableKeys.indexOf(nextKey) : -1;
            onLog?.({
              from: 'Genesis Key Failover',
              to: worker.name,
              action: `HTTP 429 cooldown applied; switched to key #${nextIdx >= 0 ? nextIdx + 1 : retryAttempt + 1} to continue ${worker.name}`,
              icon: '🔄',
            });
          },
          onModelCascade: (m) => {
            onWorkerProgress?.({
              workerId: worker.id,
              workerName: worker.name,
              status: 'active',
              modelUsed: m,
              detail: `Step ${wIdx + 1}/${ORCHESTRATOR_WORKERS.length}: Streaming via ${m}`,
            });
          },
          onChunk: (_d, bytes, full) => {
            totalBytes += bytes;
            onWorkerProgress?.({
              workerId: worker.id,
              workerName: worker.name,
              status: 'active',
              bytes,
              lines: full.split('\n').length,
            });
          },
        });

        const usedIdx = availableKeys.indexOf(res.apiKeyUsed);
        if (usedIdx >= 0) {
          activeKeySlot = usedIdx;
        }

        modelsUsed.add(res.modelUsed);
        const parsed = extractFencedProjectFiles(res.text);
        for (const f of parsed) {
          const canonical = ensureCanonicalFileExtension(f.path, f.content);
          if (/(^|\/)(apppages|allpages|views)\.(tsx|jsx|ts|js)$/i.test(canonical)) continue;
          const clean = deduplicateFileContent(f.content, canonical);
          if (clean.length < 40) continue;
          // Response Truncation Guard: if an existing working file is present, never overwrite with truncated code
          const existing = vfs.readFile(canonical);
          if (existing) {
            const audit = auditFileStructuralIntegrity({ path: canonical, content: clean }, plan.manifest.userGoal, plan.appTitle);
            if (audit.structuredErrors.some(e => e.rule === 'syntax-balance' || e.rule === 'jsx-tag-balance')) {
              continue;
            }
          }
          vfs.writeFile(canonical, clean, f.language);
          createdOrUpdatedPaths.add(canonical);
        }

        onWorkerProgress?.({
          workerId: worker.id,
          workerName: worker.name,
          status: 'done',
          modelUsed: res.modelUsed,
          lines: res.text.split('\n').length,
          detail: `Delivered ${parsed.length} file(s) via ${res.modelUsed}`,
        });

        onLog?.({
          from: worker.name,
          to: 'Workspace VFS',
          action: `Step ${wIdx + 1}/${ORCHESTRATOR_WORKERS.length}: Generated ${parsed.map(p => p.path).join(', ') || worker.targetFiles.join(', ')}`,
          icon: '✓',
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || signal?.aborted) {
          throw err;
        }
        onWorkerProgress?.({
          workerId: worker.id,
          workerName: worker.name,
          status: 'failed',
          detail: err?.message || 'Worker failed',
        });
      }
    }
  }

  // Ensure zero missing core files using domain-aware fallback synthesis + zero-config DataSDK
  const legacyManifest = toLegacyGenesisManifest(plan);
  const synthesized = synthesizeDeterministicProject(
    plan.appTitle,
    plan.manifest.userGoal,
    vfs.listFiles()
  );

  for (const f of synthesized) {
    const existing = vfs.readFile(f.path);
    if (!existing || existing.content.trim().length < 80) {
      const content = f.path === 'src/lib/dataSdk.ts'
        ? buildDataSdkTypeScriptSource(plan)
        : f.content;
      vfs.writeFile(f.path, content, f.language);
      createdOrUpdatedPaths.add(f.path);
    }
  }

  // Guarantee manifest.json matches the dynamic planner contract
  vfs.writeFile('manifest.json', JSON.stringify(legacyManifest, null, 2), 'json');
  createdOrUpdatedPaths.add('manifest.json');

  // Ensure dataSdk.ts is always rich and present
  if (!vfs.hasFile('src/lib/dataSdk.ts')) {
    vfs.writeFile('src/lib/dataSdk.ts', buildDataSdkTypeScriptSource(plan), 'typescript');
    createdOrUpdatedPaths.add('src/lib/dataSdk.ts');
  }

  return {
    files: vfs.listFiles(),
    createdOrUpdatedPaths: Array.from(createdOrUpdatedPaths),
    patchedPaths: Array.from(patchedPaths),
    mode: 'full-swarm',
    modelsUsed: Array.from(modelsUsed),
    totalBytes,
  };
}
