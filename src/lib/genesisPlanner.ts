import {
  classifyGenesisIntent,
  ensureCanonicalFileExtension,
  GenesisManifest,
  GenesisProjectFile,
  GenesisRouteManifestEntry,
  streamGeminiPromptWithPool,
} from '@/lib/genesisDirectEngine';

export interface GenesisPlanTask {
  id: string;
  label: string;
  stage: 'planning' | 'generating' | 'auditing' | 'repairing' | 'verified';
  targetFiles: string[];
}

export interface GenesisPlanManifest {
  appTitle: string;
  userGoal: string;
  domain: string;
  isGame: boolean;
  isEditMode: boolean;
  mountId: string;
  routes: GenesisRouteManifestEntry[];
  components: string[];
  dataLayer: string[];
  styles: string[];
  entry: string[];
  patchTargets: string[];
  requiredFiles: string[];
  collections: string[];
}

export interface GenesisDynamicPlan {
  appTitle: string;
  summary: string;
  tasks: GenesisPlanTask[];
  manifest: GenesisPlanManifest;
  plannerSource: 'gemini-json' | 'prompt-analyzer';
}

/**
 * Strips raw fenced code blocks, file markers, and extra whitespace from a user prompt
 * so a code paste never leaks into a plan title or task bullet.
 */
export function sanitizePromptForTitle(rawPrompt: string): string {
  const withoutCode = (rawPrompt || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/===FILE:[\s\S]*?===END_FILE===/gi, ' ')
    .replace(/\b(try|catch|const|let|var|function|import|export)\s*[{[(]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const stripped = withoutCode
    .replace(/^(please\s+)?(build|create|make|design|develop|generate|code|fix|update|modify|add|implement|clone)\s+(me\s+)?(a|an|the)?\s*/i, '')
    .trim();

  const words = (stripped || withoutCode || 'Workspace App').split(/\s+/).filter(Boolean).slice(0, 6);
  const title = words.join(' ').replace(/[^\w\s-]/g, '').trim();
  return title ? title.slice(0, 42) : 'Averia App';
}

function detectDomainAndRoutes(goal: string): {
  domain: string;
  isGame: boolean;
  routes: GenesisRouteManifestEntry[];
  collections: string[];
} {
  const lower = (goal || '').toLowerCase();
  const isRacing = /\b(race|racing|car|drift|garage|track|lap|nitro)\b/i.test(lower);
  const isGame = isRacing || /\b(game|snake|pong|arcade|tetris|flappy|rpg|shooter|platformer|chess|puzzle|tic\s*tac\s*toe)\b/i.test(lower);

  if (isRacing) {
    return {
      domain: 'racing-game',
      isGame: true,
      collections: ['scores', 'vehicles', 'tracks'],
      routes: [
        { route: '/', label: 'Race Arena', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Playable canvas racing arena & HUD' },
        { route: '/garage', label: 'Garage', componentName: 'GaragePage', filePath: 'src/pages/GaragePage.tsx', description: 'Vehicle upgrades & customization' },
        { route: '/leaderboard', label: 'Leaderboard', componentName: 'LeaderboardPage', filePath: 'src/pages/LeaderboardPage.tsx', description: 'Lap records & rankings' },
        { route: '/settings', label: 'Settings', componentName: 'SettingsPage', filePath: 'src/pages/SettingsPage.tsx', description: 'Audio & control preferences' },
      ],
    };
  }

  if (isGame) {
    return {
      domain: 'arcade-game',
      isGame: true,
      collections: ['scores', 'achievements'],
      routes: [
        { route: '/', label: 'Play', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Primary interactive game arena' },
        { route: '/leaderboard', label: 'Leaderboard', componentName: 'LeaderboardPage', filePath: 'src/pages/LeaderboardPage.tsx', description: 'High scores & rankings' },
        { route: '/settings', label: 'Settings', componentName: 'SettingsPage', filePath: 'src/pages/SettingsPage.tsx', description: 'Audio & difficulty controls' },
      ],
    };
  }

  if (/\b(shop|store|e-?commerce|marketplace|product|cart|checkout|catalog|fashion|shoe|sneaker|food\s*deliver|restaurant|menu)\b/i.test(lower)) {
    return {
      domain: 'commerce',
      isGame: false,
      collections: ['items', 'cart', 'orders', 'reviews'],
      routes: [
        { route: '/', label: 'Home', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Featured storefront & search' },
        { route: '/explore', label: 'Explore', componentName: 'ExplorePage', filePath: 'src/pages/ExplorePage.tsx', description: 'Filterable catalog & item details' },
        { route: '/cart', label: 'Cart', componentName: 'CartPage', filePath: 'src/pages/CartPage.tsx', description: 'Active cart & quantities' },
        { route: '/checkout', label: 'Checkout', componentName: 'CheckoutPage', filePath: 'src/pages/CheckoutPage.tsx', description: 'Order confirmation flow' },
        { route: '/orders', label: 'Orders', componentName: 'OrdersPage', filePath: 'src/pages/OrdersPage.tsx', description: 'Order history & status' },
        { route: '/settings', label: 'Settings', componentName: 'SettingsPage', filePath: 'src/pages/SettingsPage.tsx', description: 'Account & data preferences' },
      ],
    };
  }

  if (/\b(portfolio|resume|cv|agency|landing\s*page|startup|showcase|personal\s*site)\b/i.test(lower)) {
    return {
      domain: 'portfolio',
      isGame: false,
      collections: ['projects', 'testimonials', 'inquiries'],
      routes: [
        { route: '/', label: 'Overview', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Hero showcase, highlights & CTA' },
        { route: '/projects', label: 'Projects', componentName: 'ProjectsPage', filePath: 'src/pages/ProjectsPage.tsx', description: 'Filterable case studies & demos' },
        { route: '/about', label: 'About', componentName: 'AboutPage', filePath: 'src/pages/AboutPage.tsx', description: 'Experience, skills & timeline' },
        { route: '/contact', label: 'Contact', componentName: 'ContactPage', filePath: 'src/pages/ContactPage.tsx', description: 'Interactive inquiry form' },
      ],
    };
  }

  if (/\b(todo|task|kanban|project\s*manage|tracker|crm|habit|note|planner|calendar|sprint|issue)\b/i.test(lower)) {
    return {
      domain: 'productivity',
      isGame: false,
      collections: ['tasks', 'projects', 'activity'],
      routes: [
        { route: '/', label: 'Workspace', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Active tasks, quick add & filters' },
        { route: '/board', label: 'Board', componentName: 'BoardPage', filePath: 'src/pages/BoardPage.tsx', description: 'Status columns & workflow management' },
        { route: '/analytics', label: 'Analytics', componentName: 'AnalyticsPage', filePath: 'src/pages/AnalyticsPage.tsx', description: 'Completion metrics & velocity' },
        { route: '/settings', label: 'Settings', componentName: 'SettingsPage', filePath: 'src/pages/SettingsPage.tsx', description: 'Workspace & sync preferences' },
      ],
    };
  }

  return {
    domain: 'fullstack-app',
    isGame: false,
    collections: ['items', 'activity', 'settings'],
    routes: [
      { route: '/', label: 'Home', componentName: 'HomePage', filePath: 'src/pages/HomePage.tsx', description: 'Primary interactive workspace' },
      { route: '/explore', label: 'Explore', componentName: 'ExplorePage', filePath: 'src/pages/ExplorePage.tsx', description: 'Searchable records & detail view' },
      { route: '/analytics', label: 'Analytics', componentName: 'AnalyticsPage', filePath: 'src/pages/AnalyticsPage.tsx', description: 'Live metrics & activity log' },
      { route: '/settings', label: 'Settings', componentName: 'SettingsPage', filePath: 'src/pages/SettingsPage.tsx', description: 'Preferences & data backend' },
    ],
  };
}

function conciseWords(text: string, maxWords = 8): string {
  const clean = text.replace(/[`*_#]/g, '').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= maxWords) return clean;
  return words.slice(0, maxWords).join(' ');
}

function buildPromptSpecificTasks(params: {
  userPrompt: string;
  appTitle: string;
  isEditMode: boolean;
  folderName?: string | null;
  routes: GenesisRouteManifestEntry[];
  patchTargets: string[];
}): GenesisPlanTask[] {
  const { userPrompt, appTitle, isEditMode, folderName, routes, patchTargets } = params;
  const cleanGoal = sanitizePromptForTitle(userPrompt);
  const routeNames = routes.slice(0, 3).map(r => r.label).join(', ');
  const folderHint = folderName ? ` in ${folderName}` : '';

  const tasks: GenesisPlanTask[] = [];
  if (isEditMode) {
    tasks.push({
      id: 'inspect',
      label: conciseWords(`Inspect ${patchTargets.length || 'existing'} workspace files${folderHint}`),
      stage: 'planning',
      targetFiles: patchTargets.slice(0, 3),
    });
    tasks.push({
      id: 'patch',
      label: conciseWords(`Patch ${cleanGoal} across target modules`),
      stage: 'generating',
      targetFiles: patchTargets,
    });
  } else {
    tasks.push({
      id: 'plan',
      label: conciseWords(`Map ${cleanGoal} schema and routes`),
      stage: 'planning',
      targetFiles: ['manifest.json', 'src/lib/dataSdk.ts'],
    });
    tasks.push({
      id: 'data',
      label: conciseWords(`Build DataSDK store for ${appTitle}`),
      stage: 'generating',
      targetFiles: ['src/lib/dataSdk.ts', 'src/lib/engine.ts'],
    });
    tasks.push({
      id: 'views',
      label: conciseWords(`Create ${routeNames || 'interactive'} modular views`),
      stage: 'generating',
      targetFiles: ['index.html', ...routes.map(r => r.filePath).slice(0, 6)],
    });
  }

  tasks.push({
    id: 'verify',
    label: conciseWords(`Verify TSX modules and live preview`),
    stage: 'auditing',
    targetFiles: ['src/router.tsx', 'src/lib/qaGuard.ts'],
  });

  if (folderName) {
    tasks.push({
      id: 'sync',
      label: conciseWords(`Sync verified build to ${folderName}`),
      stage: 'verified',
      targetFiles: patchTargets.slice(0, 4),
    });
  }

  return tasks;
}

function extractExistingWorkspaceMetadata(existingFiles: GenesisProjectFile[] = []): {
  appTitle?: string;
  routes?: GenesisRouteManifestEntry[];
  collections?: string[];
  isGame?: boolean;
  userGoal?: string;
} {
  const manifestFile = existingFiles.find(f => f.path.toLowerCase() === 'manifest.json');
  if (manifestFile) {
    try {
      const parsed = JSON.parse(manifestFile.content);
      if (parsed && typeof parsed === 'object') {
        return {
          appTitle: typeof parsed.appTitle === 'string' && parsed.appTitle.trim() ? parsed.appTitle.trim() : undefined,
          routes: Array.isArray(parsed.routes) && parsed.routes.length > 0 ? parsed.routes : undefined,
          collections: Array.isArray(parsed.collections) && parsed.collections.length > 0 ? parsed.collections : undefined,
          isGame: typeof parsed.isGame === 'boolean' ? parsed.isGame : undefined,
          userGoal: typeof parsed.userGoal === 'string' && parsed.userGoal.trim() ? parsed.userGoal.trim() : undefined,
        };
      }
    } catch {}
  }

  const indexFile = existingFiles.find(f => /(^|\/)index\.html$/i.test(f.path));
  const titleMatch = indexFile?.content?.match(/<title>([^<]+)<\/title>/i);
  const dataSdkFile = existingFiles.find(f => /dataSdk\.(ts|js)$/i.test(f.path));
  const collectionsMatch = dataSdkFile?.content?.match(/DEFAULT_SEEDS[^=]*=\s*(\{[\s\S]*?\});/);
  let collections: string[] | undefined;
  if (collectionsMatch) {
    try {
      collections = Object.keys(JSON.parse(collectionsMatch[1]));
    } catch {}
  }

  return {
    appTitle: titleMatch?.[1]?.trim() || undefined,
    collections,
  };
}

export function buildPromptDrivenFallbackPlan(params: {
  userPrompt: string;
  workspaceFileTree?: string[];
  existingFiles?: GenesisProjectFile[];
  folderName?: string | null;
  isFollowUpEdit?: boolean;
}): GenesisDynamicPlan {
  const existingTree = params.workspaceFileTree || (params.existingFiles || []).map(f => f.path);
  const intent = classifyGenesisIntent({
    userPrompt: params.userPrompt,
    workspaceFiles: params.existingFiles,
    workspaceFileTree: existingTree,
    isFollowUpEdit: params.isFollowUpEdit,
  });

  const existingMeta = extractExistingWorkspaceMetadata(params.existingFiles);
  const isEditMode = Boolean(intent.isRepairOrEdit && (intent.hasExistingWorkspace || params.isFollowUpEdit));

  const rawAppTitle = isEditMode && existingMeta.appTitle
    ? existingMeta.appTitle
    : (isEditMode ? (params.folderName || 'Workspace App') : sanitizePromptForTitle(params.userPrompt));
  const appTitle = rawAppTitle;

  const detected = detectDomainAndRoutes(isEditMode && existingMeta.userGoal ? existingMeta.userGoal : params.userPrompt);
  const domain = detected.domain;
  const isGame = isEditMode && typeof existingMeta.isGame === 'boolean' ? existingMeta.isGame : detected.isGame;
  const routes = isEditMode && existingMeta.routes ? existingMeta.routes : detected.routes;
  const collections = isEditMode && existingMeta.collections ? existingMeta.collections : detected.collections;

  const components = ['src/components/ui.tsx'];
  const dataLayer = ['schema.sql', 'server/index.ts', 'src/lib/dataSdk.ts', 'src/lib/engine.ts'];
  const styles = ['src/styles.css'];
  const entry = ['index.html', 'src/router.tsx', 'src/lib/qaGuard.ts', 'manifest.json'];
  const viewFiles = Array.from(new Set(routes.map(r => ensureCanonicalFileExtension(r.filePath))));

  const lower = (params.userPrompt || '').toLowerCase();
  const matchedRouteFiles = routes
    .filter(r => {
      const slug = r.route.replace(/^\//, '').toLowerCase();
      const label = (r.label || '').toLowerCase();
      const comp = (r.componentName || '').toLowerCase();
      return (slug && lower.includes(slug)) || (label && lower.includes(label)) || (comp && lower.includes(comp));
    })
    .map(r => ensureCanonicalFileExtension(r.filePath));

  const patchTargets = isEditMode
    ? (intent.detectedErrorFiles.length > 0
        ? intent.detectedErrorFiles
        : Array.from(new Set([
            ...( /\b(style|css|theme|color|dark|light|font|spacing)\b/i.test(lower) ? ['src/styles.css', 'src/components/ui.tsx'] : [] ),
            ...( /\b(data|db|database|supabase|seed|store|auth|crud)\b/i.test(lower) ? ['src/lib/dataSdk.ts', 'src/lib/engine.ts'] : [] ),
            ...( /\b(route|nav|menu|header|sidebar|link)\b/i.test(lower) ? ['src/router.tsx', 'index.html'] : [] ),
            ...(matchedRouteFiles.length > 0 ? matchedRouteFiles : ['src/pages/HomePage.tsx']),
          ])))
    : [...dataLayer, ...styles, ...components, ...entry, ...viewFiles];

  const requiredFiles = Array.from(new Set([...dataLayer, ...styles, ...components, ...entry, ...viewFiles]));
  const tasks = buildPromptSpecificTasks({
    userPrompt: params.userPrompt,
    appTitle,
    isEditMode,
    folderName: params.folderName,
    routes,
    patchTargets,
  });

  return {
    appTitle,
    summary: isEditMode
      ? `Targeted ${intent.mode === 'error-repair' ? 'repair' : 'update'} for ${appTitle} (${patchTargets.length} file${patchTargets.length === 1 ? '' : 's'})`
      : `Full-stack ${domain} application for ${appTitle}`,
    tasks,
    manifest: {
      appTitle,
      userGoal: (isEditMode && existingMeta.userGoal ? existingMeta.userGoal : params.userPrompt).slice(0, 240),
      domain,
      isGame,
      isEditMode,
      mountId: 'app',
      routes,
      components,
      dataLayer,
      styles,
      entry,
      patchTargets,
      requiredFiles,
      collections,
    },
    plannerSource: 'prompt-analyzer',
  };
}

function parsePlannerJson(rawText: string): any | null {
  if (!rawText) return null;
  let cleaned = rawText.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

/**
 * Runtime Prompt-Driven Dynamic Planner (`genesisPlanner`).
 * Calls the Gemini key pool to generate a prompt-specific task plan and file/route manifest
 * before code generation begins, with deterministic prompt-analyzed fallback if offline.
 */
export async function runGenesisDynamicPlanner(params: {
  userPrompt: string;
  workspaceFileTree?: string[];
  existingFiles?: GenesisProjectFile[];
  folderName?: string | null;
  availableKeys?: string[];
  preferredModel?: string;
  isFollowUpEdit?: boolean;
  signal?: AbortSignal;
}): Promise<GenesisDynamicPlan> {
  const intent = classifyGenesisIntent({
    userPrompt: params.userPrompt,
    workspaceFiles: params.existingFiles,
    workspaceFileTree: params.workspaceFileTree,
    isFollowUpEdit: params.isFollowUpEdit,
  });

  const fallback = buildPromptDrivenFallbackPlan({
    userPrompt: params.userPrompt,
    workspaceFileTree: params.workspaceFileTree,
    existingFiles: params.existingFiles,
    folderName: params.folderName,
    isFollowUpEdit: params.isFollowUpEdit || intent.isRepairOrEdit,
  });

  // Never invoke full-app planner when repairing an existing workspace error trace
  if (intent.mode === 'error-repair' && fallback.manifest.isEditMode) {
    return fallback;
  }

  const keys = params.availableKeys || [];
  if (keys.length === 0) {
    return fallback;
  }

  const treePreview = (params.workspaceFileTree || []).slice(0, 40).join(', ') || '(empty workspace)';
  const systemInstruction = `You are Genesis Planner, a concise software architecture planner.
Inspect the user's request and current workspace files, then return STRICT JSON ONLY matching this schema:
{
  "appTitle": "Short clean app title (2-5 words, no code)",
  "summary": "One concise sentence describing what will be built or updated",
  "domain": "e.g. productivity | portfolio | commerce | analytics | racing-game | arcade-game | social | tool",
  "isGame": false,
  "collections": ["domain_collection_1", "domain_collection_2"],
  "tasks": [
    { "id": "t1", "label": "Concise 5-8 word runtime action from prompt", "stage": "planning", "targetFiles": ["src/lib/dataSdk.ts"] }
  ],
  "manifest": {
    "routes": [
      { "route": "/", "label": "Home", "componentName": "HomePage", "filePath": "src/pages/HomePage.tsx", "description": "..." },
      { "route": "/explore", "label": "Explore", "componentName": "ExplorePage", "filePath": "src/pages/ExplorePage.tsx", "description": "..." }
    ],
    "components": ["src/components/ui.tsx"],
    "dataLayer": ["schema.sql", "server/index.ts", "src/lib/dataSdk.ts", "src/lib/engine.ts"],
    "styles": ["src/styles.css"],
    "entry": ["index.html", "src/router.tsx", "src/lib/qaGuard.ts", "manifest.json"],
    "patchTargets": ["src/pages/HomePage.tsx"]
  }
}
RULES:
- Tasks MUST be 3 to 6 concise bullets (~5-8 words each) strictly tailored to the user's actual prompt and folder context.
- NEVER include game-loop steps unless the user asked for a game.
- NEVER include e-commerce cart/checkout routes unless the prompt is a shop/store/marketplace.
- STRICTLY FORBIDDEN: Never create monolithic multi-page files (AppPages.tsx, AllPages.tsx, Views.tsx). Every route MUST map to its own standalone file "src/pages/<ComponentName>.tsx" (under 250 lines).
- In Follow-up Edit Mode, set "patchTargets" to ONLY the specific file(s) needed for the edit; leave untouched routes and src/router.tsx undisturbed.
- Return valid JSON only, zero markdown prose.`;

  const userMessage = `User Prompt: ${params.userPrompt}
Workspace Folder: ${params.folderName || 'Virtual IDE'}
Existing Files: ${treePreview}
Follow-up Edit Mode: ${fallback.manifest.isEditMode ? 'YES (prefer surgical patchTargets on existing files)' : 'NO (full build)'}`;

  try {
    const res = await streamGeminiPromptWithPool({
      systemInstruction,
      userPrompt: userMessage,
      availableKeys: keys,
      preferredModel: params.preferredModel,
      keySlot: 0,
      maxOutputTokens: 2048,
      temperature: 0.15,
      responseMimeType: 'application/json',
      signal: params.signal,
    });

    const parsed = parsePlannerJson(res.text);
    if (!parsed || typeof parsed !== 'object') {
      return fallback;
    }

    const appTitle = typeof parsed.appTitle === 'string' && parsed.appTitle.trim().length > 1
      ? sanitizePromptForTitle(parsed.appTitle)
      : fallback.appTitle;

    const rawRoutes: any[] = Array.isArray(parsed?.manifest?.routes) ? parsed.manifest.routes : [];
    const normalizedRoutes: GenesisRouteManifestEntry[] = [];
    const seenRoutes = new Set<string>();

    for (const r of rawRoutes) {
      if (!r || typeof r.route !== 'string') continue;
      const routePath = r.route.startsWith('/') ? r.route : `/${r.route}`;
      if (seenRoutes.has(routePath.toLowerCase())) continue;
      seenRoutes.add(routePath.toLowerCase());
      const isRoot = routePath === '/';
      const compName = isRoot
        ? 'HomePage'
        : (typeof r.componentName === 'string' && /^[A-Z][A-Za-z0-9]*$/.test(r.componentName)
          ? r.componentName
          : `${routePath.replace(/[^a-zA-Z0-9]/g, '').replace(/^[a-z]/, c => c.toUpperCase()) || 'Sub'}Page`);
      normalizedRoutes.push({
        route: routePath,
        label: typeof r.label === 'string' && r.label.trim() ? r.label.trim() : (isRoot ? 'Home' : compName.replace(/Page$/, '')),
        componentName: compName,
        filePath: isRoot ? 'src/pages/HomePage.tsx' : `src/pages/${compName}.tsx`,
        description: typeof r.description === 'string' ? r.description : undefined,
      });
    }

    if (!seenRoutes.has('/')) {
      normalizedRoutes.unshift({
        route: '/',
        label: 'Home',
        componentName: 'HomePage',
        filePath: 'src/pages/HomePage.tsx',
        description: 'Primary interactive workspace',
      });
    }

    const rawTasks: any[] = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    const normalizedTasks: GenesisPlanTask[] = rawTasks
      .filter(t => t && typeof t.label === 'string' && t.label.trim().length > 3)
      .slice(0, 6)
      .map((t, idx) => ({
        id: typeof t.id === 'string' ? t.id : `task_${idx + 1}`,
        label: conciseWords(t.label, 9),
        stage: (['planning', 'generating', 'auditing', 'repairing', 'verified'].includes(t.stage)
          ? t.stage
          : idx === 0
            ? 'planning'
            : idx >= rawTasks.length - 1
              ? 'auditing'
              : 'generating') as GenesisPlanTask['stage'],
        targetFiles: Array.isArray(t.targetFiles)
          ? t.targetFiles.map((p: any) => ensureCanonicalFileExtension(String(p)))
          : [],
      }));

    const normalizeList = (arr: any, def: string[]) =>
      Array.isArray(arr) && arr.length > 0
        ? Array.from(new Set(arr.map((p: any) => ensureCanonicalFileExtension(String(p)))))
        : def;

    const components = normalizeList(parsed?.manifest?.components, fallback.manifest.components);
    const dataLayer = normalizeList(parsed?.manifest?.dataLayer, fallback.manifest.dataLayer);
    const styles = normalizeList(parsed?.manifest?.styles, fallback.manifest.styles);
    const entry = normalizeList(parsed?.manifest?.entry, fallback.manifest.entry);
    const patchTargets = normalizeList(parsed?.manifest?.patchTargets, fallback.manifest.patchTargets);
    const effectiveRoutes = fallback.manifest.isEditMode ? fallback.manifest.routes : normalizedRoutes;
    const requiredFiles = Array.from(new Set([
      ...dataLayer,
      ...styles,
      ...components,
      ...entry,
      ...effectiveRoutes.map(r => ensureCanonicalFileExtension(r.filePath)),
    ]));

    const preservedTitle = fallback.manifest.isEditMode
      ? fallback.appTitle
      : (typeof parsed.appTitle === 'string' && parsed.appTitle.trim().length > 1
          ? sanitizePromptForTitle(parsed.appTitle)
          : fallback.appTitle);

    const preservedCollections = fallback.manifest.isEditMode
      ? fallback.manifest.collections
      : (Array.isArray(parsed.collections) && parsed.collections.length > 0
          ? parsed.collections.map((c: any) => String(c).toLowerCase().replace(/[^a-z0-9_]/g, '')).filter(Boolean).slice(0, 6)
          : fallback.manifest.collections);

    return {
      appTitle: preservedTitle,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : fallback.summary,
      tasks: normalizedTasks.length >= 2 ? normalizedTasks : fallback.tasks,
      manifest: {
        appTitle: preservedTitle,
        userGoal: fallback.manifest.isEditMode ? fallback.manifest.userGoal : params.userPrompt.slice(0, 240),
        domain: typeof parsed.domain === 'string' ? parsed.domain : fallback.manifest.domain,
        isGame: typeof parsed.isGame === 'boolean' ? parsed.isGame : fallback.manifest.isGame,
        isEditMode: fallback.manifest.isEditMode,
        mountId: 'app',
        routes: fallback.manifest.isEditMode ? fallback.manifest.routes : normalizedRoutes,
        components,
        dataLayer,
        styles,
        entry,
        patchTargets: fallback.manifest.isEditMode ? fallback.manifest.patchTargets : patchTargets,
        requiredFiles,
        collections: preservedCollections,
      },
      plannerSource: 'gemini-json',
    };
  } catch (err) {
    console.warn('[GenesisPlanner] Falling back to prompt analyzer:', err);
    return fallback;
  }
}

export function toLegacyGenesisManifest(plan: GenesisDynamicPlan): GenesisManifest {
  return {
    appTitle: plan.manifest.appTitle,
    userGoal: plan.manifest.userGoal,
    isGame: plan.manifest.isGame,
    mountId: plan.manifest.mountId || 'app',
    routes: plan.manifest.routes,
    requiredFiles: plan.manifest.requiredFiles,
  };
}
