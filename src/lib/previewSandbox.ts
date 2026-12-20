import type { GenesisProjectFile } from '@/lib/genesisDirectEngine';
import { ensureCanonicalFileExtension } from '@/lib/genesisDirectEngine';
import {
  buildZeroConfigDataSdkRuntimeScript,
  UserSupabaseConfig,
} from '@/lib/genesisOrchestrator';
import { buildPromptDrivenFallbackPlan, GenesisDynamicPlan } from '@/lib/genesisPlanner';

export interface PreviewSandboxOptions {
  files: GenesisProjectFile[];
  plan?: GenesisDynamicPlan | null;
  supabaseConfig?: UserSupabaseConfig | null;
  brandTitle?: string;
}

const RUNTIME_EXCLUSIONS = [
  /^server\//i,
  /^api\//i,
  /vite\.config\./i,
  /tailwind\.config\./i,
  /drizzle\.config\./i,
  /next\.config\./i,
  /prisma\/schema\.prisma$/i,
  /(^|\/)_app\.(tsx|jsx|ts|js)$/i,
  /(^|\/)_document\.(tsx|jsx|ts|js)$/i,
  /\.d\.ts$/i,
  /src\/db\/schema/i,
];

function isRunnableClientModule(path: string): boolean {
  const clean = ensureCanonicalFileExtension(path);
  if (!/\.(ts|tsx|js|jsx)$/i.test(clean)) return false;
  return !RUNTIME_EXCLUSIONS.some(re => re.test(clean));
}

function getTopologicalRank(path: string): number {
  const lower = path.toLowerCase();
  if (lower.includes('datasdk') || lower.includes('store') || lower.includes('sdk')) return 0;
  if (lower.includes('engine') || lower.includes('analytics') || lower.includes('logic')) return 1;
  if (lower.includes('components/ui') || lower.includes('/ui.')) return 2;
  if (lower.includes('components/')) return 3;
  if (lower.includes('homepage')) return 4;
  if (lower.includes('apppages') || lower.includes('pages/')) return 5;
  if (lower.includes('router')) return 6;
  if (lower.includes('qaguard')) return 7;
  if (lower.endsWith('app.tsx') || lower.endsWith('app.jsx')) return 8;
  return 9;
}

function escapeJsonForScriptTag(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildHeadBridgeScripts(
  plan: GenesisDynamicPlan,
  supabaseConfig?: UserSupabaseConfig | null
): string {
  const dataSdkScript = buildZeroConfigDataSdkRuntimeScript(plan, supabaseConfig);
  const routesJson = escapeJsonForScriptTag(plan.manifest.routes || []);

  return `<!-- AVERIA_SANDBOX_HEAD_START -->
<script>
(function() {
  function createMemStorage() {
    var s = {};
    return {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(s, k) ? s[k] : null; },
      setItem: function(k, v) { s[k] = String(v); },
      removeItem: function(k) { delete s[k]; },
      clear: function() { s = {}; },
      key: function(i) { return Object.keys(s)[i] || null; },
      get length() { return Object.keys(s).length; }
    };
  }
  try {
    var k = '__averia_test__';
    window.localStorage.setItem(k, k);
    window.localStorage.removeItem(k);
  } catch (_) {
    try { Object.defineProperty(window, 'localStorage', { value: createMemStorage(), configurable: true }); } catch (_) {}
  }
  try {
    var ks = '__averia_stest__';
    window.sessionStorage.setItem(ks, ks);
    window.sessionStorage.removeItem(ks);
  } catch (_) {
    try { Object.defineProperty(window, 'sessionStorage', { value: createMemStorage(), configurable: true }); } catch (_) {}
  }
})();
</script>
${dataSdkScript}
<script>
(function() {
  window.__AVERIA_PAGES__ = window.__AVERIA_PAGES__ || {};
  window.AppPages = window.AppPages || window.__AVERIA_PAGES__;
  window.__AVERIA_EXPORTS__ = window.__AVERIA_EXPORTS__ || {};
  window.__AVERIA_MANIFEST_ROUTES__ = ${routesJson};

  function postRuntimeError(payload) {
    try {
      window.parent.postMessage({
        type: 'AVERIA_RUNTIME_ERROR',
        error: {
          message: String(payload.message || 'Runtime error'),
          lineno: Number(payload.lineno || 0),
          colno: Number(payload.colno || 0),
          filename: String(payload.filename || '')
        }
      }, '*');
    } catch (_) {}
  }
  window.__AVERIA_REPORT_ERROR__ = postRuntimeError;

  window.addEventListener('error', function(e) {
    postRuntimeError({
      message: e.message || (e.error && e.error.message) || 'Script runtime error',
      lineno: e.lineno,
      colno: e.colno,
      filename: e.filename || 'sandbox'
    });
  });

  window.addEventListener('unhandledrejection', function(e) {
    var msg = e.reason ? (e.reason.message || String(e.reason)) : 'Unhandled Promise Rejection';
    postRuntimeError({ message: msg, filename: 'promise' });
  });

  window.onerror = function(msg, src, lineno, colno) {
    postRuntimeError({ message: msg, filename: src, lineno: lineno, colno: colno });
    return false;
  };

  function normalizeRoute(r) {
    var s = String(r || '/').trim();
    if (s.startsWith('#/')) s = s.slice(1);
    else if (s.startsWith('#')) s = s === '#' ? '/' : '/' + s.slice(1);
    if (!s.startsWith('/')) s = '/' + s;
    if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
  }

  window.__AVERIA_NAVIGATE__ = function(route, params) {
    var clean = normalizeRoute(route);
    var targetHash = '#' + clean;
    if (window.location.hash !== targetHash) {
      try { window.location.hash = targetHash; } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent('averia:navigate', { detail: { path: clean, route: clean, params: params } }));
    try {
      var all = (window.__AVERIA_MANIFEST_ROUTES__ || []).map(function(x) { return x.route; });
      if (all.indexOf('/') === -1) all.unshift('/');
      window.parent.postMessage({ type: 'AVERIA_ROUTE_UPDATE', route: clean, allRoutes: all }, '*');
    } catch (_) {}
  };

  window.addEventListener('message', function(e) {
    if (e && e.data && e.data.type === 'AVERIA_NAVIGATE' && e.data.route) {
      window.__AVERIA_NAVIGATE__(e.data.route, e.data.params);
    }
  });

  if (!window.__AVERIA_APP__) {
    var _routes = {};
    var _modules = {};
    var _listeners = [];
    window.__AVERIA_APP__ = {
      modules: _modules,
      routes: _routes,
      currentRoute: '/',
      register: function(name, api) {
        if (name) _modules[name] = api;
        return api;
      },
      route: function(path, comp) {
        if (path && comp) _routes[normalizeRoute(path)] = comp;
      },
      navigate: function(path, params) {
        window.__AVERIA_APP__.currentRoute = normalizeRoute(path);
        window.__AVERIA_NAVIGATE__(path, params);
        _listeners.forEach(function(fn) { try { fn(window.__AVERIA_APP__.currentRoute, params); } catch (_) {} });
      },
      onRouteChange: function(fn) {
        if (typeof fn === 'function') _listeners.push(fn);
        return function() { _listeners = _listeners.filter(function(f) { return f !== fn; }); };
      },
      mount: function() {}
    };
  }
  window.__AVERIA_ROUTER__ = window.__AVERIA_ROUTER__ || window.__AVERIA_APP__;
})();
</script>
<!-- AVERIA_SANDBOX_HEAD_END -->`;
}

function buildEsModuleSandboxLoaderScript(): string {
  return `<script data-averia-esm-loader="true">
(function() {
  var ICON_FA_MAP = {
    shoppingcart: 'fa-cart-shopping', shoppingbag: 'fa-bag-shopping', star: 'fa-star',
    search: 'fa-magnifying-glass', menu: 'fa-bars', x: 'fa-xmark', xmark: 'fa-xmark',
    chevronright: 'fa-chevron-right', chevronleft: 'fa-chevron-left', chevrondown: 'fa-chevron-down',
    chevronup: 'fa-chevron-up', arrowright: 'fa-arrow-right', arrowleft: 'fa-arrow-left',
    arrowup: 'fa-arrow-up', arrowdown: 'fa-arrow-down', filter: 'fa-filter', sliders: 'fa-sliders',
    trash: 'fa-trash-can', trash2: 'fa-trash-can', plus: 'fa-plus', minus: 'fa-minus',
    check: 'fa-check', checkcircle: 'fa-circle-check', checkcircle2: 'fa-circle-check',
    user: 'fa-user', users: 'fa-users', package: 'fa-box', box: 'fa-box',
    shieldcheck: 'fa-shield-halved', heart: 'fa-heart', share2: 'fa-share-nodes', eye: 'fa-eye',
    truck: 'fa-truck', clock: 'fa-clock', creditcard: 'fa-credit-card', dollarsign: 'fa-dollar-sign',
    sparkles: 'fa-wand-magic-sparkles', zap: 'fa-bolt', alertcircle: 'fa-circle-exclamation',
    alerttriangle: 'fa-triangle-exclamation', info: 'fa-circle-info', externallink: 'fa-arrow-up-right-from-square',
    home: 'fa-house', store: 'fa-shop', settings: 'fa-gear', logout: 'fa-right-from-bracket',
    login: 'fa-right-to-bracket', mail: 'fa-envelope', phone: 'fa-phone', mappin: 'fa-location-dot',
    bell: 'fa-bell', barchart: 'fa-chart-column', barchart2: 'fa-chart-column', barchart3: 'fa-chart-line',
    trendingup: 'fa-arrow-trend-up', trendingdown: 'fa-arrow-trend-down', gamepad: 'fa-gamepad',
    trophy: 'fa-trophy', crown: 'fa-crown', compass: 'fa-compass', rocket: 'fa-rocket',
    calendar: 'fa-calendar', edit: 'fa-pen', pencil: 'fa-pen', refreshcw: 'fa-arrows-rotate',
    download: 'fa-download', upload: 'fa-upload', lock: 'fa-lock', unlock: 'fa-unlock',
    copy: 'fa-copy', database: 'fa-database', filetext: 'fa-file-lines', folder: 'fa-folder',
    play: 'fa-play', pause: 'fa-pause', sun: 'fa-sun', moon: 'fa-moon', send: 'fa-paper-plane',
    activity: 'fa-wave-square', award: 'fa-award', layers: 'fa-layer-group', code: 'fa-code'
  };

  window.__AVERIA_CREATE_ICON__ = function(iconName) {
    var fa = ICON_FA_MAP[String(iconName || '').toLowerCase()] || 'fa-circle-dot';
    return function AveriaIcon(props) {
      var p = props || {};
      var R = window.React;
      if (!R) return null;
      return R.createElement('i', {
        className: 'fa-solid ' + fa + ' ' + (p.className || ''),
        style: Object.assign({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }, p.style),
        title: p.title,
        'aria-hidden': 'true'
      });
    };
  };

  function resolveModulePath(fromPath, specifier) {
    if (!specifier) return null;
    if (specifier.startsWith('@/')) {
      specifier = 'src/' + specifier.slice(2);
    } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
      var baseParts = fromPath.split('/').slice(0, -1);
      var relParts = specifier.split('/');
      for (var i = 0; i < relParts.length; i++) {
        var seg = relParts[i];
        if (!seg || seg === '.') continue;
        if (seg === '..') {
          if (baseParts.length > 0) baseParts.pop();
        } else {
          baseParts.push(seg);
        }
      }
      specifier = baseParts.join('/');
    }
    return specifier.replace(/^\\/+/, '');
  }

  function findTargetModulePath(resolvedNoExt, moduleMap) {
    if (!resolvedNoExt) return null;
    var candidates = [
      resolvedNoExt,
      resolvedNoExt + '.tsx',
      resolvedNoExt + '.ts',
      resolvedNoExt + '.jsx',
      resolvedNoExt + '.js',
      resolvedNoExt + '/index.tsx',
      resolvedNoExt + '/index.ts',
      resolvedNoExt + '/index.jsx',
      resolvedNoExt + '/index.js'
    ];
    for (var i = 0; i < candidates.length; i++) {
      var key = candidates[i].toLowerCase();
      if (moduleMap[key]) return moduleMap[key].path;
    }
    return null;
  }

  function buildVirtualPackageUrls(iconNames) {
    var reactSrc = [
      'const R = window.React;',
      'export default R;',
      'export const useState = R.useState;',
      'export const useEffect = R.useEffect;',
      'export const useMemo = R.useMemo;',
      'export const useRef = R.useRef;',
      'export const useCallback = R.useCallback;',
      'export const useContext = R.useContext;',
      'export const useReducer = R.useReducer;',
      'export const createContext = R.createContext;',
      'export const createElement = R.createElement;',
      'export const Fragment = R.Fragment;',
      'export const Component = R.Component;',
      'export const memo = R.memo;',
      'export const forwardRef = R.forwardRef;'
    ].join('\\n');

    var jsxRuntimeSrc = [
      'const R = window.React;',
      'export const Fragment = R.Fragment;',
      'export function jsx(type, props, key) {',
      '  return R.createElement(',
      '    type,',
      '    Object.assign({}, props, key !== undefined ? { key } : {}),',
      '    ...(Array.isArray(props?.children) ? props.children : props?.children !== undefined ? [props.children] : [])',
      '  );',
      '}',
      'export const jsxs = jsx;',
      'export const jsxDEV = jsx;',
      'export default { Fragment, jsx, jsxs, jsxDEV };'
    ].join('\\n');
    var jsxRuntimeBlobUrl = URL.createObjectURL(new Blob([jsxRuntimeSrc], { type: 'text/javascript' }));

    var reactDomSrc = [
      'const RD = window.ReactDOM;',
      'export default RD;',
      'export const createRoot = RD.createRoot;',
      'export const hydrateRoot = RD.hydrateRoot;'
    ].join('\\n');

    var lucideBaseIcons = [
      'ShoppingCart','ShoppingBag','Star','Search','Menu','X','ChevronRight','ChevronLeft',
      'ChevronDown','ChevronUp','ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Filter','Sliders',
      'Trash','Trash2','Plus','Minus','Check','CheckCircle','CheckCircle2','User','Users','Package',
      'Box','ShieldCheck','Heart','Share2','Eye','Truck','Clock','CreditCard','DollarSign','Sparkles',
      'Zap','AlertCircle','AlertTriangle','Info','ExternalLink','Home','Store','Settings','LogOut',
      'LogIn','Mail','Phone','MapPin','Globe','Bell','Calendar','Edit','Pencil','RefreshCw',
      'Download','Upload','Lock','Unlock','Copy','Database','FileText','Folder','Play','Pause',
      'Sun','Moon','Send','Activity','Award','Layers','Code','Gamepad','Trophy','Crown','Compass','Rocket'
    ];
    var allIcons = Array.from(new Set(lucideBaseIcons.concat(iconNames || [])));
    var lucideLines = allIcons
      .filter(function(n) { return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n); })
      .map(function(n) { return 'export const ' + n + ' = window.__AVERIA_CREATE_ICON__("' + n + '");'; });
    lucideLines.push('export default {};');

    return {
      react: URL.createObjectURL(new Blob([reactSrc], { type: 'text/javascript' })),
      'react/jsx-runtime': jsxRuntimeBlobUrl,
      'react/jsx-dev-runtime': jsxRuntimeBlobUrl,
      'react-dom': URL.createObjectURL(new Blob([reactDomSrc], { type: 'text/javascript' })),
      'react-dom/client': URL.createObjectURL(new Blob([reactDomSrc], { type: 'text/javascript' })),
      'lucide-react': URL.createObjectURL(new Blob([lucideLines.join('\\n')], { type: 'text/javascript' }))
    };
  }

  function createFallbackPkgStub(spec, jsCode, pkgUrls) {
    var namedExports = [];
    var escapedSpec = spec.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    var namedRe = new RegExp('import\\\\s*\\\\{([^}]+)\\\\}\\\\s*from\\\\s*[\\x27\\x22]' + escapedSpec + '[\\x27\\x22]', 'g');
    var m;
    while ((m = namedRe.exec(jsCode)) !== null) {
      m[1].split(',').forEach(function(part) {
        var ident = part.trim().split(/\\s+as\\s+/)[0].trim();
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(ident) && namedExports.indexOf(ident) === -1) {
          namedExports.push(ident);
        }
      });
    }

    var isClassUtil = spec === 'clsx' || spec === 'classnames' || spec === 'tailwind-merge';
    var lines = isClassUtil
      ? [
          'function stubFn() {',
          '  var out = [];',
          '  for (var i = 0; i < arguments.length; i++) {',
          '    var arg = arguments[i];',
          '    if (!arg) continue;',
          '    if (Array.isArray(arg)) out.push(stubFn.apply(null, arg));',
          '    else if (typeof arg === "object") { for (var k in arg) { if (arg[k]) out.push(k); } }',
          '    else out.push(String(arg));',
          '  }',
          '  return out.filter(Boolean).join(" ");',
          '}',
          'export default stubFn;'
        ]
      : [
          'const R = window.React;',
          'function stubFn(arg) {',
          '  if (arg && typeof arg === "object" && "children" in arg && R) {',
          '    return R.createElement(R.Fragment, null, arg.children);',
          '  }',
          '  return typeof arg === "string" || typeof arg === "number" ? String(arg) : "";',
          '}',
          'const stubProxy = new Proxy(stubFn, {',
          '  get: function(_t, prop) {',
          '    if (prop === "__esModule") return true;',
          '    if (prop === "default") return stubProxy;',
          '    if (typeof prop === "string" && /^[a-z]/.test(prop) && R) {',
          '      return function(props) { return R.createElement(prop, props, props && props.children); };',
          '    }',
          '    return stubProxy;',
          '  }',
          '});',
          'export default stubProxy;'
        ];

    namedExports.forEach(function(ident) {
      if (ident !== 'default') {
        lines.push('export const ' + ident + ' = ' + (isClassUtil ? 'stubFn' : 'stubProxy') + ';');
      }
    });

    var url = URL.createObjectURL(new Blob([lines.join('\\n')], { type: 'text/javascript' }));
    pkgUrls[spec] = url;
    return url;
  }

  function collectLucideImports(files) {
    var names = [];
    files.forEach(function(f) {
      var matches = (f.content || '').matchAll(/import\\s*\\{([^}]+)\\}\\s*from\\s*['"]lucide-react['"]/g);
      for (var m of matches) {
        m[1].split(',').forEach(function(part) {
          var clean = part.trim().split(/\\s+as\\s+/)[0].trim();
          if (clean) names.push(clean);
        });
      }
    });
    return names;
  }

  function createPassThroughStub(spec, pkgUrls) {
    var cacheKey = '__rel_stub__:' + spec;
    if (pkgUrls[cacheKey]) return pkgUrls[cacheKey];
    var src = 'const R = window.React; export default function MissingComponent(props) { return R.createElement(R.Fragment, null, props && props.children); }';
    var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    pkgUrls[cacheKey] = url;
    return url;
  }

  function rewriteSpecifiers(jsCode, fromPath, blobUrlByPath, pkgUrls) {
    // Strip side-effect CSS imports (CSS is already inlined as <style>)
    var out = jsCode.replace(/^\\s*import\\s+['"][^'"]+\\.css['"];?\\s*$/gm, '');
    // Rewrite static import/export ... from 'spec'
    out = out.replace(/(from\\s*|import\\s*)(['"])([^'"]+)\\2/g, function(full, prefix, quote, spec) {
      if (pkgUrls[spec]) return prefix + quote + pkgUrls[spec] + quote;
      if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('@/')) {
        var normalizedSpec = spec;
        if (/(^|\\/)App\\.(tsx|jsx|ts|js)$/i.test(fromPath || '') && /^\\.\\.\\/(components|pages)\\//i.test(normalizedSpec)) {
          normalizedSpec = normalizedSpec.replace(/^\\.\\.\\//, './');
        }
        var resolved = resolveModulePath(fromPath, normalizedSpec);
        if (resolved) {
          var candidates = [resolved, resolved + '.tsx', resolved + '.ts', resolved + '.jsx', resolved + '.js', resolved + '/index.tsx', resolved + '/index.ts'];
          for (var i = 0; i < candidates.length; i++) {
            var hit = blobUrlByPath[candidates[i].toLowerCase()];
            if (hit) return prefix + quote + hit + quote;
          }
        }
        // Safe pass-through Blob ES module stub instead of leaving an unresolved relative path
        var relStubUrl = createPassThroughStub(normalizedSpec, pkgUrls);
        return prefix + quote + relStubUrl + quote;
      }
      // Dynamic fallback Blob ES-module stub for unknown bare npm specifiers (clsx, tailwind-merge, date-fns, etc.)
      if (!/^(https?:|blob:|data:|\\/)/i.test(spec)) {
        var stubUrl = createFallbackPkgStub(spec, jsCode, pkgUrls);
        return prefix + quote + stubUrl + quote;
      }
      return full;
    });
    return out;
  }

  function renderSandboxedError(title, msg) {
    var container = document.getElementById('app') || document.getElementById('root');
    if (!container) return;
    container.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.style.cssText = 'max-width:560px;margin:2.5rem auto;padding:1.5rem;border-radius:1rem;background:#0f172a;border:1px solid rgba(244,63,94,0.45);color:#f8fafc;font-family:system-ui,sans-serif;';
    var h = document.createElement('h3');
    h.style.cssText = 'margin:0 0 0.5rem;color:#fb7185;font-size:15px;font-weight:700;';
    h.textContent = title;
    var pre = document.createElement('pre');
    pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;font-size:12px;color:#cbd5e1;background:#020617;padding:0.75rem;border-radius:0.5rem;margin:0;max-height:220px;overflow:auto;';
    pre.textContent = msg;
    wrap.appendChild(h);
    wrap.appendChild(pre);
    container.appendChild(wrap);
  }

  function mountUnifiedApp() {
    var R = window.React;
    var RD = window.ReactDOM;
    var container = document.getElementById('app') || document.getElementById('root');
    if (!R || !RD || !container) return;

    function resolveRouteComponent(route) {
      var pages = window.__AVERIA_PAGES__ || {};
      var appPages = window.AppPages || {};
      var exp = window.__AVERIA_EXPORTS__ || {};
      var manifest = window.__AVERIA_MANIFEST_ROUTES__ || [];
      var clean = String(route || '/').split('?')[0].toLowerCase();
      if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);

      // 1. Exact manifest match
      for (var i = 0; i < manifest.length; i++) {
        if (String(manifest[i].route || '').toLowerCase() === clean) {
          var cn = manifest[i].componentName;
          if (typeof pages[cn] === 'function') return pages[cn];
          if (typeof appPages[cn] === 'function') return appPages[cn];
          if (typeof window[cn] === 'function') return window[cn];
          if (typeof exp[cn] === 'function') return exp[cn];
        }
      }

      function findFirstComponent(obj) {
        if (!obj || typeof obj !== 'object') return null;
        var keys = Object.keys(obj);
        for (var k = 0; k < keys.length; k++) {
          if (typeof obj[keys[k]] === 'function') return obj[keys[k]];
        }
        return null;
      }

      // 2. Direct route key in __AVERIA_PAGES__
      if (typeof pages[clean] === 'function') return pages[clean];
      if (clean === '/' || clean === '/home') {
        return (
          pages.HomePage || window.HomePage || exp.HomePage ||
          pages.Home || window.Home || exp.Home ||
          pages.App || window.App || exp.App ||
          pages.default || exp.default ||
          findFirstComponent(pages) || findFirstComponent(appPages) || findFirstComponent(exp) ||
          null
        );
      }

      // 3. Segment name match
      var seg = clean.replace(/^\\/+/, '').split('/')[0] || '';
      if (seg) {
        var cap = seg.charAt(0).toUpperCase() + seg.slice(1);
        var tries = [cap + 'Page', cap + 'View', cap, seg + 'Page', seg];
        for (var j = 0; j < tries.length; j++) {
          var c = pages[tries[j]] || appPages[tries[j]] || window[tries[j]] || exp[tries[j]];
          if (typeof c === 'function') return c;
        }
      }

      // 4. Fallback to HomePage, Home, App, or first registered/exported component
      return (
        pages.HomePage || window.HomePage || exp.HomePage ||
        pages.Home || window.Home || exp.Home ||
        pages.App || window.App || exp.App ||
        pages.default || exp.default ||
        findFirstComponent(pages) || findFirstComponent(appPages) || findFirstComponent(exp) ||
        null
      );
    }

    class SandboxErrorBoundary extends R.Component {
      constructor(props) {
        super(props);
        this.state = { err: null };
      }
      static getDerivedStateFromError(error) {
        return { err: error ? (error.message || String(error)) : 'Render error' };
      }
      componentDidCatch(error) {
        if (typeof window.__AVERIA_REPORT_ERROR__ === 'function') {
          window.__AVERIA_REPORT_ERROR__({
            message: error ? (error.message || String(error)) : 'Render error',
            filename: 'ReactErrorBoundary'
          });
        }
      }
      render() {
        if (this.state.err) {
          return R.createElement('div', { className: 'max-w-xl mx-auto my-10 p-6 rounded-2xl bg-slate-900 border border-rose-500/40 text-slate-100 space-y-3' },
            R.createElement('div', { className: 'text-rose-400 font-bold text-sm' }, 'Preview Render Recovery'),
            R.createElement('pre', { className: 'text-xs bg-slate-950 p-3 rounded-xl overflow-auto text-slate-300' }, this.state.err),
            R.createElement('button', {
              onClick: () => { this.setState({ err: null }); window.__AVERIA_NAVIGATE__('/'); },
              className: 'px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold'
            }, 'Return Home')
          );
        }
        return this.props.children;
      }
    }

    function SandboxRouterShell() {
      var hashState = R.useState(window.location.hash || '#/');
      var currentHash = hashState[0];
      var setCurrentHash = hashState[1];
      var verState = R.useState(0);
      var ver = verState[0];
      var setVer = verState[1];

      R.useEffect(function() {
        var onHash = function() { setCurrentHash(window.location.hash || '#/'); };
        var onNav = function(e) {
          var next = e && e.detail && (e.detail.path || e.detail.route);
          if (next) setCurrentHash(next.startsWith('#') ? next : '#' + next);
          else setCurrentHash(window.location.hash || '#/');
        };
        var onDb = function() { setVer(function(v) { return v + 1; }); };
        window.addEventListener('hashchange', onHash);
        window.addEventListener('averia:navigate', onNav);
        window.addEventListener('localdb:change', onDb);
        return function() {
          window.removeEventListener('hashchange', onHash);
          window.removeEventListener('averia:navigate', onNav);
          window.removeEventListener('localdb:change', onDb);
        };
      }, []);

      var clean = '/' + (currentHash.replace(/^#\\/?/, '').split('?')[0] || '');
      var Comp = resolveRouteComponent(clean);
      if (!Comp) {
        return R.createElement('div', { className: 'p-8 text-center text-slate-400 text-sm' }, 'No route component registered for ' + clean);
      }
      return R.createElement(SandboxErrorBoundary, { key: clean },
        R.createElement('div', { className: 'w-full min-h-full', key: clean + '_' + ver },
          R.createElement(Comp, {})
        )
      );
    }

    if (!window.__averia_react_root__) {
      container.innerHTML = '';
      window.__averia_react_root__ = RD.createRoot(container);
    }
    window.__averia_react_root__.render(R.createElement(SandboxRouterShell));
  }

  async function bootEsModuleSandbox() {
    var payloadEl = document.getElementById('averia-vfs-payload');
    if (!payloadEl) return;

    var modules = [];
    try {
      modules = JSON.parse(payloadEl.textContent || '[]');
    } catch (e) {
      renderSandboxedError('Sandbox Payload Error', e.message || String(e));
      return;
    }

    if (!window.Babel || !window.React || !window.ReactDOM) {
      var waited = 0;
      while ((!window.Babel || !window.React || !window.ReactDOM) && waited < 10000) {
        await new Promise(function(r) { setTimeout(r, 80); });
        waited += 80;
      }
    }

    if (!window.Babel || !window.React || !window.ReactDOM) {
      renderSandboxedError('Runtime Dependency Error', 'React 18 or Babel Standalone failed to load in preview sandbox.');
      return;
    }

    // Bind React hooks globally for scripts referencing them directly
    window.useState = window.React.useState;
    window.useEffect = window.React.useEffect;
    window.useMemo = window.React.useMemo;
    window.useRef = window.React.useRef;
    window.useCallback = window.React.useCallback;
    window.useContext = window.React.useContext;
    window.useReducer = window.React.useReducer;
    window.Fragment = window.React.Fragment;

    var iconNames = collectLucideImports(modules);
    var pkgUrls = buildVirtualPackageUrls(iconNames);
    var blobUrlByPath = {};

    for (var i = 0; i < modules.length; i++) {
      var mod = modules[i];
      try {
        var source = String(mod.content || '');

        // Strip invalid export window.__AVERIA_PAGES__ declarations before Babel parse
        source = source.replace(/^\\s*export\\s+(?:window|\\(window\\s+as\\s+any\\))\\.__AVERIA_PAGES__.*?;?\\s*$/gm, '');

        // Strip unused react-router-dom imports (Link, Route) so Babel compiles cleanly without missing-module errors
        source = source.replace(/^\\s*import\\s*\\{[^}]*\\b(?:Link|Route)\\b[^}]*\\}\\s*from\\s*['"]react-router-dom['"];?\\s*$/gm, function(line) {
          var trimmed = line.replace(/\\b(?:Link|Route)\\s*(?:as\\s+\\w+\\s*)?,?\\s*/g, '').replace(/,\\s*\\}/, ' }');
          if (/import\\s*\\{\\s*\\}\\s*from/.test(trimmed)) {
            return '';
          }
          return trimmed;
        });
        source = source.replace(/^\\s*import\\s+(?:Link|Route)\\s+from\\s*['"]react-router-dom['"];?\\s*$/gm, '');
        // Replace <Link to=...> with <a href=...> and </Link> with </a>
        source = source.replace(/<Link\\b([^>]*?)\\bto=/g, '<a$1href=');
        source = source.replace(/<\\/Link>/g, '</a>');

        // Append export default HomePage; if no default export exists in a HomePage component file
        if (/HomePage\\.(tsx|jsx|ts|js)$/i.test(mod.path) && !/export\\s+default\\b/.test(source)) {
          if (/(?:function|const|class)\\s+HomePage\\b/.test(source)) {
            source += '\\nexport default HomePage;\\n';
          }
        }

        // Guard against router overwriting __AVERIA_APP__
        if (/router/i.test(mod.path)) {
          source = source.replace(
            /(?:window|\\(window\\s+as\\s+any\\))\\.__AVERIA_APP__\\s*=\\s*([^;\\n]+);/g,
            'if (!window.__AVERIA_APP__) { window.__AVERIA_APP__ = $1; }'
          );
        }
        // Transform TSX/TS -> clean ES module JS using classic JSX runtime (no unresolved react/jsx-runtime)
        var transformed = window.Babel.transform(source, {
          presets: [['react', { runtime: 'classic' }], 'typescript'],
          filename: mod.path
        }).code || '';

        if (/\\bReact\\./.test(transformed) && !/\\bimport\\s+React\\b/.test(transformed) && !/\\b(?:const|let|var|function)\\s+React\\b/.test(transformed)) {
          transformed = 'import React from "react";\\n' + transformed;
        }

        var linked = rewriteSpecifiers(transformed, mod.path, blobUrlByPath, pkgUrls);
        var blobUrl = URL.createObjectURL(new Blob([linked], { type: 'text/javascript' }));
        blobUrlByPath[mod.path.toLowerCase()] = blobUrl;

        var ns = await import(blobUrl);
        if (ns) {
          Object.keys(ns).forEach(function(expKey) {
            var val = ns[expKey];
            if (!val) return;
            if (expKey === 'default') {
              var baseName = mod.path.split('/').pop().replace(/\\.[^.]+$/, '');
              window.__AVERIA_EXPORTS__[baseName] = val;
              if (typeof val === 'function' && /^[A-Z]/.test(baseName)) {
                window.__AVERIA_PAGES__[baseName] = val;
                if (baseName === 'HomePage') window.__AVERIA_PAGES__['/'] = val;
              } else if (typeof val === 'object' && baseName === 'AppPages') {
                Object.assign(window.__AVERIA_PAGES__, val);
                Object.assign(window.AppPages, val);
              }
            } else {
              window.__AVERIA_EXPORTS__[expKey] = val;
              if (typeof val === 'function' && /^[A-Z]/.test(expKey)) {
                window.__AVERIA_PAGES__[expKey] = val;
                window.AppPages[expKey] = val;
                if (expKey === 'HomePage') window.__AVERIA_PAGES__['/'] = val;
              }
            }
          });
        }
      } catch (modErr) {
        console.error('[PreviewSandbox] Error compiling/loading ' + mod.path + ':', modErr);
        if (typeof window.__AVERIA_REPORT_ERROR__ === 'function') {
          window.__AVERIA_REPORT_ERROR__({
            message: modErr && modErr.message ? modErr.message : String(modErr),
            lineno: modErr && modErr.loc ? modErr.loc.line : 0,
            filename: mod.path
          });
        }
        renderSandboxedError('Compile / Module Error in ' + mod.path, modErr && modErr.message ? modErr.message : String(modErr));
        return;
      }
    }

    mountUnifiedApp();
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bootEsModuleSandbox);
  } else {
    bootEsModuleSandbox();
  }
})();
</script>`;
}

/**
 * Compiles generated `.tsx`/`.ts` files into real ES modules inside an isolated `iframe` sandbox,
 * completely eliminating raw `try { // === MODULE...` code blocks in the preview canvas.
 */
export function buildPreviewSandboxHtml(options: PreviewSandboxOptions): string {
  const { files, supabaseConfig, brandTitle } = options;
  const plan = options.plan || buildPromptDrivenFallbackPlan({
    userPrompt: brandTitle || 'Averia Application',
    workspaceFileTree: files.map(f => f.path),
  });

  const normalizedFiles = (files || []).map(f => ({
    ...f,
    path: ensureCanonicalFileExtension(f.path, f.content),
  }));

  const htmlFile = normalizedFiles.find(f => /^(?:public\/|src\/)?index\.html$/i.test(f.path));
  const cssFiles = normalizedFiles.filter(f => f.path.toLowerCase().endsWith('.css'));
  const jsModules = normalizedFiles
    .filter(f => isRunnableClientModule(f.path))
    .sort((a, b) => getTopologicalRank(a.path) - getTopologicalRank(b.path));

  let doc = htmlFile?.content?.trim() || `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${plan.appTitle}</title>
</head>
<body class="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
  <main id="app" class="flex-1 w-full min-h-screen"></main>
</body>
</html>`;

  // Strip any previously injected Averia tags OR legacy inline <script type="text/babel"> tags
  doc = doc.replace(/<!-- AVERIA_SANDBOX_HEAD_START -->[\s\S]*?<!-- AVERIA_SANDBOX_HEAD_END -->/gi, '');
  doc = doc.replace(/<!-- AVERIA_RUNTIME_HEAD_START -->[\s\S]*?<!-- AVERIA_RUNTIME_HEAD_END -->/gi, '');
  doc = doc.replace(/<script[^>]*data-file=["'][^"']+["'][^>]*>[\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<script[^>]*data-averia-[^>]*>[\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<script[^>]*type=["']text\/babel["'][^>]*>[\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<script[^>]*src=["'](?:\.\/|\.\.\/|\/|src\/|js\/)?[^"']+\.(?:js|jsx|ts|tsx)["'][^>]*>\s*<\/script>/gi, '');
  doc = doc.replace(/<link[^>]*href=["'](?:\.\/|\/)?src\/[^"']+["'][^>]*>/gi, '');
  doc = doc.replace(/<style[^>]*data-averia-css=["']true["'][^>]*>[\s\S]*?<\/style>/gi, '');
  // Remove hard-coded debug top <header> banner (e.g. Vite JSX Runtime Engine: RESOLVED...)
  doc = doc.replace(/<header[^>]*>[\s\S]*?(?:Vite JSX Runtime Engine|JSX Runtime Engine:\s*RESOLVED)[\s\S]*?<\/header>/gi, '');
  // If user app modules define their own <Navbar /> / <header> / <nav>, strip static shell <header> to prevent double headers
  const hasAppNavbar = jsModules.some(m => /<(?:Navbar|Header|nav|header)\b/i.test(m.content || ''));
  if (hasAppNavbar) {
    doc = doc.replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '');
  }

  // Ensure #app mount point exists and is clean
  doc = doc.replace(/<main\s+id=["']app["'][^>]*>[\s\S]*?<\/main>/gi, '<main id="app" class="flex-1 w-full min-h-screen"></main>');
  if (!doc.includes('id="app"') && !doc.includes('id="root"')) {
    doc = doc.includes('<body')
      ? doc.replace(/<body([^>]*)>/i, '<body$1>\n<main id="app" class="flex-1 w-full min-h-screen"></main>')
      : `<main id="app" class="flex-1 w-full min-h-screen"></main>\n${doc}`;
  }

  // Ensure Tailwind, React 18, ReactDOM 18, Babel Standalone & FontAwesome in <head>
  const cdnTags: string[] = [];
  if (!doc.includes('cdn.tailwindcss.com')) {
    cdnTags.push('<script src="https://cdn.tailwindcss.com"></script>');
  }
  if (!doc.includes('react.production.min.js')) {
    cdnTags.push('<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>');
  }
  if (!doc.includes('react-dom.production.min.js')) {
    cdnTags.push('<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>');
  }
  if (!doc.includes('@babel/standalone')) {
    cdnTags.push('<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>');
  }
  if (!doc.includes('font-awesome')) {
    cdnTags.push('<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">');
  }

  const headBridge = buildHeadBridgeScripts(plan, supabaseConfig);
  const headInjection = `${cdnTags.join('\n')}\n${headBridge}`;

  if (/<head>/i.test(doc)) {
    doc = doc.replace(/<head>/i, `<head>\n${headInjection}`);
  } else if (/<html[^>]*>/i.test(doc)) {
    doc = doc.replace(/<html([^>]*)>/i, `<html$1>\n<head>\n${headInjection}\n</head>`);
  } else {
    doc = `<!DOCTYPE html><html><head>${headInjection}</head><body>${doc}</body></html>`;
  }

  // Inline CSS cleanly
  if (cssFiles.length > 0) {
    const cssText = cssFiles.map(f => `/* ${f.path} */\n${f.content}`).join('\n\n');
    const styleEl = `<style data-averia-css="true">\n${cssText}\n</style>`;
    if (/<\/head>/i.test(doc)) {
      doc = doc.replace(/<\/head>/i, `${styleEl}\n</head>`);
    } else {
      doc = `${styleEl}\n${doc}`;
    }
  }

  // Serialize modules safely inside JSON script tag + attach ES Module Sandbox loader
  const serializedModules = escapeJsonForScriptTag(
    jsModules.map(m => ({ path: m.path, content: m.content }))
  );
  const vfsPayloadTag = `<script type="application/json" id="averia-vfs-payload">${serializedModules}</script>`;
  const esmLoaderTag = buildEsModuleSandboxLoaderScript();
  const bodyTail = `${vfsPayloadTag}\n${esmLoaderTag}`;

  if (/<\/body>/i.test(doc)) {
    doc = doc.replace(/<\/body>/i, `${bodyTail}\n</body>`);
  } else if (/<\/html>/i.test(doc)) {
    doc = doc.replace(/<\/html>/i, `${bodyTail}\n</html>`);
  } else {
    doc += `\n${bodyTail}`;
  }

  return doc;
}
