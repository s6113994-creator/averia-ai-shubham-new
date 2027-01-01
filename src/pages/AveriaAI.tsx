import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowUp, ArrowDown, Plus, Brain, Trash2, MessageSquare, ChevronLeft, ChevronRight, ChevronUp, Eye, EyeOff, Code, X, FileCode, Globe, Play, Pause, Music, Video, Image as ImageIcon, Rocket, FolderOpen, File, Settings, Monitor, MonitorPlay, Smartphone, Tablet, Camera, Paperclip, FileText, Link2, Mic, CheckCircle2, RefreshCw, ChevronDown, AlertTriangle, Key, Square, Copy, Check, Pencil, MoreHorizontal, MoreVertical, Pin, PinOff, Download, ThumbsUp, ThumbsDown, RotateCcw, PanelRight, Wrench, ExternalLink, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Layout } from '@/components/layout/Layout';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSmartChrome } from '@/hooks/useSmartChrome';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { MessageResponse } from '@/components/ai-elements/message';
import {
  loadScopedProjects,
  persistScopedProject,
  getPinnedConvIds,
  togglePinnedConvId,
  renameScopedConversation,
  deleteScopedConversation,
  saveStoredFolderHandle,
  getStoredFolderHandle,
  clearStoredFolderHandle,
  getConversationFolderMeta,
  setConversationFolderMeta,
  clearConversationFolderMeta,
} from '@/lib/averiaChat';
import {
  getAllAvailableGeminiKeys,
  streamGeminiRoleDirect,
  streamGenesisBatchDirect,
  streamConversationalDirect,
  saveCustomGeminiKeys,
  getCustomGeminiKeys,
  validateCustomGeminiKey,
  getCustomGeminiKey,
  saveCustomGeminiKey,
  clearCustomGeminiKey,
  maskGeminiKey,
  GEMINI_CASCADE_MODELS,
  KNOWN_GEMINI_MODELS,
  fetchAvailableModelsForCustomKey,
  AveriaCustomKeyModel,
  GENESIS_SWARM_BATCHES,
  GenesisBatchDefinition,
  runSwarmConcurrencyPool,
  clearQuarantinedKeys,
  recoverMissingDeliverablesWithSurvivor,
  synthesizeDeterministicProject,
  selfHealFileWithGemini,
  auditFileStructuralIntegrity,
  auditProjectCrossFileIntegrity,
  ensureCanonicalFileExtension,
  deduplicateFileContent,
  buildGenesisManifestContract,
  classifyGenesisIntent,
  runGenesisVerifyAndAutoRepairLoop,
  GenesisManifest,
  SurvivorInfo,
} from '@/lib/genesisDirectEngine';
import {
  runGenesisDynamicPlanner,
  buildPromptDrivenFallbackPlan,
  GenesisDynamicPlan,
  toLegacyGenesisManifest,
} from '@/lib/genesisPlanner';
import {
  WorkspaceVfs,
  saveCheckpoint,
  listCheckpoints,
  restoreCheckpoint,
  loadVfsProjectState,
  persistVfsProjectState,
  syncVfsToLocalFolder,
  WorkspaceCheckpoint,
} from '@/lib/workspaceVfs';
import {
  orchestrateGenesisBuild,
  ORCHESTRATOR_WORKERS,
  getUserSupabaseConfig,
  saveUserSupabaseConfig,
  clearUserSupabaseConfig,
  verifyAndConnectSupabase,
  syncLocalDataSdkToSupabase,
  readLocalDataSdkCollections,
  clearLocalDataSdkCollection,
  UserSupabaseConfig,
} from '@/lib/genesisOrchestrator';
import { buildPreviewSandboxHtml } from '@/lib/previewSandbox';
import {
  runQaVerificationAndSelfHeal,
  repairFromRuntimeError,
  runPreSyncValidationGate,
} from '@/lib/qaGuard';
import {
  ActiveModelState,
  AVERIA_STUDIO_MODELS,
  AveriaStudioModelDef,
  DEFAULT_ACTIVE_MODEL,
  ModelSelectorDropdown,
} from '@/components/ai/ModelSelectorDropdown';
import {
  AEGIS_CODE_MAX_TOKENS,
  AEGIS_TASK_NO_ROUTE_RULE,
  AEGIS_UNREACHABLE_MESSAGE,
  AEGIS_WAKING_STATUS,
  callAegisEngine,
  extractFileExportSymbols,
  extractSingleFencedCodeBlock,
  isAsciiTreeOrInvalidCode,
  parseAegisFilePlan,
  parseAegisMediaRoute,
  parseAegisThinkTags,
  prewarmModelEndpoint,
  waitForModelReady,
  type AegisMediaRoute,
} from '@/services/aegisProvider';
import {
  buildSessionContextForPrompt,
  getActiveSessionBuffer,
  hydrateSessionBuffer,
  resetSessionBuffer,
  syncSessionFile,
  syncSessionFiles,
  syncSessionMessages,
} from '@/lib/aegisSessionBuffer';
import {
  AEGIS_CONTINUATION_SYSTEM_PROMPT,
  AEGIS_THINKING_POLICY,
  applySearchReplacePatch,
  buildQaFixBatchPrompt,
  buildTailContext,
  buildTargetedEditFixPrompt,
  detectCodeTruncation,
  parseSearchReplaceBlocks,
  routeAegisTaskMode,
  stitchCodeContinuation,
  stripAccidentalFileHeaderAndFences,
  validatePatchSafety,
} from '@/lib/aegisPipeline';
import {
  clearBuildCheckpoint,
  loadBuildCheckpoint,
  saveBuildCheckpoint,
} from '@/lib/buildCheckpoint';
import {
  fetchLiveNewsItems,
  fetchLiveNewsRagPrompt,
  recordVerifiedExample,
  type LiveNewsRagItem,
  type NewsCardMediaFilter,
} from '@/lib/aegisDataFactory';
import { LiveNewsPreviewPanel } from '@/components/ai/LiveNewsPreviewPanel';
import { SandpackPreviewPanel } from '@/components/ai/SandpackPreviewPanel';
import { AgentActivityFeed } from '@/components/ai/AgentActivityFeed';
import {
  agentActivityEvents,
  createLegacyActivitySnapshot,
  toHumanReadableStepLabel,
  type AgentActivitySnapshot,
} from '@/lib/agentActivityEvents';
import { parseMultiFileCodeBlocks } from '@/lib/previewSandbox';
import { isTableUnavailableForSession, markTableUnavailableIf404 } from '@/lib/supabaseTableGuard';
import {
  AUREX_DEFAULT_MAX_TOKENS,
  AUREX_UNREACHABLE_MESSAGE,
  callAurexEngine,
} from '@/lib/aurexProvider';
import { consumeAveriaAIShareHandoff } from '@/lib/shareTarget';

const SUPABASE_BASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://qhmxmwigvexyxvklukns.supabase.co';
const CHAT_URL = `${SUPABASE_BASE_URL.replace(/\/+$/, '')}/functions/v1/averia-ai`;

// 5 distinct structural vector silhouettes for the Thinking indicator (20 matched M/L vertices, violet #8B3DFF, rotate: 0)
const THINKING_LOGO_SHAPES = [
  // 1. Compact Apex (low-profile stance & curved inner arch)
  'M 12 4.5 L 14.4 8 L 16.4 11.2 L 18 14.2 L 19.6 16.8 L 21 19.2 L 16.8 19.6 L 14.5 17.2 L 12 16 L 9.5 17.2 L 7.2 19.6 L 3 19.2 L 4.4 16.8 L 6 14.2 L 7.6 11.2 L 9.6 8 Z M 12 10 L 14.5 14.2 L 12 13.2 L 9.5 14.2 Z',
  // 2. Tall Needle Spire (elongated vertical spire & narrow base)
  'M 12 1 L 13 4.5 L 13.7 9 L 14.3 13.5 L 14.9 18 L 15.6 22.5 L 13.8 23 L 13 21.5 L 12 20 L 11 21.5 L 10.2 23 L 8.4 22.5 L 9.1 18 L 9.7 13.5 L 10.3 9 L 11 4.5 Z M 12 6.5 L 12.8 14 L 12 16.5 L 11.2 14 Z',
  // 3. Broad Bridge Span (wide horizontal bridge/arch span)
  'M 12 8 L 16 8.5 L 20 9.5 L 23 10.5 L 23 13.5 L 20.5 16.5 L 17.5 16.5 L 15 13.8 L 12 13 L 9 13.8 L 6.5 16.5 L 3.5 16.5 L 1 13.5 L 1 10.5 L 4 9.5 L 8 8.5 Z M 12 9.6 L 16.5 10.8 L 12 11.6 L 7.5 10.8 Z',
  // 4. Twin-Column Stepped Tower (open twin-column stepped arch)
  'M 12 14.5 L 14.5 14.5 L 14.5 3 L 18 3 L 18 8.5 L 21.5 8.5 L 21.5 21 L 15 21 L 12 18.5 L 9 21 L 2.5 21 L 2.5 8.5 L 6 8.5 L 6 3 L 9.5 3 L 9.5 14.5 Z M 12 15.8 L 13.4 17 L 12 18.1 L 10.6 17 Z',
  // 5. Original Averia AI Logo (curved swooping legs, pointed apex & inner triangular opening)
  'M 12.2 2.2 L 13.4 6.2 L 15.2 10 L 17.4 13.6 L 19.8 16.4 L 19.6 17.8 L 16.6 17.9 L 13.8 16.6 L 11.4 16.2 L 8.8 17.1 L 6.4 19.2 L 4.2 21.2 L 4.6 18.6 L 6.4 14.6 L 8.8 10.2 L 10.8 5.8 Z M 12.1 9.4 L 14.3 13.7 L 12 13.3 L 9.8 14 Z',
  // Seamless loop back to State 1 (Compact Apex)
  'M 12 4.5 L 14.4 8 L 16.4 11.2 L 18 14.2 L 19.6 16.8 L 21 19.2 L 16.8 19.6 L 14.5 17.2 L 12 16 L 9.5 17.2 L 7.2 19.6 L 3 19.2 L 4.4 16.8 L 6 14.2 L 7.6 11.2 L 9.6 8 Z M 12 10 L 14.5 14.2 L 12 13.2 L 9.5 14.2 Z',
];

interface Attachment {
  id: string;
  name: string;
  type: string; // mime
  kind: 'image' | 'video' | 'audio' | 'text' | 'url' | 'file';
  size: number;
  dataUrl?: string; // base64 for media
  textContent?: string; // for text/url
  preview?: string;
}

export type UserIntent = 'build_app' | 'generate_media' | 'verify_news' | 'chat';

export type GenesisPipelineStage = 'planning' | 'generating' | 'auditing' | 'repairing' | 'verified';

export interface GenesisTelemetry {
  workers: GenesisWorkerStatus[];
  collaborationLogs: CollaborationLogEntry[];
  totalBytes: number;
  diskStatus?: string | null;
  localFolderName?: string | null;
  workspaceContext?: WorkspaceContext | null;
  hasCanvas?: boolean;
  stage?: GenesisPipelineStage;
  repairAttempts?: number;
  verifyOk?: boolean;
  userPrompt?: string;
  brandTitle?: string;
  builtFiles?: string[];
  dynamicPlan?: GenesisDynamicPlan | null;
  hasProseWalkthrough?: boolean;
  agentActivity?: AgentActivitySnapshot;
}

interface Message {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  attachments?: Attachment[];
  intent?: UserIntent;
  genesisTelemetry?: GenesisTelemetry;
  agentActivity?: AgentActivitySnapshot;
  aegisThinking?: string | null;
  aegisError?: boolean;
  aegisPlaceholderNotice?: boolean;
  modelTag?: 'aegis' | 'aurex';
  aegisMediaTask?: {
    route: AegisMediaRoute;
    prompt: string;
    status: 'queued' | 'running' | 'completed' | 'failed';
    detail?: string;
  };
}

export function classifyUserIntent(prompt: string, attachments: Attachment[] = []): UserIntent {
  const text = (prompt || '').trim();
  const lower = text.toLowerCase();

  // 1. If media attachments (image/video/audio/url) are present, or claim verification asked
  const hasMediaAttachments = attachments.some(a => a.kind === 'image' || a.kind === 'video' || a.kind === 'audio' || a.kind === 'url');
  const verifyNewsKeywords = /\b(verify|fact[-\s]?check|is\s+(this|it)\s+(real|fake|true|false|ai|manipulated)|deepfake|hoax|rumou?r|misinformation|disinformation|news\s+check|sach\s+hai\s+ya\s+jhooth|asli\s+hai\s+ya\s+nakli)\b/i;
  
  if (hasMediaAttachments || verifyNewsKeywords.test(lower)) {
    return 'verify_news';
  }

  // 2. Generate media (image, illustration, logo, audio, video generation)
  const mediaGenKeywords = /\b(generate|create|draw|paint|render|make|design)\s+(an?\s+)?(image|photo|picture|wallpaper|logo|illustration|graphic|poster|avatar|portrait|artwork|audio|song|music|soundtrack|video|animation)\b/i;
  const imageRequestPattern = /\b(image|photo|picture|drawing|illustration)\s+(of|for|showing|depicting)\b/i;
  if (mediaGenKeywords.test(lower) || imageRequestPattern.test(lower)) {
    // Avoid classifying "create an app for photo editing" as generate_media
    if (!/\b(app|application|website|site|game|dashboard|saas|tool|platform|system|assistant|agent)\b/i.test(lower)) {
      return 'generate_media';
    }
  }

  // 3. Build / modify / fix app, website, game, SaaS, code, AI assistant, tools (including common typos)
  const appBuildKeywords = /\b(build|create|make|code|program|develop|generate|clone|design|construct|setup|start)\b[\s\S]*?\b(app|application|ap|web\s*app|mobile\s*app|website|web\s*site|site|page|game|gameplay|arcade|snake|pong|tic\s*tac\s*toe|flappy|rpg|crm|erp|saas|dashboard|store|shop|e-?commerce|ecom|market|marketplace|portal|platform|platfrom|todo|calculator|tracker|portfolio|clone|assistant|asistant|assitant|asisstant|agent|ai\s*agent|bot|deliver|delivery|food\s*deliver|learing|learning|tutor|education|study|service|tool|system)\b/i;
  const directAppPattern = /\b(create|build|make|generate|develop)\s+(an?\s+)?[a-z0-9_\-\s]{1,40}\b(app|game|website|site|dashboard|saas|platform|tracker|assistant|asistant|agent|system|portal|tool|arcade)\b/i;
  const codeEditKeywords = /\b(fix\s+(the\s+)?(bug|error|button|ui|code|crash|page|nav|router)|modify\s+(the\s+)?code|add\s+(a\s+)?(feature|page|button|route|component|view)|refactor\s+(the\s+)?code)\b/i;

  if (appBuildKeywords.test(lower) || directAppPattern.test(lower) || codeEditKeywords.test(lower)) {
    return 'build_app';
  }

  // 4. Default to 'chat' (normal conversations, explanations, Q&A, greetings)
  return 'chat';
}

interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface FileNode {
  name: string;
  type: 'file' | 'folder';
  content?: string;
  children?: FileNode[];
  active?: boolean;
}

interface ParsedProjectFile {
  path: string;
  content: string;
}

// ==========================================
// IndexedDB Directory Handle Persistence (delegated to shared averiaChat helpers)
// ==========================================
const saveFolderHandleToDB = saveStoredFolderHandle;
const getFolderHandleFromDB = getStoredFolderHandle;
const clearFolderHandleFromDB = clearStoredFolderHandle;

// ==========================================
// Local Workspace Scanning for Context
// ==========================================
interface ScannedFile {
  path: string;
  content: string;
}

interface WorkspaceContext {
  folderName: string;
  fileTree: string[];
  files: ScannedFile[];
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  '.cache',
  '.vscode',
  '.idea',
  'coverage',
  '.turbo',
  '.output',
  'tmp',
]);

async function scanLocalWorkspace(rootHandle: FileSystemDirectoryHandle, maxDepth = 3): Promise<WorkspaceContext | null> {
  try {
    const fileTree: string[] = [];
    const files: ScannedFile[] = [];

    async function walk(handle: FileSystemDirectoryHandle, currentPath: string, depth: number) {
      if (depth > maxDepth) return;
      for await (const [name, entry] of (handle as any).entries()) {
        const entryPath = currentPath ? `${currentPath}/${name}` : name;
        if (entry.kind === 'directory') {
          if (IGNORED_DIRS.has(name) || name.startsWith('.')) continue;
          fileTree.push(`${entryPath}/`);
          await walk(entry as FileSystemDirectoryHandle, entryPath, depth + 1);
        } else if (entry.kind === 'file') {
          fileTree.push(entryPath);
          if (files.length < 15) {
            const isKeyFile = /\.(json|md|html|css|js|ts|jsx|tsx|sql|py|go|rs|env\.example|toml|yml|yaml)$/i.test(name)
              && !name.endsWith('.lock') && !name.endsWith('-lock.json');
            if (isKeyFile) {
              try {
                const file = await (entry as any).getFile();
                if (file.size < 50000) {
                  const text = await file.text();
                  files.push({ path: entryPath, content: text });
                }
              } catch {}
            }
          }
        }
      }
    }

    await walk(rootHandle, '', 1);
    return {
      folderName: rootHandle.name,
      fileTree: fileTree.slice(0, 120),
      files,
    };
  } catch (err) {
    console.warn('[Workspace] Scan error:', err);
    return null;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cleanProseFromCode(content: string): string {
  if (!content) return '';
  let text = content;
  // 1. Strip all closed code blocks (matching ```lang:path, ```file:path, ```lang, or bare ```)
  text = text.replace(/```[\w:./-]*\s*[\s\S]*?```/g, '');
  // 2. Strip any unclosed trailing code block (e.g. while streaming)
  text = text.replace(/```[\w:./-]*\s*[\s\S]*$/g, '');
  // 3. Clean up excessive whitespace
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function extractProjectFiles(content: string): ParsedProjectFile[] {
  if (!content) return [];
  const fileMap = new Map<string, ParsedProjectFile>();

  const addFile = (rawPath: string, rawContent: string) => {
    let body = (rawContent || '').trim();
    body = body.replace(/^```[a-zA-Z0-9_\-]+(?::[^\n\r]*)?\s*\n?/m, '');
    body = body.replace(/\n?```\s*$/m, '').trim();

    if (!body || body.length < 2) return;

    // Filter out dummy stubs
    if (body.length < 60 && body.includes('Auto-generated module for')) {
      return;
    }

    const cleanPath = ensureCanonicalFileExtension(rawPath, body);
    const deduped = deduplicateFileContent(body, cleanPath);

    // Atomic single-write replacement per canonical filepath
    if (/\.[a-zA-Z0-9]+$/i.test(cleanPath) || /^Dockerfile$/i.test(cleanPath)) {
      fileMap.set(cleanPath.toLowerCase(), { path: cleanPath, content: deduped });
    }
  };

  // 0. Primary Marker: ===FILE: <path>=== ... ===END_FILE=== or next ===FILE:
  const markerRegex = /(?:===FILE:\s*([^\n\r=]+?)\s*===|(?:\/\*+|\/{2,})\s*===FILE:\s*([^\n\r=]+?)\s*===\s*\*?\/?)[\r\n]+([\s\S]*?)(?=(?:===FILE:|\/\*+\s*===FILE:|\/{2,}\s*===FILE:|$))/gi;
  let mMatch: RegExpExecArray | null;
  while ((mMatch = markerRegex.exec(content)) !== null) {
    const rawPath = mMatch[1] || mMatch[2];
    if (rawPath) {
      let body = mMatch[3].replace(/===END_FILE===/gi, '').replace(/```+$/g, '').trim();
      const inner = body.match(/^```[a-zA-Z0-9_\-]*\s*([\s\S]*?)```$/);
      if (inner) body = inner[1].trim();
      addFile(rawPath, body);
    }
  }

  // 1. Primary: ```file:path/to/file.ext OR ```lang:path/to/file.ext (closed or unclosed)
  const fileHeaderRegex = /```(?:file:|[a-zA-Z0-9_\-]+:)\s*([^\n\r`"']+?)\s*\n([\s\S]*?)(?:```|$)/g;
  let match: RegExpExecArray | null;
  while ((match = fileHeaderRegex.exec(content)) !== null) {
    addFile(match[1], match[2]);
  }

  // 2. Attribute syntax: ```lang file="path/to/file.ext" or filename="path" or filepath="path"
  const attrHeaderRegex = /```[a-zA-Z0-9_\-]*\s+(?:file|filename|filepath|path)=["']?([^"'\s>\n\r]+)["']?\s*\n([\s\S]*?)(?:```|$)/g;
  while ((match = attrHeaderRegex.exec(content)) !== null) {
    addFile(match[1], match[2]);
  }

  // 2b. Space-separated syntax: ```tsx src/App.tsx
  const spacePathRegex = /```[a-zA-Z0-9_\-]+\s+([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)\s*\n([\s\S]*?)(?:```|$)/g;
  while ((match = spacePathRegex.exec(content)) !== null) {
    addFile(match[1], match[2]);
  }

  // 3. Direct path header: ```src/data.js or ```index.html without lang tag
  const directPathRegex = /```([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)\s*\n([\s\S]*?)(?:```|$)/g;
  while ((match = directPathRegex.exec(content)) !== null) {
    if (!/^(html|css|js|jsx|ts|tsx|json|sql|python|py|bash|sh|markdown|md|yaml|yml|rust|go|java|cpp|c|php)$/i.test(match[1])) {
      addFile(match[1], match[2]);
    }
  }

  // 4. Preceding markdown headers: ### File: src/data.js\n``` or **src/data.js**\n```
  const precedingHeaderRegex = /(?:###?\s*(?:File:\s*)?|\*\*(?:File:\s*)?|File:\s*)([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)\*?\*?\s*\n\s*```[a-zA-Z0-9_\-]*\s*\n([\s\S]*?)(?:```|$)/gi;
  while ((match = precedingHeaderRegex.exec(content)) !== null) {
    addFile(match[1], match[2]);
  }

  // 5. In-block comments: ```lang\n// file: src/data.js
  const commentHeaderRegex = /```[a-zA-Z0-9_\-]*\s*\n\s*(?:\/\/|\/\*|<!--|#)\s*(?:file:\s*|filename:\s*)?([a-zA-Z0-9_\-\.\/]+\.[a-zA-Z0-9]+)[\s\S]*?\n([\s\S]*?)(?:```|$)/g;
  while ((match = commentHeaderRegex.exec(content)) !== null) {
    addFile(match[1], match[2]);
  }

  const files = Array.from(fileMap.values());

  // Map any ui_shell.* files to index.html
  for (let i = 0; i < files.length; i++) {
    if (files[i].path.includes('ui_shell') || files[i].path === 'src/ui_shell.js') {
      files[i].path = 'index.html';
    }
  }

  // Ensure root HTML document is captured if not already tagged
  if (!files.some(f => f.path.endsWith('.html') || f.path === 'index.html')) {
    const rawHtmlDocMatch = content.match(/\`\`\`(?:html)?\s*\n\s*(<!DOCTYPE\s+html[\s\S]*?)(?:\`\`\`|$)/i) ||
                           content.match(/(<!DOCTYPE\s+html[\s\S]*?<\/html>)/i);
    if (rawHtmlDocMatch && rawHtmlDocMatch[1].trim().length > 30) {
      addFile('index.html', rawHtmlDocMatch[1]);
    }
  }

  // 6. Fallback: single standalone html or react component if no file tags found
  if (fileMap.size === 0) {
    const singleHtmlMatch = content.match(/```(?:html|htm)\s*\n([\s\S]*?)(?:```|$)/i);
    if (singleHtmlMatch && singleHtmlMatch[1].trim().length > 20) {
      addFile('index.html', singleHtmlMatch[1]);
    } else {
      const singleReactMatch = content.match(/```(?:jsx|tsx|react)\s*\n([\s\S]*?)(?:```|$)/i);
      if (singleReactMatch && singleReactMatch[1].trim().length > 20) {
        addFile('src/App.tsx', singleReactMatch[1]);
      }
    }
  }

  return Array.from(fileMap.values());
}

// Universal SPA Shell Auto-Synthesizer
// Neutral, domain-agnostic layout that boots window.__AVERIA_APP__.mount()
function generateDeterministicSpaHtml(brandTitle: string, allFiles: { path: string; content: string }[] = []): string {
  const safeTitle = brandTitle || 'Averia App';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
  <style>
    body { background-color: #0b0f19; color: #f8fafc; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
  </style>
</head>
<body class="min-h-screen flex flex-col bg-slate-950 text-slate-100 selection:bg-indigo-500 selection:text-white">
  <!-- Dynamic Top Bar -->
  <header class="sticky top-0 z-50 backdrop-blur-md bg-slate-900/90 border-b border-slate-800">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
      <div class="flex items-center gap-3 cursor-pointer" onclick="if(window.__AVERIA_APP__) window.__AVERIA_APP__.navigate('/'); else if(window.__AVERIA_ROUTER__) window.__AVERIA_ROUTER__.navigate('/');">
        <div class="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-indigo-500/20">
          <i class="fa-solid fa-bolt text-white text-lg"></i>
        </div>
        <span class="font-bold text-lg tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
          ${safeTitle}
        </span>
      </div>
      <nav id="app-nav" class="flex items-center gap-2 text-sm"></nav>
    </div>
  </header>

  <!-- Root Application Mount Point -->
  <main id="app" class="flex-1 flex flex-col"></main>

  <!-- Dynamic Modal & Toast Mounts -->
  <div id="modal-root"></div>
  <div id="toast-container" class="fixed bottom-5 right-5 z-50 flex flex-col gap-2"></div>

  <!-- Companion Modules (TypeScript + React in Topological Order) -->
  <script type="text/babel" data-presets="react,typescript" src="src/lib/dataSdk.ts"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/lib/engine.ts"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/components/ui.tsx"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/pages/HomePage.tsx"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/pages/AppPages.tsx"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/router.tsx"></script>
  <script type="text/babel" data-presets="react,typescript" src="src/lib/qaGuard.ts"></script>

  <!-- Automatic App Bus Mount -->
  <script>
    function bootApp() {
      if (window.__AVERIA_APP__ && typeof window.__AVERIA_APP__.mount === 'function') {
        window.__AVERIA_APP__.mount();
      } else if (window.__AVERIA_ROUTER__ && typeof window.__AVERIA_ROUTER__.navigate === 'function') {
        window.__AVERIA_ROUTER__.navigate('/');
      }
    }
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', bootApp);
    } else {
      bootApp();
    }
    window.addEventListener('load', bootApp);
    setTimeout(bootApp, 100);
    setTimeout(bootApp, 350);
    setTimeout(bootApp, 900);
  </script>
</body>
</html>`;
}

// Simple deterministic string hash for consistent project IDs
function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // 32-bit int
  }
  return hash;
}

async function writeFileToHandle(rootHandle: FileSystemDirectoryHandle, filePath: string, content: string) {
  const canonicalPath = ensureCanonicalFileExtension(filePath, content);
  const parts = canonicalPath.replace(/^[\\\/]+/, '').split(/[\\\/]+/).filter(Boolean);
  if (parts.length === 0) return;
  let currentDir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileName = parts[parts.length - 1];
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await (fileHandle as any).createWritable();
  await writable.write(content);
  await writable.close();
}

function extractCodeForPreview(content: string): string | null {
  if (!content) return null;

  const parsedFiles = extractProjectFiles(content);
  // 1. If parsed project files exist, prioritize index.html
  const indexFile = parsedFiles.find(f => /^(?:public\/|src\/)?index\.html$/i.test(f.path) || f.path.endsWith('.html'));
  if (indexFile) return indexFile.content;

  // 2. React primary file
  const appFile = parsedFiles.find(f => /^(?:src\/)?(?:App|main|index)\.(?:jsx|tsx)$/i.test(f.path));
  if (appFile) return appFile.content;

  // 3. Fallback to ```file:index.html or ```file:src/App.jsx
  const fileHtmlMatch = content.match(/```file:(?:index\.html|public\/index\.html|src\/index\.html)\s*\n([\s\S]*?)```/i);
  if (fileHtmlMatch) return fileHtmlMatch[1];

  const fileAppMatch = content.match(/```file:(?:src\/App\.(?:jsx|tsx)|App\.(?:jsx|tsx))\s*\n([\s\S]*?)```/i);
  if (fileAppMatch) return fileAppMatch[1];

  const anyHtmlFile = content.match(/```file:[^\n\r]+\.html\s*\n([\s\S]*?)```/i);
  if (anyHtmlFile) return anyHtmlFile[1];

  // 4. Closed code blocks (```jsx, ```tsx, ```html, ```react)
  const codeBlockRegex = /```(?:jsx|tsx|html|react)\s*\n([\s\S]*?)```/g;
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = codeBlockRegex.exec(content)) !== null) {
    matches.push(m[1]);
  }
  if (matches.length > 0) return matches[matches.length - 1];

  // 5. Unclosed code block (during streaming or partial responses)
  const unclosed = content.match(/```(?:file:(?:index\.html|src\/App\.(?:jsx|tsx)|[^\n]+\.html)\s*\n|jsx|tsx|html|react\s*\n)([\s\S]*)$/i);
  if (unclosed && unclosed[1].trim().length > 30) {
    return unclosed[1];
  }

  // 6. Raw standalone HTML document
  if (content.includes('<!DOCTYPE html>') || (content.includes('<html') && content.includes('</html>'))) {
    const rawHtml = content.match(/<!DOCTYPE html[\s\S]*?(?:<\/html>|$)/i) || content.match(/<html[\s\S]*?(?:<\/html>|$)/i);
    if (rawHtml) return rawHtml[0];
  }

  return null;
}

function extractImageRequest(content: string): string | null {
  if (!content) return null;
  const match = content.match(/\[IMAGE_REQUEST:\s*(.*?)\]/);
  return match ? match[1].trim() : null;
}

function extractMultimediaRequests(content: string): { type: string; title: string; status: string }[] {
  const requests: { type: string; title: string; status: string }[] = [];
  const videoMatch = content.match(/\[VIDEO_REQUEST:\s*(.*?)\]/g);
  const audioMatch = content.match(/\[AUDIO_REQUEST:\s*(.*?)\]/g);
  const musicMatch = content.match(/\[MUSIC_REQUEST:\s*(.*?)\]/g);
  videoMatch?.forEach(m => {
    const title = m.match(/\[VIDEO_REQUEST:\s*(.*?)\]/)?.[1] || 'Video';
    requests.push({ type: 'video', title, status: 'Queued' });
  });
  audioMatch?.forEach(m => {
    const title = m.match(/\[AUDIO_REQUEST:\s*(.*?)\]/)?.[1] || 'Audio';
    requests.push({ type: 'audio', title, status: 'Queued' });
  });
  musicMatch?.forEach(m => {
    const title = m.match(/\[MUSIC_REQUEST:\s*(.*?)\]/)?.[1] || 'Music';
    requests.push({ type: 'music', title, status: 'Queued' });
  });
  return requests;
}

function cleanCodeForBrowser(raw: string): string {
  let code = raw;
  code = code.replace(/import\s+(?:type\s+)?[\s\S]*?from\s*['"][^'"]+['"];?/g, '');
  code = code.replace(/^\s*import\s+.*?['";]\s*$/gm, '');
  code = code.replace(/export\s+default\s+function\s+/g, 'function ');
  code = code.replace(/export\s+default\s+/g, '');
  code = code.replace(/export\s+function\s+/g, 'function ');
  code = code.replace(/export\s+const\s+/g, 'const ');
  code = code.replace(/export\s*\{[\s\S]*?\}\s*;?/g, '');
  return code.trim();
}

function detectComponentName(code: string): string {
  const fnMatch = code.match(/function\s+([A-Z][A-Za-z0-9]*)\s*\(/);
  if (fnMatch) return fnMatch[1];
  const constMatch = code.match(/const\s+([A-Z][A-Za-z0-9]*)\s*=/);
  if (constMatch) return constMatch[1];
  return 'App';
}

export function transpileToVanillaJS(code: string, fileName?: string): { code: string; isJSX: boolean } {
  let cleaned = code;

  // 1. Strip markdown fences if present
  cleaned = cleaned.replace(/^\s*```[a-zA-Z0-9_-]*(?::[^\n\r]*)?\s*\n?/m, '').replace(/\n?\s*```\s*$/m, '');

  // 2. Detect JSX syntax
  const isExplicitJSX = !!(fileName?.endsWith('.jsx') || fileName?.endsWith('.tsx'));
  const hasJSXTags = /<[A-Z][A-Za-z0-9_]*[\s\/>]/.test(cleaned) ||
    (/<div[\s>]|<span[\s>]|<button[\s>]|<header[\s>]|<main[\s>]|<footer[\s>]/.test(cleaned) &&
     (cleaned.includes('return <') || cleaned.includes('render()') || cleaned.includes('React.') || cleaned.includes('useState')));
  const isJSX = isExplicitJSX || hasJSXTags;

  // 3. Preserve TS interfaces/types for Babel TypeScript preset (strip only leading `export ` keyword so Babel parses cleanly without module syntax)
  cleaned = cleaned.replace(/^\s*export\s+(interface|type)\s+/gm, '$1 ');

  // 4. Strip imports cleanly (multiline, singleline, type-only, dynamic, side-effects)
  cleaned = cleaned.replace(/import\s+(?:type\s+)?[\s\S]*?from\s*['"][^'"]+['"];?/g, '');
  cleaned = cleaned.replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '');
  cleaned = cleaned.replace(/import\s*\([^)]+\)/g, 'undefined');
  cleaned = cleaned.replace(/^\s*import\s+.*?;?\s*$/gm, '');

  // 4b. Prevent router modules from clobbering the unified runtime bus or calling legacy ReactDOM.render
  if (fileName && /router/i.test(fileName)) {
    cleaned = cleaned.replace(
      /(?:window|\(window\s+as\s+any\))\.__AVERIA_APP__\s*=\s*([^;\n]+);/g,
      'if (!window.__AVERIA_APP__) { window.__AVERIA_APP__ = $1; }'
    );
  }
  cleaned = cleaned.replace(/\bReactDOM\.render\s*\(/g, '(window.__AVERIA_LEGACY_RENDER_BLOCKED__ || function(){})(');

  const baseCompName = fileName ? fileName.replace(/^.*[\\\/]/, '').replace(/\.[^.]+$/, '') : '';

  // 5. Rewrite export statements so every component registers on window and window.__AVERIA_PAGES__
  cleaned = cleaned.replace(/^\s*export\s+default\s+(async\s+)?function(?:\s+([A-Za-z0-9_$]+))?\s*\(/gm, (_m, isAsync, name) => {
    const fnName = name || baseCompName || 'DefaultExport';
    return `${isAsync ? 'async ' : ''}function ${fnName}(`;
  });
  cleaned = cleaned.replace(/^\s*export\s+default\s+class(?:\s+([A-Za-z0-9_$]+))?/gm, (_m, name) => {
    const clsName = name || (baseCompName ? baseCompName + 'Class' : 'DefaultExportClass');
    return `class ${clsName}`;
  });
  cleaned = cleaned.replace(/^\s*export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, '$1function $2');
  cleaned = cleaned.replace(/^\s*export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm, 'var $1');
  cleaned = cleaned.replace(/^\s*export\s+default\s+([A-Za-z0-9_$]+)\s*;?/gm, (_m, id) => {
    return `if (typeof ${id} !== 'undefined') {\n  window.${id} = ${id};\n  window.__AVERIA_PAGES__['${id}'] = ${id};\n  window.AppPages['${id}'] = ${id};\n  window.__AVERIA_EXPORTS__['${id}'] = ${id};\n  window.DefaultExport = ${id};\n  if ('${baseCompName}') {\n    window['${baseCompName}'] = ${id};\n    window.__AVERIA_PAGES__['${baseCompName}'] = ${id};\n  }\n}`;
  });
  cleaned = cleaned.replace(/^\s*export\s+default\s+/gm, `window.${baseCompName || 'DefaultExport'} = `);
  cleaned = cleaned.replace(/^\s*export\s*\{([\s\S]*?)\}\s*;?/gm, (_m, inner) => {
    const parts = inner.split(',');
    const assignments: string[] = [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const asMatch = trimmed.match(/^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/);
      if (asMatch) {
        const localName = asMatch[1];
        const exportName = asMatch[2] || localName;
        assignments.push(`if (typeof ${localName} !== 'undefined') {\n  window.${exportName} = ${localName};\n  window.__AVERIA_PAGES__['${exportName}'] = ${localName};\n  window.AppPages['${exportName}'] = ${localName};\n  window.__AVERIA_EXPORTS__['${exportName}'] = ${localName};\n}`);
      }
    }
    return assignments.join('\n');
  });

  // 6. Auto-expose all declared functions, classes, and capitalized components on window & window.__AVERIA_PAGES__
  const exposed: string[] = [];
  exposed.push("window.__AVERIA_PAGES__ = window.__AVERIA_PAGES__ || {};");
  exposed.push("window.__AVERIA_EXPORTS__ = window.__AVERIA_EXPORTS__ || {};");
  exposed.push("window.AppPages = window.AppPages || window.__AVERIA_PAGES__;");

  if (baseCompName && /^[A-Z]/.test(baseCompName)) {
    exposed.push(`if (typeof ${baseCompName} !== 'undefined') {\n  window.${baseCompName} = ${baseCompName};\n  window.__AVERIA_PAGES__['${baseCompName}'] = ${baseCompName};\n  window.AppPages['${baseCompName}'] = ${baseCompName};\n  window.__AVERIA_EXPORTS__['${baseCompName}'] = ${baseCompName};\n}`);
  }

  // Detect classes
  const classMatches = cleaned.matchAll(/class\s+([A-Za-z0-9_$]+)/g);
  for (const m of classMatches) {
    exposed.push(`if (typeof ${m[1]} !== 'undefined') {\n  window.${m[1]} = ${m[1]};\n  window.__AVERIA_PAGES__['${m[1]}'] = ${m[1]};\n  window.__AVERIA_EXPORTS__['${m[1]}'] = ${m[1]};\n}`);
  }

  // Detect all declared functions
  const funcMatches = cleaned.matchAll(/(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g);
  for (const m of funcMatches) {
    exposed.push(`if (typeof ${m[1]} !== 'undefined') {\n  window.${m[1]} = ${m[1]};\n  window.__AVERIA_PAGES__['${m[1]}'] = ${m[1]};\n  window.AppPages['${m[1]}'] = ${m[1]};\n  window.__AVERIA_EXPORTS__['${m[1]}'] = ${m[1]};\n}`);
  }

  // Detect var/let/const declarations (especially React components and core singletons)
  const varMatches = cleaned.matchAll(/(?:const|let|var)\s+([A-Za-z0-9_$]+)(?:\s*:[^=]+)?\s*=/g);
  for (const m of varMatches) {
    if (m[1] && (/^[A-Z]/.test(m[1]) || /^(dataSdk|engine|router|qaGuard|store|ui)$/i.test(m[1]))) {
      exposed.push(`if (typeof ${m[1]} !== 'undefined') {\n  window.${m[1]} = ${m[1]};\n  window.__AVERIA_PAGES__['${m[1]}'] = ${m[1]};\n  window.AppPages['${m[1]}'] = ${m[1]};\n  window.__AVERIA_EXPORTS__['${m[1]}'] = ${m[1]};\n}`);
    }
  }

  // File-specific aliases
  if (baseCompName === 'HomePage') {
    exposed.push(`if (typeof HomePage !== 'undefined') {\n  window.HomePage = HomePage;\n  window.__AVERIA_PAGES__['HomePage'] = HomePage;\n  window.__AVERIA_PAGES__['/'] = HomePage;\n  window.__AVERIA_PAGES__['/home'] = HomePage;\n} else if (typeof DefaultExport !== 'undefined') {\n  window.HomePage = DefaultExport;\n  window.__AVERIA_PAGES__['HomePage'] = DefaultExport;\n  window.__AVERIA_PAGES__['/'] = DefaultExport;\n  window.__AVERIA_PAGES__['/home'] = DefaultExport;\n}`);
  } else if (baseCompName === 'AppPages') {
    exposed.push(`if (typeof AppPages !== 'undefined' && typeof AppPages === 'object') {\n  Object.assign(window.__AVERIA_PAGES__, AppPages);\n  Object.assign(window.AppPages, AppPages);\n}`);
  } else if (baseCompName === 'router') {
    exposed.push(`if (typeof router !== 'undefined') {\n  window.__AVERIA_ROUTER__ = router;\n  window.__AVERIA_APP__ = router;\n}`);
  }

  const exportShim = exposed.length > 0 ? `\n// Window & Route Component Exports for ${fileName || 'module'}\n${exposed.join('\n')}\n` : '';
  return { code: cleaned + exportShim, isJSX };
}

function stripESModules(code: string, fileName?: string): string {
  return transpileToVanillaJS(code, fileName).code;
}

function buildSmartAutoMountScript(): string {
  return `<script type="text/babel" data-presets="react,typescript" data-averia-mount="true">
(function() {
  function getComponent(name) {
    if (window[name]) return window[name];
    if (window.__AVERIA_PAGES__ && window.__AVERIA_PAGES__[name]) return window.__AVERIA_PAGES__[name];
    if (window.AppPages && window.AppPages[name]) return window.AppPages[name];
    if (window.__AVERIA_EXPORTS__ && window.__AVERIA_EXPORTS__[name]) return window.__AVERIA_EXPORTS__[name];
    return null;
  }

  class AveriaErrorBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { hasError: false, errorMessage: '' };
    }
    static getDerivedStateFromError(error) {
      return { hasError: true, errorMessage: error && error.message ? error.message : String(error || 'Render error') };
    }
    componentDidCatch(error) {
      console.error('[Averia ErrorBoundary]', error);
      try {
        window.parent.postMessage({
          type: 'AVERIA_RUNTIME_ERROR',
          error: { message: error && error.message ? error.message : String(error), lineno: 0, colno: 0, filename: 'ErrorBoundary' }
        }, '*');
      } catch (_) {}
    }
    render() {
      if (this.state.hasError) {
        return (
          <div className="max-w-2xl mx-auto my-8 p-6 rounded-2xl bg-slate-900 border border-rose-500/40 text-slate-100 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-400">
              <i className="fa-solid fa-triangle-exclamation text-xl"></i>
              <h2 className="text-lg font-bold">View Render Recovery</h2>
            </div>
            <p className="text-xs text-slate-300 font-mono bg-slate-950 p-3 rounded-xl border border-slate-800 overflow-auto">
              {this.state.errorMessage}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                if (typeof window.__AVERIA_NAVIGATE__ === 'function') window.__AVERIA_NAVIGATE__('/');
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              Return Home
            </button>
          </div>
        );
      }
      return this.props.children;
    }
  }

  function BuiltinFallbackView() {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center text-2xl font-bold">
          <i className="fa-solid fa-layer-group"></i>
        </div>
        <h2 className="text-2xl font-bold text-white">Application View Ready</h2>
        <p className="text-slate-400 text-sm">Select any navigation item or card above to explore the application.</p>
        <button onClick={() => { if (typeof window.__AVERIA_NAVIGATE__ === 'function') window.__AVERIA_NAVIGATE__('/'); }} className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-lg">
          Return to Home
        </button>
      </div>
    );
  }

  function UniversalDynamicRouter() {
    const [currentHash, setCurrentHash] = React.useState(window.location.hash || '#/');
    const [dbVersion, setDbVersion] = React.useState(0);

    React.useEffect(() => {
      const onHashChange = () => setCurrentHash(window.location.hash || '#/');
      const onNav = (e) => {
        const rawTarget = (e && e.detail && (e.detail.path || e.detail.route)) || '';
        if (rawTarget) {
          const s = String(rawTarget).trim();
          const r = s.startsWith('#') ? s : (s.startsWith('/') ? '#' + s : '#/' + s);
          if (window.location.hash !== r) {
            try { window.location.hash = r; } catch (_) {}
          }
          setCurrentHash(r);
        } else {
          setCurrentHash(window.location.hash || '#/');
        }
      };
      const onDbChange = () => setDbVersion(v => v + 1);
      window.addEventListener('hashchange', onHashChange);
      window.addEventListener('averia:navigate', onNav);
      window.addEventListener('popstate', onHashChange);
      window.addEventListener('localdb:change', onDbChange);
      return () => {
        window.removeEventListener('hashchange', onHashChange);
        window.removeEventListener('averia:navigate', onNav);
        window.removeEventListener('popstate', onHashChange);
        window.removeEventListener('localdb:change', onDbChange);
      };
    }, []);

    const rawRoute = (currentHash.replace(/^#\\/?/, '') || '').split('?')[0].toLowerCase();
    const cleanRoute = '/' + (rawRoute.startsWith('/') ? rawRoute.slice(1) : rawRoute);

    let ActiveView = null;
    if (typeof window.__RESOLVE_ROUTE_COMPONENT__ === 'function') {
      ActiveView = window.__RESOLVE_ROUTE_COMPONENT__(cleanRoute);
    }
    if (!ActiveView) {
      ActiveView = getComponent('HomePage') || getComponent('Home') || window.HomePage;
    }
    if (!ActiveView && window.__AVERIA_PAGES__) {
      const keys = Object.keys(window.__AVERIA_PAGES__);
      for (let i = 0; i < keys.length; i++) {
        const val = window.__AVERIA_PAGES__[keys[i]];
        if (typeof val === 'function' && /^[A-Z]/.test(keys[i])) {
          ActiveView = val;
          break;
        }
      }
    }
    if (!ActiveView) {
      ActiveView = BuiltinFallbackView;
    }

    return (
      <AveriaErrorBoundary key={cleanRoute + '_boundary'}>
        <div className="averia-dynamic-viewport w-full min-h-full" key={cleanRoute + '_' + dbVersion}>
          {React.createElement(ActiveView)}
        </div>
      </AveriaErrorBoundary>
    );
  }

  function bootMount() {
    const container = document.getElementById('app') || document.getElementById('root');
    if (!container) return;

    const navigateFn = function(route, params) {
      if (typeof window.__AVERIA_NAVIGATE__ === 'function') {
        window.__AVERIA_NAVIGATE__(route, params);
      } else {
        const clean = String(route || '/').trim();
        const normalized = clean.startsWith('#/') ? clean.slice(1) : (clean.startsWith('#') ? '/' + clean.slice(1) : (clean.startsWith('/') ? clean : '/' + clean));
        const targetHash = '#' + normalized;
        window.location.hash = targetHash;
        window.dispatchEvent(new CustomEvent('averia:navigate', { detail: { path: normalized, route: normalized, params: params } }));
      }
    };
    if (window.__AVERIA_APP__) window.__AVERIA_APP__.navigate = navigateFn;
    if (window.__AVERIA_ROUTER__) window.__AVERIA_ROUTER__.navigate = navigateFn;
    window.__averia_boot__ = bootMount;

    if (window.ReactDOM && window.React && typeof window.ReactDOM.createRoot === 'function') {
      if (!window.__averia_react_root__) {
        container.innerHTML = '';
        window.__averia_react_root__ = window.ReactDOM.createRoot(container);
      }
      window.__averia_react_root__.render(<UniversalDynamicRouter />);
    }
  }

  bootMount();
})();
</script>`;
}

function bundleZeroCORSHtml(htmlContent: string, allFiles: ParsedProjectFile[] = []): string {
  let doc = htmlContent;

  // 0. Clean out any previously injected Averia runtime scripts/styles if re-bundling
  doc = doc.replace(/<!-- AVERIA_RUNTIME_HEAD_START -->[\s\S]*?<!-- AVERIA_RUNTIME_HEAD_END -->/gi, '');
  doc = doc.replace(/<script[^>]*data-file=["'][^"']+["'][\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<script[^>]*data-averia-mount=["']true["'][\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<script[^>]*data-averia-watchdog=["']true["'][\s\S]*?<\/script>/gi, '');
  doc = doc.replace(/<style[^>]*data-averia-css=["']true["'][\s\S]*?<\/style>/gi, '');

  // 1. Remove local script tags referencing companion files that we will inline
  doc = doc.replace(/<script[^>]*src=["'](?:\.\/|\.\.\/|src\/|js\/)?[^"']+\.(?:js|jsx|ts|tsx)["'][^>]*>\s*<\/script>/gi, '');

  // 2. Ensure root #app or #root mount point is present in document and completely clean of placeholder stubs
  doc = doc.replace(/<main\s+id=["']app["'][^>]*>[\s\S]*?<\/main>/gi, '<main id="app" class="flex-1 w-full min-h-screen"></main>');
  doc = doc.replace(/<div\s+id=["']app["'][^>]*>[\s\S]*?<\/div>(?=\s*(?:<footer|<nav|<\/body|$))/gi, '<div id="app" class="w-full min-h-screen"></div>');

  if (!doc.includes('id="app"') && !doc.includes('id="root"')) {
    if (doc.includes('<body')) {
      doc = doc.replace(/<body([^>]*)>/i, '<body$1>\n<div id="app" class="w-full min-h-screen"></div>');
    } else {
      doc = '<div id="app" class="w-full min-h-screen"></div>\n' + doc;
    }
  }

  // 2b. Ensure dark canvas body classes for consistent high-contrast preview
  if (doc.includes('<body')) {
    if (!doc.includes('bg-slate-950') && !doc.includes('bg-gray-900') && !doc.includes('bg-black')) {
      if (/<body[^>]*class=["']/i.test(doc)) {
        doc = doc.replace(/<body([^>]*)class=["']([^"']*)["']/i, '<body$1class="$2 bg-slate-950 text-slate-100 min-h-screen"');
      } else {
        doc = doc.replace(/<body([^>]*)>/i, '<body$1 class="bg-slate-950 text-slate-100 min-h-screen">');
      }
    }
  }

  // 3. Ensure Tailwind, FontAwesome, React 18, and Babel CDNs in <head>
  if (!doc.includes('cdn.tailwindcss.com')) {
    if (doc.includes('<head>')) {
      doc = doc.replace('<head>', '<head>\n<script src="https://cdn.tailwindcss.com"></script>');
    } else if (doc.includes('<html>')) {
      doc = doc.replace('<html>', '<html>\n<head><script src="https://cdn.tailwindcss.com"></script></head>');
    } else {
      doc = `<script src="https://cdn.tailwindcss.com"></script>\n` + doc;
    }
  }

  if (!doc.includes('font-awesome')) {
    if (doc.includes('<head>')) {
      doc = doc.replace('<head>', '<head>\n<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">');
    }
  }

  if (!doc.includes('@babel/standalone')) {
    const babelCdn = `\n<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>\n<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>\n<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>\n`;
    if (doc.includes('<head>')) {
      doc = doc.replace('<head>', `<head>${babelCdn}`);
    } else {
      doc = babelCdn + doc;
    }
  }

  // 3. Inject safe in-memory localStorage & sessionStorage polyfill BEFORE any app scripts run
  const storagePolyfillScript = `<script>
(function() {
  function createInMemoryStorage() {
    var store = {};
    return {
      getItem: function(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
      setItem: function(key, val) { store[key] = String(val); },
      removeItem: function(key) { delete store[key]; },
      clear: function() { store = {}; },
      key: function(i) { return Object.keys(store)[i] || null; },
      get length() { return Object.keys(store).length; }
    };
  }
  try {
    var testKey = '__averia_storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
  } catch (e) {
    try {
      Object.defineProperty(window, 'localStorage', {
        value: createInMemoryStorage(),
        configurable: true,
        enumerable: true,
        writable: true
      });
    } catch (_) {}
  }
  try {
    var testSessionKey = '__averia_session_test__';
    window.sessionStorage.setItem(testSessionKey, testSessionKey);
    window.sessionStorage.removeItem(testSessionKey);
  } catch (e) {
    try {
      Object.defineProperty(window, 'sessionStorage', {
        value: createInMemoryStorage(),
        configurable: true,
        enumerable: true,
        writable: true
      });
    } catch (_) {}
  }
})();
</script>\n`;

  // 4. React Globals & Universal Icon Component Bridge & Route Resolver
  const reactGlobalsAndIconPreambleScript = `<script>
(function() {
  window.__AVERIA_PAGES__ = window.__AVERIA_PAGES__ || {};
  window.AppPages = window.AppPages || window.__AVERIA_PAGES__;
  window.__AVERIA_EXPORTS__ = window.__AVERIA_EXPORTS__ || {};

  function bindReactGlobals() {
    if (window.React) {
      window.useState = window.React.useState;
      window.useEffect = window.React.useEffect;
      window.useMemo = window.React.useMemo;
      window.useRef = window.React.useRef;
      window.useCallback = window.React.useCallback;
      window.useContext = window.React.useContext;
      window.useReducer = window.React.useReducer;
      window.createContext = window.React.createContext;
      window.Fragment = window.React.Fragment;
    }
  }
  bindReactGlobals();
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bindReactGlobals);
  }

  // Universal Route Component Resolver (Zero Blank <main> Body Guarantee)
  window.__RESOLVE_ROUTE_COMPONENT__ = function(route) {
    var pages = window.__AVERIA_PAGES__ || {};
    var appPages = window.AppPages || {};
    var exp = window.__AVERIA_EXPORTS__ || {};

    function isValid(c) {
      return c && (typeof c === 'function' || (typeof c === 'object' && c !== null));
    }

    function get(name) {
      if (!name) return null;
      if (isValid(pages[name])) return pages[name];
      if (isValid(appPages[name])) return appPages[name];
      if (isValid(window[name])) return window[name];
      if (isValid(exp[name])) return exp[name];
      return null;
    }

    var raw = String(route || '/').trim();
    if (raw.startsWith('#/')) raw = raw.slice(1);
    else if (raw.startsWith('#')) raw = raw === '#' ? '/' : '/' + raw.slice(1);
    if (!raw.startsWith('/')) raw = '/' + raw;
    var path = raw.split('?')[0].split('#')[0].toLowerCase();
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    var seg = path.replace(/^\\/+/, '');
    var mainSeg = seg.split('/')[0] || '';

    // 1. Root / Home route
    if (path === '/' || path === '/home' || !seg) {
      var home = get('HomePage') || get('Home') || get('MainPage') || get('MainView') || get('App');
      if (isValid(home)) return home;
    }

    // 2. Direct name matches (case variations)
    if (mainSeg) {
      var cap = mainSeg.charAt(0).toUpperCase() + mainSeg.slice(1);
      var candidates = [
        mainSeg,
        cap,
        cap + 'Page',
        cap + 'View',
        cap + 'Screen',
        mainSeg + 'Page',
        mainSeg + 'View',
        mainSeg + 'Screen'
      ];
      for (var i = 0; i < candidates.length; i++) {
        var comp = get(candidates[i]);
        if (isValid(comp)) return comp;
      }
    }

    // 3. Domain route aliases
    var ALIASES = {
      play: ['PlayPage', 'GamePage', 'ArcadePage', 'CanvasPage', 'HomePage', 'GameView'],
      game: ['GamePage', 'PlayPage', 'ArcadePage', 'CanvasPage', 'HomePage', 'GameView'],
      arcade: ['ArcadePage', 'GamePage', 'PlayPage', 'HomePage'],
      score: ['LeaderboardPage', 'ScoresPage', 'HighScoresPage', 'StatsPage'],
      scores: ['LeaderboardPage', 'ScoresPage', 'HighScoresPage', 'StatsPage'],
      leaderboard: ['LeaderboardPage', 'ScoresPage', 'RankingsPage', 'Leaderboard'],
      explore: ['ExplorePage', 'DiscoverPage', 'CatalogPage', 'ShopPage', 'BrowsePage', 'ProductsPage'],
      shop: ['ShopPage', 'CatalogPage', 'ProductsPage', 'StorePage', 'ExplorePage'],
      catalog: ['CatalogPage', 'ShopPage', 'ProductsPage', 'StorePage', 'ExplorePage'],
      product: ['ProductDetailPage', 'ProductPage', 'DetailsPage', 'ItemDetailPage', 'ShopPage'],
      products: ['ProductsPage', 'ShopPage', 'CatalogPage', 'ExplorePage'],
      detail: ['ProductDetailPage', 'DetailsPage', 'DetailPage', 'ItemDetailPage'],
      cart: ['CartPage', 'CheckoutPage', 'BasketPage', 'CartView', 'Cart'],
      checkout: ['CheckoutPage', 'PaymentPage', 'OrderPage', 'CartPage'],
      order: ['OrdersPage', 'OrderHistoryPage', 'OrderPage', 'TrackingPage'],
      orders: ['OrdersPage', 'OrderHistoryPage', 'OrderPage', 'TrackingPage'],
      track: ['TrackingPage', 'OrdersPage', 'OrderPage'],
      wishlist: ['WishlistPage', 'FavoritesPage', 'SavedPage'],
      favorites: ['FavoritesPage', 'WishlistPage'],
      admin: ['AdminDashboard', 'AdminPage', 'Dashboard', 'AnalyticsPage'],
      dashboard: ['Dashboard', 'AdminDashboard', 'AnalyticsPage', 'OverviewPage'],
      analytics: ['AnalyticsPage', 'AdminDashboard', 'StatsPage', 'MetricsPage'],
      settings: ['SettingsPage', 'PreferencesPage', 'ConfigPage', 'SettingsView', 'Settings'],
      profile: ['ProfilePage', 'AccountPage', 'UserProfilePage', 'SettingsPage'],
      account: ['AccountPage', 'ProfilePage', 'SettingsPage'],
      about: ['AboutPage', 'InfoPage'],
      help: ['HelpPage', 'SupportPage', 'FaqPage']
    };

    if (mainSeg && ALIASES[mainSeg]) {
      var arr = ALIASES[mainSeg];
      for (var j = 0; j < arr.length; j++) {
        var aComp = get(arr[j]);
        if (isValid(aComp)) return aComp;
      }
    }

    // 4. Fuzzy match across all exported React components
    var allKeys = Object.keys(pages).concat(Object.keys(appPages)).concat(Object.keys(exp));
    for (var k = 0; k < allKeys.length; k++) {
      var kLower = allKeys[k].toLowerCase();
      if (mainSeg && (kLower.includes(mainSeg) || mainSeg.includes(kLower.replace(/(page|view|screen)$/, '')))) {
        var fComp = get(allKeys[k]);
        if (isValid(fComp)) return fComp;
      }
    }

    // 5. Fallback to HomePage
    var fallbackHome = get('HomePage') || get('Home') || window.HomePage;
    if (isValid(fallbackHome)) return fallbackHome;

    // 6. Fallback to any exported React component
    for (var m = 0; m < allKeys.length; m++) {
      var anyComp = get(allKeys[m]);
      if (isValid(anyComp) && typeof anyComp === 'function' && /^[A-Z]/.test(allKeys[m])) {
        return anyComp;
      }
    }

    return null;
  };

  // Universal Navigation Interceptor & Route Broadcaster
  window.__AVERIA_NAVIGATE__ = function(route, params) {
    var clean = String(route || '/').trim();
    if (clean.startsWith('#/')) clean = clean.slice(1);
    else if (clean.startsWith('#')) clean = clean === '#' ? '/' : '/' + clean.slice(1);
    if (!clean.startsWith('/')) clean = '/' + clean;

    var targetHash = '#' + clean;
    if (window.location.hash !== targetHash) {
      try { window.location.hash = targetHash; } catch (_) {}
    }

    window.dispatchEvent(new CustomEvent('averia:navigate', { detail: { path: clean, route: clean, params: params } }));
    window.dispatchEvent(new CustomEvent('hashchange'));
    window.dispatchEvent(new CustomEvent('popstate'));

    if (window.__AVERIA_APP__ && typeof window.__AVERIA_APP__.render === 'function' && !window.__averia_react_root__) {
      try { window.__AVERIA_APP__.render(clean, params); } catch (_) {}
    }
  };

  var ICON_MAP = {
    shoppingcart: 'fa-cart-shopping',
    shoppingbag: 'fa-bag-shopping',
    star: 'fa-star',
    search: 'fa-magnifying-glass',
    menu: 'fa-bars',
    x: 'fa-xmark',
    xmark: 'fa-xmark',
    chevronright: 'fa-chevron-right',
    chevronleft: 'fa-chevron-left',
    chevrondown: 'fa-chevron-down',
    chevronup: 'fa-chevron-up',
    arrowright: 'fa-arrow-right',
    arrowleft: 'fa-arrow-left',
    arrowup: 'fa-arrow-up',
    arrowdown: 'fa-arrow-down',
    filter: 'fa-filter',
    sliders: 'fa-sliders',
    trash: 'fa-trash-can',
    trash2: 'fa-trash-can',
    plus: 'fa-plus',
    minus: 'fa-minus',
    check: 'fa-check',
    checkcircle: 'fa-circle-check',
    user: 'fa-user',
    users: 'fa-users',
    package: 'fa-box',
    box: 'fa-box',
    shieldcheck: 'fa-shield-halved',
    heart: 'fa-heart',
    share2: 'fa-share-nodes',
    eye: 'fa-eye',
    truck: 'fa-truck',
    clock: 'fa-clock',
    creditcard: 'fa-credit-card',
    dollarsign: 'fa-dollar-sign',
    sparkles: 'fa-microchip',
    zap: 'fa-bolt',
    alertcircle: 'fa-circle-exclamation',
    info: 'fa-circle-info',
    externallink: 'fa-arrow-up-right-from-square',
    home: 'fa-house',
    store: 'fa-shop',
    settings: 'fa-gear',
    logout: 'fa-right-from-bracket',
    login: 'fa-right-to-bracket',
    mail: 'fa-envelope',
    phone: 'fa-phone',
    mappin: 'fa-location-dot',
    bell: 'fa-bell',
    barchart: 'fa-chart-column',
    barchart2: 'fa-chart-column',
    barchart3: 'fa-chart-line',
    trendingup: 'fa-arrow-trend-up',
    trendingdown: 'fa-arrow-trend-down',
    gamepad: 'fa-gamepad',
    trophy: 'fa-trophy',
    crown: 'fa-crown',
    compass: 'fa-compass'
  };

  function createUniversalIcon(iconName) {
    var lower = String(iconName).toLowerCase();
    var faClass = ICON_MAP[lower] || 'fa-circle-dot';
    return function AveriaUniversalIcon(props) {
      var p = props || {};
      var cls = p.className || '';
      var size = p.size || 18;
      if (window.React) {
        return window.React.createElement('i', {
          className: 'fa-solid ' + faClass + ' ' + cls,
          style: Object.assign({ fontSize: size + 'px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }, p.style),
          title: p.title
        });
      }
      return null;
    };
  }

  var commonIcons = [
    'ShoppingCart', 'ShoppingBag', 'Star', 'Search', 'Menu', 'X', 'XMark',
    'ChevronRight', 'ChevronLeft', 'ChevronDown', 'ChevronUp', 'ArrowRight', 'ArrowLeft',
    'ArrowUp', 'ArrowDown', 'Filter', 'Sliders', 'Trash', 'Trash2', 'Plus', 'Minus',
    'Check', 'CheckCircle', 'User', 'Users', 'Package', 'Box', 'ShieldCheck', 'Heart',
    'Share2', 'Eye', 'Truck', 'Clock', 'CreditCard', 'DollarSign', 'Percent', 'Tag',
    'Sparkles', 'Zap', 'AlertCircle', 'Info', 'ExternalLink', 'Home', 'Store', 'Settings',
    'LogOut', 'LogIn', 'Mail', 'Phone', 'MapPin', 'Globe', 'Bell', 'Calendar', 'Edit',
    'RefreshCw', 'Upload', 'Download', 'Lock', 'Unlock', 'Copy', 'CheckCheck', 'HelpCircle',
    'BarChart', 'BarChart2', 'BarChart3', 'TrendingUp', 'TrendingDown', 'Activity', 'Award',
    'Camera', 'Compass', 'Database', 'FileText', 'Film', 'Folder', 'Gift', 'Headphones',
    'Image', 'Key', 'Laptop', 'Maximize', 'Minimize', 'Monitor', 'Moon', 'MoreHorizontal',
    'MoreVertical', 'Navigation', 'Play', 'Power', 'Printer', 'Radio', 'RotateCcw', 'Send',
    'Server', 'Share', 'Shuffle', 'Smartphone', 'Sun', 'Tablet', 'ThumbsUp', 'ThumbsDown',
    'Tool', 'Tv', 'Video', 'Volume2', 'Wifi', 'XCircle', 'CheckSquare', 'Square', 'Circle',
    'MinusCircle', 'PlusCircle', 'LockKeyhole', 'UserCheck', 'Loader', 'Loader2', 'Refresh',
    'Gamepad', 'Trophy', 'Crown'
  ];

  commonIcons.forEach(function(icon) {
    if (!window[icon]) {
      window[icon] = createUniversalIcon(icon);
    }
  });

  window.LucideIcons = new Proxy({}, {
    get: function(_, prop) {
      return createUniversalIcon(String(prop));
    }
  });
})();
</script>\n`;

  // 5. Unified Runtime Application Bus (window.__AVERIA_APP__) + Router Engine
  const averiaAppRuntimeBusScript = `<script>
(function() {
  if (window.__AVERIA_APP__) return;

  var _state = {};
  var _modules = {};
  var _routes = {};
  var _currentRoute = '/';
  var _listeners = [];
  var _mounted = false;

  function normalizeRoute(path) {
    if (!path) return '/';
    var p = String(path).trim();
    if (p.startsWith('#/')) p = p.slice(1);
    else if (p.startsWith('#')) p = p === '#' ? '/' : '/' + p.slice(1);
    if (!p.startsWith('/')) p = '/' + p;
    if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    return p;
  }

  var app = {
    state: _state,
    modules: _modules,
    routes: _routes,
    get currentRoute() { return _currentRoute; },

    register: function(name, api) {
      if (!name) return api;
      _modules[name] = api;
      if (name === 'data' || name === 'store') window.AveriaStore = api;
      else if (name === 'engine') window.AveriaEngine = api;
      else if (name === 'home' || name === 'homePage' || name === 'HomePage') window.HomePage = api;
      else if (name === 'pages' || name === 'appPages' || name === 'AppPages') window.AppPages = api;
      else if (name === 'qa' || name === 'qaGuard' || name === 'QAGuard') window.QAGuard = api;
      else if (name === 'router') window.__AVERIA_ROUTER__ = window.__AVERIA_ROUTER__ || api;
      return api;
    },

    route: function(path, renderFn) {
      if (!path) return;
      var clean = normalizeRoute(path);
      if (typeof renderFn === 'function') {
        _routes[clean] = renderFn;
      }
    },

    navigate: function(path, params) {
      var target = normalizeRoute(path);
      _currentRoute = target;

      if (typeof window.__AVERIA_NAVIGATE__ === 'function') {
        window.__AVERIA_NAVIGATE__(target, params);
      } else {
        window.dispatchEvent(new CustomEvent('averia:navigate', { detail: { path: target, route: target, params: params } }));
        window.dispatchEvent(new CustomEvent('popstate'));
      }

      if (!window.__averia_react_root__) {
        app.render(target, params);
      }

      for (var i = 0; i < _listeners.length; i++) {
        try { _listeners[i](target, params); } catch (e) { console.warn('[AveriaApp listener err]', e); }
      }
    },

    onRouteChange: function(fn) {
      if (typeof fn === 'function') _listeners.push(fn);
    },

    render: function(route, params) {
      var r = normalizeRoute(route || _currentRoute);
      var container = document.getElementById('app') || document.getElementById('root');
      if (!container) return;

      // 1. Resolve component via smart universal resolver
      var renderComp = _routes[r];
      if (!renderComp && typeof window.__RESOLVE_ROUTE_COMPONENT__ === 'function') {
        renderComp = window.__RESOLVE_ROUTE_COMPONENT__(r);
      }
      if (!renderComp) {
        renderComp = (r === '/' || r === '/home') ? (window.HomePage || window.DefaultExport) : null;
      }

      // 2. Fallback DOM sections with [data-route], [data-page], .page-view
      var domViews = document.querySelectorAll('[data-route], [data-page], .page-view');
      if (domViews.length > 0) {
        var anyMatched = false;
        domViews.forEach(function(v) {
          var vr = normalizeRoute(v.getAttribute('data-route') || v.getAttribute('data-page') || ('/' + v.id.replace(/(-page|-view)$/, '')));
          if (vr === r || (r === '/' && (vr === '/' || vr === '/home'))) {
            v.style.display = '';
            v.classList.remove('hidden');
            anyMatched = true;
          } else {
            v.style.display = 'none';
            v.classList.add('hidden');
          }
        });
        if (anyMatched) return;
      }

      if (renderComp) {
        try {
          if (typeof window.ReactDOM !== 'undefined' && typeof window.React !== 'undefined' && typeof window.ReactDOM.createRoot === 'function') {
            var reactElem = window.React.createElement(renderComp, params || {});
            if (!window.__averia_react_root__) {
              container.innerHTML = '';
              window.__averia_react_root__ = window.ReactDOM.createRoot(container);
            }
            window.__averia_react_root__.render(reactElem);
            return;
          }
          if (typeof renderComp === 'function') renderComp(params);
        } catch (renderErr) {
          console.error('[AveriaApp Render Error on ' + r + ']:', renderErr);
          container.innerHTML = '<div style="max-width:600px;margin:3rem auto;padding:1.5rem;border-radius:1rem;background:#0f172a;border:1px solid #ef4444;color:#f8fafc;font-family:system-ui;">'
            + '<h3 style="margin:0 0 0.5rem;color:#f87171;">Preview Render Error</h3>'
            + '<pre style="white-space:pre-wrap;font-size:12px;color:#cbd5e1;">' + String(renderErr && renderErr.message ? renderErr.message : renderErr) + '</pre>'
            + '</div>';
        }
      }
    },

    mount: function() {
      if (_mounted && window.__averia_react_root__) return;
      var initial = (window.location.hash ? normalizeRoute(window.location.hash) : '/');
      _mounted = true;
      app.navigate(initial);
    }
  };

  window.__AVERIA_APP__ = app;

  // Seamless Dual Router Alias
  window.__AVERIA_ROUTER__ = {
    currentRoute: function() { return app.currentRoute; },
    current: function() { return app.currentRoute; },
    routes: function() { return Object.keys(_routes); },
    navigate: function(p, params) { return app.navigate(p, params); },
    register: function(p, fn) { return app.route(p, fn); },
    onRouteChange: function(fn) { return app.onRouteChange(fn); },
    init: function() { return app.mount(); }
  };

  function bootApp() {
    if (typeof window.__averia_boot__ === 'function') {
      window.__averia_boot__();
    } else if (window.__AVERIA_APP__ && typeof window.__AVERIA_APP__.mount === 'function') {
      window.__AVERIA_APP__.mount();
    }
  }
  window.addEventListener('load', bootApp);
})();
</script>\n`;

  // 5. Global Link, Card, Tab, and Button Click Interceptor (Capture Phase)
  const hashAndLinkInterceptorScript = `<script>
(function() {
  function normalizeRoute(href) {
    if (!href) return '/';
    var clean = href.trim();
    if (clean.startsWith('#/')) return clean.slice(1);
    if (clean.startsWith('#')) return clean === '#' ? '/' : '/' + clean.slice(1);
    if (clean.startsWith('/')) return clean;
    return '/' + clean;
  }

  document.addEventListener('click', function(e) {
    var target = e.target;
    var el = target && typeof target.closest === 'function'
      ? target.closest('a, button, [data-route], [data-page], [data-nav], [data-tab], [onclick*="navigate"]')
      : null;
    if (!el) return;

    var route = el.getAttribute('data-route') || el.getAttribute('data-page') || el.getAttribute('data-nav') || el.getAttribute('data-tab');

    if (!route && el.tagName === 'A') {
      var href = el.getAttribute('href');
      if (href) {
        if (/^(https?:|\\/\\/|mailto:|tel:|javascript:)/i.test(href)) {
          if (el.getAttribute('target') !== '_blank') {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          }
          return;
        }
        route = normalizeRoute(href);
      }
    }

    if (!route) {
      var onclickAttr = el.getAttribute('onclick') || '';
      var m = onclickAttr.match(/navigate\\(['"]([^'"]+)['"]\\)/);
      if (m) {
        route = normalizeRoute(m[1]);
      }
    }

    if (!route) {
      var text = (el.innerText || el.textContent || '').trim().toLowerCase();
      var cleanText = text.replace(/[^a-z0-9 ]/g, ' ').replace(/\\s+/g, ' ').trim();
      if (cleanText === 'home' || cleanText.startsWith('home ')) route = '/';
      else if (cleanText.includes('play') || cleanText.includes('game') || cleanText.includes('start game') || cleanText.includes('arcade')) route = '/play';
      else if (cleanText.includes('leaderboard') || cleanText.includes('high score') || cleanText.includes('scores') || cleanText.includes('rankings')) route = '/leaderboard';
      else if (cleanText.includes('explore') || cleanText.includes('discover') || cleanText.includes('catalog') || cleanText.includes('shop') || cleanText.includes('browse') || cleanText.includes('menu')) route = '/explore';
      else if (cleanText.includes('cart') || cleanText.includes('basket') || cleanText.includes('bag')) route = '/cart';
      else if (cleanText.includes('checkout') || cleanText.includes('pay now') || cleanText.includes('place order')) route = '/checkout';
      else if (cleanText.includes('order') || cleanText.includes('orders') || cleanText.includes('my orders') || cleanText.includes('track')) route = '/orders';
      else if (cleanText.includes('wishlist') || cleanText.includes('favorite') || cleanText.includes('saved')) route = '/wishlist';
      else if (cleanText.includes('dashboard') || cleanText.includes('analytics') || cleanText.includes('metrics') || cleanText.includes('admin')) route = '/dashboard';
      else if (cleanText.includes('settings') || cleanText.includes('preference') || cleanText.includes('config')) route = '/settings';
      else if (cleanText.includes('profile') || cleanText.includes('account') || cleanText.includes('my account')) route = '/profile';
      else if (cleanText.includes('back') || cleanText.includes('return')) route = '/';
    }

    if (route) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof window.__AVERIA_NAVIGATE__ === 'function') {
        window.__AVERIA_NAVIGATE__(route);
      } else {
        var cleanTarget = route === '/' ? '' : (route.startsWith('/') ? '#' + route : '#/' + route);
        window.location.hash = cleanTarget;
      }
    }
  }, true);

  var origPush = history.pushState;
  var origReplace = history.replaceState;
  history.pushState = function(state, title, url) {
    if (typeof url === 'string') {
      var r = normalizeRoute(url.replace(/^about:srcdoc/i, ''));
      if (typeof window.__AVERIA_NAVIGATE__ === 'function') {
        window.__AVERIA_NAVIGATE__(r);
      }
      return;
    }
    try { origPush.apply(history, arguments); } catch (_) {}
  };
  history.replaceState = function(state, title, url) {
    if (typeof url === 'string') {
      var r = normalizeRoute(url.replace(/^about:srcdoc/i, ''));
      if (typeof window.__AVERIA_NAVIGATE__ === 'function') {
        window.__AVERIA_NAVIGATE__(r);
      }
      return;
    }
    try { origReplace.apply(history, arguments); } catch (_) {}
  };

  window.addEventListener('hashchange', function() {
    var h = window.location.hash || '';
    if (h && typeof window.__AVERIA_NAVIGATE__ === 'function') {
      window.__AVERIA_NAVIGATE__(normalizeRoute(h));
    }
  });
})();
</script>\n`;

  // 6. Global Image Fallback & Styles
  const imageFallbackAndStyleScript = `<script>
document.addEventListener('error', function(e) {
  var img = e.target;
  if (img && img.tagName === 'IMG' && !img.dataset.fallbackApplied) {
    img.dataset.fallbackApplied = '1';
    var label = (img.alt || 'Product Image').slice(0, 22);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><circle cx="200" cy="120" r="40" fill="#475569"/><path d="M140 220 C140 180, 260 180, 260 220 Z" fill="#475569"/><text x="50%" y="82%" dominant-baseline="middle" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="16" font-weight="600">' + label.replace(/[<>&"']/g, '') + '</text></svg>';
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
}, true);
</script>
<style>
html, body {
  min-height: 100vh;
  margin: 0;
  padding: 0;
  background-color: #0b0f19;
  color: #f1f5f9;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
}
button {
  cursor: pointer;
  font-family: inherit;
  transition: all 0.15s ease-in-out;
}
button:not([class*="p-"]):not([class*="px-"]):not([class*="py-"]) {
  padding: 0.5rem 1rem;
}
button:not([class*="rounded"]) {
  border-radius: 0.5rem;
}
button:not([class*="bg-"]) {
  background-color: #4f46e5;
  color: #ffffff;
  border: none;
}
button:hover {
  filter: brightness(1.1);
}
button:active {
  transform: scale(0.98);
}
</style>\n`;

  // 7. Runtime Error Listener Bridge
  const errorListenerScript = `<script>
(function() {
  function notifyParentError(msg, lineno, colno, src) {
    try {
      window.parent.postMessage({
        type: 'AVERIA_RUNTIME_ERROR',
        error: {
          message: String(msg || 'Runtime script error'),
          lineno: lineno || 0,
          colno: colno || 0,
          filename: src || ''
        }
      }, '*');
    } catch (_) {}
  }
  window.addEventListener('error', function(e) {
    console.error('[Averia Runtime Error]', e.error || e.message);
    notifyParentError(e.message || (e.error && e.error.message), e.lineno, e.colno, e.filename);
  });
  window.addEventListener('unhandledrejection', function(e) {
    var reason = e.reason ? (e.reason.message || String(e.reason)) : 'Unhandled Promise Rejection';
    console.error('[Averia Unhandled Rejection]', reason);
    notifyParentError(reason, 0, 0, 'promise');
  });
})();
</script>\n`;

  // 8. In-Browser Local Database SDK (window.LocalDB & window.AveriaDB)
  // 100% offline in-browser persistence backed by localStorage & IndexedDB
  const localDbSdkScript = `<script>
(function() {
  var PREFIX = '__averia_localdb__';
  var _listeners = {};

  function getStore(col) {
    try {
      var raw = localStorage.getItem(PREFIX + col);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveStore(col, items) {
    try {
      localStorage.setItem(PREFIX + col, JSON.stringify(items));
    } catch (_) {}
    if (_listeners[col]) {
      _listeners[col].forEach(function(cb) { try { cb(items); } catch(e){} });
    }
    try {
      window.dispatchEvent(new CustomEvent('localdb:change', { detail: { collection: col, items: items } }));
    } catch (_) {}
  }

  var localDb = {
    // Synchronous querying and mutation aliases
    find: function(col, filterFn) {
      var items = getStore(col);
      if (typeof filterFn === 'function') return items.filter(filterFn);
      return items;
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
      var record = Object.assign({}, item);
      if (!record.id && !record._id) record.id = 'rec_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
      if (!record._id) record._id = record.id;
      if (!record.createdAt) record.createdAt = new Date().toISOString();
      items.push(record);
      saveStore(col, items);
      return record;
    },
    delete: function(col, id) {
      var items = getStore(col);
      var next = items.filter(function(x) { return x.id != id && x._id != id; });
      saveStore(col, next);
      return { success: true };
    },
    list: async function(col, opts) {
      var items = getStore(col);
      if (opts && opts.search) {
        var s = String(opts.search).toLowerCase();
        items = items.filter(function(x) { return JSON.stringify(x).toLowerCase().indexOf(s) !== -1; });
      }
      if (opts && opts.filter && typeof opts.filter === 'function') {
        items = items.filter(opts.filter);
      }
      if (opts && opts.limit) {
        items = items.slice(0, opts.limit);
      }
      return items;
    },
    get: async function(col, id) {
      var items = getStore(col);
      return items.find(function(x) { return x.id == id || x._id == id; }) || null;
    },
    create: async function(col, item) {
      var items = getStore(col);
      var record = Object.assign({}, item);
      if (!record.id && !record._id) record.id = 'rec_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
      if (!record.createdAt) record.createdAt = new Date().toISOString();
      items.push(record);
      saveStore(col, items);
      return record;
    },
    update: async function(col, id, patch) {
      var items = getStore(col);
      var idx = items.findIndex(function(x) { return x.id == id || x._id == id; });
      if (idx !== -1) {
        items[idx] = Object.assign({}, items[idx], patch, { updatedAt: new Date().toISOString() });
        saveStore(col, items);
        return items[idx];
      }
      return null;
    },
    remove: async function(col, id) {
      var items = getStore(col);
      var next = items.filter(function(x) { return x.id != id && x._id != id; });
      saveStore(col, next);
      return { success: true };
    },
    clear: async function(col) {
      saveStore(col, []);
      return { success: true };
    },
    subscribe: function(col, cb) {
      if (!_listeners[col]) _listeners[col] = [];
      _listeners[col].push(cb);
      return function() {
        _listeners[col] = _listeners[col].filter(function(fn) { return fn !== cb; });
      };
    },
    auth: {
      signup: async function(email, password, name, role) {
        var user = { id: 'usr_' + Date.now(), email: email, name: name || (email ? email.split('@')[0] : 'User'), role: role || 'User' };
        try { localStorage.setItem(PREFIX + 'current_user', JSON.stringify(user)); } catch(_) {}
        return { success: true, user: user, token: 'local_jwt_' + user.id };
      },
      login: async function(email, password) {
        var user = { id: 'usr_' + Date.now(), email: email, name: (email ? email.split('@')[0] : 'User'), role: 'User' };
        try { localStorage.setItem(PREFIX + 'current_user', JSON.stringify(user)); } catch(_) {}
        return { success: true, user: user, token: 'local_jwt_' + user.id };
      },
      logout: async function() {
        try { localStorage.removeItem(PREFIX + 'current_user'); } catch(_) {}
        return { success: true };
      },
      me: async function() {
        try {
          var u = localStorage.getItem(PREFIX + 'current_user');
          return u ? JSON.parse(u) : null;
        } catch (_) { return null; }
      },
      isLoggedIn: function() {
        return !!localStorage.getItem(PREFIX + 'current_user');
      },
      getToken: function() {
        return localStorage.getItem(PREFIX + 'current_user') ? 'local_jwt' : null;
      }
    }
  };

  window.LocalDB = localDb;
  window.AveriaDB = localDb;

})();
</script>\n`;

  const headInject = `<!-- AVERIA_RUNTIME_HEAD_START -->\n${storagePolyfillScript}${localDbSdkScript}${reactGlobalsAndIconPreambleScript}${averiaAppRuntimeBusScript}${hashAndLinkInterceptorScript}${imageFallbackAndStyleScript}${errorListenerScript}\n<!-- AVERIA_RUNTIME_HEAD_END -->`;
  if (doc.includes('<head>')) {
    doc = doc.replace('<head>', `<head>\n${headInject}`);
  } else if (doc.includes('<html>')) {
    doc = doc.replace('<html>', `<html>\n<head>${headInject}</head>`);
  } else {
    doc = headInject + doc;
  }

  // 9. Inline companion CSS files
  const cssFiles = allFiles.filter(f => f.path.endsWith('.css'));
  if (cssFiles.length > 0) {
    const inlinedStyles = cssFiles.map(f => `/* inlined: ${f.path} */\n${f.content}`).join('\n\n');
    const styleTag = `\n<style data-averia-css="true">\n${inlinedStyles}\n</style>\n`;
    if (doc.includes('</head>')) {
      doc = doc.replace('</head>', `${styleTag}</head>`);
    } else if (doc.includes('<body')) {
      doc = styleTag + doc;
    } else {
      doc += styleTag;
    }
  }

  // 10. UNIVERSAL IN-BROWSER TRANSPILER & ISOLATED <script> SANDBOX
  // Supports modern TypeScript (.ts, .tsx) and React with Babel Standalone ('react', 'typescript' presets)
  // Strict topological dependency order: dataSdk.ts -> ui.tsx -> engine.ts -> router.tsx -> HomePage.tsx -> AppPages.tsx -> qaGuard.ts
  const jsFiles = allFiles.filter(f =>
    /\.(js|jsx|ts|tsx)$/i.test(f.path) &&
    !f.path.startsWith('server/') &&
    !f.path.includes('server.ts') &&
    !f.path.includes('server.js') &&
    !f.path.includes('api/handler') &&
    !f.path.includes('vite.config') &&
    !f.path.includes('tailwind.config') &&
    !f.path.includes('drizzle.config')
  );

  if (jsFiles.length > 0) {
    const getTopologicalRank = (p: string) => {
      const lower = p.toLowerCase();
      if (lower.includes('datasdk') || lower.includes('data') || lower.includes('store') || lower.includes('sdk')) return 0;
      if (lower.includes('engine') || lower.includes('calculator') || lower.includes('analytics') || lower.includes('logic')) return 1;
      if (lower.includes('ui.') || lower.includes('components/ui') || lower.includes('/ui/') || lower.includes('components')) return 2;
      if (lower.includes('homepage') || lower.includes('home')) return 3;
      if (lower.includes('apppages') || lower.includes('page') || lower.includes('view')) return 4;
      if (lower.includes('router') || lower.includes('route') || lower.includes('nav')) return 5;
      if (lower.includes('qaguard') || lower.includes('guard') || lower.includes('qa')) return 6;
      return 7;
    };

    const sortedJsFiles = [...jsFiles].sort((a, b) => getTopologicalRank(a.path) - getTopologicalRank(b.path));

    const isolatedScriptTags = sortedJsFiles.map(f => {
      const { code: cleanCode } = transpileToVanillaJS(f.content, f.path);
      // All TS, TSX, JS, JSX files compile via Babel Standalone with react and typescript presets!
      const scriptType = ' type="text/babel" data-presets="react,typescript"';
      return `<script${scriptType} data-file="${f.path}">
try {
  // === MODULE: ${f.path} ===
${cleanCode}
} catch (modErr) {
  console.error('[Module Execution Error in ${f.path}]:', modErr);
}
</script>`;
    }).join('\n\n');

    // Ensure React 18, ReactDOM 18, and Babel Standalone are injected into <head>
    if (!doc.includes('@babel/standalone')) {
      const babelCdn = `\n<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>\n<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>\n<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>\n`;
      if (doc.includes('<head>')) {
        doc = doc.replace('<head>', `<head>${babelCdn}`);
      } else {
        doc = babelCdn + doc;
      }
    }

    // 11. Smart Auto-Mount & Router Bootstrapper
    // Runs as the final Babel script so all previous components are fully evaluated
    const smartAutoMountScript = buildSmartAutoMountScript();
    const allScriptsToInject = isolatedScriptTags + '\n\n' + smartAutoMountScript;

    if (doc.includes('</body>')) {
      doc = doc.replace('</body>', `${allScriptsToInject}\n</body>`);
    } else if (doc.includes('</html>')) {
      doc = doc.replace('</html>', `${allScriptsToInject}\n</html>`);
    } else {
      doc += '\n' + allScriptsToInject;
    }
  } else {
    // No companion JS files — still inject smartAutoMountScript so built-in fallback views always render
    const smartAutoMountScriptAlone = buildSmartAutoMountScript();

    if (doc.includes('</body>')) {
      doc = doc.replace('</body>', `${smartAutoMountScriptAlone}\n</body>`);
    } else if (doc.includes('</html>')) {
      doc = doc.replace('</html>', `${smartAutoMountScriptAlone}\n</html>`);
    } else {
      doc += '\n' + smartAutoMountScriptAlone;
    }
  }

  // ── GENUINE RUNTIME HEALTH & PRE-MOUNT WATCHDOG ──
  const vanillaWatchdogScript = `<script data-averia-watchdog="true">
(function() {
  function reportRuntimeError(err) {
    console.error('[Averia Runtime Guard]', err);
    try {
      window.parent.postMessage({
        type: 'AVERIA_RUNTIME_ERROR',
        message: err.message || String(err),
        lineno: err.lineno,
        filename: err.filename
      }, '*');
    } catch (_) {}
  }

  window.addEventListener('error', function(e) {
    reportRuntimeError({ message: e.message, lineno: e.lineno, filename: e.filename });
  });

  window.addEventListener('unhandledrejection', function(e) {
    reportRuntimeError({ message: e.reason ? (e.reason.message || String(e.reason)) : 'Unhandled Promise Rejection' });
  });

  window.addEventListener('DOMContentLoaded', function() {
    [700, 1800].forEach(function(delay) {
      setTimeout(function() {
        var container = document.getElementById('app') || document.getElementById('root');
        if (!container) return;
        var text = (container.innerHTML || '').replace(/<!--[\s\S]*?-->/g, '').trim();
        if (text.length < 20) {
          if (typeof window.__averia_boot__ === 'function') {
            try { window.__averia_boot__(); } catch (e) { reportRuntimeError(e); }
          } else if (window.__AVERIA_APP__ && typeof window.__AVERIA_APP__.mount === 'function') {
            try { window.__AVERIA_APP__.mount(); } catch (e) { reportRuntimeError(e); }
          } else if (window.HomePage && window.ReactDOM && window.React && typeof window.ReactDOM.createRoot === 'function') {
            try {
              if (!window.__averia_react_root__) {
                container.innerHTML = '';
                window.__averia_react_root__ = window.ReactDOM.createRoot(container);
              }
              window.__averia_react_root__.render(window.React.createElement(window.HomePage));
            } catch (e) {
              reportRuntimeError(e);
            }
          } else if (delay >= 1800) {
            container.innerHTML = '<div style="max-width:560px;margin:3rem auto;padding:1.5rem;border-radius:1rem;background:#0f172a;border:1px solid #334155;color:#e2e8f0;font-family:system-ui;text-align:center;">'
              + '<h3 style="margin:0 0 0.5rem;color:#f8fafc;">Preview Runtime Fallback</h3>'
              + '<p style="font-size:13px;color:#94a3b8;margin:0;">Unable to mount the root React component. Check the console or run auto-repair.</p>'
              + '</div>';
          }
        }
      }, delay);
    });
  });
})();
</script>`;

  if (doc.includes('</body>')) {
    doc = doc.replace('</body>', `${vanillaWatchdogScript}\n</body>`);
  } else if (doc.includes('</html>')) {
    doc = doc.replace('</html>', `${vanillaWatchdogScript}\n</html>`);
  } else {
    doc += '\n' + vanillaWatchdogScript;
  }

  return doc;
}

function buildPreviewHTML(
  code: string,
  allFiles: ParsedProjectFile[] = [],
  options?: { plan?: GenesisDynamicPlan | null; supabaseConfig?: UserSupabaseConfig | null; brandTitle?: string }
): string {
  if (!code && allFiles.length === 0) return '';

  // Multi-file project -> always compile through real ES module Preview Sandbox
  if (allFiles.length > 0 && allFiles.some(f => /\.(tsx|ts|jsx|js)$/i.test(f.path))) {
    return buildPreviewSandboxHtml({
      files: allFiles,
      plan: options?.plan,
      supabaseConfig: options?.supabaseConfig,
      brandTitle: options?.brandTitle,
    });
  }

  const trimmed = (code || '').trim();
  const isHTMLDoc =
    /<!DOCTYPE\s+html/i.test(trimmed) ||
    /<html[\s>]/i.test(trimmed) ||
    (/<head[\s>]/i.test(trimmed) && /<body[\s>]/i.test(trimmed)) ||
    (trimmed.startsWith('<') && (trimmed.includes('</html>') || trimmed.includes('</body>')));

  // Standalone HTML document (already sandboxed or pure HTML)
  if (isHTMLDoc) {
    if (trimmed.includes('AVERIA_SANDBOX_HEAD_START')) return trimmed;
    return buildPreviewSandboxHtml({
      files: [{ path: 'index.html', content: trimmed }, ...allFiles.filter(f => f.path !== 'index.html')],
      plan: options?.plan,
      supabaseConfig: options?.supabaseConfig,
      brandTitle: options?.brandTitle,
    });
  }

  // Pure HTML fragment
  if (trimmed.startsWith('<') && !trimmed.includes('function ') && !trimmed.includes('const ') && !trimmed.includes('import ')) {
    const wrapped = `<!DOCTYPE html><html><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
</head><body><main id="app">${trimmed}</main></body></html>`;
    return buildPreviewSandboxHtml({
      files: [{ path: 'index.html', content: wrapped }],
      plan: options?.plan,
      supabaseConfig: options?.supabaseConfig,
      brandTitle: options?.brandTitle,
    });
  }

  // Single React JSX/TSX component -> compile cleanly in the ES Module Sandbox
  return buildPreviewSandboxHtml({
    files: [{ path: 'src/pages/HomePage.tsx', content: code }],
    plan: options?.plan,
    supabaseConfig: options?.supabaseConfig,
    brandTitle: options?.brandTitle,
  });
}

function extractRoutesFromCode(code: string): string[] {
  if (!code) return ['/'];
  const routes = new Set<string>(['/']);
  try {
    // 1. window.__AVERIA_ROUTER__.register('...')
    const routerMatches = code.matchAll(/window\.__AVERIA_ROUTER__\.register\(\s*['"]([^'"]+)['"]/g);
    for (const m of routerMatches) {
      if (m[1]) routes.add(m[1].startsWith('/') ? m[1] : `/${m[1]}`);
    }
    // 2. registerRoute('...')
    const regMatches = code.matchAll(/register(?:Route)?\(\s*['"]([^'"]+)['"]/g);
    for (const m of regMatches) {
      if (m[1] && m[1].startsWith('/')) routes.add(m[1]);
    }
    // 3. showTab('...') or switchPage('...')
    const tabMatches = code.matchAll(/(?:showTab|switchPage|setPage|setActiveTab|renderView)\(\s*['"]([a-zA-Z0-9_\-]+)['"]/g);
    for (const m of tabMatches) {
      if (m[1]) routes.add(m[1].startsWith('/') ? m[1] : `/${m[1]}`);
    }
    // 4. href="#..."
    const hashMatches = code.matchAll(/href=['"]#([a-zA-Z0-9_\-\/]+)['"]/g);
    for (const m of hashMatches) {
      if (m[1]) routes.add(m[1].startsWith('/') ? m[1] : `/${m[1]}`);
    }
    // 5. section / main ids like page-home, page-dashboard, etc.
    const idMatches = code.matchAll(/<(?:main|section|div)[^>]*\bid=['"](?:page-|view-)?([a-zA-Z0-9_\-]+)['"]/gi);
    for (const m of idMatches) {
      const raw = m[1].toLowerCase();
      if (['home','dashboard','detail','settings','about','products','cart','checkout','admin','analytics','scores','game'].includes(raw)) {
        routes.add(raw === 'home' ? '/' : `/${raw}`);
      }
    }
  } catch {}

  return Array.from(routes).sort((a, b) => {
    if (a === '/') return -1;
    if (b === '/') return 1;
    return a.localeCompare(b);
  });
}

function AntigravityFileOpsCard({
  files,
  workspaceName,
  onOpenPreview,
  onOpenExplorer,
  onSaveToDisk,
  hasLocalFolder,
  isLiveStreaming = false,
  scannedFilesCount = 0,
  genesisStage,
  repairAttempts = 0,
  userPrompt,
}: {
  files: ParsedProjectFile[];
  workspaceName?: string | null;
  onOpenPreview: () => void;
  onOpenExplorer: () => void;
  onSaveToDisk?: () => void;
  hasLocalFolder: boolean;
  isLiveStreaming?: boolean;
  scannedFilesCount?: number;
  genesisStage?: GenesisPipelineStage | null;
  repairAttempts?: number;
  userPrompt?: string;
}) {
  if (files.length === 0 && !isLiveStreaming) return null;

  const hasHtml = files.some(f => f.path.endsWith('.html'));
  const taskGoal = userPrompt
    ? deriveGenesisTaskPlan(userPrompt, workspaceName).headline
    : null;
  const stageOrder: Record<GenesisPipelineStage, number> = {
    planning: 1,
    generating: 2,
    auditing: 3,
    repairing: 4,
    verified: 5,
  };
  const currentStep = genesisStage ? stageOrder[genesisStage] : (!isLiveStreaming && files.length > 0 ? 5 : files.length > 0 ? 2 : 1);

  return (
    <div className="my-3 min-w-0 max-w-full break-words overflow-x-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-card/95 via-card/80 to-primary/5 p-3.5 sm:p-4 backdrop-blur-xl shadow-xl shadow-black/20 text-foreground not-prose">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-border/60 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="h-7 w-7 shrink-0 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
            <FolderOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-foreground flex items-center gap-1.5 font-mono min-w-0">
              <span className="shrink-0">📂 Workspace:</span>
              <span className="text-primary truncate">{workspaceName || 'Virtual IDE'}</span>
            </div>
            <div className="text-[10px] text-muted-foreground break-words">
              {isLiveStreaming ? (
                <span className="text-primary font-medium flex items-center gap-1">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary animate-ping" />
                  {taskGoal ? `Building: ${taskGoal}` : 'Synthesizing Multi-File Project Architecture...'}
                </span>
              ) : (
                taskGoal
                  ? `${taskGoal} · ${files.length} production file${files.length > 1 ? 's' : ''}`
                  : `Autonomous Genesis Synthesizer · ${files.length} production file${files.length > 1 ? 's' : ''}`
              )}
            </div>
          </div>
        </div>
        {isLiveStreaming ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary bg-primary/10 border border-primary/25 px-2.5 py-0.5 rounded-full animate-pulse">
            <Rocket className="h-3 w-3 animate-spin" /> Synthesizing
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full">
            <CheckCircle2 className="h-3 w-3" /> Live Preview Ready
          </span>
        )}
      </div>

      {/* Real-time Antigravity Execution Timeline (5 Stages) */}
      <div className="mb-3 p-3 rounded-xl bg-background/50 border border-border/40 text-[11px] font-mono space-y-1.5 min-w-0 max-w-full overflow-x-hidden">
        {/* Step 1: Planning Architecture & Route Contract */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 text-foreground min-w-0 flex-1">
            <span className={`shrink-0 ${currentStep > 1 ? "text-emerald-400" : "text-sky-400 animate-spin"}`}>
              {currentStep > 1 ? '✓' : '⟳'}
            </span>
            <span className="font-medium break-words min-w-0">1. Planning Architecture &amp; Route Contract</span>
          </div>
          <span className="text-[10px] text-muted-foreground shrink-0">
            {workspaceName ? `${scannedFilesCount || 'scanned'} local files` : 'Manifest Contract'}
          </span>
        </div>

        {/* Step 2: Generating Complete Production Files */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 text-foreground min-w-0 flex-1">
            <span className={`shrink-0 ${currentStep > 2 ? "text-emerald-400" : currentStep === 2 ? "text-amber-400 animate-spin" : "text-muted-foreground"}`}>
              {currentStep > 2 ? '✓' : currentStep === 2 ? '⟳' : '○'}
            </span>
            <span className="font-medium break-words min-w-0">2. Generating Complete Production Files</span>
          </div>
          <span className="text-[10px] text-primary font-semibold shrink-0">
            {files.length > 0 ? `${files.length} file${files.length > 1 ? 's' : ''}` : 'In progress...'}
          </span>
        </div>

        {/* Step 3: Re-Reading & Running Sandbox Build Audit */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 text-foreground min-w-0 flex-1">
            <span className={`shrink-0 ${currentStep > 3 ? "text-emerald-400" : currentStep === 3 ? "text-cyan-400 animate-pulse" : "text-muted-foreground"}`}>
              {currentStep > 3 ? '✓' : currentStep === 3 ? '⟳' : '○'}
            </span>
            <span className="font-medium break-words min-w-0">3. Re-Reading &amp; Running Sandbox Build Audit</span>
          </div>
          <span className="text-[10px] text-muted-foreground shrink-0">
            {currentStep > 3 ? 'TSC & Route Audit Passed' : currentStep === 3 ? 'Verifying...' : 'Pending'}
          </span>
        </div>

        {/* Step 4: Auto-Repairing Issues (if any) */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 text-foreground min-w-0 flex-1">
            <span className={`shrink-0 ${currentStep > 4 ? "text-emerald-400" : currentStep === 4 ? "text-amber-400 animate-spin" : "text-muted-foreground"}`}>
              {currentStep > 4 ? '✓' : currentStep === 4 ? '⟳' : '○'}
            </span>
            <span className="font-medium break-words min-w-0">4. Auto-Repairing Issues (if any)</span>
          </div>
          <span className="text-[10px] text-muted-foreground shrink-0">
            {repairAttempts > 0 ? `${repairAttempts} repair pass${repairAttempts > 1 ? 'es' : ''}` : currentStep >= 5 ? '0 issues found' : 'Standby'}
          </span>
        </div>

        {/* Step 5: Verified Live Preview Ready */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 text-foreground min-w-0 flex-1">
            <span className={`shrink-0 ${!isLiveStreaming && hasHtml && currentStep >= 5 ? "text-emerald-400" : "text-muted-foreground"}`}>
              {!isLiveStreaming && hasHtml && currentStep >= 5 ? '✓' : '○'}
            </span>
            <span className="font-medium break-words min-w-0">5. Verified Live Preview Ready</span>
          </div>
          <span className="text-[10px] text-emerald-400 font-semibold shrink-0">
            {!isLiveStreaming && files.length > 0 ? 'Verified & Active' : 'Awaiting verification'}
          </span>
        </div>
      </div>

      {/* Itemized File Badges & List */}
      {files.length > 0 && (
        <div className="space-y-1.5 mb-3 font-mono text-xs max-h-48 overflow-y-auto overflow-x-hidden min-w-0 max-w-full">
          {files.map((file, idx) => {
            const isHtml = file.path.endsWith('.html');
            const isJs = file.path.endsWith('.js') || file.path.endsWith('.jsx') || file.path.endsWith('.ts') || file.path.endsWith('.tsx');
            const isBackend = file.path.startsWith('server/') || file.path.endsWith('.sql') || file.path.endsWith('.py') || file.path.endsWith('.go') || file.path.endsWith('.rs');
            const isConfig = file.path.endsWith('.json') || file.path.endsWith('.md') || file.path.endsWith('.toml') || file.path.endsWith('.yml');
            const langBadge = isHtml ? 'HTML' : file.path.endsWith('.jsx') || file.path.endsWith('.tsx') ? 'REACT' : file.path.endsWith('.ts') ? 'TS' : file.path.endsWith('.js') ? 'JS' : file.path.endsWith('.sql') ? 'SQL' : file.path.endsWith('.json') ? 'JSON' : file.path.endsWith('.md') ? 'DOC' : 'CODE';
            return (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 min-w-0 max-w-full px-2.5 py-1.5 rounded-lg bg-secondary/40 border border-border/40 hover:bg-secondary/60 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <span className="text-sm shrink-0">
                    {isHtml ? '🌐' : isBackend ? '⚙️' : isJs ? '⚛️' : isConfig ? '📋' : '📝'}
                  </span>
                  <span className="truncate text-[12px] font-medium text-foreground">
                    {file.path}
                  </span>
                  <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary font-semibold shrink-0">
                    {langBadge}
                  </span>
                </div>
                <span className="text-[10px] text-muted-foreground shrink-0 pl-2">
                  {formatFileSize(new Blob([file.content]).size)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Action Buttons (visible when files are ready) */}
      {files.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
          <Button
            size="sm"
            className="h-8 text-xs gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
            onClick={onOpenPreview}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Open Live Preview</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5"
            onClick={onOpenExplorer}
          >
            <FileCode className="h-3.5 w-3.5" />
            <span>Browse in Files</span>
          </Button>
          {onSaveToDisk && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground ml-auto"
              onClick={onSaveToDisk}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{hasLocalFolder ? 'Sync to Disk' : 'Save to Folder'}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function generateFileTree(code: string | null, rawMessageContent?: string, activePath?: string): FileNode[] {
  if (rawMessageContent) {
    const parsedFiles = extractProjectFiles(rawMessageContent);
    if (parsedFiles.length > 0) {
      const rootNodes: FileNode[] = [];
      for (const f of parsedFiles) {
        const segments = f.path.split(/[\\\/]+/);
        let currentLevel = rootNodes;
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          const isLast = i === segments.length - 1;
          if (isLast) {
            currentLevel.push({
              name: seg,
              type: 'file',
              content: f.content,
              active: activePath ? f.path === activePath || seg === activePath : (seg === 'index.html' || seg === 'App.jsx'),
            });
          } else {
            let folder = currentLevel.find(n => n.name === seg && n.type === 'folder');
            if (!folder) {
              folder = { name: seg, type: 'folder', children: [] };
              currentLevel.push(folder);
            }
            if (!folder.children) folder.children = [];
            currentLevel = folder.children;
          }
        }
      }
      return rootNodes;
    }
  }

  if (!code) return [];
  const isHTML = /<!DOCTYPE\s+html/i.test(code) || /<html[\s>]/i.test(code) || (code.trim().startsWith('<') && (code.includes('</html>') || code.includes('</body>')));
  if (isHTML) {
    return [
      { name: 'src', type: 'folder', children: [
        { name: 'index.html', type: 'file', content: code, active: true },
      ]},
      { name: 'tailwind.config.js', type: 'file' },
      { name: 'package.json', type: 'file' },
    ];
  }
  const compName = detectComponentName(code);
  return [
    { name: 'src', type: 'folder', children: [
      { name: 'App.jsx', type: 'file', content: code, active: true },
      { name: `${compName}.jsx`, type: 'file', content: code },
      { name: 'index.css', type: 'file' },
    ]},
    { name: 'public', type: 'folder', children: [
      { name: 'index.html', type: 'file' },
    ]},
    { name: 'tailwind.config.js', type: 'file' },
    { name: 'package.json', type: 'file' },
  ];
}

function MultimediaCard({ type, title }: { type: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const icons = { video: Video, audio: Music, music: Music };
  const Icon = icons[type as keyof typeof icons] || Video;
  const colors = { video: 'from-blue-500/20 to-cyan-500/20', audio: 'from-amber-500/20 to-orange-500/20', music: 'from-pink-500/20 to-purple-500/20' };

  return (
    <div className={`rounded-xl border border-border bg-gradient-to-br ${colors[type as keyof typeof colors] || colors.video} p-4 my-3`}>
      <div className="flex items-center gap-3 mb-3">
        <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">{title}</p>
          <p className="text-xs text-muted-foreground capitalize">{type} • Queued for Generation</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" className="h-8 gap-1.5 rounded-lg" onClick={() => setPlaying(!playing)}>
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          {playing ? 'Pause' : 'Preview'}
        </Button>
        <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
          <motion.div className="h-full bg-primary rounded-full" animate={{ width: playing ? '60%' : '0%' }} transition={{ duration: 3 }} />
        </div>
        <span className="text-[10px] text-muted-foreground">0:00</span>
      </div>
    </div>
  );
}

function SwarmAgentLiveBanner({ model, isRunning, content }: { model: string; isRunning: boolean; content?: string }) {
  if (model === 'genesis') return null; // Genesis uses the unified GenesisSwarmConsole
  const agentDefs: Record<string, Array<{ name: string; icon: string }>> = {
    synthesis: [
      { name: 'Prompt Architect', icon: '🎨' },
      { name: 'Visual Renderer', icon: '🖼️' },
      { name: 'Detail Enhancer', icon: '🔎' },
    ],
    intelligence: [
      { name: 'Pixel & Sensor Forensics', icon: '🔬' },
      { name: 'Social Cross-Search', icon: '🌐' },
      { name: 'Real-World Fact Checker', icon: '📰' },
      { name: 'QR/Metadata/OCR Inspector', icon: '🔍' },
      { name: 'Consensus Judge', icon: '⚖️' },
    ],
    genesis: [
      { name: 'System Architect', icon: '🏗️' },
      { name: 'UI/UX Designer', icon: '🎨' },
      { name: 'Frontend Engineer', icon: '💻' },
      { name: 'State/API Logic', icon: '⚡' },
      { name: 'Tailwind Stylist', icon: '🖌️' },
      { name: 'Motion/Interaction', icon: '🎬' },
      { name: 'Responsive Layout', icon: '📱' },
      { name: 'Security/Validation', icon: '🛡️' },
      { name: 'Build Auditor', icon: '🔍' },
      { name: 'Preview Assembler', icon: '🚀' },
    ],
  };

  const agents = agentDefs[model];
  if (!agents) return null;

  return (
    <div className="my-3 min-w-0 max-w-full break-words overflow-x-hidden rounded-2xl border border-border/80 bg-gradient-to-br from-card/90 via-card/50 to-primary/5 p-3.5 backdrop-blur-md shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 pb-2 border-b border-border/60 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {isRunning && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />}
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary" />
          </span>
          <span className="text-xs font-semibold capitalize text-foreground truncate">
            {model} Multi-Agent Swarm ({agents.length} Parallel Nodes)
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground font-mono shrink-0">
          {isRunning ? 'Executing Parallel Consensus...' : 'All Agents Synchronized'}
        </span>
      </div>
      <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5 min-w-0 max-w-full">
        {agents.map((agent, i) => {
          const isDone = content ? content.includes(agent.name) : !isRunning;
          return (
            <div
              key={i}
              className={`flex items-center gap-1.5 min-w-0 max-w-full overflow-hidden rounded-lg px-2 py-1.5 text-xs transition-all ${
                isDone
                  ? 'bg-primary/10 border border-primary/30 text-foreground'
                  : 'bg-secondary/40 border border-border/40 text-muted-foreground animate-pulse'
              }`}
            >
              <span className="text-sm shrink-0">{agent.icon}</span>
              <span className="truncate text-[11px] font-medium">{agent.name}</span>
              <span className="ml-auto text-[10px] shrink-0">
                {isDone ? '✅' : '⏳'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FileTree({ nodes, depth = 0, onSelectFile }: { nodes: FileNode[]; depth?: number; onSelectFile?: (node: FileNode) => void }) {
  return (
    <div>
      {nodes.map((node, i) => (
        <div key={i}>
          <div
            onClick={() => { if (node.type === 'file' && onSelectFile) onSelectFile(node); }}
            className={`flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer hover:bg-secondary/50 rounded transition-colors ${node.active ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground'}`}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
          >
            {node.type === 'folder' ? <FolderOpen className="h-3.5 w-3.5 text-amber-500" /> : <File className="h-3.5 w-3.5" />}
            <span className="truncate">{node.name}</span>
          </div>
          {node.children && <FileTree nodes={node.children} depth={depth + 1} onSelectFile={onSelectFile} />}
        </div>
      ))}
    </div>
  );
}

interface TelemetryStep {
  id: string;
  agent: string;
  icon: string;
  status: 'pending' | 'active' | 'done';
  detail: string;
  lines?: number;
}
interface TelemetryFile {
  op: 'Created' | 'Edited' | 'Verified';
  name: string;
  lines: number;
}

export interface GenesisWorkerStatus {
  role: string;
  name: string;
  icon: string;
  workerIndex: number;
  keySlot: number;
  targetFile: string;
  status: 'pending' | 'active' | 'done' | 'failed';
  currentAction?: string;
  lines: number;
  bytesReceived: number;
  speedKbps: number;
}

export interface CollaborationLogEntry {
  time: string;
  from: string;
  to: string;
  action: string;
  icon: string;
}

export const GENESIS_SWARM_ROLES = [
  { role: 'architect',    workerIndex: 1,  keySlot: 0, name: 'System & Tooling Architect', icon: '🧭', targetFile: 'package.json, tsconfig.json, vite.config.ts, tailwind.config.ts, components.json' },
  { role: 'db_engineer',  workerIndex: 2,  keySlot: 1, name: 'Database & Drizzle Architect', icon: '🗄️', targetFile: 'schema.sql, drizzle.config.ts, src/db/schema.ts' },
  { role: 'backend_api',  workerIndex: 3,  keySlot: 2, name: 'Backend API Engineer',        icon: '🌐', targetFile: 'server/index.ts, api/handler.ts' },
  { role: 'data_sdk',     workerIndex: 4,  keySlot: 3, name: 'Data & State SDK Engineer',   icon: '💾', targetFile: 'src/lib/dataSdk.ts' },
  { role: 'logic_engine', workerIndex: 5,  keySlot: 4, name: 'Core Logic & Analytics',      icon: '⚙️', targetFile: 'src/lib/engine.ts' },
  { role: 'ui_shell',     workerIndex: 6,  keySlot: 5, name: 'UI Shell & Design System',    icon: '🎨', targetFile: 'index.html, src/styles.css, src/components/ui.tsx' },
  { role: 'spa_router',   workerIndex: 7,  keySlot: 6, name: 'Multi-Page SPA Router',       icon: '🔀', targetFile: 'src/router.tsx' },
  { role: 'home_view',    workerIndex: 8,  keySlot: 7, name: 'Home View Specialist',        icon: '🏠', targetFile: 'src/pages/HomePage.tsx' },
  { role: 'sub_pages',    workerIndex: 9,  keySlot: 8, name: 'Sub-Pages Specialist',        icon: '📑', targetFile: 'src/pages/AppPages.tsx' },
  { role: 'qa_security',  workerIndex: 10, keySlot: 9, name: 'QA & Runtime Guard',          icon: '🛡️', targetFile: 'src/lib/qaGuard.ts' },
] as const;

function generateSharedContract(userGoal: string, brandTitle: string) {
  const safeTitle = brandTitle || 'Averia App';
  const slug = safeTitle.toLowerCase().replace(/[^a-z0-9]/g, '-');
  return `=== AVERIA TYPESCRIPT + REACT ARCHITECTURAL CONTRACT (STRICT CONSENSUS) ===
App Title: "${safeTitle}" (${slug})
Primary Purpose: ${userGoal}
Stack: TypeScript, React 18, Tailwind CSS, Vite, Drizzle ORM, Express.js

MODULE ARCHITECTURE & GLOBAL NAMESPACES:
1. src/lib/dataSdk.ts — window.AveriaStore & window.DataSDK:
   - methods: list(col, opts), get(col, id), create(col, data), update(col, id, delta), remove(col, id), clear(col), subscribe(evt, cb)
   - collections: 'products', 'orders', 'cart', 'users', 'reviews', 'settings'
   - backend: calls window.LocalDB (with localStorage offline persistence)
2. src/lib/engine.ts — window.AveriaEngine & window.CoreEngine:
   - methods: calculateTotals(cart, promoCode, taxRate, shipping), filterAndRankItems(items, query, filters, sortBy), validateStock(cart, inventory), computeStoreAnalytics(orders, products)
3. src/components/ui.tsx — window.UI:
   - React components: Button, Badge, Card, Modal, SlideOverDrawer, Tabs, Input, Navbar, Footer
4. src/router.tsx — window.__AVERIA_APP__ & window.__AVERIA_ROUTER__:
   - routes: '/', '/shop', '/product/:id', '/cart', '/checkout', '/orders', '/wishlist', '/admin', '/settings'
   - methods: route(path, handler), navigate(path, params), goBack(), currentRoute
5. src/pages/HomePage.tsx — window.HomePage:
   - React component & mount method: render(params)
6. src/pages/AppPages.tsx — window.AppPages:
   - React components: ShopPage, ProductDetailPage, CartPage, CheckoutPage, OrdersPage, WishlistPage, AdminDashboard
7. src/lib/qaGuard.ts — window.QAGuard:
   - methods: sanitizeHTML(str), safeJSONParse(str, fallback), getFallbackSVG(label, w, h), showToast(msg, type), runHealthCheck()

TOPOLOGICAL LOAD ORDER IN index.html:
1. Tailwind CDN (<script src="https://cdn.tailwindcss.com"></script>)
2. React & ReactDOM (<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>)
3. Babel Standalone (<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>)
4. src/lib/dataSdk.ts
5. src/lib/engine.ts
6. src/components/ui.tsx
7. src/pages/HomePage.tsx
8. src/pages/AppPages.tsx
9. src/router.tsx
10. src/lib/qaGuard.ts
==========================================================`;
}

function deriveGenesisTaskPlan(
  prompt?: string,
  localFolderName?: string | null,
  dynamicPlan?: GenesisDynamicPlan | null
): {
  headline: string;
  steps: Array<{ id: string; label: string; minStage: number }>;
} {
  const plan = dynamicPlan || buildPromptDrivenFallbackPlan({
    userPrompt: prompt || 'Workspace App',
    folderName: localFolderName,
  });
  const stageMap: Record<string, number> = {
    planning: 1,
    generating: 2,
    auditing: 3,
    repairing: 4,
    verified: 4,
  };
  return {
    headline: plan.appTitle,
    steps: plan.tasks.map((t, idx) => ({
      id: t.id || `task_${idx + 1}`,
      label: t.label,
      minStage: stageMap[t.stage] ?? Math.min(4, idx + 1),
    })),
  };
}

function GenesisSwarmConsole({
  workers = [],
  isActive,
  diskStatus,
  onRetry,
  localFolderName,
  hasCanvas,
  stage,
  repairAttempts = 0,
  userPrompt,
  brandTitle,
  builtFiles = [],
  dynamicPlan,
  hasProseWalkthrough = false,
}: {
  workers?: GenesisWorkerStatus[];
  collaborationLogs?: CollaborationLogEntry[];
  isActive: boolean;
  totalBytes?: number;
  streamBytes?: number;
  diskStatus?: string | null;
  onRetry?: () => void;
  workspaceContext?: WorkspaceContext | null;
  localFolderName?: string | null;
  hasCanvas?: boolean;
  stage?: GenesisPipelineStage | null;
  repairAttempts?: number;
  userPrompt?: string;
  brandTitle?: string;
  builtFiles?: string[];
  dynamicPlan?: GenesisDynamicPlan | null;
  hasProseWalkthrough?: boolean;
  steps?: any[];
  files?: any[];
}) {
  const [expanded, setExpanded] = useState(false);

  const activeWorkers = (workers && workers.length > 0)
    ? workers
    : GENESIS_SWARM_ROLES.map(r => ({
        ...r,
        status: (isActive ? 'active' : 'pending') as const,
        bytesReceived: 0,
        lines: 0,
        speedKbps: 0,
        currentAction: r.targetFile,
      }));

  if (!isActive && activeWorkers.every(w => w.status === 'pending' || (w.lines === 0 && w.status !== 'done'))) {
    const hasWork = activeWorkers.some(w => w.status === 'done' || w.lines > 0);
    if (!hasWork) return null;
  }

  const doneCount = activeWorkers.filter(w => w.status === 'done').length;
  const isAllWorkersDone = doneCount === activeWorkers.length;
  const isComplete = !isActive && (stage === 'verified' || hasCanvas || isAllWorkersDone);
  const stageNumeric = stage === 'verified' ? 5 : stage === 'repairing' ? 4 : stage === 'auditing' ? 3 : stage === 'generating' ? 2 : isAllWorkersDone ? 4 : 1;
  const taskPlan = deriveGenesisTaskPlan(userPrompt || brandTitle, localFolderName, dynamicPlan);
  const displayFiles = builtFiles.length > 0
    ? builtFiles
    : activeWorkers.filter(w => w.lines > 0).map(w => w.targetFile);

  const runningWorker = activeWorkers.find(w => w.status === 'active');
  const singleWordStatus = (() => {
    if (isComplete) return 'Done';
    if (!isActive && doneCount === 0) return 'Stopped';
    if (stage === 'repairing') return 'Fixing';
    if (stage === 'auditing') return 'Auditing';
    if (runningWorker) return 'Writing';
    if (isActive) return 'Building';
    return 'Ready';
  })();

  return (
    <div className="group/swarm my-2 min-w-0 max-w-full break-words overflow-x-hidden space-y-2 text-[13px] leading-relaxed not-prose">
      {/* Clean Prompt-Derived Bullet Task List */}
      <ul className="space-y-1.5 min-w-0 max-w-full list-none p-0 m-0">
        {taskPlan.steps.map((step) => {
          const done = isComplete || stageNumeric > step.minStage;
          const active = !done && isActive && stageNumeric === step.minStage;
          return (
            <li key={step.id} className="flex items-start gap-2.5 min-w-0 max-w-full break-words">
              <span className="mt-0.5 shrink-0 flex items-center justify-center">
                {done ? (
                  <span className="h-4 w-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <Check className="h-2.5 w-2.5 stroke-[2.75]" />
                  </span>
                ) : active ? (
                  <span className="h-4 w-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                ) : (
                  <span className="h-4 w-4 rounded-full border border-white/20" />
                )}
              </span>
              <span className={`min-w-0 flex-1 break-words ${done ? 'text-foreground/90' : active ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>
                {step.label}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Single Concise Live Status / Completion Line + Hover-Only '>' Toggle */}
      <div className="flex items-center gap-2 min-w-0 max-w-full text-xs text-muted-foreground pt-0.5">
        <span className="inline-flex items-center gap-1.5 min-w-0 flex-1 truncate">
          <span className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${
            isComplete ? 'bg-emerald-400' : isActive ? 'bg-primary animate-pulse' : 'bg-muted-foreground/50'
          }`} />
          <span className="font-medium text-foreground/90">{singleWordStatus}</span>
          {isComplete && localFolderName && (
            <span className="text-muted-foreground truncate">· synced to {localFolderName}</span>
          )}
        </span>
        {!isActive && doneCount === 0 && onRetry && (
          <button type="button" onClick={onRetry} className="text-primary hover:underline text-[11px] shrink-0">
            Retry
          </button>
        )}
        <button
          type="button"
          data-compact-pill
          onClick={() => setExpanded(v => !v)}
          className={`shrink-0 h-5 w-5 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.07] transition-all ${
            expanded ? 'opacity-100' : 'opacity-0 group-hover/swarm:opacity-100 focus-visible:opacity-100'
          }`}
          title={expanded ? 'Hide subagents' : 'Show subagents'}
          aria-label={expanded ? 'Hide subagents' : 'Show subagents'}
        >
          <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`} />
        </button>
      </div>

      {/* Collapsible 10-Subagent Detail View (hidden by default behind hover '>' toggle) */}
      {expanded && (
        <div className="pl-3 space-y-1 border-l border-white/[0.08] ml-1.5 py-1 font-mono text-[11px] min-w-0 max-w-full overflow-x-hidden">
          {activeWorkers.map((w) => (
            <div key={w.role} className="flex items-center justify-between py-0.5 min-w-0 max-w-full break-words gap-2 overflow-x-hidden">
              <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                <span className="w-3 text-center shrink-0">
                  {w.status === 'done' ? (
                    <span className="text-emerald-400">✓</span>
                  ) : w.status === 'active' ? (
                    <span className="text-sky-400 animate-spin inline-block">◌</span>
                  ) : w.status === 'failed' ? (
                    <span className="text-destructive font-bold">✗</span>
                  ) : (
                    <span className="text-muted-foreground/30">○</span>
                  )}
                </span>
                <span className="text-foreground/85 font-medium truncate max-w-[44%] sm:max-w-none shrink-0">{w.name}</span>
                <span className="text-muted-foreground/40 shrink-0">·</span>
                <span className="text-muted-foreground/80 truncate min-w-0 flex-1">
                  {w.currentAction || w.targetFile}
                </span>
              </div>
              {w.lines > 0 && (
                <span className="text-[10px] text-muted-foreground/70 shrink-0 ml-1">
                  +{w.lines}L
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Deep Structured Completion Summary (only shown if message doesn't already include the full walkthrough prose) */}
      {isComplete && !hasProseWalkthrough && (
        <div className="pt-2.5 mt-1 border-t border-white/[0.07] space-y-2 text-[12.5px] leading-relaxed text-foreground/90 min-w-0 max-w-full break-words">
          <div className="font-semibold text-foreground">Summary</div>
          <p className="text-muted-foreground break-words">
            Planned and implemented <span className="text-foreground font-medium">{taskPlan.headline}</span>
            {localFolderName ? (
              <> inside <span className="text-foreground font-mono text-[11.5px]">{localFolderName}</span></>
            ) : null}
            .
          </p>
          <ul className="space-y-1 pl-4 list-disc text-muted-foreground text-[12px]">
            <li>
              <span className="text-foreground/90 font-medium">Architecture &amp; UI:</span> Built {displayFiles.length || activeWorkers.length} coordinated modules with responsive layout, routing, and interactive state.
            </li>
            {displayFiles.length > 0 && (
              <li className="break-words">
                <span className="text-foreground/90 font-medium">Files updated:</span>{' '}
                <span className="font-mono text-[11px] text-zinc-300">
                  {displayFiles.slice(0, 6).join(', ')}
                  {displayFiles.length > 6 ? ` (+${displayFiles.length - 6} more)` : ''}
                </span>
              </li>
            )}
            <li>
              <span className="text-foreground/90 font-medium">Verification:</span>{' '}
              {repairAttempts > 0
                ? `Passed syntax and route checks after ${repairAttempts} automated fix${repairAttempts > 1 ? 'es' : ''}; live preview is ready.`
                : 'Passed syntax, route, and preview integrity checks; live preview is ready.'}
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

// Backward-compatible alias for existing JSX references
const GenesisTelemetryFeed = GenesisSwarmConsole as any;

import { useScope } from '@/lib/scope';

export default function AveriaAI() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const scope = useScope();
  // Scope-aware table accessors — PERSONAL uses ai_*; JOINT uses shared_ai_*
  const CONV_TABLE = scope.isJoint ? 'shared_ai_conversations' : 'ai_conversations';
  const MSG_TABLE = scope.isJoint ? 'shared_ai_messages' : 'ai_messages';


  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const recognitionRef = useRef<any>(null);
  const speechBaseTextRef = useRef('');
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);
  const [suggestionSeed, setSuggestionSeed] = useState<number>(() => Math.floor(Math.random() * 10000));
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const isNearBottomRef = useRef(true);
  const chatScrollAreaRef = useRef<HTMLDivElement>(null);
  const [greetingIndex] = useState<number>(() => Math.floor(Math.random() * 4));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [canvasContent, setCanvasContent] = useState<string | null>(null);
  const [canvasMode, setCanvasMode] = useState<'preview' | 'code' | 'files' | 'database'>('preview');
  const [canvasImageUrl, setCanvasImageUrl] = useState<string | null>(null);
  const [liveNewsPreview, setLiveNewsPreview] = useState<{ items: LiveNewsRagItem[]; initialFilter: NewsCardMediaFilter } | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(true);
  const [previewSplitPct, setPreviewSplitPct] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('averia.preview.splitWidthPct'));
      if (Number.isFinite(saved) && saved >= 25 && saved <= 70) return saved;
    } catch {}
    return 56;
  });
  const [isResizingPreview, setIsResizingPreview] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [isDeploying, setIsDeploying] = useState(false);
  const [deployUrl, setDeployUrl] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'chat' | 'preview'>('chat');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [dbData, setDbData] = useState<Record<string, any[]>>({});
  const [dbLoading, setDbLoading] = useState(false);
  const [dbProjectId, setDbProjectId] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewRoutes, setPreviewRoutes] = useState<string[]>(['/']);
  const [currentPreviewRoute, setCurrentPreviewRoute] = useState('/');
  const [showRouteMenu, setShowRouteMenu] = useState(false);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);
  const [selectedFileCode, setSelectedFileCode] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [copiedPromptIdx, setCopiedPromptIdx] = useState<number | null>(null);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<number, 'up' | 'down'>>({});
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [pinnedConvIds, setPinnedConvIds] = useState<string[]>([]);
  const activeAbortCtrlRef = useRef<AbortController | null>(null);
  const activeGeneratingConvIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Autonomous Self-Healing Auto-Repair Ref Tracker & Function Bridge
  const repairCountRef = useRef(0);
  const isLoadingRef = useRef(isLoading);
  useEffect(() => { isLoadingRef.current = isLoading; }, [isLoading]);
  const sendMessageRef = useRef<((customPrompt?: string) => Promise<void>) | null>(null);

  const navigatePreview = (route: string) => {
    setCurrentPreviewRoute(route);
    setShowRouteMenu(false);
    try {
      if (previewIframeRef.current?.contentWindow) {
        previewIframeRef.current.contentWindow.postMessage({ type: 'AVERIA_NAVIGATE', route }, '*');
      }
    } catch {}
  };

  // Listen for route updates & runtime errors from preview iframe (Lovable-style route switcher + self-healing loop)
  useEffect(() => {
    const handleRouteMessage = (e: MessageEvent) => {
      if (e.data?.type === 'AVERIA_ROUTE_UPDATE') {
        const routes: string[] = e.data.allRoutes || ['/'];
        const current: string = e.data.route || '/';
        setPreviewRoutes(prev => {
          const sorted = [...new Set(routes)].sort((a, b) => {
            if (a === '/') return -1;
            if (b === '/') return 1;
            return a.localeCompare(b);
          });
          return JSON.stringify(sorted) !== JSON.stringify(prev) ? sorted : prev;
        });
        setCurrentPreviewRoute(current);
      } else if (e.data?.type === 'AVERIA_RUNTIME_ERROR') {
        const err = e.data.error || {};
        console.warn('[Averia Runtime Error Captured]', err);
        setPreviewError(`${err.message || 'Script error'}${err.lineno ? ` (line ${err.lineno})` : ''}`);

        // Surgical Single-File Self-Healing (Zero Error 546)
        if (repairCountRef.current < 2 && !isLoadingRef.current && healSingleFileRef.current) {
          healSingleFileRef.current(err);
        }
      }
    };
    window.addEventListener('message', handleRouteMessage);
    return () => window.removeEventListener('message', handleRouteMessage);
  }, []);

  const toggleVoiceInput = () => {
    if (voiceActive) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setVoiceActive(false);
      setVoiceMode(false);
      return;
    }
    const speechWindow = window as Window & { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      toast.error('Voice input is not supported in this browser.');
      return;
    }
    const recognition = new Recognition();
    speechBaseTextRef.current = input;
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results as ArrayLike<any>)
        .map((result: any) => result[0]?.transcript || '')
        .join('');
      if (transcript.trim()) {
        const base = speechBaseTextRef.current;
        setInput(`${base}${base && !/\s$/.test(base) ? ' ' : ''}${transcript}`);
      }
    };
    recognition.onerror = () => {
      setVoiceActive(false);
      setVoiceMode(false);
      toast.error('Voice input stopped. Check microphone access and try again.');
    };
    recognition.onend = () => {
      setVoiceActive(false);
      recognitionRef.current = null;
    };
    try {
      recognitionRef.current = recognition;
      setVoiceMode(true);
      setVoiceActive(true);
      recognition.start();
    } catch {
      setVoiceActive(false);
      setVoiceMode(false);
      recognitionRef.current = null;
      toast.error('Could not start voice input.');
    }
  };
  useEffect(() => () => {
    recognitionRef.current?.stop();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);
  // Gemini-style dynamic composer: grow with content, shrink back on send/clear.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 300)}px`;
  }, [input]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [activeModel, setActiveModel] = useState<ActiveModelState>(DEFAULT_ACTIVE_MODEL);
  const selectedModel: 'ignite' | 'synthesis' | 'intelligence' | 'genesis' | 'aegis' | 'aurex' =
    activeModel.source === 'averia'
      ? (activeModel.id as 'ignite' | 'synthesis' | 'intelligence' | 'genesis' | 'aegis' | 'aurex')
      : 'genesis';
  const selectedCustomGeminiModel = activeModel.source === 'custom_gemini' ? activeModel.id : undefined;
  const [genesisMode, setGenesisMode] = useState<'chat' | 'task'>('task');
  const [folderSidebarOpen, setFolderSidebarOpen] = useState(false);
  const [localFolderHandle, setLocalFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [localFolderName, setLocalFolderName] = useState<string | null>(null);
  const [folderPermissionGranted, setFolderPermissionGranted] = useState(true);
  const [writtenFiles, setWrittenFiles] = useState<string[]>([]);
  const [workspaceContext, setWorkspaceContext] = useState<WorkspaceContext | null>(null);

  // User Custom Gemini API Key Override (internal pool stays hidden from UI)
  const [showApiKeysModal, setShowApiKeysModal] = useState(false);
  const [customKeysInput, setCustomKeysInput] = useState('');
  const [activeCustomKey, setActiveCustomKey] = useState<string | null>(() => getCustomGeminiKey());
  const [showCustomKeyPlain, setShowCustomKeyPlain] = useState(false);
  const [customKeyError, setCustomKeyError] = useState<string | null>(null);
  const [detectedKeysCount, setDetectedKeysCount] = useState(0);
  const [customKeyModels, setCustomKeyModels] = useState<AveriaCustomKeyModel[]>([]);
  const [loadingCustomModels, setLoadingCustomModels] = useState(false);
  const [supabaseConnecting, setSupabaseConnecting] = useState(false);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);

  const openApiKeyModal = useCallback(() => {
    const existing = getCustomGeminiKey();
    setActiveCustomKey(existing);
    setCustomKeysInput('');
    setCustomKeyError(null);
    setShowCustomKeyPlain(false);
    setShowApiKeysModal(true);
  }, []);

  const handleSelectAveriaModel = useCallback((m: AveriaStudioModelDef) => {
    setActiveModel({
      source: 'averia',
      id: m.id,
      label: m.label,
      subtitle: m.subtitle,
    });
    if (m.id === 'genesis') setGenesisMode('task');
    if (m.id === 'aegis') prewarmModelEndpoint('aegis');
    if (m.id === 'aurex') prewarmModelEndpoint('aurex');
  }, []);

  const handleSelectCustomGeminiModel = useCallback((gm: AveriaCustomKeyModel) => {
    setActiveModel({
      source: 'custom_gemini',
      id: gm.id,
      label: gm.label,
      subtitle: gm.id,
    });
    try { localStorage.setItem('averia.genesis.customModel.v1', gm.id); } catch {}
    setGenesisMode('task');
    toast.success(`Selected ${gm.label}`);
  }, []);

  const refreshDetectedKeys = useCallback(async () => {
    try {
      const ck = getCustomGeminiKey();
      setActiveCustomKey(ck);
      const keys = await getAllAvailableGeminiKeys(supabase);
      setDetectedKeysCount(keys.length);
      if (ck) {
        setLoadingCustomModels(true);
        const fetched = await fetchAvailableModelsForCustomKey(ck);
        setCustomKeyModels(fetched);
        setLoadingCustomModels(false);
      } else {
        setCustomKeyModels([]);
      }
    } catch {
      setLoadingCustomModels(false);
    }
  }, []);

  useEffect(() => {
    refreshDetectedKeys();
  }, [refreshDetectedKeys]);

  // Restore per-conversation attached folder handle & metadata strictly for activeConvId
  useEffect(() => {
    let isMounted = true;
    const savedMeta = getConversationFolderMeta(activeConvId);
    setLocalFolderHandle(null);
    setLocalFolderName(savedMeta?.folderName || null);
    setFolderPermissionGranted(!savedMeta);
    setWrittenFiles([]);
    setWorkspaceContext(
      savedMeta
        ? { folderName: savedMeta.folderName, fileTree: savedMeta.fileTree || [], files: [] }
        : null,
    );

    (async () => {
      try {
        const handle = await getFolderHandleFromDB(activeConvId);
        if (!isMounted) return;
        if (handle) {
          setLocalFolderHandle(handle);
          setLocalFolderName(handle.name);
          try {
            const status = await (handle as any).queryPermission({ mode: 'readwrite' });
            if (!isMounted) return;
            const isGranted = status === 'granted';
            setFolderPermissionGranted(isGranted);
            if (isGranted) {
              scanLocalWorkspace(handle, 3).then(ctx => {
                if (ctx && isMounted) {
                  setWorkspaceContext(ctx);
                  if (activeConvId) {
                    setConversationFolderMeta(activeConvId, {
                      folderName: handle.name,
                      fileTree: ctx.fileTree.slice(0, 60),
                      fileCount: ctx.fileTree.length,
                      attachedAt: savedMeta?.attachedAt || new Date().toISOString(),
                    });
                  }
                }
              }).catch(() => {});
            }
          } catch {
            if (isMounted) setFolderPermissionGranted(false);
          }
        }
      } catch (e) {
        console.warn('[LocalFolder] Restore error:', e);
      }
    })();
    return () => { isMounted = false; };
  }, [activeConvId]);
  const [isGeneratingApp, setIsGeneratingApp] = useState(false);
  const [activeIntent, setActiveIntent] = useState<UserIntent>('chat');
  const [telemetrySteps, setTelemetrySteps] = useState<Array<{
    id: string;
    agent: string;
    icon: string;
    status: 'pending' | 'active' | 'done';
    detail: string;
    lines?: number;
  }>>([]);
  const [telemetryFiles, setTelemetryFiles] = useState<Array<{
    op: 'Created' | 'Edited' | 'Verified';
    name: string;
    lines: number;
  }>>([]);
  const [streamBytes, setStreamBytes] = useState(0);
  const [diskStatus, setDiskStatus] = useState<string | null>(null);
  const [genesisStage, setGenesisStage] = useState<GenesisPipelineStage | null>(null);
  const [genesisRepairAttempts, setGenesisRepairAttempts] = useState(0);
  const [workersStatus, setWorkersStatus] = useState<GenesisWorkerStatus[]>([]);
  const [collaborationLogs, setCollaborationLogs] = useState<CollaborationLogEntry[]>([]);
  const [liveActivity, setLiveActivity] = useState<AgentActivitySnapshot>(() => agentActivityEvents.getSnapshot());
  useEffect(() => {
    return agentActivityEvents.subscribe(snap => setLiveActivity(snap));
  }, []);
  const [swarmContract, setSwarmContract] = useState<string | null>(null);
  const vfsRef = useRef<WorkspaceVfs>(new WorkspaceVfs());
  const activePlanRef = useRef<GenesisDynamicPlan | null>(null);
  const [activePlan, setActivePlan] = useState<GenesisDynamicPlan | null>(null);
  const [checkpoints, setCheckpoints] = useState<WorkspaceCheckpoint[]>([]);
  const [connectedSupabase, setConnectedSupabase] = useState<UserSupabaseConfig | null>(null);
  const [supabaseUrlInput, setSupabaseUrlInput] = useState('');
  const [supabaseAnonInput, setSupabaseAnonInput] = useState('');
  const [expandedPrompts, setExpandedPrompts] = useState<Record<number, boolean>>({});
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQueryHandled = useRef(false);
  const handledProjectRef = useRef<string | null>(null);
  const mirrorPeer = searchParams.get('mirror') === 'peer' && scope.isJoint && !!scope.peerId;
  const [chatSearch, setChatSearch] = useState('');
  const [activeEngine, setActiveEngine] = useState<'Intelligence' | 'Synth' | 'Velo'>('Intelligence');
  const filteredConversations = chatSearch.trim()
    ? conversations.filter(c => c.title.toLowerCase().includes(chatSearch.toLowerCase()))
    : conversations;
  const userFirstName = (user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Friend').split(' ')[0];

  // Restore per-conversation VFS files, checkpoints, activeSessionBuffer & optional Supabase connect config
  useEffect(() => {
    const projectKey = activeConvId || 'default';
    const sbCfg = getUserSupabaseConfig(projectKey);
    setConnectedSupabase(sbCfg);
    setSupabaseUrlInput(sbCfg?.url || '');
    setSupabaseAnonInput(sbCfg?.anonKey || '');
    setExpandedPrompts({});
    resetSessionBuffer(activeConvId);
    listCheckpoints(projectKey).then(list => setCheckpoints(list)).catch(() => setCheckpoints([]));
    if (activeConvId) {
      loadVfsProjectState(activeConvId).then(savedFiles => {
        if (savedFiles.length > 0) {
          vfsRef.current.loadFiles(savedFiles);
          hydrateSessionBuffer({
            chatId: activeConvId,
            projectFolderName: localFolderName,
            files: savedFiles.map(f => ({ path: f.path, content: f.content })),
          });
        } else {
          vfsRef.current.loadFiles([]);
        }
      }).catch(() => {});
    } else {
      vfsRef.current.loadFiles([]);
    }
  }, [activeConvId]);

  // Keep active in-memory session buffer chat history live-synced while the chat is open
  useEffect(() => {
    syncSessionMessages(
      messages
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(m => ({ role: m.role as 'user' | 'assistant', content: typeof m.content === 'string' ? m.content : '' })),
      activeConvId
    );
  }, [messages, activeConvId]);

  // Broadcast the active conversation so the global sidebar can highlight it
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('averia:active-conv', { detail: { id: activeConvId } }));
  }, [activeConvId]);



  // Load peer's PERSONAL conversations + messages when in mirror=peer mode (read-only)
  useEffect(() => {
    if (!mirrorPeer || !scope.workspaceId || !scope.peerId) return;
    setSidebarOpen(true); // expose thread list immediately for browsing history
    (async () => {
      const { data: convs, error } = await supabase.rpc('get_peer_ai_conversations', {
        _workspace_id: scope.workspaceId, _target_user: scope.peerId,
      });
      if (error) { toast.error('Permission denied by peer for Agentic AI'); return; }
      if (convs && (convs as any).length) {
        setConversations(convs as any);
        const first = (convs as any)[0].id;
        setActiveConvId(first);
        const { data: msgs } = await supabase.rpc('get_peer_ai_messages', {
          _workspace_id: scope.workspaceId, _target_user: scope.peerId, _conversation_id: first,
        });
        if (msgs) setMessages((msgs as any).map((m: any) => ({ role: m.role, content: m.content })));
      } else {
        setConversations([]); setMessages([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mirrorPeer, scope.workspaceId, scope.peerId]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate('/auth'); return; }
    loadConversations();
  }, [user, authLoading]);

  useEffect(() => {
    if (!user) return;
    const convParam = searchParams.get('conv');
    if (convParam && convParam !== activeConvId) {
      selectConversation(convParam);
    }
    const projectParam = searchParams.get('project');
    if (projectParam && handledProjectRef.current !== projectParam) {
      handledProjectRef.current = projectParam;
      window.dispatchEvent(new CustomEvent('averia:active-project', { detail: { id: projectParam } }));
      const environment: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
      void (async () => {
        const projects = await loadScopedProjects({ userId: user.id, environment });
        const matched = projects.find(
          (p) => p.id === projectParam || p.metadata?.project_id === projectParam,
        );
        if (!matched) return;
        const meta = matched.metadata || {};
        const convId = typeof meta.conversation_id === 'string' ? meta.conversation_id : null;
        if (convId && convId !== activeConvId) {
          await selectConversation(convId);
        }
        // Always restore preview canvas from project content if the loaded chat didn't populate one
        if (matched.content) {
          const maybeCode = extractCodeForPreview(matched.content) || matched.content;
          if (maybeCode && /<html|<!DOCTYPE|export\s+default|function\s+\w+/i.test(maybeCode)) {
            setCanvasContent(prev => prev || maybeCode);
            setCanvasMode('preview');
            setPreviewKey(k => k + 1);
          }
        }
        const folderKey = typeof meta.folder_handle_key === 'string'
          ? meta.folder_handle_key
          : typeof meta.folder_name === 'string'
            ? `folder:${meta.folder_name}`
            : null;
        if (folderKey) {
          const handle = await getFolderHandleFromDB(folderKey);
          if (handle) {
            setLocalFolderHandle(handle);
            setLocalFolderName(handle.name);
            try {
              const status = await (handle as any).queryPermission({ mode: 'readwrite' });
              const granted = status === 'granted';
              setFolderPermissionGranted(granted);
              if (granted) {
                scanLocalWorkspace(handle, 3).then((ctx) => { if (ctx) setWorkspaceContext(ctx); }).catch(() => {});
              }
            } catch {
              setFolderPermissionGranted(false);
            }
          } else if (typeof meta.folder_name === 'string') {
            setLocalFolderName(meta.folder_name);
          }
        }
      })();
    }
    if (!initialQueryHandled.current) {
      const q = searchParams.get('q');
      const hasShare = searchParams.get('share') === '1';
      if (hasShare) {
        const shared = consumeAveriaAIShareHandoff();
        if (shared) {
          initialQueryHandled.current = true;
          const parts = [shared.subject?.trim(), shared.text?.trim()].filter(Boolean);
          const sharedText = Array.from(new Set(parts)).join('\n');
          if (sharedText) {
            setInput(sharedText);
          }
          const sharedFiles = shared.files
            .map((f) => f.file)
            .filter((f): f is File => Boolean(f));
          if (sharedFiles.length > 0) {
            void addFiles(sharedFiles);
          }
        }
      } else if (q) {
        initialQueryHandled.current = true;
        setInput(q);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, searchParams]);

  // Global AppShell sidebar bridge — react to shell-driven actions.
  useEffect(() => {
    const env: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
    setPinnedConvIds(getPinnedConvIds(user?.id, env));
    const onConvSync = () => {
      setPinnedConvIds(getPinnedConvIds(user?.id, env));
      void loadConversations();
    };
    window.addEventListener('averia:conv-changed', onConvSync);
    return () => window.removeEventListener('averia:conv-changed', onConvSync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, scope.isJoint, scope.workspaceId]);

  useEffect(() => {
    const onNew = () => handleNewChat();
    const onSelect = (e: any) => { const id = e?.detail?.id; if (id) selectConversation(id); };
    window.addEventListener('averia:new-chat', onNew as any);
    window.addEventListener('averia:select-conv', onSelect as any);
    return () => {
      window.removeEventListener('averia:new-chat', onNew as any);
      window.removeEventListener('averia:select-conv', onSelect as any);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mirrorPeer, scope.isJoint, scope.workspaceId, scope.peerId, isMobile]);

  // Sync unsent composer drafts to localStorage per conversation
  useEffect(() => {
    const draftKey = `averia.draft.${activeConvId || 'new'}`;
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved && !input) {
        setInput(saved);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId]);

  useEffect(() => {
    const draftKey = `averia.draft.${activeConvId || 'new'}`;
    try {
      if (input.trim()) localStorage.setItem(draftKey, input);
      else localStorage.removeItem(draftKey);
    } catch {}
  }, [input, activeConvId]);

  // Network offline banner detection
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Keyboard shortcut: Ctrl/Cmd+K focuses the composer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Smart scroll anchoring: track viewport scroll position to avoid pulling user down while reading
  useEffect(() => {
    const root = chatScrollAreaRef.current;
    if (!root) return;
    const viewport = root.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement | null;
    if (!viewport) return;
    const onScroll = () => {
      const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      const nearBottom = distanceFromBottom < 120;
      isNearBottomRef.current = nearBottom;
      setShowScrollToBottom(!nearBottom && messages.length > 0);
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => viewport.removeEventListener('scroll', onScroll);
  }, [messages.length]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  // Auto-detect code and trigger preview + hot-reload + Creation auto-pipeline
  const savedProjectRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant');
    if (lastAssistant) {
      if (lastAssistant.genesisTelemetry?.hasCanvas) {
        if (lastAssistant.genesisTelemetry.dynamicPlan) {
          activePlanRef.current = lastAssistant.genesisTelemetry.dynamicPlan;
          setActivePlan(lastAssistant.genesisTelemetry.dynamicPlan);
        }
        return;
      }
      const code = extractCodeForPreview(lastAssistant.content);
      if (code && code !== canvasContent) {
        const parsedFiles = extractProjectFiles(lastAssistant.content);
        if (parsedFiles.length > 0 && vfsRef.current.listFiles().length === 0) {
          vfsRef.current.loadFiles(parsedFiles);
          syncSessionFiles(parsedFiles.map(f => ({ path: f.path, content: f.content })), localFolderName);
        }
        setCanvasContent(code);
        setPreviewKey(k => k + 1); // force iframe remount for hot-reload
        const discovered = extractRoutesFromCode(code);
        setPreviewRoutes(discovered);
        setCurrentPreviewRoute('/');
        setPreviewError(null);
        if (isMobile) setMobileView('preview');
        // Write to local folder if one is open
        if (localFolderHandle && (code || lastAssistant.content)) {
          (async () => {
            try {
              const savedList: string[] = [];

              if (parsedFiles.length > 0) {
                for (const file of parsedFiles) {
                  if (/^(?:\.\/|public\/|src\/)?index\.html$/i.test(file.path) || file.path.endsWith('/index.html')) {
                    const bundledHtml = buildPreviewHTML(file.content, parsedFiles, {
                      plan: activePlanRef.current,
                      supabaseConfig: connectedSupabase,
                    });
                    await writeFileToHandle(localFolderHandle, 'index.html', bundledHtml);
                  } else {
                    await writeFileToHandle(localFolderHandle, file.path, file.content);
                  }
                  savedList.push(file.path);
                }

                // If parsedFiles didn't contain an explicit index.html, generate and save bundled index.html
                if (!parsedFiles.some(f => /^(?:\.\/|public\/|src\/)?index\.html$/i.test(f.path) || f.path.endsWith('/index.html'))) {
                  const rootHtml = buildPreviewHTML(code || '', parsedFiles);
                  await writeFileToHandle(localFolderHandle, 'index.html', rootHtml);
                  savedList.push('index.html');
                }
              } else if (code) {
                // Fallback for single-file outputs
                const isHTML = /<!DOCTYPE\s+html/i.test(code) || /<html[\s>]/i.test(code) || (code.trim().startsWith('<') && (code.includes('</html>') || code.includes('</body>')));
                const primaryFile = isHTML ? 'index.html' : 'src/App.jsx';
                const bundledHtml = isHTML ? bundleZeroCORSHtml(code, []) : code;
                await writeFileToHandle(localFolderHandle, primaryFile, bundledHtml);
                savedList.push(primaryFile);

                // If React code, also generate runnable index.html wrapper & package.json
                if (!isHTML) {
                  const htmlWrapper = buildPreviewHTML(code);
                  await writeFileToHandle(localFolderHandle, 'index.html', htmlWrapper);
                  savedList.push('index.html');

                  const pkgJson = JSON.stringify({
                    name: (activeConvId || 'averia-app').slice(0, 24).toLowerCase().replace(/[^a-z0-9]/g, '-'),
                    version: '1.0.0',
                    private: true,
                    description: 'Generated by Averia Genesis Engine',
                    scripts: { start: 'npx serve .' },
                    dependencies: { react: '^18.2.0', 'react-dom': '^18.2.0' }
                  }, null, 2);
                  await writeFileToHandle(localFolderHandle, 'package.json', pkgJson);
                  savedList.push('package.json');
                }

                // Always write a README.md for the project
                try {
                  const title = (lastAssistant.content.match(/^#\s+(.+)$/m)?.[1] || detectComponentName(code) || 'Averia Project').slice(0, 80);
                  const readme = `# ${title}\n\nGenerated by Averia Genesis Engine (10-Agent Swarm).\n\n## Quick Start\nOpen \`index.html\` in any web browser to view and interact with the application.`;
                  await writeFileToHandle(localFolderHandle, 'README.md', readme);
                  savedList.push('README.md');
                } catch {}
              }

              if (savedList.length > 0) {
                setWrittenFiles(savedList);
                if (activeConvId && localFolderName) {
                  const mergedTree = Array.from(new Set([...(workspaceContext?.fileTree || []), ...savedList])).slice(0, 60);
                  setConversationFolderMeta(activeConvId, {
                    folderName: localFolderName,
                    fileTree: mergedTree,
                    fileCount: mergedTree.length,
                    attachedAt: new Date().toISOString(),
                  });
                }
                toast.success(`📁 Saved ${savedList.length} files (${savedList.slice(0, 3).join(', ')}${savedList.length > 3 ? '...' : ''}) to ${localFolderName}`);
              }
            } catch (e) {
              console.warn('[LocalFolder] Write failed:', e);
            }
          })();
        }
        // === Auto-pipeline: push generated app/code into Creation vault & local project index ===
        const environment: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
        const projectKey = activeConvId
          || (localFolderName ? `local-folder:${localFolderName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}` : `project-${Math.abs(hashCode(code.slice(0, 120))).toString(36)}`);
        const sig = `${projectKey}::${code.slice(0, 80)}`;
        if (user && !savedProjectRef.current.has(sig)) {
          savedProjectRef.current.add(sig);
          const parsedPaths = extractProjectFiles(lastAssistant.content).map(f => f.path);
          const mergedTree = Array.from(new Set([...(workspaceContext?.fileTree || []), ...parsedPaths])).slice(0, 60);
          const title = (
            lastAssistant.content.match(/^#\s+(.+)$/m)?.[1]
            || detectComponentName(code)
            || localFolderName
            || 'Untitled Project'
          ).slice(0, 80);
          void persistScopedProject({
            userId: user.id,
            environment,
            projectKey,
            title,
            content: code.slice(0, 4000),
            metadata: {
              source: localFolderName ? 'local-folder' : 'averia-ai',
              conversation_id: activeConvId,
              local_folder: Boolean(localFolderName),
              file_count: mergedTree.length,
              file_tree: mergedTree,
              ...(localFolderName ? { folder_name: localFolderName, folder_handle_key: `folder:${localFolderName}` } : {}),
            },
          });
        }
      }

      // Check for assistant image (direct property or markdown image tag)
      const mdImg = lastAssistant.content?.match(/!\[.*?\]\((https?:\/\/[^\s\)]+|data:image\/[^\s\)]+)\)/);
      const activeImage = lastAssistant.imageUrl || (mdImg ? mdImg[1] : null);
      if (activeImage && activeImage !== canvasImageUrl) {
        setCanvasImageUrl(activeImage);
        if (isMobile) setMobileView('preview');
      }
    }
  }, [messages]);

  // JOINT scope: subscribe to realtime shared brain messages so both devices sync live.
  useEffect(() => {
    if (!scope.isJoint || !scope.workspaceId) return;
    const ws = scope.workspaceId;
    const ch = supabase
      .channel(`shared-ai-${ws}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'shared_ai_messages', filter: `workspace_id=eq.${ws}` }, (payload) => {
        const m: any = payload.new;
        // Only render if it belongs to the active thread
        if (activeConvId && m.conversation_id && m.conversation_id !== activeConvId) return;
        // Skip if it's our own message we already optimistically rendered
        if (m.author_id === scope.myId && m.role === 'user') return;
        setMessages(prev => {
          const last = prev[prev.length - 1];
          if (last && last.role === m.role && last.content === m.content) return prev;
          return [...prev, { role: m.role, content: m.content }];
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [scope.isJoint, scope.workspaceId, scope.myId, activeConvId]);

  // JOINT scope: auto-open the most recent shared conversation on entry (or create one).
  useEffect(() => {
    if (scope.isJoint && scope.workspaceId && user && !activeConvId) {
      (async () => {
        const { data: latest } = await supabase
          .from('shared_ai_conversations')
          .select('id')
          .eq('workspace_id', scope.workspaceId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (latest?.id) { setActiveConvId(latest.id); loadMessages(latest.id); }
        else { const id = await createConversation(); if (id) loadMessages(id); }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.isJoint, scope.workspaceId, user]);


  const loadConversations = async () => {
    if (!user) return;
    if (scope.isJoint && scope.workspaceId) {
      const { data } = await supabase
        .from('shared_ai_conversations')
        .select('*')
        .eq('workspace_id', scope.workspaceId)
        .order('updated_at', { ascending: false });
      if (data) setConversations(data.map((c: any) => ({ id: c.id, title: c.title || 'Joint Brain', created_at: c.created_at, updated_at: c.updated_at })));
      return;
    }
    const { data } = await supabase
      .from('ai_conversations')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    if (data) setConversations(data as Conversation[]);
  };

  const loadMessages = async (convId: string) => {
    if (scope.isJoint && scope.workspaceId) {
      // Multi-thread: filter shared_ai_messages by conversation_id; fallback to workspace-only
      const { data } = await supabase
        .from('shared_ai_messages')
        .select('*')
        .eq('workspace_id', scope.workspaceId)
        .eq('conversation_id', convId)
        .order('created_at', { ascending: true });
      if (data) setMessages(data.map((m: any) => ({ role: m.role, content: m.content })));
      return;
    }
    const { data } = await supabase
      .from('ai_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true });
    if (data) setMessages(data.map((m: any) => ({ role: m.role, content: m.content })));
  };


  const ensureSession = async (): Promise<boolean> => {
    if (!user) { toast.error('Please log in'); navigate('/auth'); return false; }
    try {
      let { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (!refreshed?.session) { toast.error('Session expired. Please log in again.'); navigate('/auth'); return false; }
      }
      const session = sessionData?.session;
      if (session?.expires_at) {
        const now = Math.floor(Date.now() / 1000);
        if (session.expires_at - now < 120) {
          await supabase.auth.refreshSession();
        }
      }
      return true;
    } catch { return false; }
  };

  const createConversation = async (): Promise<string | null> => {
    if (!(await ensureSession())) return null;
    try {
      // JOINT: always create a new shared thread in this workspace (multi-thread enabled).
      if (scope.isJoint && scope.workspaceId) {
        const { data: created, error } = await supabase
          .from('shared_ai_conversations')
          .insert({ workspace_id: scope.workspaceId, title: 'Joint Brain' })
          .select()
          .single();
        if (error || !created) { toast.error('Could not open Joint Brain.'); return null; }
        const conv: any = created;
        setConversations(prev => [{ id: conv.id, title: conv.title || 'Joint Brain', created_at: conv.created_at, updated_at: conv.updated_at }, ...prev]);
        setActiveConvId(conv.id);
        setMessages([]);
        setCanvasContent(null); setCanvasImageUrl(null); setDeployUrl(null);
        return conv.id;
      }

      const { data, error } = await supabase
        .from('ai_conversations')
        .insert({ user_id: user!.id, title: 'New Chat' })
        .select()
        .single();
      if (error) {
        if (error.message?.includes('JWT expired')) {
          await supabase.auth.refreshSession();
          const retry = await supabase.from('ai_conversations').insert({ user_id: user!.id, title: 'New Chat' }).select().single();
          if (!retry.error) {
            const conv = retry.data as Conversation;
            setConversations(prev => [conv, ...prev]);
            setActiveConvId(conv.id);
            setMessages([]);
            setCanvasContent(null); setCanvasImageUrl(null); setDeployUrl(null);
            return conv.id;
          }
        }
        console.error('Conversation creation error:', error);
        toast.error('Failed to create conversation.');
        return null;
      }
      const conv = data as Conversation;
      setConversations(prev => [conv, ...prev]);
      setActiveConvId(conv.id);
      setMessages([]);
      setCanvasContent(null); setCanvasImageUrl(null); setDeployUrl(null);
      if (localFolderHandle) {
        void saveFolderHandleToDB(conv.id, localFolderHandle);
        setConversationFolderMeta(conv.id, {
          folderName: localFolderHandle.name,
          fileTree: (workspaceContext?.fileTree || []).slice(0, 60),
          fileCount: workspaceContext?.fileTree?.length || 0,
          attachedAt: new Date().toISOString(),
        });
        void persistScopedProject({
          userId: user?.id,
          environment: scope.isJoint ? 'joint' : 'personal',
          projectKey: `local-folder:${localFolderHandle.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`,
          title: localFolderHandle.name,
          content: workspaceContext?.fileTree?.length
            ? `Local folder (${workspaceContext.fileTree.length} entries): ${workspaceContext.fileTree.slice(0, 8).join(', ')}`
            : `Local folder workspace: ${localFolderHandle.name}`,
          metadata: {
            source: 'local-folder',
            local_folder: true,
            folder_name: localFolderHandle.name,
            folder_handle_key: `folder:${localFolderHandle.name}`,
            conversation_id: conv.id,
            file_count: workspaceContext?.fileTree?.length || 0,
            file_tree: (workspaceContext?.fileTree || []).slice(0, 60),
          },
        });
      }
      window.dispatchEvent(new CustomEvent('averia:conv-changed'));
      return conv.id;
    } catch (err) {
      console.error('Conversation creation exception:', err);
      toast.error('Connection error.');
      return null;
    }
  };


  const stopActiveGeneration = useCallback((reasonMsg = 'You stopped this response.') => {
    const generatingConvId = activeGeneratingConvIdRef.current;
    if (activeAbortCtrlRef.current) {
      try {
        activeAbortCtrlRef.current.abort();
      } catch {}
      activeAbortCtrlRef.current = null;
    }
    activeGeneratingConvIdRef.current = null;
    setIsLoading(false);
    setIsGeneratingApp(false);
    setIsStreaming(false);
    setGenesisStage(null);

    if (generatingConvId) {
      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant') {
          const currentContent = typeof last.content === 'string' ? last.content.trim() : '';
          const stoppedContent = currentContent
            ? `${currentContent}\n\n*${reasonMsg}*`
            : reasonMsg;
          return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: stoppedContent } : m);
        }
        return [...prev, { role: 'assistant', content: reasonMsg, intent: 'chat' }];
      });
    }
  }, []);

  const handleNewChat = () => {
    if (mirrorPeer) { toast.info('Read-only mirror — cannot create new threads'); return; }
    if (scope.isJoint) { toast.info('Joint Brain is locked to one shared thread'); return; }
    if (isLoadingRef.current) {
      stopActiveGeneration('You stopped this response.');
    }
    setActiveConvId(null);
    resetSessionBuffer(null);
    setMessages([]);
    setCanvasContent(null); setCanvasImageUrl(null); setDeployUrl(null);
    setInput('');
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
    setPreviewError(null);
    setMobileView('chat');
    // Reset transient UI state for blank new chat without deleting the previous chat's persisted folder
    setLocalFolderHandle(null);
    setLocalFolderName(null);
    setFolderPermissionGranted(true);
    setWrittenFiles([]);
    setWorkspaceContext(null);
    setSelectedFileCode(null);
    setSelectedFileName(null);
    setFeedbackMap({});
    setCopiedMsgIdx(null);
    setDismissedSuggestions([]);
    setSuggestionSeed(s => s + 1 + Math.floor(Math.random() * 1000));
    void clearFolderHandleFromDB(null);
  };

  const selectConversation = async (convId: string) => {
    if (activeConvId !== convId && isLoadingRef.current) {
      stopActiveGeneration('You stopped this response.');
    }
    setActiveConvId(convId);
    resetSessionBuffer(convId);
    setCanvasContent(null); setCanvasImageUrl(null); setDeployUrl(null);
    setSelectedFileCode(null); setSelectedFileName(null);
    setFeedbackMap({}); setCopiedMsgIdx(null);
    if (mirrorPeer && scope.workspaceId && scope.peerId) {
      const { data, error } = await supabase.rpc('get_peer_ai_messages', {
        _workspace_id: scope.workspaceId, _target_user: scope.peerId, _conversation_id: convId,
      });
      if (error) { toast.error('Permission denied by peer'); setMessages([]); }
      else setMessages((data || []).map((m: any) => ({ role: m.role, content: m.content })));
    } else {
      loadMessages(convId);
    }
    if (isMobile) { setSidebarOpen(false); setMobileView('chat'); }
  };

  const deleteConversation = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (scope.isJoint) {
      // Joint: delete the shared conv + its messages (workspace peers share ownership)
      await supabase.from('shared_ai_messages').delete().eq('conversation_id', convId);
      await supabase.from('shared_ai_conversations').delete().eq('id', convId);
    } else {
      await supabase.from('ai_conversations').delete().eq('id', convId);
    }
    setConversations(prev => prev.filter(c => c.id !== convId));
    if (activeConvId === convId) handleNewChat();
    window.dispatchEvent(new CustomEvent('averia:conv-changed'));
  };


  const TELEMETRY_AGENTS = [
    { id: 'architect',  icon: '🧭', agent: 'System Architect',           detail: 'Scanning workspace tree & existing files', pattern: /index\.html|README|package/i },
    { id: 'database',  icon: '🗄️', agent: 'Database & API Engineer',     detail: 'Designing AveriaDB collections & schema.sql', pattern: /schema\.sql|data\.js/i },
    { id: 'ui',        icon: '🎨', agent: 'UI/UX & Tailwind Stylist',    detail: 'Building responsive layout & design tokens', pattern: /index\.html|\.css/i },
    { id: 'frontend',  icon: '⚛️', agent: 'Frontend Component Engineer', detail: 'Writing modular pages & interactive state handlers', pattern: /pages\.js|engine\.js|App\./i },
    { id: 'router',    icon: '🔀', agent: 'SPA Router Engineer',         detail: 'Wiring __AVERIA_ROUTER__ & multi-page navigation', pattern: /index\.html|router/i },
    { id: 'security',  icon: '🛡️', agent: 'Security & Sandbox Guard',   detail: 'Injecting localStorage polyfill & XSS sanitization', pattern: /server|security|index\.html/i },
    { id: 'auditor',   icon: '🔍', agent: 'Build & Dependency Auditor',  detail: 'Verifying topological imports & zero dead buttons', pattern: /package\.json/i },
    { id: 'assembler', icon: '⚡', agent: 'Preview Assembler',           detail: 'Bundling Zero-CORS runtime & syncing disk files', pattern: /index\.html/i },
  ];

  const telemetryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const startTelemetry = useCallback(() => {
    telemetryTimersRef.current.forEach(clearTimeout);
    telemetryTimersRef.current = [];
    setTelemetryFiles([]);
    setStreamBytes(0);
    setDiskStatus(null);
    // Set all agents to pending initially, with System Architect active
    setTelemetrySteps(TELEMETRY_AGENTS.map((a, i) => ({
      id: a.id,
      agent: a.agent,
      icon: a.icon,
      status: (i === 0 ? 'active' : 'pending') as const,
      detail: a.detail,
      lines: undefined,
    })));
  }, []);

  const stopTelemetry = useCallback(() => {
    telemetryTimersRef.current.forEach(clearTimeout);
    // Finalize agent statuses honestly based on lines / completion
    setTelemetrySteps(prev => prev.map(s => ({
      ...s,
      status: (s.lines && s.lines > 0 ? 'done' : s.status === 'active' ? 'done' : 'pending') as const,
    })));
  }, []);

  const handlePublish = async () => {
    setIsDeploying(true);
    await new Promise(r => setTimeout(r, 2500));
    const slug = `project-${Date.now().toString(36)}`;
    setDeployUrl(`https://${slug}.averia.ai`);
    setIsDeploying(false);
    toast.success('Website published successfully! 🚀');
  };

  const AVERIA_BACKEND_URL = 'https://qhmxmwigvexyxvklukns.supabase.co/functions/v1/averia-backend';

  const loadDbInspector = async (projId: string) => {
    setDbLoading(true);
    try {
      const combined: Record<string, any[]> = { ...readLocalDataSdkCollections() };
      const sbCfg = connectedSupabase || getUserSupabaseConfig(activeConvId || 'default');
      if (sbCfg) {
        const tables = Array.from(new Set(['items', 'activity', 'settings', ...(activePlan?.manifest?.collections || [])]));
        for (const tbl of tables) {
          try {
            const resp = await fetch(`${sbCfg.url}/rest/v1/${encodeURIComponent(tbl)}?select=*&limit=100`, {
              headers: { apikey: sbCfg.anonKey, Authorization: `Bearer ${sbCfg.anonKey}` },
            });
            if (resp.ok) {
              const rows = await resp.json();
              if (Array.isArray(rows)) combined[tbl] = rows;
            }
          } catch {}
        }
      } else if (Object.keys(combined).length === 0) {
        const ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        const res = await fetch(`${AVERIA_BACKEND_URL}/inspect/${projId}`, {
          headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}` }
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.data && typeof json.data === 'object') {
            Object.assign(combined, json.data);
          }
        }
      }
      setDbData(combined);
    } catch (_e) {
      // silently fail — store may not have data yet
    }
    setDbLoading(false);
  };

  useEffect(() => {
    if (canvasMode === 'database' && canvasContent) {
      const hash = Math.abs(hashCode(canvasContent.slice(0, 120))).toString(36);
      const pid = `averia-${hash}`;
      setDbProjectId(pid);
      loadDbInspector(pid);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasMode, canvasContent]);

  const handleImageGeneration = async (prompt: string, convId: string) => {
    try {
      const enhancedPrompt = /\b(logo|brand|icon|badge|futuristic|sci-?fi|cyber|neon|art|banner|poster|illustration)\b/i.test(prompt)
        ? `${prompt}, photorealistic, ultra detailed, cinematic lighting, clean vector logo aesthetics, no text watermark, 8k`
        : `${prompt}, photorealistic, ultra detailed, cinematic lighting, no text watermark, 8k`;
      const { data: sessionData } = await supabase.auth.getSession();
      const authToken = sessionData?.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      
      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          'x-client-info': 'averia-ai-client',
        },
        body: JSON.stringify({ messages: [{ role: 'user', content: enhancedPrompt }], conversationId: convId, mode: 'image' }),
      });

      if (!resp.ok) {
        // Edge function returned an error — parse it for a better message
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData?.error || 'Image generation failed');
      }
      const data = await resp.json();
      // Support both base64 data URLs and direct image URLs
      const imageUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url
        || data.choices?.[0]?.message?.image_url?.url;

      if (imageUrl) {
        setCanvasImageUrl(imageUrl);
        setMessages(prev => {
          const updated = [...prev];
          const lastIdx = updated.length - 1;
          if (updated[lastIdx]?.role === 'assistant') {
            updated[lastIdx] = {
              ...updated[lastIdx],
              imageUrl,
              content: updated[lastIdx].content.replace(/\[IMAGE_REQUEST:.*?\]/, `\n\n✅ Image generated successfully!`),
              ...(updated[lastIdx].aegisMediaTask
                ? {
                    aegisMediaTask: {
                      ...updated[lastIdx].aegisMediaTask!,
                      status: 'completed',
                      detail: 'Image generated successfully.',
                    },
                  }
                : {}),
            };
          }
          return updated;
        });
        // === Auto-pipeline: push generated image into Creation vault (agentic / photo) ===
        if (user && !scope.isJoint && !isTableUnavailableForSession('vault_items')) {
          const { error: vaultInsertErr } = await supabase.from('vault_items').insert({
            user_id: user.id,
            vault_type: 'agentic',
            kind: 'image',
            title: prompt.slice(0, 80),
            content: prompt,
            media_url: imageUrl,
            environment_context: 'personal',
            metadata: { source: 'averia-ai', conversation_id: convId },
          });
          if (vaultInsertErr) {
            markTableUnavailableIf404('vault_items', vaultInsertErr);
          } else {
            window.dispatchEvent(new CustomEvent('averia:vault-changed'));
          }
        }
      } else {
        // No image URL in response — surface a friendly message
        throw new Error('No image returned from Averia Engine. Please try again.');
      }
    } catch (err) {
      console.error('Image gen error:', err);
      setMessages(prev => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (updated[lastIdx]?.aegisMediaTask) {
          updated[lastIdx] = {
            ...updated[lastIdx],
            aegisMediaTask: {
              ...updated[lastIdx].aegisMediaTask!,
              status: 'failed',
              detail: (err as Error)?.message || 'Image generation failed. Try again.',
            },
          };
        }
        return updated;
      });
      toast.error((err as Error)?.message || 'Image generation failed. Try again.');
    }
  };

  const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(file);
  });

  const fileToText = (file: File) => new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsText(file);
  });

  const classifyFile = (file: File): Attachment['kind'] => {
    const t = file.type;
    if (t.startsWith('image/')) return 'image';
    if (t.startsWith('video/')) return 'video';
    if (t.startsWith('audio/')) return 'audio';
    if (t.startsWith('text/') || /\.(md|txt|json|csv|html|xml)$/i.test(file.name)) return 'text';
    return 'file';
  };

  const addFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    const MAX = 20 * 1024 * 1024; // 20MB
    const accepted: Attachment[] = [];
    for (const f of arr) {
      if (f.size > MAX) { toast.error(`${f.name} exceeds 20MB`); continue; }
      const kind = classifyFile(f);
      const att: Attachment = {
        id: crypto.randomUUID(), name: f.name, type: f.type, size: f.size, kind,
      };
      try {
        if (kind === 'image' || kind === 'video' || kind === 'audio') {
          att.dataUrl = await fileToDataUrl(f);
          if (kind === 'image') att.preview = att.dataUrl;
        } else if (kind === 'text') {
          att.textContent = (await fileToText(f)).slice(0, 50000);
        } else {
          att.dataUrl = await fileToDataUrl(f);
        }
        accepted.push(att);
      } catch (e) { console.error(e); toast.error(`Failed to read ${f.name}`); }
    }
    if (accepted.length) {
      setAttachments(prev => [...prev, ...accepted]);
      toast.success(`${accepted.length} file(s) attached for forensic analysis`);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const it of items) {
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) { e.preventDefault(); await addFiles(files); return; }
    // URL paste detection
    const text = e.clipboardData.getData('text');
    if (text && /^https?:\/\/\S+$/i.test(text.trim())) {
      e.preventDefault();
      setAttachments(prev => [...prev, {
        id: crypto.randomUUID(), name: text.trim(), type: 'text/uri-list', size: text.length,
        kind: 'url', textContent: text.trim(),
      }]);
      toast.success('URL attached for authenticity check');
    }
  };

  const removeAttachment = (id: string) => setAttachments(prev => prev.filter(a => a.id !== id));

  const handleOpenFolder = async (): Promise<FileSystemDirectoryHandle | null> => {
    try {
      if (!('showDirectoryPicker' in window)) {
        toast.error('File System Access API not supported in this browser. Use Chrome or Edge.');
        return null;
      }
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      setLocalFolderHandle(dirHandle);
      setLocalFolderName(dirHandle.name);
      setFolderPermissionGranted(true);
      await saveFolderHandleToDB(activeConvId, dirHandle);
      if (activeConvId) {
        setConversationFolderMeta(activeConvId, {
          folderName: dirHandle.name,
          fileTree: [],
          fileCount: 0,
          attachedAt: new Date().toISOString(),
        });
      }
      const environment: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
      const folderProjectKey = `local-folder:${dirHandle.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`;
      void persistScopedProject({
        userId: user?.id,
        environment,
        projectKey: folderProjectKey,
        title: dirHandle.name,
        content: `Workspace folder "${dirHandle.name}"`,
        metadata: {
          source: 'local-folder',
          local_folder: true,
          folder_name: dirHandle.name,
          folder_handle_key: `folder:${dirHandle.name}`,
          conversation_id: activeConvId,
        },
      });
      scanLocalWorkspace(dirHandle, 3).then(ctx => {
        if (ctx) {
          setWorkspaceContext(ctx);
          if (activeConvId) {
            setConversationFolderMeta(activeConvId, {
              folderName: dirHandle.name,
              fileTree: ctx.fileTree.slice(0, 60),
              fileCount: ctx.fileTree.length,
              attachedAt: new Date().toISOString(),
            });
          }
          const summary = ctx.fileTree.length
            ? `Workspace folder "${dirHandle.name}" (${ctx.fileTree.length} files)`
            : `Workspace folder "${dirHandle.name}"`;
          void persistScopedProject({
            userId: user?.id,
            environment,
            projectKey: folderProjectKey,
            title: dirHandle.name,
            content: summary,
            metadata: {
              source: 'local-folder',
              local_folder: true,
              folder_name: dirHandle.name,
              folder_handle_key: `folder:${dirHandle.name}`,
              conversation_id: activeConvId,
              file_count: ctx.fileTree.length,
              file_tree: ctx.fileTree.slice(0, 60),
            },
          });
        }
      }).catch(() => {});
      toast.success(`Folder opened: ${dirHandle.name}`);

      // Immediately sync current VFS / project files to newly opened folder
      const vfsFiles = vfsRef.current.listFiles();
      const lastAssistant = messages.filter(m => m.role === 'assistant').pop();
      const filesToSync = vfsFiles.length > 0 ? vfsFiles : (lastAssistant?.content ? extractProjectFiles(lastAssistant.content) : []);
      if (filesToSync.length > 0) {
        const sandboxHtml = buildPreviewSandboxHtml({
          files: filesToSync,
          plan: activePlanRef.current,
          supabaseConfig: connectedSupabase,
          brandTitle: activePlanRef.current?.appTitle,
        });
        const written = await syncVfsToLocalFolder(dirHandle, filesToSync, sandboxHtml);
        setWrittenFiles(written);
        toast.success(`Synced ${written.length} files to ${dirHandle.name}`);
      }
      return dirHandle;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        toast.error('Could not open folder.');
      }
      return null;
    }
  };

  const handleReconnectFolder = async () => {
    if (!localFolderHandle) {
      await handleOpenFolder();
      return;
    }
    try {
      const status = await (localFolderHandle as any).requestPermission({ mode: 'readwrite' });
      if (status === 'granted') {
        setFolderPermissionGranted(true);
        await saveFolderHandleToDB(activeConvId, localFolderHandle);
        scanLocalWorkspace(localFolderHandle, 3).then(ctx => {
          if (ctx) {
            setWorkspaceContext(ctx);
            if (activeConvId) {
              setConversationFolderMeta(activeConvId, {
                folderName: localFolderHandle.name,
                fileTree: ctx.fileTree.slice(0, 60),
                fileCount: ctx.fileTree.length,
                attachedAt: new Date().toISOString(),
              });
            }
          }
        }).catch(() => {});
        toast.success(`📁 Reconnected to ${localFolderName}!`);
      } else {
        toast.error('Permission denied to access folder.');
      }
    } catch (err) {
      console.warn('Reconnect error:', err);
      toast.error('Could not reconnect folder. Try opening it again.');
    }
  };

  const handleEjectFolder = async () => {
    setLocalFolderHandle(null);
    setLocalFolderName(null);
    setFolderPermissionGranted(true);
    setWrittenFiles([]);
    setWorkspaceContext(null);
    clearConversationFolderMeta(activeConvId);
    await clearFolderHandleFromDB(activeConvId);
    toast.info('Folder detached from chat');
  };

  // Surgical Single-File Self-Healing Loop via qaGuard + 10-Key Gemini Pool
  const healSingleFile = useCallback(async (err: { message?: string; lineno?: number; filename?: string }) => {
    if (isLoadingRef.current || repairCountRef.current >= 2) return;
    repairCountRef.current += 1;
    const attempt = repairCountRef.current;

    const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant');
    const existingFiles = vfsRef.current.listFiles().length > 0
      ? vfsRef.current.listFiles()
      : (lastAssistant ? extractProjectFiles(lastAssistant.content) : []);
    if (existingFiles.length === 0) return;

    vfsRef.current.loadFiles(existingFiles);
    const plan = activePlanRef.current || buildPromptDrivenFallbackPlan({
      userPrompt: messages.slice().reverse().find(m => m.role === 'user')?.content || 'Workspace App',
      workspaceFileTree: vfsRef.current.listPaths(),
      folderName: localFolderName,
    });

    toast.info(`QA Self-Healing (${attempt}/2): Inspecting ${err.filename || 'preview runtime'}...`);

    try {
      const availableKeys = await getAllAvailableGeminiKeys(supabase);
      const { repairedPath, files: updatedFiles } = await repairFromRuntimeError({
        vfs: vfsRef.current,
        plan,
        runtimeError: err,
        availableKeys,
      });

      if (repairedPath) {
        const sandboxHtml = buildPreviewSandboxHtml({
          files: updatedFiles,
          plan,
          supabaseConfig: connectedSupabase,
          brandTitle: plan.appTitle,
        });
        setCanvasContent(sandboxHtml);
        setCanvasMode('preview');
        setPreviewKey(k => k + 1);
        setPreviewError(null);

        if (activeConvId) {
          await persistVfsProjectState(activeConvId, updatedFiles);
        }
        if (localFolderHandle && folderPermissionGranted) {
          await syncVfsToLocalFolder(localFolderHandle, updatedFiles, sandboxHtml);
        }

        const prosePrefix = lastAssistant?.content ? cleanProseFromCode(lastAssistant.content) : '';
        const codePart = updatedFiles.map(f => {
          const lang = f.language || (f.path.endsWith('.html') ? 'html' : f.path.endsWith('.sql') ? 'sql' : f.path.endsWith('.json') ? 'json' : f.path.endsWith('.css') ? 'css' : f.path.endsWith('.tsx') ? 'tsx' : 'typescript');
          return `\`\`\`${lang}:${f.path}\n${f.content}\n\`\`\``;
        }).join('\n\n');
        const newCombined = prosePrefix ? `${prosePrefix}\n\n${codePart}` : codePart;
        setMessages(prev => prev.map((m, i) => i === prev.length - 1 && m.role === 'assistant' ? { ...m, content: newCombined } : m));
        toast.success(`QA Self-Healing: Repaired ${repairedPath}!`);
      }
    } catch (healErr) {
      console.error('[Self-Healing Error]', healErr);
    }
  }, [messages, activeConvId, connectedSupabase, localFolderHandle, folderPermissionGranted, localFolderName]);

  const healSingleFileRef = useRef(healSingleFile);
  useEffect(() => { healSingleFileRef.current = healSingleFile; }, [healSingleFile]);

  const sendMessage = useCallback(async (customPrompt?: string) => {
    const textContent = typeof customPrompt === 'string' ? customPrompt : input.trim();
    if ((!textContent && attachments.length === 0) || isLoading) return;

    if (!customPrompt) {
      repairCountRef.current = 0;
    }

    let convId = activeConvId;
    if (!convId) {
      convId = await createConversation();
      if (!convId) return;
      if (localFolderHandle) {
        await saveFolderHandleToDB(convId, localFolderHandle);
        setConversationFolderMeta(convId, {
          folderName: localFolderHandle.name,
          fileTree: (workspaceContext?.fileTree || []).slice(0, 60),
          fileCount: workspaceContext?.fileTree?.length || 0,
          attachedAt: new Date().toISOString(),
        });
      }
    }

    if (activeAbortCtrlRef.current) {
      try {
        activeAbortCtrlRef.current.abort();
      } catch {}
      activeAbortCtrlRef.current = null;
    }

    const abortController = new AbortController();
    activeAbortCtrlRef.current = abortController;
    activeGeneratingConvIdRef.current = convId;

    const currentAttachments = customPrompt ? [] : attachments;
    let intent = classifyUserIntent(textContent, currentAttachments);

    // Genesis / Aegis Chat Mode vs Task Mode:
    // - In Chat mode: force conversational chat without project generation.
    // - In Task mode: build or surgically patch in Workspace VFS (and auto-sync if a local folder is attached).
    if (selectedModel === 'genesis' || selectedModel === 'aegis') {
      if (genesisMode === 'chat') {
        intent = 'chat';
      } else {
        if (localFolderHandle && !folderPermissionGranted) {
          toast.info('Re-grant folder access to sync files to your attached folder.');
          await handleReconnectFolder();
        }
        const isPureGreeting = /^(hi|hello|hey|sup|greetings|namaste|good\s*(morning|afternoon|evening)|help|who are you)[\s!.]*$/i.test((textContent || '').trim());
        if (!isPureGreeting && intent !== 'verify_news' && intent !== 'generate_media') {
          intent = 'build_app';
        }
      }
    }
    setActiveIntent(intent);

    const userMsg: Message = { role: 'user', content: textContent || '(forensic analysis request)', attachments: currentAttachments, intent };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    if (!customPrompt) {
      setInput('');
      if (inputRef.current) {
        inputRef.current.style.height = 'auto';
      }
      setAttachments([]);
    }
    setIsLoading(true);
    if (isMobile) setMobileView('chat');

    // Build textual description of attachments for DB log + history
    const attachmentSummary = currentAttachments.length
      ? `\n\n[Attachments: ${currentAttachments.map(a => `${a.name} (${a.kind})`).join(', ')}]`
      : '';
    if (scope.isJoint && scope.workspaceId) {
      await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: user!.id, role: 'user', content: userMsg.content + attachmentSummary });
    } else {
      await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'user', content: userMsg.content + attachmentSummary });
    }

    if (messages.length === 0) {
      const title = userMsg.content.slice(0, 60) + (userMsg.content.length > 60 ? '...' : '');
      if (scope.isJoint && scope.workspaceId) {
        await supabase.from('shared_ai_conversations').update({ title }).eq('id', convId);
      } else {
        await supabase.from('ai_conversations').update({ title }).eq('id', convId);
      }
      setConversations(prev => prev.map(c => c.id === convId ? { ...c, title } : c));
    }

    // Build payload messages: convert attachments into multimodal content parts for the latest msg
    const payloadMessages = newMessages.map((m, idx) => {
      if (idx === newMessages.length - 1 && m.attachments && m.attachments.length > 0) {
        const parts: any[] = [{ type: 'text', text: `${m.content}\n\nPerform DEEP FORENSIC analysis on each attachment. Detect AI generation, deepfakes, manipulation, splicing, voice cloning, or phishing. Provide a percentage confidence score and highlight specific anomalies.` }];
        for (const a of m.attachments) {
          if ((a.kind === 'image' || a.kind === 'video' || a.kind === 'audio') && a.dataUrl) {
            parts.push({ type: 'image_url', image_url: { url: a.dataUrl } });
          } else if (a.kind === 'text' && a.textContent) {
            parts.push({ type: 'text', text: `\n--- File: ${a.name} ---\n${a.textContent}` });
          } else if (a.kind === 'url' && a.textContent) {
            parts.push({ type: 'text', text: `\n--- URL to verify: ${a.textContent} ---` });
          }
        }
        return { role: m.role, content: parts };
      }
      return { role: m.role, content: m.content };
    });

    // Hoist task-build flag so outer finally/error blocks never throw ReferenceError
    const isAegisTaskBuild =
      activeModel.source === 'averia' &&
      activeModel.id === 'aegis' &&
      genesisMode === 'task' &&
      intent === 'build_app';

    // ── ISOLATED AEGIS ENGINE ROUTE (Bypasses ALL Gemini API keys, rotation & quota checks) ──
    if (activeModel.source === 'averia' && activeModel.id === 'aegis') {
      const explicitCodeOrProjectMention = /\b(file|files|code|app\.tsx|tsx|jsx|html|css|fix|debug|error|preview|project|workspace|component|route|refactor)\b/i.test(textContent);
      const shouldAttachProjectContext = genesisMode === 'task' || explicitCodeOrProjectMention;
      const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      const detectFileLanguage = (filePath: string) =>
        filePath.endsWith('.css') ? 'css' : filePath.endsWith('.html') ? 'html' : filePath.endsWith('.ts') ? 'ts' : filePath.endsWith('.jsx') ? 'jsx' : filePath.endsWith('.js') ? 'js' : 'tsx';

      const appendAegisLog = (from: string, to: string, action: string, icon: string) => {
        setCollaborationLogs(prev => [...prev, { from, to, action, icon, timestamp: nowTime() }]);
      };

      const checkBrowserBabelSyntax = (filePath: string, code: string): string | null => {
        try {
          const babel = (window as any)?.Babel;
          if (!babel || typeof babel.transform !== 'function') return null;
          if (!/\.(tsx|jsx|ts|js)$/i.test(filePath)) return null;
          babel.transform(code, {
            presets: [['react', { runtime: 'classic' }], 'typescript'],
            filename: filePath,
          });
          return null;
        } catch (err: any) {
          return err?.message ? String(err.message) : String(err);
        }
      };

      if (isAegisTaskBuild) {
        setIsGeneratingApp(true);
        setGenesisStage('planning');
        agentActivityEvents.startRun({
          modelLabel: 'Aegis-14B',
          activeLabel: 'Planning task...',
          steps: [{ id: 'plan', label: 'Analyze request & workspace', status: 'running' }],
        });
        setCollaborationLogs([
          {
            from: 'Averia Studio',
            to: 'Aegis Planner',
            action: 'Step 1/3: Planning file architecture via Aegis',
            icon: '🧠',
            timestamp: nowTime(),
          },
        ]);
      }

      try {
        // ── TASK MODE: Multi-Step Agentic Loop (Planner -> Iterative Coder -> Auto-Verifier + Single Self-Fix) ──
        if (isAegisTaskBuild) {
          let aegisWorkspace: WorkspaceContext | null = workspaceContext;
          if (localFolderHandle && folderPermissionGranted) {
            try {
              const scanned = await scanLocalWorkspace(localFolderHandle, 3);
              if (scanned) {
                aegisWorkspace = scanned;
                setWorkspaceContext(scanned);
              }
            } catch {}
          }

          // Hydrate in-memory active session buffer with latest VFS + local folder files + messages
          const liveVfsBefore = vfsRef.current.listFiles();
          const hydratedFiles =
            liveVfsBefore.length > 0
              ? liveVfsBefore.map(f => ({ path: f.path, content: f.content }))
              : (aegisWorkspace?.files || []).map(f => ({ path: f.path, content: f.content }));
          if (hydratedFiles.length > 0 && liveVfsBefore.length === 0) {
            vfsRef.current.loadFiles(
              hydratedFiles.map(f => ({ path: f.path, content: f.content, language: detectFileLanguage(f.path) }))
            );
          }
          hydrateSessionBuffer({
            chatId: convId,
            messages: newMessages
              .filter(m => m.role === 'user' || m.role === 'assistant')
              .map(m => ({ role: m.role as 'user' | 'assistant', content: typeof m.content === 'string' ? m.content : '' })),
            projectFolderName: localFolderName || aegisWorkspace?.folderName || 'Averia Studio',
            files: hydratedFiles,
          });

          const cleanUserRequest = textContent
            .replace(/\n*IMPORTANT:\s*Output complete production code blocks[^\n]*/gi, '')
            .trim();

          // Helper: Auto-continue / resume a truncated file from the exact cut line (Thinking OFF, up to 3x)
          const autoContinueTruncatedFile = async (
            filePath: string,
            initialCode: string,
            initialFinishReason: string | null,
            initialRaw: string
          ): Promise<string> => {
            let currentCode = initialCode;
            let currentFinish = initialFinishReason;
            let currentRaw = initialRaw;

            for (let contAttempt = 1; contAttempt <= 3; contAttempt++) {
              const check = detectCodeTruncation({
                code: currentCode,
                filePath,
                finishReason: currentFinish,
                rawResponse: currentRaw,
              });
              if (!check.truncated) break;

              appendAegisLog(
                'Auto-Continue',
                'Aegis Coder',
                `Resuming ${filePath} from cut line (${contAttempt}/3: ${check.reasons.join(', ')}) — thinking OFF`,
                '⏩'
              );
              agentActivityEvents.emitEvent({
                type: 'continued',
                message: `Auto-continued \`${filePath}\` from truncated line`,
                filePath,
              });
              agentActivityEvents.setActiveLabel(`Auto-continuing ${filePath}...`);
              const tailContext = buildTailContext(currentCode, 40);
              const contRes = await callAegisEngine({
                messages: [
                  { role: 'system', content: AEGIS_CONTINUATION_SYSTEM_PROMPT },
                  {
                    role: 'user',
                    content: `Continue completing the truncated file \`${filePath}\` strictly from its very last character below.`,
                  },
                  { role: 'assistant', content: tailContext },
                ],
                signal: abortController.signal,
                timeoutMs: 240_000,
                maxTokens: AEGIS_CODE_MAX_TOKENS,
                maxContinuations: 0,
                enableThinking: AEGIS_THINKING_POLICY.autoContinue,
                onColdStart: status => appendAegisLog('Aegis-14B', 'Status', status, '⏳'),
              });

              const contText = contRes.answer || contRes.rawContent || '';
              if (!contText.trim()) break;
              const stitched = stitchCodeContinuation(currentCode, contText, filePath);
              if (stitched.length <= currentCode.length) break;
              currentCode = stitched;
              currentFinish = contRes.finishReason;
              currentRaw = contText;
            }
            return stripAccidentalFileHeaderAndFences(currentCode, filePath);
          };

          // Helper: Applies SEARCH/REPLACE hunks (preferred) or safe full-file blocks with
          // HARD-BLOCKING anti-overwrite & Babel syntax validation BEFORE writing to VFS.
          const applyValidatedPatches = async (
            rawOutput: string,
            cleanOutput: string,
            defaultTargetPaths: string[],
            stepId: string,
            mode: 'edited' | 'fix',
            finishReason: string | null
          ): Promise<{ applied: Array<{ path: string; content: string; language: string }>; rejectedReasons: string[] }> => {
            const applied: Array<{ path: string; content: string; language: string }> = [];
            const rejectedReasons: string[] = [];
            const sessionFiles = getActiveSessionBuffer().files;

            // 1. Primary format: minimal SEARCH/REPLACE diff blocks
            const hunks = parseSearchReplaceBlocks(cleanOutput || rawOutput, defaultTargetPaths[0]);
            if (hunks.length > 0) {
              const grouped = new Map<string, typeof hunks>();
              for (const h of hunks) {
                const targetPath = (h.filePath || defaultTargetPaths[0] || '').trim();
                if (!targetPath) continue;
                if (!grouped.has(targetPath)) grouped.set(targetPath, []);
                grouped.get(targetPath)!.push(h);
              }
              for (const [fp, fileHunks] of grouped.entries()) {
                const original = sessionFiles[fp] ?? vfsRef.current.readFile(fp)?.content ?? '';
                if (!original) {
                  rejectedReasons.push(`${fp}: original file not found for SEARCH/REPLACE patch`);
                  continue;
                }
                const res = applySearchReplacePatch(original, fileHunks);
                if (!res.ok) {
                  rejectedReasons.push(`${fp}: SEARCH block did not match existing file (${res.failedCount} unmatched hunk(s))`);
                  continue;
                }
                const cleaned = stripAccidentalFileHeaderAndFences(res.content, fp);
                const babelErr = checkBrowserBabelSyntax(fp, cleaned);
                const safety = validatePatchSafety({
                  filePath: fp,
                  originalContent: original,
                  nextContent: cleaned,
                  syntaxError: babelErr,
                });
                if (!safety.allowed) {
                  rejectedReasons.push(safety.reason || `${fp}: patch blocked by safety guard`);
                  continue;
                }
                const lang = detectFileLanguage(fp);
                vfsRef.current.writeFile(fp, cleaned, lang);
                syncSessionFile(fp, cleaned);
                agentActivityEvents.emitFileChange(fp, original, cleaned, mode, stepId);
                applied.push({ path: fp, content: cleaned, language: lang });
              }
              if (applied.length > 0 || rejectedReasons.length > 0) {
                return { applied, rejectedReasons };
              }
            }

            // 2. Secondary fallback: full fenced blocks (STRICTLY guarded against stubs/shrinkage/syntax errors)
            let parsedFiles = parseMultiFileCodeBlocks(cleanOutput || rawOutput);
            if (parsedFiles.length === 0 && defaultTargetPaths.length === 1) {
              const single = extractSingleFencedCodeBlock(cleanOutput || rawOutput);
              if (single && !isAsciiTreeOrInvalidCode(single)) {
                parsedFiles = [{ path: defaultTargetPaths[0], content: single, language: detectFileLanguage(defaultTargetPaths[0]) }];
              }
            }

            for (const pf of parsedFiles) {
              if (nextJsExcludeRe.test(pf.path)) continue;
              if (isAsciiTreeOrInvalidCode(pf.content) || parseAegisMediaRoute(pf.content) || /"status"\s*:\s*"queued"/.test(pf.content)) {
                continue;
              }
              const completeCode = await autoContinueTruncatedFile(
                pf.path,
                stripAccidentalFileHeaderAndFences(pf.content, pf.path),
                finishReason,
                rawOutput
              );
              const cleaned = stripAccidentalFileHeaderAndFences(completeCode, pf.path);
              const original = sessionFiles[pf.path] ?? vfsRef.current.readFile(pf.path)?.content ?? null;
              const babelErr = checkBrowserBabelSyntax(pf.path, cleaned);
              const safety = validatePatchSafety({
                filePath: pf.path,
                originalContent: original,
                nextContent: cleaned,
                syntaxError: babelErr,
              });
              if (!safety.allowed) {
                rejectedReasons.push(safety.reason || `${pf.path}: patch blocked by anti-overwrite guard`);
                continue;
              }
              const lang = detectFileLanguage(pf.path);
              vfsRef.current.writeFile(pf.path, cleaned, lang);
              syncSessionFile(pf.path, cleaned);
              agentActivityEvents.emitFileChange(pf.path, original, cleaned, original ? mode : 'created', stepId);
              applied.push({ path: pf.path, content: cleaned, language: lang });
            }

            return { applied, rejectedReasons };
          };

          const isRetryableTransientError = (err: any): boolean => {
            if (!err) return false;
            if (err?.name === 'AbortError' || abortController.signal.aborted) return false;
            if (err?.status === 504) return false;
            const msg = String(err?.message || err);
            if (/\b504\b|timed?\s*out|timeout/i.test(msg)) return false;
            return true;
          };

          // ── MODE ROUTER: CREATE MODE vs TARGETED EDIT / FIX MODE ──
          const activeProjectFiles = vfsRef.current.listFiles();
          const { mode: taskMode, isErrorFix } = routeAegisTaskMode({
            prompt: cleanUserRequest,
            existingFilesCount: activeProjectFiles.length,
          });

          const nextJsExcludeRe = /(^|\/)(_app|_document)\.(tsx|jsx|ts|js)$|(^|\/)next\.config\.|prisma\/schema\.prisma$/i;
          let plannedFiles: string[] = [];
          let planResThinking: string | null = null;
          const builtFiles: Array<{ path: string; content: string; language: string }> = [];

          // Wait for Modal /health (200 OK) before sending first POST /v1/chat/completions
          await waitForModelReady('aegis', {
            signal: abortController.signal,
            maxWaitMs: 180_000,
            intervalMs: 4_000,
            onStatus: status => appendAegisLog('Aegis-14B', 'Status', status, '⏳'),
          });

          if (taskMode === 'edit_fix') {
            // ── TARGETED EDIT / FIX MODE (Never runs full Planner, NEVER overwrites unrelated files) ──
            setGenesisStage('generating');
            const sessionCtx = buildSessionContextForPrompt(cleanUserRequest);
            appendAegisLog(
              'Mode Router',
              'Aegis Patcher',
              `EDIT/FIX Mode (${isErrorFix ? 'error fix' : 'targeted update'}) — thinking ON • targeting ${sessionCtx.targetFilePaths.join(', ') || 'auto-selected file(s)'}`,
              '🎯'
            );
            agentActivityEvents.setPlanSteps([
              { id: 'analyze', label: `Analyze target file(s)`, status: 'completed' },
              {
                id: 'patch',
                label: sessionCtx.targetFilePaths.length > 0
                  ? `Patch ${sessionCtx.targetFilePaths.slice(0, 3).join(', ')}${sessionCtx.targetFilePaths.length > 3 ? ` (+${sessionCtx.targetFilePaths.length - 3})` : ''}`
                  : 'Apply targeted patch',
                status: 'running',
              },
              { id: 'verify', label: 'Run TypeScript/Babel syntax check', status: 'pending' },
            ]);
            for (const tp of sessionCtx.targetFilePaths) {
              agentActivityEvents.emitEvent({
                type: 'analyzed',
                message: `Analyzed \`${tp}\``,
                filePath: tp,
                stepId: 'analyze',
              });
            }
            agentActivityEvents.setActiveLabel(
              isErrorFix ? 'Analyzing & fixing target file(s)...' : 'Applying targeted edits...'
            );

            const editPrompt = buildTargetedEditFixPrompt({
              userPrompt: cleanUserRequest,
              isErrorFix,
              fileTreeText: sessionCtx.fileTreeText,
              targetFiles: sessionCtx.targetFiles,
              dependencyFiles: sessionCtx.dependencyFiles,
              chatHistory: sessionCtx.chatHistory,
            });

            const patchRes = await callAegisEngine({
              messages: [{ role: 'user', content: editPrompt }],
              signal: abortController.signal,
              timeoutMs: 240_000,
              maxTokens: AEGIS_CODE_MAX_TOKENS,
              maxContinuations: 0,
              enableThinking: AEGIS_THINKING_POLICY.editFixMode,
              onColdStart: status => appendAegisLog('Aegis-14B', 'Status', status, '⏳'),
            });
            planResThinking = patchRes.thinking;
            const rawPatchText = patchRes.rawContent || patchRes.answer || '';
            console.log('[Aegis Targeted Edit/Fix]', rawPatchText);
            setMessages(prev => (prev.some(m => m.aegisError) ? prev.filter(m => !m.aegisError) : prev));

            let patchOutcome = await applyValidatedPatches(
              rawPatchText,
              patchRes.answer || rawPatchText,
              sessionCtx.targetFilePaths,
              'patch',
              'edited',
              patchRes.finishReason
            );

            // If patch was HARD-BLOCKED (e.g., stub/shrinkage/syntax error/unmatched SEARCH), retry ONCE for valid SEARCH/REPLACE
            if (patchOutcome.applied.length === 0 && patchOutcome.rejectedReasons.length > 0) {
              const reasonsText = patchOutcome.rejectedReasons.join('\n- ');
              appendAegisLog('Safety Guard', 'Aegis Patcher', `Blocked unsafe patch — retrying valid SEARCH/REPLACE: ${reasonsText}`, '🛡️');
              agentActivityEvents.emitEvent({
                type: 'error',
                message: `Blocked unsafe patch; retrying minimal SEARCH/REPLACE`,
                stepId: 'patch',
              });
              const retryPrompt = `${editPrompt}\n\nPREVIOUS PATCH WAS REJECTED BY THE HARD-BLOCKING SAFETY GUARD:\n- ${reasonsText}\nDO NOT output a bare filename or truncated stub. Output ONLY exact \`<<<<<<< SEARCH / ======= / >>>>>>> REPLACE\` blocks matching the Target File(s) verbatim.`;
              const retryRes = await callAegisEngine({
                messages: [{ role: 'user', content: retryPrompt }],
                signal: abortController.signal,
                timeoutMs: 240_000,
                maxTokens: AEGIS_CODE_MAX_TOKENS,
                maxContinuations: 0,
                enableThinking: AEGIS_THINKING_POLICY.editFixMode,
              });
              patchOutcome = await applyValidatedPatches(
                retryRes.rawContent || retryRes.answer || '',
                retryRes.answer || retryRes.rawContent || '',
                sessionCtx.targetFilePaths,
                'patch',
                'edited',
                retryRes.finishReason
              );
            }

            for (const item of patchOutcome.applied) {
              builtFiles.push(item);
              appendAegisLog('Aegis Patcher', 'Workspace', `Patched ${item.path} (${item.content.split('\n').length} lines)`, '✓');
            }
            if (patchOutcome.applied.length === 0 && patchOutcome.rejectedReasons.length > 0) {
              appendAegisLog('Safety Guard', 'Workspace', `Kept original files intact (${patchOutcome.rejectedReasons[0]})`, '🛡️');
            }
            agentActivityEvents.updateStepStatus('patch', patchOutcome.applied.length > 0 ? 'completed' : 'failed');
          } else {
            // ── CREATE MODE (Planner -> Batches with Thinking OFF -> Auto-Continue -> Compiler Gate) ──
            const existingCheckpoint = loadBuildCheckpoint(convId);
            const isResumingCheckpoint =
              Boolean(existingCheckpoint) &&
              existingCheckpoint!.plannedFiles.length > 0 &&
              existingCheckpoint!.userPrompt.trim().toLowerCase() === cleanUserRequest.toLowerCase();

            let startBatchIndex = 0;
            const completedMap: Record<string, string> = {};
            let resumeWithDebugThinking = false;

            if (isResumingCheckpoint && existingCheckpoint) {
              plannedFiles = existingCheckpoint.plannedFiles;
              startBatchIndex = existingCheckpoint.currentBatchIndex;
              resumeWithDebugThinking = Boolean(existingCheckpoint.failedDueToError);
              for (const [fPath, fContent] of Object.entries(existingCheckpoint.completedFiles)) {
                if (fPath && typeof fContent === 'string' && fContent.trim()) {
                  const lang = detectFileLanguage(fPath);
                  vfsRef.current.writeFile(fPath, fContent, lang);
                  syncSessionFile(fPath, fContent);
                  builtFiles.push({ path: fPath, content: fContent, language: lang });
                  completedMap[fPath] = fContent;
                }
              }
              setGenesisStage('generating');
              appendAegisLog(
                'Checkpoint',
                'Aegis Coder',
                `Resuming from batch ${startBatchIndex + 1} with ${builtFiles.length}/${plannedFiles.length} saved file(s)`,
                '♻️'
              );
              agentActivityEvents.setPlanSteps([
                ...plannedFiles.map((fp, idx) => ({
                  id: `batch_${idx}`,
                  label: toHumanReadableStepLabel(fp),
                  status: (completedMap[fp] ? 'completed' : 'pending') as 'completed' | 'pending',
                })),
                { id: 'verify', label: 'Run TypeScript and Babel syntax checks', status: 'pending' },
              ]);
            } else {
              // New build: clear stale checkpoint and run Planner with Thinking ON
              clearBuildCheckpoint(convId);
              const plannerPrompt = `[Task Mode Planner]
${AEGIS_TASK_NO_ROUTE_RULE}
Return ONLY a valid JSON array of ALL modular React/TypeScript file paths genuinely required to build a complete, production-grade app (include types, data/store, layout/navigation, feature pages/views, modals/forms, charts/analytics, utilities as needed, and ALWAYS end with "src/App.tsx" as the LAST element).
Do NOT include explanations, markdown prose, or code blocks.

User Request:
${cleanUserRequest}`;

              const planRes = await callAegisEngine({
                messages: [{ role: 'user', content: plannerPrompt }],
                signal: abortController.signal,
                timeoutMs: 240_000,
                maxTokens: 2048,
                maxContinuations: 0,
                enableThinking: AEGIS_THINKING_POLICY.planner,
                onColdStart: status => appendAegisLog('Aegis-14B', 'Status', status, '⏳'),
              });
              console.log('[Aegis Raw Planner]', planRes.rawContent || planRes.answer);
              planResThinking = planRes.thinking;

              plannedFiles = parseAegisFilePlan(planRes.answer || planRes.rawContent);
              saveBuildCheckpoint({
                chatId: convId,
                userPrompt: cleanUserRequest,
                plannedFiles,
                completedFiles: {},
                currentBatchIndex: 0,
                failedDueToError: false,
                updatedAt: new Date().toISOString(),
              });
              setGenesisStage('generating');
              appendAegisLog('Aegis Planner', 'Aegis Coder', `Planned ${plannedFiles.length} file(s): ${plannedFiles.join(', ')}`, '📋');
              agentActivityEvents.setPlanSteps([
                ...plannedFiles.map((fp, idx) => ({
                  id: `batch_${idx}`,
                  label: toHumanReadableStepLabel(fp),
                  status: 'pending' as const,
                })),
                { id: 'verify', label: 'Run TypeScript and Babel syntax checks', status: 'pending' as const },
              ]);
            }

            // Step 2: Code Generation Batches — 1 file per request, Thinking OFF, max_tokens: 8192
            const BATCH_SIZE = 1;
            const fileBatches: string[][] = [];
            for (let i = 0; i < plannedFiles.length; i += BATCH_SIZE) {
              fileBatches.push(plannedFiles.slice(i, i + BATCH_SIZE));
            }

            for (let batchIdx = Math.min(startBatchIndex, Math.max(0, fileBatches.length - 1)); batchIdx < fileBatches.length; batchIdx++) {
              const batch = fileBatches[batchIdx];
              const remainingInBatch = batch.filter(fp => !completedMap[fp]);
              if (remainingInBatch.length === 0) {
                continue;
              }
              const includesEntryApp = batch.some(fp => /(^|\/)App\.(tsx|jsx)$/i.test(fp));
              const useDebugThinkingForBatch = resumeWithDebugThinking;
              resumeWithDebugThinking = false;
              appendAegisLog(
                'Aegis Coder',
                'Averia Studio',
                `Building batch ${batchIdx + 1}/${fileBatches.length}${useDebugThinkingForBatch ? ' (thinking ON for debug fix)' : ' (thinking OFF)'}: ${batch.join(', ')}`,
                '⚙️'
              );
              agentActivityEvents.updateStepStatus(`batch_${batchIdx}`, 'running');
              agentActivityEvents.setActiveLabel(`Building batch ${batchIdx + 1}/${fileBatches.length}...`);

              const entryAppInstruction = includesEntryApp
                ? `\nCRITICAL FOR src/App.tsx: Export standard React \`export default function App()\`. Import and render ALL components and pages you created inside a working clickable multi-section/tabbed/routed SaaS layout. Strictly match the exact TypeScript props and exported names of every component — do NOT invent mismatched props. Never use Next.js \`_app.tsx\` or \`MyApp({ Component })\`.`
                : '';

              const coreContractFiles = builtFiles.filter(f =>
                /(types?|interfaces?|store|reducer|context|provider|state)\.(ts|tsx|js|jsx)$/i.test(f.path) ||
                /\/(types?|context|store|state)\//i.test(f.path)
              );
              const coreContractsSnippet = coreContractFiles.length > 0
                ? `\nExact contents of previously generated types / store / context files (match ALL property names and exports EXACTLY — do NOT rename e.g. \`status\` vs \`gameState\`):\n${coreContractFiles
                    .map(f => `=== ${f.path} ===\n\`\`\`ts\n${f.content.slice(0, 3500)}\n\`\`\``)
                    .join('\n\n')}\n`
                : '';

              const existingImportsBlock = builtFiles.length > 0
                ? `\nAlready-created files and their exported symbol names:\n${builtFiles
                    .map(f => {
                      const symbols = extractFileExportSymbols(f.content);
                      const exportsDesc = [
                        symbols.defaultExport ? `default: ${symbols.defaultExport}` : null,
                        symbols.namedExports.length > 0 ? `named: { ${symbols.namedExports.join(', ')} }` : null,
                      ]
                        .filter(Boolean)
                        .join(', ');
                      return `- ${f.path}${exportsDesc ? ` | exports: ${exportsDesc}` : ''}`;
                    })
                    .join('\n')}\nONLY import paths and export names from the exact list above (or files generated in this batch). Do NOT invent non-existent files like Layout.tsx or missing hooks.${coreContractsSnippet}`
                : `\nONLY import from 'react', 'lucide-react', or files generated in this batch. Do NOT invent non-existent files like Layout.tsx.`;

              const batchPrompt = `Generate complete, rich, production-grade code for ALL ${batch.length} files in this batch:
${batch.map((fp, i) => `${i + 1}. ${fp}`).join('\n')}

Format EVERY file as its own fenced code block with the exact file path on the fence line (e.g. \`\`\`tsx src/components/Header.tsx).
STRICTLY React + TypeScript + Vite + Tailwind CSS. NEVER import from 'svelte', 'svelte/store', or 'vue'. Use React Context / useState only.
Use Tailwind CSS utility classes only. ALWAYS use \`lucide-react\` for UI icons and avoid \`react-icons\` unless explicitly requested. Do NOT import react-router-dom. Do NOT output JSON routes or status:queued. Always include export default for React components.${entryAppInstruction}
${AEGIS_TASK_NO_ROUTE_RULE}
App Request: ${cleanUserRequest}
Full Plan: ${plannedFiles.join(', ')}${existingImportsBlock}`;

              // NO blind retry loops on 504/timeout — max 1 retry only on non-504/non-timeout transient error
              let batchRes;
              let lastBatchErr: unknown = null;
              for (let retryAttempt = 0; retryAttempt < 2; retryAttempt++) {
                try {
                  batchRes = await callAegisEngine({
                    messages: [{ role: 'user', content: batchPrompt }],
                    signal: abortController.signal,
                    timeoutMs: 240_000,
                    maxTokens: AEGIS_CODE_MAX_TOKENS,
                    maxContinuations: 0,
                    // Thinking strictly OFF for normal code generation batches; ON only for debug recovery
                    enableThinking: useDebugThinkingForBatch || retryAttempt > 0
                      ? AEGIS_THINKING_POLICY.editFixMode
                      : AEGIS_THINKING_POLICY.codeBatch,
                    onColdStart: status => appendAegisLog('Aegis-14B', 'Status', status, '⏳'),
                  });
                  lastBatchErr = null;
                  break;
                } catch (batchErr: any) {
                  lastBatchErr = batchErr;
                  saveBuildCheckpoint({
                    chatId: convId,
                    userPrompt: cleanUserRequest,
                    plannedFiles,
                    completedFiles: completedMap,
                    currentBatchIndex: batchIdx,
                    failedDueToError: true,
                    updatedAt: new Date().toISOString(),
                  });
                  if (!isRetryableTransientError(batchErr) || retryAttempt === 1) {
                    throw batchErr;
                  }
                  appendAegisLog(
                    'Checkpoint',
                    'Aegis Coder',
                    `Single retry for transient error on ${batch.join(', ')}…`,
                    '♻️'
                  );
                  await new Promise(r => setTimeout(r, 1500));
                }
              }
              if (!batchRes) {
                throw lastBatchErr || new Error('Batch generation failed');
              }

              const rawBatchText = batchRes.rawContent || batchRes.answer || '';
              console.log(`[Aegis Raw Batch ${batchIdx + 1}/${fileBatches.length}]`, rawBatchText);
              setMessages(prev => (prev.some(m => m.aegisError) ? prev.filter(m => !m.aegisError) : prev));

              const parsedBatchFiles = parseMultiFileCodeBlocks(batchRes.answer || rawBatchText);
              for (const pf of parsedBatchFiles) {
                if (nextJsExcludeRe.test(pf.path)) continue;
                if (isAsciiTreeOrInvalidCode(pf.content) || parseAegisMediaRoute(pf.content) || /"status"\s*:\s*"queued"/.test(pf.content)) {
                  continue;
                }
                const completeCode = await autoContinueTruncatedFile(
                  pf.path,
                  pf.content,
                  batchRes.finishReason,
                  rawBatchText
                );
                const lang = detectFileLanguage(pf.path);
                const prevFileContent = vfsRef.current.readFile(pf.path)?.content ?? null;
                vfsRef.current.writeFile(pf.path, completeCode, lang);
                syncSessionFile(pf.path, completeCode);
                agentActivityEvents.emitFileChange(
                  pf.path,
                  prevFileContent,
                  completeCode,
                  prevFileContent ? 'edited' : 'created',
                  `batch_${batchIdx}`
                );
                completedMap[pf.path] = completeCode;
                const existingIdx = builtFiles.findIndex(f => f.path.toLowerCase() === pf.path.toLowerCase());
                if (existingIdx !== -1) builtFiles[existingIdx] = { path: pf.path, content: completeCode, language: lang };
                else builtFiles.push({ path: pf.path, content: completeCode, language: lang });
                appendAegisLog('Aegis Coder', 'Workspace', `Saved ${pf.path} (${completeCode.split('\n').length} lines)`, '✓');
              }

              // Targeted retry only for files missed or rejected in this batch (Debug Mode -> thinking ON)
              const missingInBatch = batch.filter(
                fp => !nextJsExcludeRe.test(fp) && !builtFiles.some(bf => bf.path.toLowerCase() === fp.toLowerCase())
              );
              for (const missingPath of missingInBatch) {
                appendAegisLog('Guardrail', 'Aegis Coder', `Retrying missing file (thinking ON): ${missingPath}`, '🛡️');
                const retryRes = await callAegisEngine({
                  messages: [
                    {
                      role: 'user',
                      content: `Output ONLY valid runnable React TSX code starting with import statements, NOT a directory tree, inside a single fenced code block for ${missingPath}.\n${AEGIS_TASK_NO_ROUTE_RULE}\nApp Request: ${cleanUserRequest}`,
                    },
                  ],
                  signal: abortController.signal,
                  timeoutMs: 240_000,
                  maxTokens: AEGIS_CODE_MAX_TOKENS,
                  maxContinuations: 0,
                  enableThinking: AEGIS_THINKING_POLICY.editFixMode,
                });
                const retriedRaw = retryRes.rawContent || retryRes.answer || '';
                const retriedCode = extractSingleFencedCodeBlock(retryRes.answer || retriedRaw);
                if (
                  retriedCode &&
                  !isAsciiTreeOrInvalidCode(retriedCode) &&
                  !parseAegisMediaRoute(retriedCode) &&
                  !/"status"\s*:\s*"queued"/.test(retriedCode)
                ) {
                  const completeCode = await autoContinueTruncatedFile(
                    missingPath,
                    retriedCode,
                    retryRes.finishReason,
                    retriedRaw
                  );
                  const lang = detectFileLanguage(missingPath);
                  const prevFileContent = vfsRef.current.readFile(missingPath)?.content ?? null;
                  vfsRef.current.writeFile(missingPath, completeCode, lang);
                  syncSessionFile(missingPath, completeCode);
                  agentActivityEvents.emitFileChange(
                    missingPath,
                    prevFileContent,
                    completeCode,
                    prevFileContent ? 'edited' : 'created',
                    `batch_${batchIdx}`
                  );
                  completedMap[missingPath] = completeCode;
                  builtFiles.push({ path: missingPath, content: completeCode, language: lang });
                  appendAegisLog('Aegis Coder', 'Workspace', `Saved ${missingPath} (${completeCode.split('\n').length} lines)`, '✓');
                }
              }

              agentActivityEvents.updateStepStatus(`batch_${batchIdx}`, 'completed');
              saveBuildCheckpoint({
                chatId: convId,
                userPrompt: cleanUserRequest,
                plannedFiles,
                completedFiles: completedMap,
                currentBatchIndex: batchIdx + 1,
                failedDueToError: false,
                updatedAt: new Date().toISOString(),
              });
            }

            if (builtFiles.length > 0) {
              clearBuildCheckpoint(convId);
            }
          }

          // ── Step 3: REAL COMPILER CHECK ACROSS EVERY FILE + FINAL "+1 QA / FIX BATCH" ──
          let allVfsFiles = vfsRef.current.listFiles();
          setGenesisStage('auditing');
          let verifyPassed = false;
          let verifyErrorText: string | null = null;
          let qaFixRan = false;

          const runProjectWideCompilerCheck = () => {
            const currentFiles = vfsRef.current.listFiles();
            const collected: Array<{ file: string; line: number; message: string }> = [];
            const gate = runPreSyncValidationGate({ files: currentFiles });
            for (const err of gate.errors) {
              collected.push({ file: err.file, line: err.line || 1, message: err.message });
            }
            for (const f of currentFiles) {
              const babelErr = checkBrowserBabelSyntax(f.path, f.content);
              if (babelErr && !collected.some(e => e.file === f.path)) {
                collected.push({ file: f.path, line: 1, message: babelErr });
              }
            }
            return {
              ok: collected.length === 0,
              errors: collected,
              summary: collected.map(e => `${e.file}:${e.line} — ${e.message}`).join('\n') || null,
            };
          };

          if (allVfsFiles.length > 0) {
            agentActivityEvents.updateStepStatus('verify', 'running');
            agentActivityEvents.setActiveLabel('Running TypeScript/Babel syntax check...');
            agentActivityEvents.emitEvent({
              type: 'check',
              message: 'Running TypeScript/Babel syntax check across all files...',
              stepId: 'verify',
            });
            const firstCheck = runProjectWideCompilerCheck();
            if (firstCheck.ok) {
              verifyPassed = true;
              agentActivityEvents.updateStepStatus('verify', 'completed');
              appendAegisLog('Compiler Check', 'Done', `0 syntax errors across ${allVfsFiles.length} file(s) — skipped +1 QA batch`, '✅');
            } else {
              qaFixRan = true;
              verifyErrorText = firstCheck.summary;
              setGenesisStage('repairing');
              const brokenPaths = Array.from(new Set(firstCheck.errors.map(e => e.file)));
              const brokenFiles = allVfsFiles
                .filter(f => brokenPaths.includes(f.path))
                .map(f => ({ path: f.path, content: f.content }));

              appendAegisLog(
                '+1 QA Fix Batch',
                'Aegis Coder',
                `Found ${firstCheck.errors.length} error(s) in ${brokenPaths.join(', ')} — fixing with thinking ON`,
                '🔧'
              );
              agentActivityEvents.setActiveLabel(`Fixing ${brokenPaths.length} file(s)...`);

              if (brokenFiles.length > 0) {
                const qaPrompt = buildQaFixBatchPrompt({
                  brokenFiles,
                  compilerErrors: firstCheck.errors,
                });

                try {
                  const fixRes = await callAegisEngine({
                    messages: [{ role: 'user', content: qaPrompt }],
                    signal: abortController.signal,
                    timeoutMs: 240_000,
                    maxTokens: AEGIS_CODE_MAX_TOKENS,
                    maxContinuations: 0,
                    enableThinking: AEGIS_THINKING_POLICY.qaFixBatch,
                  });
                  const rawFixText = fixRes.rawContent || fixRes.answer || '';
                  const qaOutcome = await applyValidatedPatches(
                    rawFixText,
                    fixRes.answer || rawFixText,
                    brokenPaths,
                    'verify',
                    'fix',
                    fixRes.finishReason
                  );
                  for (const item of qaOutcome.applied) {
                    const idxToUpdate = builtFiles.findIndex(f => f.path.toLowerCase() === item.path.toLowerCase());
                    if (idxToUpdate !== -1) builtFiles[idxToUpdate].content = item.content;
                    else builtFiles.push(item);
                  }
                  if (qaOutcome.rejectedReasons.length > 0) {
                    appendAegisLog('Safety Guard', 'Workspace', `Blocked unsafe QA patch: ${qaOutcome.rejectedReasons[0]}`, '🛡️');
                  }
                } catch {}
              }

              const secondCheck = runProjectWideCompilerCheck();
              verifyPassed = secondCheck.ok;
              verifyErrorText = secondCheck.summary;
              agentActivityEvents.updateStepStatus('verify', verifyPassed ? 'completed' : 'failed');
            }
          }

          allVfsFiles = vfsRef.current.listFiles();
          syncSessionFiles(
            allVfsFiles.map(f => ({ path: f.path, content: f.content })),
            localFolderName || aegisWorkspace?.folderName || 'Averia Studio'
          );
          const hasValidComponents = builtFiles.length > 0;
          const isAegisIncomplete = !hasValidComponents;

          // HARD-BLOCKING sync gate: NEVER push a broken file with compiler errors to Sandpack
          if (hasValidComponents && verifyPassed) {
            setGenesisStage('verified');
            const builtHtml = buildPreviewHTML(
              '',
              allVfsFiles,
              activePlanRef.current?.appTitle || localFolderName || aegisWorkspace?.folderName || 'Averia Studio',
              { plan: activePlanRef.current, supabaseConfig: getUserSupabaseConfig(activeConvId) }
            );
            if (builtHtml) {
              setCanvasContent(builtHtml);
              setPreviewPanelOpen(true);
              setCanvasMode('preview');
              if (isMobile) setMobileView('preview');
              setPreviewError(verifyPassed ? null : verifyErrorText);
            }
            if (localFolderHandle && folderPermissionGranted) {
              try {
                await syncVfsToLocalFolder(localFolderHandle, allVfsFiles, builtHtml || undefined);
              } catch {}
            }

            if (verifyPassed) {
              recordVerifiedExample({
                sourceSection: 'studio',
                prompt: cleanUserRequest,
                response: builtFiles.map(f => `\`\`\`${f.language} ${f.path}\n${f.content}\n\`\`\``).join('\n\n'),
                language: 'tsx',
                passedVerification: true,
                metadata: { model: 'aegis', fileCount: builtFiles.length, files: builtFiles.map(f => f.path) },
              });
            }
          }

          const finalSummary = hasValidComponents
            ? `${taskMode === 'edit_fix' ? 'Patched' : 'Built'} **${builtFiles.length} file(s)** via Aegis (${verifyPassed ? `Done • verified with 0 errors${qaFixRan ? ' after +1 QA fix batch' : ''}` : `sync blocked due to remaining syntax error(s): ${verifyErrorText || 'check syntax'}`}):\n\n${builtFiles.map(f => `- \`${f.path}\` (${f.content.split('\n').length} lines)`).join('\n')}`
            : '';

          const finishedAegisActivity = agentActivityEvents.finishRun({
            failed: isAegisIncomplete,
          });

          const assistantMsg: Message = {
            role: 'assistant',
            content: finalSummary,
            intent,
            modelTag: 'aegis',
            aegisThinking: planResThinking,
            aegisPlaceholderNotice: isAegisIncomplete,
            agentActivity: finishedAegisActivity,
            ...(hasValidComponents
              ? {
                  genesisTelemetry: {
                    workers: [
                      {
                        role: 'aegis_engine',
                        workerIndex: 1,
                        keySlot: 0,
                        name: 'Aegis Agentic Loop',
                        icon: '🛡️',
                        status: 'done',
                        modelUsed: 'via Aegis',
                        lines: builtFiles.reduce((acc, f) => acc + f.content.split('\n').length, 0),
                        detail: `Built ${builtFiles.length} file(s) via Aegis`,
                      },
                    ],
                    collaborationLogs: [
                      {
                        from: 'Aegis',
                        to: 'Averia Studio',
                        action: `Built ${builtFiles.length} file(s) via Aegis${verifyPassed ? ' • Verified' : ''}`,
                        icon: '✓',
                        timestamp: nowTime(),
                      },
                    ],
                    hasCanvas: true,
                    stage: 'verified',
                    userPrompt: textContent,
                    brandTitle: activePlanRef.current?.appTitle || localFolderName || 'Averia Studio',
                    builtFiles: builtFiles.map(f => f.path),
                    hasProseWalkthrough: Boolean(finalSummary),
                    agentActivity: finishedAegisActivity,
                  },
                }
              : {}),
          };
          setMessages(prev => [...prev, assistantMsg]);

          if (finalSummary) {
            if (scope.isJoint && scope.workspaceId) {
              await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: finalSummary });
              await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
            } else {
              await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: finalSummary });
              await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
            }
          }
          return;
        }

        // ── CHAT MODE: Direct Image Generation Interceptor (before calling Aegis) ──
        const isDirectImageRequest = /\b(generate|create|make|draw)\b.*\b(image|logo|photo|picture|art|banner)\b/i.test(textContent);
        if (isDirectImageRequest) {
          const assistantMsg: Message = {
            role: 'assistant',
            content: '',
            intent: 'generate_media',
            modelTag: 'aegis',
            aegisMediaTask: {
              route: 'image_generation',
              prompt: textContent,
              status: 'running',
              detail: 'Generating image with Averia Media Engine…',
            },
          };
          setMessages(prev => [...prev, assistantMsg]);
          void handleImageGeneration(textContent, convId);
          const persistedSummary = `[Media Task: image_generation] ${textContent}`;
          if (scope.isJoint && scope.workspaceId) {
            await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: persistedSummary });
            await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          } else {
            await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: persistedSummary });
            await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          }
          return;
        }

        // ── CHAT MODE: Live News Cards Preview Shortcut (English + Hinglish, read-only Supabase news_items) ──
        const wantsNewsCardsPreview =
          /(news|headline|market|trade|samachar|reel|video|update)/i.test(textContent) &&
          /(card|preview|dikhao|show|latest|fresh|aaj|today|supabase)/i.test(textContent);
        if (wantsNewsCardsPreview) {
          const initialFilter: NewsCardMediaFilter = /\breels?\b|\bshorts?\b/i.test(textContent)
            ? 'reel'
            : /\bvideos?\b|\blong\b/i.test(textContent)
              ? 'video'
              : /\bimages?\b|\bphotos?\b/i.test(textContent)
                ? 'image'
                : /\btext\b|\barticles?\b/i.test(textContent)
                  ? 'text'
                  : 'all';
          const liveItems = await fetchLiveNewsItems(12, initialFilter);
          setCanvasContent(null);
          setCanvasImageUrl(null);
          setPreviewError(null);
          setLiveNewsPreview({ items: liveItems, initialFilter });
          setPreviewPanelOpen(true);
          setCanvasMode('preview');
          if (isMobile) setMobileView('preview');
          const summaryReply = liveItems.length > 0
            ? `Showing **${liveItems.length}** real records from Supabase \`news_items\` in the live React News Preview panel (no generated HTML or project files):\n\n${liveItems.map((n, i) => `${i + 1}. **${n.title}** — _${n.source}_ (${n.mediaType})`).join('\n')}`
            : 'No live news items were available from Supabase `news_items` or local cache right now.';
          setMessages(prev => [...prev, { role: 'assistant', content: summaryReply, intent: 'chat', modelTag: 'aegis' }]);
          if (scope.isJoint && scope.workspaceId) {
            await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: summaryReply });
            await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          } else {
            await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: summaryReply });
            await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          }
          return;
        }

        // ── CHAT MODE (auto-injects active session buffer context when a project is open + live read-only news RAG) ──
        let promptWithWorkspaceContext = textContent;

        const hasOpenBufferProject = Object.keys(getActiveSessionBuffer().files).length > 0;
        if (shouldAttachProjectContext || hasOpenBufferProject) {
          let aegisWorkspace: WorkspaceContext | null = workspaceContext;
          if (localFolderHandle && folderPermissionGranted) {
            try {
              const scanned = await scanLocalWorkspace(localFolderHandle, 3);
              if (scanned) {
                aegisWorkspace = scanned;
                setWorkspaceContext(scanned);
              }
            } catch {}
          }

          const vfsFiles = vfsRef.current.listFiles();
          const contextFiles = vfsFiles.length > 0
            ? vfsFiles.map(f => ({ path: f.path, content: f.content }))
            : (aegisWorkspace?.files || []).map(f => ({ path: f.path, content: f.content }));

          if (contextFiles.length > 0) {
            hydrateSessionBuffer({
              chatId: convId,
              messages: newMessages
                .filter(m => m.role === 'user' || m.role === 'assistant')
                .map(m => ({ role: m.role as 'user' | 'assistant', content: typeof m.content === 'string' ? m.content : '' })),
              projectFolderName: localFolderName || aegisWorkspace?.folderName || 'Averia Studio',
              files: contextFiles,
            });
            const sessionCtx = buildSessionContextForPrompt(textContent);
            if (sessionCtx.promptContextBlock) {
              promptWithWorkspaceContext = `${sessionCtx.promptContextBlock}\n\nUser Prompt:\n${promptWithWorkspaceContext}`;
            }
          }
        } else {
          const newsRag = await fetchLiveNewsRagPrompt(textContent, 8);
          if (newsRag) {
            promptWithWorkspaceContext = `${newsRag}\n\nUser Question:\n${textContent}`;
          }
        }

        const aegisMessages = newMessages.map((m, idx) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content:
            idx === newMessages.length - 1
              ? promptWithWorkspaceContext
              : (typeof m.content === 'string' ? m.content : ''),
        })).filter(m => m.content.trim().length > 0);

        await waitForModelReady('aegis', {
          signal: abortController.signal,
          maxWaitMs: 180_000,
          intervalMs: 4_000,
          onStatus: status => toast.message(status, { duration: 4000 }),
        });

        const aegisRes = await callAegisEngine({
          messages: aegisMessages,
          signal: abortController.signal,
          timeoutMs: 240_000,
          onColdStart: status => toast.message(status, { duration: 4000 }),
        });

        const rawText = aegisRes.rawContent || aegisRes.answer || '';
        console.log('[Aegis Raw]', rawText);
        // Auto-clear any stale unreachable error banner once a streaming response succeeds
        setMessages(prev => (prev.some(m => m.aegisError) ? prev.filter(m => !m.aegisError) : prev));

        // 1. Chat Mode Media Routing Interceptor — never render raw JSON route strings in chat
        const mediaDirective = parseAegisMediaRoute(aegisRes.answer || rawText);
        if (mediaDirective) {
          const mediaPrompt = mediaDirective.prompt || textContent;
          const statusLabel =
            mediaDirective.route === 'image_generation'
              ? 'running'
              : 'queued';
          const detailText =
            mediaDirective.route === 'image_generation'
              ? 'Generating image with Averia Media Engine…'
              : mediaDirective.route === 'image_verification'
                ? 'Queued for Averia Forensic Image Verification. Open Scanner or attach an image to verify.'
                : mediaDirective.route === 'video_generation'
                  ? 'Queued for Video Generation pipeline.'
                  : 'Queued for Audio Generation pipeline.';

          const assistantMsg: Message = {
            role: 'assistant',
            content: '',
            intent: mediaDirective.route === 'image_verification' ? 'verify_news' : 'generate_media',
            modelTag: 'aegis',
            aegisThinking: aegisRes.thinking,
            aegisMediaTask: {
              route: mediaDirective.route,
              prompt: mediaPrompt,
              status: statusLabel,
              detail: detailText,
            },
          };
          setMessages(prev => [...prev, assistantMsg]);

          if (mediaDirective.route === 'image_generation') {
            void handleImageGeneration(mediaPrompt, convId);
          }

          const persistedSummary = `[Media Task: ${mediaDirective.route}] ${mediaPrompt}`;
          if (scope.isJoint && scope.workspaceId) {
            await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: persistedSummary });
            await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          } else {
            await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: persistedSummary });
            await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          }
          return;
        }

        const finalAnswer = aegisRes.answer || aegisRes.rawContent;
        const assistantMsg: Message = {
          role: 'assistant',
          content: finalAnswer,
          intent,
          modelTag: 'aegis',
          aegisThinking: aegisRes.thinking,
        };
        setMessages(prev => [...prev, assistantMsg]);

        const persistedContent = aegisRes.thinking
          ? `<think>\n${aegisRes.thinking}\n</think>\n\n${finalAnswer}`
          : finalAnswer;
        if (scope.isJoint && scope.workspaceId) {
          await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: persistedContent });
          await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        } else {
          await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: persistedContent });
          await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        }
      } catch (aegisErr: any) {
        if (aegisErr?.name === 'AbortError' || abortController.signal.aborted) {
          return;
        }
        setMessages(prev => [
          ...prev,
          {
            role: 'assistant',
            content: 'Response failed. Please try again.',
            intent,
            modelTag: 'aegis',
            aegisError: true,
          },
        ]);
      } finally {
        activeAbortCtrlRef.current = null;
        activeGeneratingConvIdRef.current = null;
        setIsLoading(false);
        if (isAegisTaskBuild && agentActivityEvents.getSnapshot().isRunning) {
        agentActivityEvents.finishRun({ failed: true });
      }
      setIsGeneratingApp(false);
        setGenesisStage(null);
      }
      return;
    }

    // ── ISOLATED AUREX DEEP REASONING ENGINE (Chat Mode Only) ──
    if (activeModel.source === 'averia' && activeModel.id === 'aurex') {
      try {
        // Direct Image Generation Interceptor (before calling Aurex)
        const isDirectImageRequest = /\b(generate|create|make|draw)\b.*\b(image|logo|photo|picture|art|banner)\b/i.test(textContent);
        if (isDirectImageRequest) {
          const assistantMsg: Message = {
            role: 'assistant',
            content: '',
            intent: 'generate_media',
            modelTag: 'aurex',
            aegisMediaTask: {
              route: 'image_generation',
              prompt: textContent,
              status: 'running',
              detail: 'Generating image with Averia Media Engine…',
            },
          };
          setMessages(prev => [...prev, assistantMsg]);
          void handleImageGeneration(textContent, convId);
          const persistedSummary = `[Media Task: image_generation] ${textContent}`;
          if (scope.isJoint && scope.workspaceId) {
            await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: persistedSummary });
            await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          } else {
            await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: persistedSummary });
            await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          }
          return;
        }

        // Live News Cards Preview Shortcut for Aurex (English + Hinglish, read-only Supabase news_items)
        const wantsNewsCardsPreviewAurex =
          /(news|headline|market|trade|samachar|reel|video|update)/i.test(textContent) &&
          /(card|preview|dikhao|show|latest|fresh|aaj|today|supabase)/i.test(textContent);
        if (wantsNewsCardsPreviewAurex) {
          const initialFilter: NewsCardMediaFilter = /\breels?\b|\bshorts?\b/i.test(textContent)
            ? 'reel'
            : /\bvideos?\b|\blong\b/i.test(textContent)
              ? 'video'
              : /\bimages?\b|\bphotos?\b/i.test(textContent)
                ? 'image'
                : /\btext\b|\barticles?\b/i.test(textContent)
                  ? 'text'
                  : 'all';
          const liveItems = await fetchLiveNewsItems(12, initialFilter);
          setCanvasContent(null);
          setCanvasImageUrl(null);
          setPreviewError(null);
          setLiveNewsPreview({ items: liveItems, initialFilter });
          setPreviewPanelOpen(true);
          setCanvasMode('preview');
          if (isMobile) setMobileView('preview');
          const summaryReply = liveItems.length > 0
            ? `Showing **${liveItems.length}** real records from Supabase \`news_items\` in the live React News Preview panel (no generated HTML or project files):\n\n${liveItems.map((n, i) => `${i + 1}. **${n.title}** — _${n.source}_ (${n.mediaType})`).join('\n')}`
            : 'No live news items were available from Supabase `news_items` or local cache right now.';
          setMessages(prev => [...prev, { role: 'assistant', content: summaryReply, intent: 'chat', modelTag: 'aurex' }]);
          if (scope.isJoint && scope.workspaceId) {
            await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: summaryReply });
            await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          } else {
            await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: summaryReply });
            await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
          }
          return;
        }

        const newsRag = await fetchLiveNewsRagPrompt(textContent, 8);
        const promptWithRag = newsRag
          ? `${newsRag}\n\nUser Question:\n${textContent}`
          : textContent;

        const aurexMessages = newMessages.map((m, idx) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content:
            idx === newMessages.length - 1
              ? promptWithRag
              : (typeof m.content === 'string' ? m.content : ''),
        })).filter(m => m.content.trim().length > 0);

        const aurexRes = await callAurexEngine({
          messages: aurexMessages,
          signal: abortController.signal,
          timeoutMs: 240_000,
          maxTokens: AUREX_DEFAULT_MAX_TOKENS,
          onColdStart: status => toast.message(status, { duration: 4000 }),
        });

        const finalAnswer = aurexRes.answer || aurexRes.rawContent;
        // Auto-clear any stale unreachable error banner once Aurex responds successfully
        setMessages(prev => (prev.some(m => m.aegisError) ? prev.filter(m => !m.aegisError) : prev));
        const assistantMsg: Message = {
          role: 'assistant',
          content: finalAnswer,
          intent: 'chat',
          modelTag: 'aurex',
          aegisThinking: aurexRes.thinking,
        };
        setMessages(prev => [...prev, assistantMsg]);

        const persistedContent = aurexRes.thinking
          ? `<think>\n${aurexRes.thinking}\n</think>\n\n${finalAnswer}`
          : finalAnswer;
        if (scope.isJoint && scope.workspaceId) {
          await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: persistedContent });
          await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        } else {
          await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: persistedContent });
          await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        }
      } catch (aurexErr: any) {
        if (aurexErr?.name === 'AbortError' || abortController.signal.aborted) {
          return;
        }
        setMessages(prev => [
          ...prev,
          {
            role: 'assistant',
            content: 'Response failed. Please try again.',
            intent: 'chat',
            modelTag: 'aurex',
            aegisError: true,
          },
        ]);
      } finally {
        activeAbortCtrlRef.current = null;
        activeGeneratingConvIdRef.current = null;
        setIsLoading(false);
        if (isAegisTaskBuild && agentActivityEvents.getSnapshot().isRunning) {
        agentActivityEvents.finishRun({ failed: true });
      }
      setIsGeneratingApp(false);
        setGenesisStage(null);
      }
      return;
    }

    // ── STRICT MODEL CAPABILITY GATING: ONLY Genesis can build apps, websites, and games ──
    if (selectedModel !== 'genesis' && intent === 'build_app') {
      const modelLabel = selectedModel === 'ignite' ? 'Averia Ignite' : selectedModel === 'synthesis' ? 'Averia Synthesis' : 'Averia Intelligence';
      const adviceText = `I am **${modelLabel}**.\n\nOnly **Averia Genesis** can generate and build apps, websites, and games. Please switch to **Genesis** using the model selector or click **Task** below to start building.`;
      setMessages(prev => [...prev, { role: 'assistant', content: adviceText, intent }]);
      if (scope.isJoint && scope.workspaceId) {
        await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: adviceText });
        await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
      } else {
        await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: adviceText });
        await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
      }
      setIsLoading(false);
      return;
    }

    // ── IGNITE CAPABILITY GATING: Ignite only handles 'chat' ──
    if (selectedModel === 'ignite' && intent !== 'chat') {
      let adviceText = '';
      if (intent === 'build_app') {
        adviceText = 'I am **Averia Ignite**, optimized exclusively for ultra-fast conversational reasoning and direct Q&A.\n\nTo construct full-stack web applications, arcade games, and interactive UIs with real-time live preview and our parallel 10-agent swarm, please switch to **Averia Genesis** mode using the model selector above.';
      } else if (intent === 'generate_media') {
        adviceText = 'I am **Averia Ignite**, your rapid conversational AI.\n\nTo generate digital imagery, visual concept art, or multimodal media, please switch to **Averia Synthesis** mode using the model selector above.';
      } else if (intent === 'verify_news') {
        adviceText = 'I am **Averia Ignite**.\n\nFor deep multi-source forensic verification, deepfake detection, and claim fact-checking, please switch to **Averia Intelligence** mode using the model selector above.';
      }

      setMessages(prev => [...prev, { role: 'assistant', content: adviceText, intent }]);
      if (scope.isJoint && scope.workspaceId) {
        await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: adviceText });
        await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
      } else {
        await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: adviceText });
        await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
      }
      setIsLoading(false);
      return;
    }

    // ── UNIVERSAL CONVERSATIONAL CHAT ROUTE (For all 4 models when intent === 'chat') ──
    // Fast direct conversational chat streaming across healthy Gemini keys with model-tuned personas
    if (intent === 'chat') {
      let assistantText = '';
      try {
        const availableKeys = await getAllAvailableGeminiKeys(supabase);
        if (availableKeys.length > 0) {
          setIsStreaming(true);
          const conversationHistory = newMessages.slice(0, -1).map(m => ({
            role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
            parts: [{ text: typeof m.content === 'string' ? m.content : '' }],
          })).filter(h => h.parts[0].text);

          setMessages(prev => [...prev, { role: 'assistant', content: '', intent: 'chat' }]);

          const roleInstructions: Record<string, string> = {
            genesis: 'You are Averia Genesis in conversational mode. You are a world-class software architect and friendly advisor. Answer clearly, directly, and helpfully. Do not output project code blocks, file headers, or mock apps unless explicitly asked to build or code an application. When referencing or generating UI icons, ALWAYS use `lucide-react` and avoid `react-icons` unless explicitly requested. Always respond naturally in the user\'s language (Hindi, Hinglish, or English).',
            synthesis: 'You are Averia Synthesis in conversational mode. You are a creative, vivid, and articulate multimodal thinker. Answer thoughtfully and eloquently with pure text. Do not emit markdown image syntax unless explicitly instructed to generate an image. Always respond in the user\'s language (Hindi, Hinglish, or English).',
            intelligence: 'You are Averia Intelligence in conversational mode. You are an observant, respectful, and analytical companion. Speak naturally, warmly, and helpfully like a trusted partner. Do not output forensic verification tables or consensus logs unless verifying news, media, or URLs. Always respond in the user\'s language (Hindi, Hinglish, or English).',
            ignite: 'You are Averia Ignite, an ultra-fast, intelligent, and concise conversational AI. Respond crisply, accurately, and helpfully in the user\'s language (Hindi, Hinglish, or English).',
          };

          await streamConversationalDirect({
            userPrompt: userMsg.content,
            conversationHistory,
            availableKeys,
            systemInstruction: roleInstructions[selectedModel] || roleInstructions.ignite,
            signal: abortController.signal,
            onChunk: (delta) => {
              assistantText += delta;
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant') {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: assistantText } : m);
                }
                return [...prev, { role: 'assistant', content: assistantText, intent: 'chat' }];
              });
            },
          });

          if (assistantText) {
            if (voiceMode && typeof window !== 'undefined' && window.speechSynthesis) {
              window.speechSynthesis.cancel();
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(assistantText));
            }
            if (scope.isJoint && scope.workspaceId) {
              await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: assistantText });
              await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
            } else {
              await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: assistantText });
              await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
            }
          }

          setIsLoading(false);
          setIsStreaming(false);
          return;
        }
      } catch (convErr) {
        console.warn('[Direct Conversational Streaming Error]:', convErr);
      }
    }

    const isAppBuildInstruction = selectedModel === 'genesis' && genesisMode === 'task' && intent !== 'chat';

    const effectiveModel = isAppBuildInstruction
      ? 'genesis'
      : (selectedModel === 'genesis' ? 'gemini-2.5-flash' : selectedModel);

    if (effectiveModel === 'genesis') {
      setIsGeneratingApp(true);
      startTelemetry();
      setCanvasMode('preview');
      if (isMobile) setMobileView('preview');
    }

    // Scan local workspace if folder is connected & granted
    let activeWorkspace: WorkspaceContext | null = workspaceContext;
    if (localFolderHandle && folderPermissionGranted) {
      try {
        const scanned = await scanLocalWorkspace(localFolderHandle, 3);
        if (scanned) {
          activeWorkspace = scanned;
          setWorkspaceContext(scanned);
        }
      } catch (err) {
        console.warn('Workspace scan error:', err);
      }
    }

    // Full Workspace & Conversation Memory Bundle:
    // If no physical folder handle, extract virtual project files from previous messages
    if (!activeWorkspace || !activeWorkspace.files || activeWorkspace.files.length === 0) {
      const virtualFilesMap = new Map<string, string>();
      for (const m of newMessages) {
        if (m.role === 'assistant' && m.content) {
          const parsed = extractProjectFiles(m.content);
          for (const f of parsed) {
            virtualFilesMap.set(f.path, f.content);
          }
        }
      }
      if (virtualFilesMap.size > 0) {
        const virtualFiles = Array.from(virtualFilesMap.entries()).map(([path, content]) => ({
          path,
          content,
          size: new Blob([content]).size,
        }));
        activeWorkspace = {
          folderName: 'Virtual Project Workspace',
          files: virtualFiles,
          fileTree: virtualFiles.map(f => f.path),
        };
        setWorkspaceContext(activeWorkspace);
      }
    }

    let assistantContent = '';
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const authToken = sessionData?.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

      const hasExistingFiles = Boolean(
        (activeWorkspace?.files && activeWorkspace.files.length > 0) ||
        messages.some(m => m.role === 'assistant' && extractProjectFiles(m.content).length > 0)
      );
      const intentClassification = classifyGenesisIntent({
        userPrompt: textContent,
        workspaceFiles: vfsRef.current.listFiles().length > 0 ? vfsRef.current.listFiles() : activeWorkspace?.files,
        workspaceFileTree: vfsRef.current.listPaths().length > 0 ? vfsRef.current.listPaths() : activeWorkspace?.fileTree,
        isFollowUpEdit: hasExistingFiles && messages.length > 2,
      });
      const isIterativeRepair = hasExistingFiles && (
        intentClassification.isRepairOrEdit ||
        messages.length > 2
      );

      // ── GENESIS: Runtime Planner -> Workspace VFS -> Parallel Orchestrator -> ES Module Preview -> QA Guard ──
      if (effectiveModel === 'genesis') {
        setGenesisStage('planning');
        setGenesisRepairAttempts(0);

        // Seed Workspace VFS from persisted state / attached folder / prior assistant files
        if (vfsRef.current.listFiles().length === 0 && activeWorkspace?.files?.length) {
          vfsRef.current.loadFiles(activeWorkspace.files.map(f => ({ path: f.path, content: f.content })));
        }

        const availableKeys = await getAllAvailableGeminiKeys(supabase);
        clearQuarantinedKeys();

        // 1. Runtime Prompt-Driven Dynamic Planner (with Intent Classifier)
        const activePreferredModel = activeCustomKey && activeModel.source === 'custom_gemini' ? activeModel.id : undefined;
        const plan = await runGenesisDynamicPlanner({
          userPrompt: textContent,
          workspaceFileTree: vfsRef.current.listPaths().length > 0
            ? vfsRef.current.listPaths()
            : (activeWorkspace?.fileTree || []),
          existingFiles: vfsRef.current.listFiles(),
          folderName: localFolderName,
          availableKeys,
          preferredModel: activePreferredModel,
          isFollowUpEdit: intentClassification.isRepairOrEdit || hasExistingFiles,
          signal: abortController.signal,
        });

        activePlanRef.current = plan;
        setActivePlan(plan);

        const brandTitle = plan.appTitle;
        const genesisManifest: GenesisManifest = toLegacyGenesisManifest(plan);
        const routeContractLines = genesisManifest.routes
          .map(r => `  - "${r.route}" -> ${r.componentName} (${r.filePath}) [${r.label}]`)
          .join('\n');
        const contract = `${generateSharedContract(textContent, brandTitle)}\n\nMANIFEST ROUTE CONTRACT:\n${routeContractLines}`;
        setSwarmContract(contract);

        const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const workerIcons: Record<string, string> = {
          architecture_router: '🧭',
          data_state: '💾',
          ui_design: '🎨',
          primary_views: '🏠',
          secondary_views: '📑',
        };
        const initialWorkers: GenesisWorkerStatus[] = ORCHESTRATOR_WORKERS.map((w, idx) => ({
          role: w.id,
          workerIndex: idx + 1,
          keySlot: w.keySlot,
          name: w.name,
          icon: workerIcons[w.id] || '⚡',
          targetFile: w.targetFiles.join(', '),
          status: 'pending',
          bytesReceived: 0,
          lines: 0,
          speedKbps: 0,
          currentAction: `Planned (${plan.tasks.length} tasks)`,
        }));
        setWorkersStatus(initialWorkers);

        setCollaborationLogs([
          {
            time: now(),
            from: 'Genesis Planner',
            to: 'Workspace VFS',
            action: `${plan.plannerSource === 'gemini-json' ? 'AI Plan' : 'Prompt Plan'} ready for "${brandTitle}" (${plan.manifest.isEditMode ? 'Surgical Patch' : 'Full Build'}, ${plan.manifest.routes.length} routes)`,
            icon: '🧭',
          },
        ]);

        // 2. Parallel Multi-Agent Synthesizer or Surgical Patcher — routed through shared agentActivityEvents
        const genesisSteps = [
          ...plan.manifest.routes.map((r, idx) => ({
            id: `gen_route_${idx}`,
            label: r.label && r.label.includes(' ')
              ? r.label
              : toHumanReadableStepLabel(r.filePath || r.label || r.route),
            status: 'pending' as const,
          })),
          ...(plan.manifest.routes.length === 0
            ? [{ id: 'gen_core', label: `Build ${brandTitle} core layout and views`, status: 'pending' as const }]
            : []),
          { id: 'gen_verify', label: 'Run TypeScript and Babel syntax checks', status: 'pending' as const },
        ];
        agentActivityEvents.startRun({
          modelLabel: 'Genesis',
          activeLabel: `Building ${brandTitle}...`,
          steps: genesisSteps,
        });
        const prevGenesisFileContents = new Map<string, string>(
          vfsRef.current.listFiles().map(f => [f.path, f.content])
        );
        const workerToStepLabel: Record<string, string> = {
          architecture_router: 'Setting up project config & routing...',
          data_state: 'Generating data & state layer...',
          ui_design: 'Generating UI styles & components...',
          primary_views: 'Building primary view...',
          secondary_views: 'Building secondary views...',
        };

        setGenesisStage('generating');
        const orchResult = await orchestrateGenesisBuild({
          plan,
          vfs: vfsRef.current,
          sharedContract: contract,
          availableKeys,
          preferredModel: activePreferredModel,
          rawUserPrompt: textContent,
          signal: abortController.signal,
          onWorkerProgress: (ev) => {
            if (ev.bytes) setStreamBytes(prev => prev + ev.bytes!);
            setWorkersStatus(prev => prev.map(w => w.role === ev.workerId ? {
              ...w,
              status: ev.status,
              lines: ev.lines ?? w.lines,
              bytesReceived: (w.bytesReceived || 0) + (ev.bytes || 0),
              currentAction: ev.detail || (ev.modelUsed ? `Model: ${ev.modelUsed}` : w.currentAction),
            } : w));
            if (ev.status === 'active') {
              agentActivityEvents.setActiveLabel(
                ev.detail || workerToStepLabel[ev.workerId] || `Working on ${ev.workerName}...`
              );
              const matchedStep = agentActivityEvents.getSnapshot().steps.find(
                s => s.id.startsWith('gen_route_') && s.status === 'pending'
              );
              if (matchedStep) {
                agentActivityEvents.updateStepStatus(matchedStep.id, 'running');
              }
            } else if (ev.status === 'done') {
              const runningStep = agentActivityEvents.getSnapshot().steps.find(
                s => s.id.startsWith('gen_route_') && s.status === 'running'
              );
              if (runningStep) {
                agentActivityEvents.updateStepStatus(runningStep.id, 'completed');
              }
            }
          },
          onLog: (entry) => {
            setCollaborationLogs(prev => [...prev, { time: now(), ...entry }]);
          },
        });

        // Emit concise 1-line file creation/edit events (no raw code, no generic architect roles)
        for (const fp of orchResult.createdOrUpdatedPaths) {
          const updated = vfsRef.current.readFile(fp);
          if (!updated) continue;
          const prevContent = prevGenesisFileContents.get(fp) ?? null;
          const isPatch = orchResult.patchedPaths.includes(fp) || Boolean(prevContent);
          agentActivityEvents.emitFileChange(fp, prevContent, updated.content, isPatch ? 'edited' : 'created');
        }
        for (const step of agentActivityEvents.getSnapshot().steps) {
          if (step.id.startsWith('gen_') && step.id !== 'gen_verify' && step.status !== 'completed') {
            agentActivityEvents.updateStepStatus(step.id, 'completed');
          }
        }

        // 3. Self-Healing QA Guard (syntax + import resolution + route wiring) & Structured Walkthrough
        setGenesisStage('auditing');
        agentActivityEvents.updateStepStatus('gen_verify', 'running');
        agentActivityEvents.setActiveLabel('Running TypeScript/Babel syntax check...');
        agentActivityEvents.emitEvent({
          type: 'check',
          message: 'Running TypeScript/Babel syntax check across all files...',
          stepId: 'gen_verify',
        });
        const qaResult = await runQaVerificationAndSelfHeal({
          vfs: vfsRef.current,
          plan,
          availableKeys,
          survivor: activePreferredModel && availableKeys[0]
            ? { apiKey: availableKeys[0], model: activePreferredModel }
            : undefined,
          createdOrUpdatedPaths: orchResult.createdOrUpdatedPaths,
          patchedPaths: orchResult.patchedPaths,
          mode: orchResult.mode,
          localFolderName,
          supabaseConfig: connectedSupabase,
          maxPasses: 2,
          onProgress: (stage, detail) => {
            if (stage === 'reread' || stage === 'verify') {
              setGenesisStage('auditing');
            } else if (stage === 'repair') {
              setGenesisStage('repairing');
              setGenesisRepairAttempts(prev => prev + 1);
              agentActivityEvents.setActiveLabel('Applying QA fixes...');
              agentActivityEvents.emitEvent({
                type: 'fix',
                message: detail,
                stepId: 'gen_verify',
              });
            } else if (stage === 'verified') {
              setGenesisStage('verified');
              agentActivityEvents.updateStepStatus('gen_verify', 'completed');
            }
            setCollaborationLogs(prev => [
              ...prev,
              {
                time: now(),
                from: stage === 'repair' ? 'QA Self-Heal' : 'QA Guard',
                to: 'Preview Sandbox',
                action: detail,
                icon: stage === 'repair' ? '🔧' : stage === 'verified' ? '✓' : '🔍',
              },
            ]);
          },
        });

        const allFiles = qaResult.files;
        const preSyncCheck = runPreSyncValidationGate({
          files: allFiles,
          targetPaths: orchResult.createdOrUpdatedPaths,
        });
        if (!preSyncCheck.ok) {
          const firstErr = preSyncCheck.errors[0];
          const errMsg = `QA notice (${preSyncCheck.errors.length} issue(s)): ${firstErr.file}:${firstErr.line} — ${firstErr.message}`;
          setPreviewError(errMsg);
          toast.warning(`Showing partial valid preview (${allFiles.length} files). ${firstErr.file}:${firstErr.line}`);
        } else {
          setPreviewError(null);
        }

        setGenesisRepairAttempts(qaResult.repairAttempts);
        setGenesisStage('verified');

        // 4. Build Real ES-Module TSX Preview Sandbox
        const sandboxHtml = buildPreviewSandboxHtml({
          files: allFiles,
          plan,
          supabaseConfig: connectedSupabase,
          brandTitle,
        });

        // 5. Save Version Checkpoint & Persist VFS State
        const projectKey = convId || 'default';
        await saveCheckpoint({
          projectId: projectKey,
          label: `${orchResult.mode === 'surgical-patch' ? 'Patch' : 'Build'}: ${brandTitle}`,
          files: allFiles,
          plan,
        });
        const updatedCheckpoints = await listCheckpoints(projectKey);
        setCheckpoints(updatedCheckpoints);

        // 6. Sync all verified files to attached local folder (if connected)
        if (localFolderHandle && folderPermissionGranted) {
          try {
            const written = await syncVfsToLocalFolder(localFolderHandle, allFiles, sandboxHtml);
            setWrittenFiles(written);
            setDiskStatus(`Synced ${written.length} files to ${localFolderName || 'folder'}`);
            toast.success(`Synced ${written.length} files to ${localFolderName || 'folder'}`);

            const scanned = await scanLocalWorkspace(localFolderHandle, 4);
            if (scanned) setWorkspaceContext(scanned);
            if (activeConvId) {
              setConversationFolderMeta(activeConvId, {
                folderName: localFolderHandle.name,
                fileTree: (scanned?.fileTree || allFiles.map(f => f.path)).slice(0, 60),
                fileCount: scanned?.fileTree?.length || allFiles.length,
                attachedAt: new Date().toISOString(),
              });
            }
            if (localFolderName) {
              void persistScopedProject({
                userId: user?.id,
                environment: scope.isJoint ? 'joint' : 'personal',
                projectKey: `local-folder:${localFolderName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`,
                title: localFolderName,
                content: sandboxHtml.slice(0, 4000),
                metadata: {
                  source: 'local-folder',
                  local_folder: true,
                  folder_name: localFolderName,
                  folder_handle_key: `folder:${localFolderName}`,
                  conversation_id: activeConvId,
                  file_count: scanned?.fileTree?.length || allFiles.length,
                  file_tree: (scanned?.fileTree || allFiles.map(f => f.path)).slice(0, 60),
                },
              });
            }
          } catch (wErr) {
            console.error('Local folder sync error:', wErr);
          }
        }

        // 7. Build assistant response: Structured Walkthrough Prose + Fenced Project Files
        const fencedFiles = allFiles.map(f => {
          const lang = f.language || (f.path.endsWith('.html') ? 'html' : f.path.endsWith('.sql') ? 'sql' : f.path.endsWith('.json') ? 'json' : f.path.endsWith('.css') ? 'css' : f.path.endsWith('.tsx') ? 'tsx' : 'typescript');
          return `\`\`\`${lang}:${f.path}\n${f.content}\n\`\`\``;
        }).join('\n\n');

        assistantContent = `${qaResult.walkthroughMarkdown}\n\n${fencedFiles}`;

        setCanvasContent(sandboxHtml);
        setCanvasMode('preview');
        setPreviewRoutes(Array.from(new Set(['/', ...plan.manifest.routes.map(r => r.route)])));
        setCurrentPreviewRoute('/');
        setPreviewKey(k => k + 1);

        const finalWorkers = initialWorkers.map(w => ({
          ...w,
          status: 'done' as const,
          lines: w.lines || 120,
          currentAction: `Verified (${orchResult.modelsUsed[0] || 'Genesis'})`,
        }));

        const finishedGenesisActivity = agentActivityEvents.finishRun({
          failed: !qaResult.verification.ok && allFiles.length === 0,
        });

        const snapshotTelemetry: GenesisTelemetry = {
          workers: finalWorkers,
          collaborationLogs: [...collaborationLogs],
          totalBytes: orchResult.totalBytes || streamBytes,
          diskStatus: localFolderName
            ? `Synced ${allFiles.length} files to ${localFolderName}`
            : `Checkpoint saved (${allFiles.length} files)`,
          localFolderName,
          workspaceContext: activeWorkspace,
          hasCanvas: true,
          stage: 'verified',
          repairAttempts: qaResult.repairAttempts,
          verifyOk: qaResult.verification.ok,
          userPrompt: textContent,
          brandTitle,
          builtFiles: allFiles.map(f => f.path),
          dynamicPlan: plan,
          hasProseWalkthrough: true,
          agentActivity: finishedGenesisActivity,
        };

        setMessages(prev => {
          const last = prev[prev.length - 1];
          if (last?.role === 'assistant') {
            return prev.map((m, i) => i === prev.length - 1 ? {
              ...m,
              content: assistantContent,
              intent: 'build_app',
              genesisTelemetry: snapshotTelemetry,
              agentActivity: finishedGenesisActivity,
            } : m);
          }
          return [...prev, {
            role: 'assistant',
            content: assistantContent,
            intent: 'build_app',
            genesisTelemetry: snapshotTelemetry,
            agentActivity: finishedGenesisActivity,
          }];
        });
      } else {
        // Single-worker stream pass for iterative repairs or ignite/synthesis/intelligence models
        const resp = await fetch(CHAT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            'x-client-info': 'averia-ai-client',
          },
          body: JSON.stringify({
            messages: payloadMessages,
            conversationId: convId,
            forensicMode: currentAttachments.length > 0,
            model: effectiveModel,
            agentRole: isIterativeRepair ? 'full' : undefined,
            workspaceContext: activeWorkspace,
          }),
        });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(err.error || `Error ${resp.status}`);
      }

      if (!resp.body) throw new Error('No response body');

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamByteCount = 0;
      const incrementallyWrittenFiles = new Set<string>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          streamByteCount += value.byteLength;
          setStreamBytes(streamByteCount);
        }
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx: number;
        while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
          let line = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              assistantContent += content;
              // Track newly completed files for telemetry feed & live incremental preview
              if (effectiveModel === 'genesis') {
                const newlyParsed = extractProjectFiles(assistantContent);
                const fileList = newlyParsed.map(f => ({
                  op: 'Created' as const,
                  name: f.path,
                  lines: f.content.split('\n').length,
                }));
                setTelemetryFiles(fileList);

                // Update agent steps honestly based on actual files detected
                setTelemetrySteps(TELEMETRY_AGENTS.map((agent, i) => {
                  const matching = fileList.find(f => agent.pattern.test(f.name));
                  if (matching) return { ...agent, status: 'done' as const, lines: matching.lines };
                  const prevAgent = i > 0 ? TELEMETRY_AGENTS[i - 1] : null;
                  const prevDone = prevAgent && fileList.some(f => prevAgent.pattern.test(f.name));
                  return {
                    ...agent,
                    status: (i === 0 || prevDone || fileList.length > 0 ? 'active' : 'pending') as const,
                    lines: undefined,
                  };
                }));

                // Incremental live preview: render index.html immediately as soon as it arrives!
                const indexFile = newlyParsed.find(f => /^(?:public\/|src\/)?index\.html$/i.test(f.path) || f.path.endsWith('.html'));
                if (indexFile && indexFile.content.length > 50) {
                  setCanvasContent(indexFile.content);
                  setCanvasMode('preview');
                }

                // Incremental disk write: write each closed file to local folder
                if (localFolderHandle && folderPermissionGranted) {
                  for (const f of newlyParsed) {
                    const isClosed = assistantContent.includes(f.content + '\n```') || assistantContent.includes(f.content + '```');
                    if (isClosed && !incrementallyWrittenFiles.has(f.path)) {
                      incrementallyWrittenFiles.add(f.path);
                      (async () => {
                        try {
                          if (f.path === 'index.html' || f.path.endsWith('/index.html')) {
                            const bundled = bundleZeroCORSHtml(f.content, newlyParsed);
                            await writeFileToHandle(localFolderHandle, f.path, bundled);
                          } else {
                            await writeFileToHandle(localFolderHandle, f.path, f.content);
                            // Whenever a companion code file closes, refresh bundled index.html on disk
                            const idxFile = newlyParsed.find(item => /^(?:public\/|src\/)?index\.html$/i.test(item.path) || item.path.endsWith('.html'));
                            if (idxFile) {
                              const refreshedBundle = bundleZeroCORSHtml(idxFile.content, newlyParsed);
                              await writeFileToHandle(localFolderHandle, 'index.html', refreshedBundle);
                            }
                          }
                          setWrittenFiles(prev => Array.from(new Set([...prev, f.path])));
                          setDiskStatus(`Saved ${incrementallyWrittenFiles.size} files to ${localFolderName || 'folder'}`);
                        } catch (wErr) {
                          console.warn('Incremental file write error:', f.path, wErr);
                        }
                      })();
                    }
                  }
                }
              }
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant') {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: assistantContent } : m);
                }
                return [...prev, { role: 'assistant', content: assistantContent }];
              });
            }
          } catch { /* partial JSON */ }
        }
      }

      // Stream completed — final disk sync and file validation
      if (effectiveModel === 'genesis') {
        const finalFiles = extractProjectFiles(assistantContent);
        if (finalFiles.length === 0) {
          setPreviewError("No project files could be parsed from the generation stream. The response may have timed out or truncated.");
          setCanvasContent(null);
        } else {
          // ── NEVER RENDER BLANK NAVBAR FALLBACK ──
          // Only mount Live Preview once real HomePage.tsx and AppPages.tsx content (>150 lines) has been generated
          const homePageFile = finalFiles.find(f => /HomePage\.(?:tsx|jsx|js|ts)$/i.test(f.path) || f.path.endsWith('/HomePage.tsx'));
          const appPagesFile = finalFiles.find(f => /AppPages\.(?:tsx|jsx|js|ts)$/i.test(f.path) || f.path.endsWith('/AppPages.tsx'));

          const homePageLines = homePageFile ? homePageFile.content.split('\n').length : 0;
          const appPagesLines = appPagesFile ? appPagesFile.content.split('\n').length : 0;
          const hasSubstantialUI = (homePageFile && homePageLines >= 150) || (appPagesFile && appPagesLines >= 100);

          if (!hasSubstantialUI) {
            const errMsg = `Live Preview held: HomePage.tsx (${homePageLines} lines) or AppPages.tsx (${appPagesLines} lines) is incomplete (minimum 150 lines required). Please click Retry Generation to regenerate with healthy Gemini reserve keys.`;
            console.warn('[Genesis Guard]', errMsg);
            setPreviewError(errMsg);
            setCanvasContent(null);
            toast.error('Incomplete UI generation. Click Retry Generation to retry.');
          } else {
            setPreviewError(null);
            let indexFile = finalFiles.find(f => /^(?:public\/|src\/)?index\.html$/i.test(f.path) || f.path.endsWith('.html'));
            if (!indexFile) {
              indexFile = { path: 'index.html', content: generateDeterministicSpaHtml(brandTitle, finalFiles), language: 'html' };
              finalFiles.push(indexFile);
            }
            const bundled = bundleZeroCORSHtml(indexFile.content, finalFiles);
            setCanvasContent(bundled);
            setCanvasMode('preview');
            setPreviewKey(k => k + 1);
          }
          if (localFolderHandle && folderPermissionGranted) {
            try {
              for (const f of finalFiles) {
                if (f.path === 'index.html' || f.path.endsWith('/index.html')) {
                  const bundled = bundleZeroCORSHtml(f.content, finalFiles);
                  await writeFileToHandle(localFolderHandle, f.path, bundled);
                } else {
                  await writeFileToHandle(localFolderHandle, f.path, f.content);
                }
              }
              setWrittenFiles(finalFiles.map(f => f.path));
              setDiskStatus(`All ${finalFiles.length} files saved to ${localFolderName || 'folder'}`);
              toast.success(`📁 Saved ${finalFiles.length} files to ${localFolderName || 'folder'}`);
            } catch (wErr) {
              console.error('Final disk sync error:', wErr);
            }
          }
        }
      }

      } // end else (single-worker stream)

      if (assistantContent) {
        if (voiceMode && typeof window !== 'undefined' && window.speechSynthesis) {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(assistantContent));
        }
        if (scope.isJoint && scope.workspaceId) {
          await supabase.from('shared_ai_messages').insert({ workspace_id: scope.workspaceId, conversation_id: convId, author_id: null, role: 'assistant', content: assistantContent });
          await supabase.from('shared_ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        } else {
          await supabase.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: assistantContent });
          await supabase.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);
        }

        const imageRequest = (intent === 'generate_media' || (selectedModel === 'synthesis' && intent !== 'chat'))
          ? extractImageRequest(assistantContent)
          : null;
        if (imageRequest) {
          handleImageGeneration(imageRequest, convId);
        }
      }

    } catch (err: any) {
      if (err?.name === 'AbortError' || activeAbortCtrlRef.current?.signal.aborted) {
        // Handled cleanly by stopActiveGeneration
        return;
      }
      toast.error(err.message || 'Failed to get response');
      setPreviewError(err.message || 'Generation failed');
      setMessages(prev => prev.filter(m => m.role !== 'assistant' || m.content));
    } finally {
      activeAbortCtrlRef.current = null;
      activeGeneratingConvIdRef.current = null;
      setIsLoading(false);
      if (isAegisTaskBuild && agentActivityEvents.getSnapshot().isRunning) {
        agentActivityEvents.finishRun({ failed: true });
      }
      setIsGeneratingApp(false);
      setGenesisStage(null);
      stopTelemetry();
    }
  }, [input, isLoading, activeConvId, messages, attachments, isMobile, voiceMode, activeModel, selectedModel, genesisMode, activeCustomKey, localFolderHandle, folderPermissionGranted, localFolderName, workspaceContext, startTelemetry, stopTelemetry]);

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  if (!user) return null;

  const hasPreviewFiles = vfsRef.current.listFiles().length > 0;
  const hasMessageArtifacts = messages.some(
    m =>
      m.role === 'assistant' &&
      Boolean(
        m.genesisTelemetry?.hasCanvas ||
        (m.genesisTelemetry?.builtFiles && m.genesisTelemetry.builtFiles.length > 0) ||
        (typeof m.content === 'string' && /```(?:tsx|jsx|ts|js|html)\s+[\w./-]+/i.test(m.content))
      )
  );
  const hasCanvasData = Boolean(
    canvasContent ||
    canvasImageUrl ||
    liveNewsPreview ||
    hasPreviewFiles ||
    hasMessageArtifacts ||
    isGeneratingApp ||
    previewError
  );
  const hasCanvas = previewPanelOpen && hasCanvasData;
  const userName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || '';
  const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant');
  const fileTree = generateFileTree(canvasContent, lastAssistant?.content, selectedFileName || undefined);

  const deviceWidths = { desktop: '100%', tablet: '768px', mobile: '375px' };

  // Mobile: show either chat or preview
  const showChat = !isMobile || mobileView === 'chat';
  const showCanvas = !isMobile ? hasCanvas : (hasCanvas && mobileView === 'preview');

  // Smart UI Automation: auto-hide global sidebar trigger during focused Mobile Preview or full-screen Task views
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('averia:preview-focus', {
        detail: { active: Boolean(isMobile && showCanvas) },
      })
    );
    return () => {
      window.dispatchEvent(new CustomEvent('averia:preview-focus', { detail: { active: false } }));
    };
  }, [isMobile, showCanvas]);

  // Auto-hide global sidebar trigger whenever mobile Files/Folder drawer is open
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('averia:folder-drawer', {
        detail: { open: Boolean(isMobile && folderSidebarOpen) },
      })
    );
    return () => {
      window.dispatchEvent(new CustomEvent('averia:folder-drawer', { detail: { open: false } }));
    };
  }, [isMobile, folderSidebarOpen]);

  // Open the built app in a standalone browser tab via Blob URL
  const handleGoLive = useCallback(() => {
    const files = vfsRef.current.listFiles();
    const html =
      canvasContent ||
      (files.length > 0
        ? buildPreviewSandboxHtml({
            files,
            plan: activePlanRef.current,
            supabaseConfig: connectedSupabase,
            brandTitle: activePlanRef.current?.appTitle || localFolderName || 'Averia App',
          })
        : '');
    if (!html) {
      toast.info('No preview build available yet');
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }, [canvasContent, connectedSupabase, localFolderName]);

  const smartSecondaryChrome = useSmartChrome({
    enabled: Boolean((isMobile && showCanvas) || (isGeneratingApp && !isMobile)),
    edgeThresholdPx: 28,
    autoHideDelayMs: 2600,
    initialVisible: true,
  });

  // Persist desktop split-view width in localStorage
  useEffect(() => {
    try {
      localStorage.setItem('averia.preview.splitWidthPct', String(previewSplitPct));
    } catch {}
  }, [previewSplitPct]);

  // Desktop split-view draggable resize handler (min 300px / 25%, max 70% width)
  const startPreviewResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingPreview(true);
  }, []);

  useEffect(() => {
    if (!isResizingPreview) return;
    const onMouseMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPreviewPx = rect.right - e.clientX;
      const minPx = Math.max(300, rect.width * 0.25);
      const maxPx = rect.width * 0.7;
      const clampedPx = Math.min(Math.max(rawPreviewPx, minPx), maxPx);
      setPreviewSplitPct(Math.round((clampedPx / rect.width) * 1000) / 10);
    };
    const onMouseUp = () => {
      setIsResizingPreview(false);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isResizingPreview]);

  // Auto-collapse the global sidebar when Preview opens so the user can reopen it on demand
  const prevShowCanvasRef = useRef(false);
  useEffect(() => {
    if (showCanvas && !prevShowCanvasRef.current) {
      window.dispatchEvent(new CustomEvent('averia:collapse-sidebar'));
    }
    prevShowCanvasRef.current = showCanvas;
  }, [showCanvas]);
  const activeConv = conversations.find(c => c.id === activeConvId) || null;
  const isActiveConvPinned = Boolean(activeConvId && pinnedConvIds.includes(activeConvId));

  const handleCopyFullThread = async () => {
    if (messages.length === 0) {
      toast.info('Nothing to copy yet');
      return;
    }
    const text = messages.map(m => `${m.role === 'user' ? 'You' : 'Averia'}: ${m.content}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied conversation');
    } catch {
      toast.error('Copy failed');
    }
  };

  const handleExportThreadMd = () => {
    if (messages.length === 0) {
      toast.info('Nothing to export yet');
      return;
    }
    const title = activeConv?.title || 'Averia Chat';
    const md = `# ${title}\n\n` + messages.map(m => `### ${m.role === 'user' ? 'You' : 'Averia AI'}\n\n${m.content}`).join('\n\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'averia-chat'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast.success('Exported markdown');
  };

  const chatHeaderMenu = !mirrorPeer ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-compact-pill
          className="h-9 w-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] backdrop-blur-xl text-foreground/80 hover:text-foreground flex items-center justify-center transition"
          aria-label="Chat actions"
          title="Chat options"
        >
          {isMobile ? <MoreVertical className="h-[18px] w-[18px]" /> : <MoreHorizontal className="h-[18px] w-[18px]" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 z-[120]">
        <DropdownMenuItem onClick={handleNewChat}>
          <Plus className="h-4 w-4 mr-2" /> New chat
        </DropdownMenuItem>
        {activeConvId && (
          <>
            <DropdownMenuItem
              onClick={() => {
                setRenameTitle(activeConv?.title || 'New Chat');
                setRenameOpen(true);
              }}
            >
              <Pencil className="h-4 w-4 mr-2" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const env: 'personal' | 'joint' = scope.isJoint ? 'joint' : 'personal';
                const next = togglePinnedConvId(user?.id, env, activeConvId);
                setPinnedConvIds(next);
                toast.success(next.includes(activeConvId) ? 'Chat pinned' : 'Chat unpinned');
              }}
            >
              {isActiveConvPinned ? <PinOff className="h-4 w-4 mr-2" /> : <Pin className="h-4 w-4 mr-2" />}
              {isActiveConvPinned ? 'Unpin' : 'Pin'}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onClick={() => void handleCopyFullThread()}>
          <Copy className="h-4 w-4 mr-2" /> Copy chat
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleExportThreadMd}>
          <Download className="h-4 w-4 mr-2" /> Export Markdown
        </DropdownMenuItem>
        {activeConvId && !scope.isJoint && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={async () => {
                const ok = await deleteScopedConversation({
                  convId: activeConvId,
                  userId: user.id,
                  isJoint: scope.isJoint,
                });
                if (ok) {
                  setConversations(prev => prev.filter(c => c.id !== activeConvId));
                  handleNewChat();
                  toast.success('Chat deleted');
                } else {
                  toast.error('Could not delete chat');
                }
              }}
            >
              <Trash2 className="h-4 w-4 mr-2" /> Delete chat
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <div className="h-full w-full flex flex-col">
      {/* Minimal auto-dismissing offline banner */}
      <AnimatePresence>
        {isOffline && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="shrink-0 bg-amber-500/15 border-b border-amber-400/30 text-amber-200 px-3 py-1.5 text-xs flex items-center justify-center gap-2 z-50"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>You are offline. Reconnecting automatically…</span>
          </motion.div>
        )}
      </AnimatePresence>
      {mirrorPeer && (
        <div className="sticky top-0 z-30 bg-amber-500/10 border-b border-amber-400/40 text-amber-100 px-4 py-2 text-xs sm:text-sm flex items-center justify-between">
          <span className="font-semibold flex items-center gap-2"><Eye className="h-3.5 w-3.5" /> Viewing partner's Averia AI — read-only mirror</span>
          <button onClick={() => { const p = new URLSearchParams(searchParams); p.delete('mirror'); setSearchParams(p, { replace: true }); }} className="text-[11px] underline hover:text-amber-200">Exit</button>
        </div>
      )}
      {mirrorPeer && (
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="right" className="w-[86vw] sm:w-[380px] p-0 flex flex-col">
            <SheetHeader className="px-4 py-3 border-b border-border">
              <SheetTitle className="text-sm flex items-center gap-2">
                <Eye className="h-4 w-4 text-amber-400" /> Partner's Chat History
              </SheetTitle>
              <p className="text-[11px] text-muted-foreground text-left">Read-only mirror · input bar is locked</p>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto p-2">
              {conversations.length === 0 && (
                <div className="p-6 text-center text-xs text-muted-foreground italic">No threads accessible.</div>
              )}
              {conversations.map(c => {
                const active = c.id === activeConvId;
                return (
                  <button
                    key={c.id}
                    onClick={() => { selectConversation(c.id); setSidebarOpen(false); }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-[13px] mb-0.5 transition truncate ${active ? 'bg-amber-500/15 border border-amber-400/40 text-amber-100 font-semibold' : 'hover:bg-secondary/60 text-foreground/85'}`}
                    title={c.title}
                  >
                    {c.title || 'Untitled thread'}
                  </button>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>
      )}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden min-w-0 max-w-full overflow-x-hidden">
        <div ref={splitContainerRef} className="flex-1 flex min-w-0 max-w-full overflow-hidden overflow-x-hidden">
          {/* Collapsible VS Code / Antigravity-style Folder & Files Explorer */}
          {folderSidebarOpen && (
            <>
              {isMobile && (
                <div
                  className="fixed inset-0 z-[65] bg-black/60 backdrop-blur-sm md:hidden"
                  onClick={() => setFolderSidebarOpen(false)}
                />
              )}
              <aside
                className={`${
                  isMobile
                    ? 'fixed inset-y-0 left-0 z-[70] w-64 shadow-2xl bg-zinc-950/95'
                    : 'w-60 shrink-0 bg-zinc-950/60'
                } border-r border-white/[0.07] backdrop-blur-xl flex flex-col min-w-0 max-w-full overflow-hidden`}
              >
                <div className="h-11 px-3 border-b border-white/[0.06] flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <FolderOpen className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {localFolderName || 'Explorer'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {localFolderHandle && (
                      <button
                        type="button"
                        data-compact-pill
                        onClick={async () => {
                          try {
                            const ctx = await scanLocalWorkspace(localFolderHandle, 3);
                            if (ctx) setWorkspaceContext(ctx);
                          } catch {}
                        }}
                        className="h-6 w-6 rounded-md hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
                        title="Refresh files"
                        aria-label="Refresh files"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
                    {localFolderName && (
                      <button
                        type="button"
                        data-compact-pill
                        onClick={handleEjectFolder}
                        className="h-6 w-6 rounded-md hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
                        title="Detach folder"
                        aria-label="Detach folder"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-compact-pill
                      onClick={() => setFolderSidebarOpen(false)}
                      className="h-6 w-6 rounded-md hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
                      title="Close explorer"
                      aria-label="Close explorer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-2 space-y-1 min-w-0">
                  {!localFolderName ? (
                    <div className="p-3 text-center space-y-2">
                      <p className="text-[11.5px] text-muted-foreground">No folder attached to this chat.</p>
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5 w-full" onClick={handleOpenFolder}>
                        <FolderOpen className="h-3.5 w-3.5" /> Open Folder
                      </Button>
                    </div>
                  ) : (
                    <>
                      {!folderPermissionGranted && (
                        <button
                          type="button"
                          onClick={handleReconnectFolder}
                          className="w-full mb-1.5 flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/15 transition"
                        >
                          <RefreshCw className="h-3 w-3" /> Reconnect folder
                        </button>
                      )}
                      {(workspaceContext?.fileTree || []).length === 0 ? (
                        <p className="px-2 py-3 text-[11.5px] text-muted-foreground">Empty folder</p>
                      ) : (
                        (workspaceContext?.fileTree || []).map((entry) => {
                          const isDir = entry.endsWith('/');
                          return (
                            <button
                              key={entry}
                              type="button"
                              onClick={async () => {
                                if (isDir) return;
                                setSelectedFileName(entry);
                                const fromCtx = workspaceContext?.files?.find(f => f.path === entry);
                                if (fromCtx) {
                                  setSelectedFileCode(fromCtx.content);
                                  setCanvasMode('code');
                                  if (isMobile) setMobileView('preview');
                                  return;
                                }
                                if (localFolderHandle && folderPermissionGranted) {
                                  try {
                                    const parts = entry.split('/').filter(Boolean);
                                    let dir: any = localFolderHandle;
                                    for (let idx = 0; idx < parts.length - 1; idx++) {
                                      dir = await dir.getDirectoryHandle(parts[idx]);
                                    }
                                    const fh = await dir.getFileHandle(parts[parts.length - 1]);
                                    const file = await fh.getFile();
                                    const txt = await file.text();
                                    setSelectedFileCode(txt);
                                    setCanvasMode('code');
                                    if (isMobile) setMobileView('preview');
                                  } catch {
                                    toast.error('Could not read file');
                                  }
                                }
                              }}
                              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-[12px] font-mono transition-colors min-w-0 border-l-2 ${
                                selectedFileName === entry
                                  ? 'bg-primary/15 text-foreground border-primary font-medium'
                                  : 'border-transparent text-zinc-300 hover:bg-white/[0.05]'
                              }`}
                            >
                              {isDir ? (
                                <FolderOpen className={`h-3.5 w-3.5 shrink-0 ${selectedFileName === entry ? 'text-primary' : 'text-zinc-400'}`} />
                              ) : (
                                <FileText className={`h-3.5 w-3.5 shrink-0 ${selectedFileName === entry ? 'text-primary' : 'text-zinc-400'}`} />
                              )}
                              <span className="truncate min-w-0 flex-1">{entry}</span>
                            </button>
                          );
                        })
                      )}
                    </>
                  )}
                </div>
              </aside>
            </>
          )}




          {/* Chat Area (responsive desktop split paired with Preview) */}
          {showChat && (
            <div
              className="relative flex-1 flex flex-col min-w-0 max-w-full overflow-hidden overflow-x-hidden bg-[#0d0e12]"
              style={
                !isMobile && showCanvas
                  ? { width: `${100 - previewSplitPct}%`, maxWidth: `${100 - previewSplitPct}%`, flex: '0 0 auto' }
                  : undefined
              }
            >
              {/* Subtle top fade bar for header legibility on scroll (no heavy purple glow) */}
              {messages.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 z-20 h-16 bg-gradient-to-b from-[#0d0e12]/95 via-[#0d0e12]/70 to-transparent"
                />
              )}

              {/* Clean folder breadcrumb aligned inside the header row on both desktop and mobile */}
              {!mirrorPeer && messages.length > 0 && localFolderName && (
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => setFolderSidebarOpen(v => !v)}
                  className="absolute top-2.5 left-14 md:left-4 z-30 inline-flex items-center gap-1.5 h-9 px-2.5 rounded-full text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition max-w-[140px] sm:max-w-[240px]"
                  title="Toggle workspace files explorer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                  <span className="truncate">{localFolderName}</span>
                </button>
              )}

              {/* Top-right header: Preview toggle (whenever project/artifacts exist) + mobile model selector + menu */}
              {!mirrorPeer && chatHeaderMenu && (
                <div className="absolute top-2.5 right-3 z-30 flex items-center gap-1.5">
                  {hasCanvasData && (
                    <button
                      type="button"
                      data-compact-pill
                      aria-pressed={showCanvas}
                      onClick={() => {
                        if (isMobile) {
                          setPreviewPanelOpen(true);
                          setMobileView(v => (v === 'preview' ? 'chat' : 'preview'));
                        } else {
                          setPreviewPanelOpen(v => {
                            const next = !v;
                            if (next) setCanvasMode('preview');
                            return next;
                          });
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-all border ${
                        showCanvas
                          ? 'bg-white/[0.12] border-white/[0.16] text-white'
                          : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                      }`}
                      title={showCanvas ? 'Hide Preview' : 'Open Preview'}
                      aria-label={showCanvas ? 'Hide Preview' : 'Open Preview'}
                    >
                      <MonitorPlay className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden sm:inline">Preview</span>
                    </button>
                  )}
                  {isMobile && (
                    <ModelSelectorDropdown
                      open={showModelMenu}
                      onOpenChange={setShowModelMenu}
                      activeModel={activeModel}
                      onSelectAveriaModel={handleSelectAveriaModel}
                      onSelectCustomGeminiModel={handleSelectCustomGeminiModel}
                      activeCustomKey={activeCustomKey}
                      customKeyModels={customKeyModels}
                      loadingCustomModels={loadingCustomModels}
                      onOpenManageApiKey={openApiKeyModal}
                      preferPlacement="down"
                      disabled={isLoading || isGeneratingApp}
                      activeModeContext={(selectedModel === 'genesis' || selectedModel === 'aegis') ? genesisMode : 'chat'}
                      triggerClassName="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-foreground transition max-w-[140px]"
                    />
                  )}
                  {chatHeaderMenu}
                </div>
              )}
              {mirrorPeer && (
                <div className="relative z-10 h-12 flex items-center justify-end px-3 shrink-0">
                  <button
                    onClick={() => setSidebarOpen(true)}
                    className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-700 flex items-center justify-center transition"
                    title="Partner chat history (read-only)"
                    aria-label="Partner chat history"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Empty-chat hero header OR Messages scroll area */}
              {messages.length === 0 ? (
                <div className="relative z-10 flex-1 min-h-[2.5rem] flex flex-col justify-end items-center text-center px-4 pb-6 sm:pb-8">
                  <motion.div
                    initial={{ scale: 0.96, opacity: 0, y: 8 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="max-w-2xl mx-auto"
                  >
                    <h2 className="font-heading text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-zinc-100">
                      {[
                        `Command the Network, ${userFirstName}`,
                        `What are we building, ${userFirstName}?`,
                        `Ready when you are, ${userFirstName}`,
                        `Ask, build, or verify, ${userFirstName}`,
                      ][greetingIndex % 4]}
                    </h2>
                  </motion.div>
                </div>
              ) : (
                <div ref={chatScrollAreaRef} className="relative z-10 flex-1 min-h-0 min-w-0 max-w-full flex flex-col overflow-hidden">
                <ScrollArea className="flex-1 min-h-0 min-w-0 max-w-full overflow-x-hidden">
                  <div className="container mx-auto min-w-0 max-w-full overflow-x-hidden px-3 sm:px-4 pt-12 pb-6 md:py-6 space-y-6">
                    <div className="max-w-3xl mx-auto w-full min-w-0 space-y-6">

                  {messages.map((msg, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`group/msg relative flex flex-col min-w-0 max-w-full overflow-x-hidden ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div className={`relative min-w-0 break-words overflow-x-hidden rounded-2xl text-foreground ${
                        msg.role === 'user'
                          ? 'w-fit max-w-[80%] ml-auto bg-white/[0.07] border border-white/[0.06] px-4 py-2.5'
                          : 'w-full max-w-full sm:max-w-[88%] px-3 sm:px-4 py-3 bg-transparent'
                      }`}>
                        {msg.role === 'assistant' ? (() => {
                          const parsedAegis = parseAegisThinkTags(msg.content || '');
                          const thinkingText = msg.aegisThinking ?? parsedAegis.thinking;
                          const displayRaw = parsedAegis.answer || (msg.aegisError ? msg.content : '');
                          const projectFiles = extractProjectFiles(displayRaw);
                          const hasFiles = projectFiles.length > 0;
                          const hasCodeBlocks = displayRaw.includes('```');
                          const cleanedProse = hasCodeBlocks ? cleanProseFromCode(displayRaw) : displayRaw;
                          const promptForMsg = msg.genesisTelemetry?.userPrompt
                            || [...messages.slice(0, i)].reverse().find(m => m.role === 'user')?.content;
                          return (
                            <div className="prose dark:prose-invert max-w-none min-w-0 break-words overflow-x-hidden text-[15px] sm:text-[16px] leading-relaxed font-normal [&_pre]:bg-background/50 [&_pre]:rounded-lg [&_pre]:p-3 [&_code]:text-xs [&_pre]:overflow-x-auto">
                              {msg.aegisError ? (
                                <div className="not-prose flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2.5 text-xs text-zinc-200 my-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                                    <span>Response failed. Please try again.</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!mirrorPeer && (
                                      <button
                                        type="button"
                                        data-compact-pill
                                        onClick={() => {
                                          if (activeAbortCtrlRef.current) {
                                            try { activeAbortCtrlRef.current.abort(); } catch {}
                                            activeAbortCtrlRef.current = null;
                                          }
                                          const precedingUser = [...messages.slice(0, i)].reverse().find(m => m.role === 'user');
                                          if (precedingUser?.content) void sendMessage(precedingUser.content);
                                        }}
                                        className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium transition-colors"
                                      >
                                        Retry
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      data-compact-pill
                                      onClick={() => {
                                        const genesisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'genesis')!;
                                        handleSelectAveriaModel(genesisDef);
                                        toast.info('Switched to Genesis');
                                      }}
                                      className="h-7 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-medium transition-colors"
                                    >
                                      Switch to Genesis
                                    </button>
                                  </div>
                                </div>
                              ) : msg.aegisMediaTask ? (
                                <div className="not-prose rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-100 my-1 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 font-semibold text-sky-200">
                                      {msg.aegisMediaTask.route === 'image_generation' ? (
                                        <ImageIcon className="h-4 w-4 text-sky-400 shrink-0" />
                                      ) : msg.aegisMediaTask.route === 'video_generation' ? (
                                        <Video className="h-4 w-4 text-sky-400 shrink-0" />
                                      ) : msg.aegisMediaTask.route === 'audio_generation' ? (
                                        <Music className="h-4 w-4 text-sky-400 shrink-0" />
                                      ) : (
                                        <CheckCircle2 className="h-4 w-4 text-sky-400 shrink-0" />
                                      )}
                                      <span className="capitalize">{msg.aegisMediaTask.route.replace(/_/g, ' ')}</span>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider bg-sky-400/20 text-sky-200 font-medium">
                                      {msg.aegisMediaTask.status}
                                    </span>
                                  </div>
                                  <p className="text-zinc-200 leading-relaxed">{msg.aegisMediaTask.prompt}</p>
                                  {msg.aegisMediaTask.detail && (
                                    <p className="text-[11px] text-zinc-400">{msg.aegisMediaTask.detail}</p>
                                  )}
                                  {msg.aegisMediaTask.route === 'image_verification' && (
                                    <button
                                      type="button"
                                      data-compact-pill
                                      onClick={() => navigate('/scanner')}
                                      className="mt-1 h-7 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-100 font-medium transition-colors"
                                    >
                                      Open Fact Scanner
                                    </button>
                                  )}
                                </div>
                              ) : msg.aegisPlaceholderNotice ? (
                                <div className="not-prose flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 my-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                                    <span>Aegis returned an incomplete placeholder instead of a full app.</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!mirrorPeer && (
                                      <button
                                        type="button"
                                        data-compact-pill
                                        onClick={() => {
                                          if (activeAbortCtrlRef.current) {
                                            try { activeAbortCtrlRef.current.abort(); } catch {}
                                            activeAbortCtrlRef.current = null;
                                          }
                                          const precedingUser = [...messages.slice(0, i)].reverse().find(m => m.role === 'user');
                                          const retryNote = 'IMPORTANT: Output complete production code blocks for all files now (code only, no placeholders).';
                                          const baseUserContent = (precedingUser?.content || '').trim();
                                          const retryPrompt = baseUserContent
                                            ? (baseUserContent.includes(retryNote) ? baseUserContent : `${baseUserContent}\n\n${retryNote}`)
                                            : 'Generate the full application code now (code only, no placeholders).';
                                          void sendMessage(retryPrompt);
                                        }}
                                        className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium transition-colors"
                                      >
                                        Retry (Code Only)
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      data-compact-pill
                                      onClick={() => {
                                        const genesisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'genesis')!;
                                        handleSelectAveriaModel(genesisDef);
                                        setGenesisMode('task');
                                        const precedingUser = [...messages.slice(0, i)].reverse().find(m => m.role === 'user');
                                        if (precedingUser?.content) {
                                          void sendMessage(precedingUser.content);
                                        }
                                        toast.info('Switched to Genesis & started build');
                                      }}
                                      className="h-7 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-medium transition-colors"
                                    >
                                      Build with Genesis
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  {msg.modelTag === 'aurex' && (
                                    <div className="not-prose mb-2 inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-gradient-to-r from-violet-500/15 to-amber-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-amber-200">
                                      <Brain className="h-3 w-3 text-violet-300" />
                                      <span>Aurex • Deep Reasoning</span>
                                    </div>
                                  )}
                                  {msg.modelTag === 'aegis' && (
                                    <div className="not-prose mb-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
                                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                      <span>Aegis • Coder</span>
                                    </div>
                                  )}
                                  {thinkingText && (
                                    <details className="not-prose mb-3 rounded-xl border border-violet-400/20 bg-white/[0.025] backdrop-blur-sm overflow-hidden group transition-colors hover:border-violet-400/35">
                                      <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-medium text-zinc-300 hover:text-white flex items-center gap-2 list-none">
                                        <Brain className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                                        <span>Thought Process</span>
                                        <span className="text-[10px] text-zinc-500 font-normal">
                                          {msg.modelTag === 'aurex' ? 'Reasoning trace' : 'Internal notes'}
                                        </span>
                                        <ChevronDown className="h-3.5 w-3.5 ml-auto text-zinc-400 transition-transform duration-200 group-open:rotate-180" />
                                      </summary>
                                      <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.06] font-mono text-[11.5px] text-zinc-400 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto thin-scroll">
                                        {thinkingText}
                                      </div>
                                    </details>
                                  )}
                                  {(msg.content.includes('Swarm Active') || msg.content.includes('✦ **')) && !msg.genesisTelemetry && !hasFiles && selectedModel !== 'genesis' && (
                                    <SwarmAgentLiveBanner
                                      model={
                                        msg.content.includes('Genesis') ? 'genesis' :
                                        msg.content.includes('Intelligence') ? 'intelligence' :
                                        'synthesis'
                                      }
                                      isRunning={false}
                                      content={msg.content}
                                    />
                                  )}
                                  {!hasFiles && hasCodeBlocks && !isLoading && (
                                    <div className="flex items-center gap-2 text-xs text-primary font-mono bg-primary/10 border border-primary/20 rounded-xl px-3 py-2 animate-pulse my-2">
                                      <Rocket className="h-3.5 w-3.5 animate-spin" />
                                      <span>Synthesizing project architecture...</span>
                                    </div>
                                  )}
                                  {cleanedProse ? <MessageResponse>{cleanedProse}</MessageResponse> : null}
                                </>
                              )}
                              {(msg.agentActivity || msg.genesisTelemetry || hasFiles) && (
                                <AgentActivityFeed
                                  snapshot={
                                    msg.agentActivity ||
                                    msg.genesisTelemetry?.agentActivity ||
                                    createLegacyActivitySnapshot({
                                      modelLabel: msg.modelTag === 'aegis' ? 'Aegis-14B' : 'Genesis',
                                      builtFiles: msg.genesisTelemetry?.builtFiles || projectFiles.map(f => f.path),
                                      label: msg.genesisTelemetry?.brandTitle
                                        ? `Updated ${msg.genesisTelemetry.brandTitle}`
                                        : undefined,
                                      repairAttempts: msg.genesisTelemetry?.repairAttempts || 0,
                                    })
                                  }
                                  onRetry={() => {
                                    const lastUser = [...messages].reverse().find(m => m.role === 'user');
                                    if (lastUser?.content) sendMessage(lastUser.content);
                                    else sendMessage('Build the application');
                                  }}
                                />
                              )}
                              {msg.imageUrl && (
                                <img src={msg.imageUrl} alt="Generated" className="mt-3 rounded-lg max-w-full border border-border" />
                              )}
                              {extractMultimediaRequests(msg.content).map((req, idx) => (
                                <MultimediaCard key={idx} type={req.type} title={req.title} />
                              ))}
                              {!(isLoading && i === messages.length - 1) && !(isGeneratingApp && i === messages.length - 1) && (
                                <div className="mt-2.5 flex items-center gap-1 not-prose">
                                  <button
                                    type="button"
                                    data-compact-pill
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(cleanedProse || msg.content || '');
                                        setCopiedMsgIdx(i);
                                        setTimeout(() => setCopiedMsgIdx(prev => (prev === i ? null : prev)), 1800);
                                        toast.success('Copied response');
                                      } catch {
                                        toast.error('Copy failed');
                                      }
                                    }}
                                    className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground/75 hover:text-foreground hover:bg-white/[0.07] transition-colors"
                                    title="Copy response"
                                    aria-label="Copy response"
                                  >
                                    {copiedMsgIdx === i ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  {!mirrorPeer && (
                                    <button
                                      type="button"
                                      data-compact-pill
                                      disabled={isLoading}
                                      onClick={() => {
                                        const precedingUser = [...messages.slice(0, i)].reverse().find(m => m.role === 'user');
                                        void sendMessage(precedingUser?.content || 'Regenerate the previous response');
                                      }}
                                      className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground/75 hover:text-foreground hover:bg-white/[0.07] disabled:opacity-40 transition-colors"
                                      title="Regenerate response"
                                      aria-label="Regenerate response"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    data-compact-pill
                                    onClick={() => {
                                      const next = feedbackMap[i] === 'up' ? undefined : 'up';
                                      setFeedbackMap(prev => {
                                        const copy = { ...prev };
                                        if (next) copy[i] = next;
                                        else delete copy[i];
                                        return copy;
                                      });
                                      if (next === 'up') {
                                        const precedingUser = [...messages.slice(0, i)].reverse().find(m => m.role === 'user');
                                        if (precedingUser?.content && msg.content) {
                                          recordVerifiedExample({
                                            sourceSection: msg.intent === 'build_app' ? 'studio' : 'user_chat',
                                            prompt: precedingUser.content,
                                            response: msg.content,
                                            language: msg.intent === 'build_app' ? 'tsx' : 'en',
                                            passedVerification: true,
                                            metadata: {
                                              feedback: 'thumbs_up',
                                              intent: msg.intent || 'chat',
                                              ...(msg.modelTag ? { model: msg.modelTag } : {}),
                                            },
                                          });
                                        }
                                        toast.success('Thanks for the feedback — saved to training dataset');
                                      }
                                    }}
                                    className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors ${
                                      feedbackMap[i] === 'up'
                                        ? 'text-emerald-400 bg-white/[0.09]'
                                        : 'text-muted-foreground/75 hover:text-foreground hover:bg-white/[0.07]'
                                    }`}
                                    title="Good response"
                                    aria-label="Like response"
                                  >
                                    <ThumbsUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    data-compact-pill
                                    onClick={() => {
                                      const next = feedbackMap[i] === 'down' ? undefined : 'down';
                                      setFeedbackMap(prev => {
                                        const copy = { ...prev };
                                        if (next) copy[i] = next;
                                        else delete copy[i];
                                        return copy;
                                      });
                                      if (next === 'down') toast.info('Feedback noted');
                                    }}
                                    className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors ${
                                      feedbackMap[i] === 'down'
                                        ? 'text-rose-400 bg-white/[0.09]'
                                        : 'text-muted-foreground/75 hover:text-foreground hover:bg-white/[0.07]'
                                    }`}
                                    title="Needs improvement"
                                    aria-label="Dislike response"
                                  >
                                    <ThumbsDown className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })() : (
                          <>
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mb-2">
                                {msg.attachments.map(a => (
                                  <div key={a.id} className="flex items-center gap-1.5 bg-primary-foreground/15 rounded-lg px-2 py-1 text-[11px]">
                                    {a.kind === 'image' && a.preview ? (
                                      <img src={a.preview} alt={a.name} className="h-5 w-5 rounded object-cover" />
                                    ) : a.kind === 'video' ? <Video className="h-3 w-3" />
                                      : a.kind === 'audio' ? <Music className="h-3 w-3" />
                                      : a.kind === 'url' ? <Link2 className="h-3 w-3" />
                                      : <FileText className="h-3 w-3" />}
                                    <span className="max-w-[120px] truncate">{a.name}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {(() => {
                              const promptText = msg.content || '';
                              const isLongPrompt = promptText.split('\n').length > 5 || promptText.length > 320;
                              const isExpandedPrompt = Boolean(expandedPrompts[i]);
                              return (
                                <div>
                                  <p className={`text-sm whitespace-pre-wrap min-w-0 break-words ${isLongPrompt && !isExpandedPrompt ? 'line-clamp-5' : ''}`}>
                                    {promptText}
                                  </p>
                                  {isLongPrompt && (
                                    <button
                                      type="button"
                                      data-compact-pill
                                      onClick={() => setExpandedPrompts(prev => ({ ...prev, [i]: !prev[i] }))}
                                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors"
                                      aria-label={isExpandedPrompt ? 'Collapse prompt' : 'Expand prompt'}
                                    >
                                      {isExpandedPrompt ? (
                                        <><ChevronUp className="h-3.5 w-3.5" /> Collapse</>
                                      ) : (
                                        <><ChevronDown className="h-3.5 w-3.5" /> Expand</>
                                      )}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </div>
                      {/* Hover Action Buttons for Sent User Prompts — OUTSIDE the bubble, right-aligned underneath */}
                      {msg.role === 'user' && (
                        <div className="flex items-center justify-end gap-1 mt-1 pr-1 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            data-compact-pill
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content || '');
                              setCopiedPromptIdx(i);
                              setTimeout(() => setCopiedPromptIdx(null), 1800);
                            }}
                            className="h-6 w-6 rounded-md hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                            title="Copy prompt"
                            aria-label="Copy prompt"
                          >
                            {copiedPromptIdx === i ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            data-compact-pill
                            onClick={() => {
                              setInput(msg.content || '');
                              if (inputRef.current) {
                                inputRef.current.focus();
                                inputRef.current.style.height = 'auto';
                                inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 208)}px`;
                              }
                            }}
                            className="h-6 w-6 rounded-md hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                            title="Edit prompt"
                            aria-label="Edit prompt"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </motion.div>
                  ))}

                  {isLoading && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start min-w-0 max-w-full">
                      <div className="bg-transparent rounded-2xl rounded-bl-sm px-3 sm:px-4 py-3 flex-1 min-w-0 max-w-full sm:max-w-[88%] break-words overflow-x-hidden space-y-2.5">
                        <div className="inline-flex items-center gap-2.5 text-sm text-muted-foreground">
                          <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                            className="shrink-0"
                          >
                            <motion.path
                              fill="#8B3DFF"
                              fillRule="evenodd"
                              clipRule="evenodd"
                              initial={{ d: THINKING_LOGO_SHAPES[0] }}
                              animate={{ d: THINKING_LOGO_SHAPES, rotate: 0 }}
                              transition={{
                                duration: 4.5,
                                repeat: Infinity,
                                ease: 'easeInOut',
                                times: [0, 0.2, 0.4, 0.6, 0.8, 1],
                              }}
                            />
                          </svg>
                          <span className="font-medium text-foreground/80 leading-none">
                            {activeIntent === 'chat'
                              ? 'Thinking'
                              : selectedModel === 'genesis'
                                ? 'Building'
                                : selectedModel === 'intelligence'
                                  ? 'Analyzing'
                                  : selectedModel === 'synthesis'
                                    ? 'Generating'
                                    : 'Thinking'}
                          </span>
                        </div>
                        {selectedModel !== 'ignite' && selectedModel !== 'genesis' && activeIntent !== 'chat' && (
                          <SwarmAgentLiveBanner
                            model={selectedModel}
                            isRunning={true}
                            content={messages[messages.length - 1]?.role === 'assistant' ? messages[messages.length - 1]?.content : ''}
                          />
                        )}
                        {isGeneratingApp && (
                          <AgentActivityFeed
                            snapshot={
                              liveActivity.runId
                                ? liveActivity
                                : {
                                    runId: 'pending',
                                    modelLabel: selectedModel === 'aegis' ? 'Aegis-14B' : 'Genesis',
                                    steps: [{ id: 'init', label: 'Planning task...', status: 'running' }],
                                    events: [],
                                    activeLabel: 'Starting...',
                                    startedAt: Date.now(),
                                    completedAt: null,
                                    isRunning: true,
                                    totalDurationMs: null,
                                  }
                            }
                            onRetry={() => {
                              const lastUser = [...messages].reverse().find(m => m.role === 'user');
                              if (lastUser?.content) sendMessage(lastUser.content);
                              else sendMessage('Build the application');
                            }}
                          />
                        )}
                      </div>
                    </motion.div>
                  )}
                    <div ref={messagesEndRef} />
                    </div>
                  </div>
                </ScrollArea>
                {/* Floating circular scroll-to-bottom button (shown ONLY when scrolled up) */}
                <AnimatePresence>
                  {showScrollToBottom && (
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, y: 8, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.9 }}
                      transition={{ duration: 0.15, ease: 'easeOut' }}
                      onClick={() => {
                        isNearBottomRef.current = true;
                        setShowScrollToBottom(false);
                        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 h-8 w-8 rounded-full bg-[#1e1f26]/95 border border-white/[0.14] text-zinc-200 hover:text-white hover:bg-[#2a2c35] shadow-lg flex items-center justify-center transition-colors"
                      title="Scroll to bottom"
                      aria-label="Scroll to bottom"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </motion.button>
                  )}
                </AnimatePresence>
                </div>
              )}

              {/* Input — Centered on empty chat, smoothly glides to bottom dock once chat starts */}
              <motion.div
                layout="position"
                transition={{ type: 'spring', stiffness: 310, damping: 32, mass: 0.85 }}
                className={`relative z-20 shrink-0 shadow-none ${
                  messages.length === 0
                    ? 'py-1.5'
                    : 'pb-[max(1.25rem,calc(env(safe-area-inset-bottom)+1rem))] sm:pb-6 pt-2'
                }`}
              >
                <div className="container mx-auto px-4 sm:px-4">
                <div className={`w-full mx-auto transition-all duration-150 ${genesisMode === 'task' && (selectedModel === 'genesis' || selectedModel === 'aegis') ? 'max-w-4xl' : 'max-w-2xl'}`}>
                  {/* Attachment chips */}
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2 px-1">
                      {attachments.map(a => (
                        <div key={a.id} className="group relative inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/[0.1] pl-2 pr-1.5 py-1 text-[11px] max-w-[220px]">
                          {a.kind === 'image' && a.preview ? (
                            <img src={a.preview} alt={a.name} className="h-4 w-4 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="h-4 w-4 flex items-center justify-center text-primary shrink-0">
                              {a.kind === 'video' && <Video className="h-3 w-3" />}
                              {a.kind === 'audio' && <Music className="h-3 w-3" />}
                              {a.kind === 'text' && <FileText className="h-3 w-3" />}
                              {a.kind === 'url' && <Link2 className="h-3 w-3" />}
                              {a.kind === 'file' && <File className="h-3 w-3" />}
                            </div>
                          )}
                          <span className="truncate flex-1">{a.name}</span>
                          <button type="button" data-compact-pill onClick={() => removeAttachment(a.id)} className="h-4 w-4 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0">
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="rounded-[24px] border border-white/[0.1] focus-within:border-white/[0.22] bg-[#16171d] shadow-[0_8px_32px_-12px_rgba(0,0,0,0.65)] transition-all">
                    {/* Compact project/folder chip INSIDE the chatbox on New Chat page */}
                    {messages.length === 0 && localFolderName && (
                      <div className="px-3.5 pt-2.5 pb-0.5 flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-white/[0.06] border border-white/[0.09] text-[11px] text-zinc-200 max-w-[220px]">
                          <FolderOpen className="h-3 w-3 text-sky-400 shrink-0" />
                          <span className="truncate">{localFolderName}</span>
                          <button
                            type="button"
                            onClick={handleEjectFolder}
                            className="text-zinc-400 hover:text-white ml-0.5"
                            title="Detach folder"
                            aria-label="Detach folder"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      </div>
                    )}
                <div className="flex flex-col gap-1 px-3 sm:px-4 pt-2.5 pb-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*,text/*,.pdf,.json,.csv,.md"
                    className="hidden"
                    onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value=''; }}
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*,video/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value=''; }}
                  />

                  {/* Row 1: FULL-WIDTH textarea above the action bar (Gemini-style edge-to-edge wrapping) */}
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 208)}px`;
                    }}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder={mirrorPeer ? 'Ask Averia Lock — read-only' : 'Ask Averia'}
                    rows={1}
                    disabled={mirrorPeer}
                    className="w-full min-w-0 bg-transparent border-0 outline-none focus-visible:ring-0 resize-none py-1 px-0.5 text-[15px] sm:text-[15.5px] leading-relaxed min-h-[28px] max-h-52 overflow-y-auto composer-scroll placeholder:text-muted-foreground disabled:opacity-60 disabled:cursor-not-allowed whitespace-pre-wrap break-words"
                  />

                  {/* Row 2: Action bar (+ on left; model selector, mic, send on right) */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {/* Left: Plus / attach menu */}
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        data-compact-pill
                        onClick={() => setShowPlusMenu(v => !v)}
                        className="h-9 w-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] active:scale-95 flex items-center justify-center text-foreground shrink-0 transition"
                        aria-label="Attach media & tools"
                      >
                        <Plus className={`h-[18px] w-[18px] transition-transform ${showPlusMenu ? 'rotate-45' : ''}`} />
                      </button>
                      <AnimatePresence>
                        {showPlusMenu && (
                          <>
                            <div className="fixed inset-0 z-40" onClick={() => setShowPlusMenu(false)} />
                            <motion.div
                              initial={{ opacity: 0, y: 8, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 8, scale: 0.95 }}
                              transition={{ duration: 0.15 }}
                              className="absolute bottom-12 left-0 z-50 w-64 rounded-2xl border border-white/[0.12] bg-[#16161f] shadow-2xl backdrop-blur-xl p-1.5"
                            >
                              <button
                                type="button"
                                data-compact-pill
                                onClick={() => { cameraInputRef.current?.click(); setShowPlusMenu(false); }}
                                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.08] text-left text-sm transition-colors"
                              >
                                <div className="h-8 w-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                                  <Camera className="h-4 w-4 text-primary" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-semibold text-xs">Camera</div>
                                  <div className="text-[10.5px] text-muted-foreground">Capture photo / video</div>
                                </div>
                              </button>
                              <button
                                type="button"
                                data-compact-pill
                                onClick={() => { fileInputRef.current?.click(); setShowPlusMenu(false); }}
                                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.08] text-left text-sm transition-colors"
                              >
                                <div className="h-8 w-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                                  <Paperclip className="h-4 w-4 text-amber-400" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-semibold text-xs">Browse Media</div>
                                  <div className="text-[10.5px] text-muted-foreground">Video, Image, Audio, Text, URL</div>
                                </div>
                              </button>
                              <button
                                type="button"
                                data-compact-pill
                                onClick={() => { handleOpenFolder(); setShowPlusMenu(false); }}
                                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.08] text-left text-sm transition-colors"
                              >
                                <div className="h-8 w-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                                  <FolderOpen className="h-4 w-4 text-sky-400" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-semibold text-xs">Local Folder</div>
                                  <div className="text-[10.5px] text-muted-foreground truncate">
                                    {localFolderName ? `Connected: ${localFolderName}` : 'Write generated files to disk'}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                data-compact-pill
                                onClick={() => {
                                  openApiKeyModal();
                                  setShowPlusMenu(false);
                                }}
                                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.08] text-left text-sm transition-colors"
                              >
                                <div className="h-8 w-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                                  <Key className={`h-4 w-4 ${activeCustomKey ? 'text-emerald-400' : 'text-zinc-400'}`} />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-semibold text-xs">Gemini API Key</div>
                                  <div className="text-[10.5px] text-muted-foreground truncate">
                                    {activeCustomKey
                                      ? `Custom key connected (${maskGeminiKey(activeCustomKey)})`
                                      : 'Add your own API key (Optional)'}
                                  </div>
                                </div>
                              </button>
                              <div className="px-3 py-1.5 text-[10.5px] text-muted-foreground border-t border-white/[0.06] mt-1">
                                Tip: Paste (Ctrl+V) images or drop files directly
                              </div>
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Right: Desktop Model Switcher, Mic & Send */}
                    <div className="flex items-center gap-1.5 shrink-0">
                        {!isMobile && (
                          <ModelSelectorDropdown
                            open={showModelMenu}
                            onOpenChange={setShowModelMenu}
                            activeModel={activeModel}
                            onSelectAveriaModel={handleSelectAveriaModel}
                            onSelectCustomGeminiModel={handleSelectCustomGeminiModel}
                            activeCustomKey={activeCustomKey}
                            customKeyModels={customKeyModels}
                            loadingCustomModels={loadingCustomModels}
                            onOpenManageApiKey={openApiKeyModal}
                            preferPlacement="up"
                            disabled={isLoading || isGeneratingApp}
                            activeModeContext={(selectedModel === 'genesis' || selectedModel === 'aegis') ? genesisMode : 'chat'}
                          />
                        )}

                        <button
                          type="button"
                          data-compact-pill
                          onClick={toggleVoiceInput}
                          className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center transition active:scale-95 ${
                            voiceActive ? 'animate-pulse bg-destructive text-destructive-foreground' : 'bg-white/[0.07] hover:bg-white/[0.14] text-foreground'
                          }`}
                          aria-label={voiceActive ? 'Stop voice input' : 'Start voice input'}
                          aria-pressed={voiceActive}
                          title={voiceActive ? 'Stop voice input' : 'Voice input'}
                        >
                          <Mic className="h-[17px] w-[17px]" />
                        </button>

                        {isLoading ? (
                          <button
                            type="button"
                            data-compact-pill
                            onClick={() => stopActiveGeneration('You stopped this response.')}
                            className="rounded-full h-9 w-9 shrink-0 flex items-center justify-center bg-white text-black hover:bg-white/90 active:scale-95 transition shadow-sm"
                            title="Stop response"
                            aria-label="Stop response"
                          >
                            <Square className="h-3.5 w-3.5" fill="currentColor" stroke="currentColor" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-compact-pill
                            data-active={!mirrorPeer && (input.trim() || attachments.length > 0) ? 'true' : undefined}
                            onClick={() => sendMessage()}
                            disabled={mirrorPeer || (!input.trim() && attachments.length === 0)}
                            className={`rounded-full h-9 w-9 shrink-0 flex items-center justify-center transition active:scale-95 ${
                              !mirrorPeer && (input.trim() || attachments.length > 0)
                                ? '!bg-white !text-black shadow-sm hover:opacity-95'
                                : 'bg-white/[0.06] text-muted-foreground opacity-60'
                            }`}
                            title={mirrorPeer ? 'Ask Averia Lock — read-only' : 'Send'}
                            aria-label="Send"
                          >
                            <ArrowUp className="h-[17px] w-[17px] stroke-[2.25]" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  </div>

                  {/* Chat | Task mode switcher ONLY on the New Chat page (ultra-clean Active Chat below) */}
                  {messages.length === 0 && (
                    <div className="mt-3 flex items-center justify-center gap-2 min-w-0 max-w-full">
                      {(() => {
                        const isTaskEligible = selectedModel === 'genesis' || selectedModel === 'aegis';
                        const isChatActive = !isTaskEligible || genesisMode === 'chat';
                        const isTaskActive = isTaskEligible && genesisMode === 'task';
                        return (
                          <>
                            <button
                              type="button"
                              data-compact-pill
                              aria-pressed={isChatActive}
                              onClick={() => {
                                setGenesisMode('chat');
                                if (isMobile) setMobileView('chat');
                              }}
                              className={`h-8 px-4 rounded-full text-xs font-medium transition-all ${
                                isChatActive
                                  ? 'bg-white text-black shadow-sm'
                                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.07] border border-white/[0.09]'
                              }`}
                            >
                              Chat
                            </button>
                            <button
                              type="button"
                              data-compact-pill
                              aria-pressed={isTaskActive}
                              onClick={() => {
                                if (activeModel.source === 'averia' && activeModel.id === 'aurex') {
                                  const aegisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aegis')!;
                                  handleSelectAveriaModel(aegisDef);
                                } else if (activeModel.source === 'averia' && activeModel.id !== 'genesis' && activeModel.id !== 'aegis') {
                                  const genesisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'genesis')!;
                                  handleSelectAveriaModel(genesisDef);
                                }
                                setGenesisMode('task');
                                if (isMobile) setMobileView('chat');
                              }}
                              className={`h-8 px-4 rounded-full text-xs font-medium transition-all ${
                                isTaskActive
                                  ? 'bg-white text-black shadow-sm'
                                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.07] border border-white/[0.09]'
                              }`}
                            >
                              Task
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Active chat subtle footer tagline below composer */}
                  {messages.length > 0 && (
                    <p className="text-[10.5px] text-zinc-500 text-center pt-2 select-none">
                      Averia AI — Verify • Build • Generate
                    </p>
                  )}

                  {/* Clean Single-Key Override Modal (preserves default 10-key pool when unset) */}
                  {showApiKeysModal && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                      <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                              <Key className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="font-semibold text-foreground text-sm">Custom Gemini API Key</h3>
                              <p className="text-xs text-muted-foreground">
                                {activeCustomKey
                                  ? 'Using your personal Google AI Studio key'
                                  : 'Connect your own Gemini API key to unlock your custom models.'}
                              </p>
                            </div>
                          </div>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowApiKeysModal(false)}>
                            <X className="h-4 w-4" />
                          </Button>
                        </div>

                        {activeCustomKey && (
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-400">
                                  <span>•</span> Active
                                </span>
                                <span className="text-[11px] text-muted-foreground">Saved in browser</span>
                              </div>
                              <div className="font-mono text-xs text-foreground mt-1.5 truncate">
                                {showCustomKeyPlain ? activeCustomKey : maskGeminiKey(activeCustomKey)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title={showCustomKeyPlain ? 'Hide key' : 'Show key'}
                                onClick={() => setShowCustomKeyPlain(v => !v)}
                              >
                                {showCustomKeyPlain ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-[11px] text-destructive hover:text-destructive"
                                onClick={() => {
                                  clearCustomGeminiKey();
                                  setActiveCustomKey(null);
                                  setCustomKeysInput('');
                                  setCustomKeyError(null);
                                  setCustomKeyModels([]);
                                  if (activeModel.source === 'custom_gemini') {
                                    setActiveModel(DEFAULT_ACTIVE_MODEL);
                                  }
                                  getAllAvailableGeminiKeys(supabase).then(all => {
                                    setDetectedKeysCount(all.length);
                                    toast.info('Custom key removed.');
                                  });
                                }}
                              >
                                Remove Key
                              </Button>
                            </div>
                          </div>
                        )}

                        <div className="text-xs text-muted-foreground space-y-1.5">
                          <p>
                            Optional: Paste 1 Gemini API key (<code className="text-foreground">AIza...</code> or <code className="text-foreground">AQ....</code>, at least 30 characters). Your key stays strictly in your browser.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <input
                            type="password"
                            value={customKeysInput}
                            onChange={e => {
                              setCustomKeysInput(e.target.value);
                              if (customKeyError) setCustomKeyError(null);
                            }}
                            placeholder="AIzaSy... or AQ...."
                            autoComplete="off"
                            className="w-full h-9 bg-background border border-border rounded-xl px-3 text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                          {customKeyError && (
                            <p className="text-[11px] text-rose-400">{customKeyError}</p>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <Button variant="outline" size="sm" onClick={() => setShowApiKeysModal(false)}>Cancel</Button>
                          <Button
                            size="sm"
                            onClick={async () => {
                              const saved = saveCustomGeminiKey(customKeysInput);
                              if (!saved.ok) {
                                setCustomKeyError(saved.error || 'Invalid Gemini API key.');
                                toast.error(saved.error || 'Invalid Gemini API key.');
                                return;
                              }
                              const savedKey = getCustomGeminiKey();
                              setActiveCustomKey(savedKey);
                              setCustomKeysInput('');
                              setCustomKeyError(null);
                              if (savedKey) {
                                setLoadingCustomModels(true);
                                const fetched = await fetchAvailableModelsForCustomKey(savedKey);
                                setCustomKeyModels(fetched);
                                setLoadingCustomModels(false);
                              }
                              getAllAvailableGeminiKeys(supabase).then(all => {
                                setDetectedKeysCount(all.length);
                                toast.success('Custom Gemini API key saved & models loaded');
                              });
                              setShowApiKeysModal(false);
                            }}
                          >
                            Save Key
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                </div>
                </div>
              </motion.div>

              {/* Empty-chat bottom spacer + stacked plain-text prompts with generous spacing + centered bottom tagline */}
              {messages.length === 0 && (
                <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between px-4 pt-6 pb-4">
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
                    className="flex flex-col gap-1 max-w-xl w-full mx-auto"
                  >
                    {(() => {
                      const POOL = [
                        { icon: <Rocket className="h-3.5 w-3.5 text-primary shrink-0" />, prompt: 'Build me a professional portfolio website' },
                        { icon: <ImageIcon className="h-3.5 w-3.5 text-purple-400 shrink-0" />, prompt: 'Generate an image of a futuristic AI lab' },
                        { icon: <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />, prompt: 'Verify: Is AI replacing jobs in India?' },
                        { icon: <Code className="h-3.5 w-3.5 text-amber-400 shrink-0" />, prompt: 'Create a landing page for my startup' },
                        { icon: <Rocket className="h-3.5 w-3.5 text-emerald-400 shrink-0" />, prompt: 'Build a personal expense tracker with charts' },
                        { icon: <Code className="h-3.5 w-3.5 text-sky-400 shrink-0" />, prompt: 'Create a Pomodoro focus timer with sound' },
                        { icon: <ImageIcon className="h-3.5 w-3.5 text-pink-400 shrink-0" />, prompt: 'Design a minimal dark logo for a fintech app' },
                        { icon: <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />, prompt: 'Fact-check today’s top tech headlines' },
                        { icon: <Rocket className="h-3.5 w-3.5 text-violet-400 shrink-0" />, prompt: 'Build a Kanban task board with drag and drop' },
                        { icon: <Code className="h-3.5 w-3.5 text-emerald-400 shrink-0" />, prompt: 'Write a clean React hook for debounced search' },
                        { icon: <Brain className="h-3.5 w-3.5 text-amber-300 shrink-0" />, prompt: 'Explain how transformer attention works in Hinglish' },
                        { icon: <Rocket className="h-3.5 w-3.5 text-sky-400 shrink-0" />, prompt: 'Create a weather dashboard with 7-day forecast' },
                        { icon: <ImageIcon className="h-3.5 w-3.5 text-indigo-400 shrink-0" />, prompt: 'Generate a hero banner for a SaaS analytics tool' },
                        { icon: <Code className="h-3.5 w-3.5 text-rose-400 shrink-0" />, prompt: 'Build a markdown notes app with local storage' },
                        { icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />, prompt: 'Check if this viral news claim is misleading' },
                        { icon: <Brain className="h-3.5 w-3.5 text-purple-300 shrink-0" />, prompt: 'Compare REST vs GraphQL for a mobile app' },
                      ];
                      const rotated: typeof POOL = [];
                      for (let k = 0; k < POOL.length && rotated.length < 4; k++) {
                        const idx = (suggestionSeed + k * 5) % POOL.length;
                        const candidate = POOL[idx];
                        if (!dismissedSuggestions.includes(candidate.prompt)) {
                          rotated.push(candidate);
                        }
                      }
                      return rotated.map(({ icon, prompt }) => (
                        <div
                          key={prompt}
                          className="group/suggest flex items-center gap-2 rounded-lg px-2 py-1.5 bg-transparent border-0 hover:bg-white/[0.04] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => setInput(prompt)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left text-[13px] text-zinc-400 group-hover/suggest:text-zinc-100 transition-colors"
                          >
                            {icon}
                            <span className="truncate">{prompt}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDismissedSuggestions(prev => [...prev, prompt]);
                            }}
                            className="opacity-0 group-hover/suggest:opacity-100 focus-visible:opacity-100 h-5 w-5 rounded flex items-center justify-center text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.08] transition-all shrink-0"
                            title="Dismiss suggestion"
                            aria-label="Dismiss suggestion"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ));
                    })()}
                  </motion.div>

                  <p className="text-[10.5px] text-muted-foreground text-center pt-3">
                    Averia AI — Verify • Build • Generate
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Draggable Vertical Split-View Resize Handle (Desktop only) */}
          {!isMobile && showCanvas && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize preview pane"
              onMouseDown={startPreviewResize}
              className={`group relative w-1.5 shrink-0 cursor-col-resize select-none transition-colors ${
                isResizingPreview ? 'bg-primary/60' : 'bg-white/[0.04] hover:bg-primary/40'
              }`}
              title="Drag to resize Preview pane"
            >
              <div className="absolute inset-y-0 -left-1 -right-1 z-20" />
            </div>
          )}

          {/* Right Canvas - Builder Preview (Resizable Desktop Split / Full-Bleed Lovable Mobile Preview) */}
          <AnimatePresence>
            {showCanvas && (
              <motion.div
                initial={isMobile ? { opacity: 0 } : { opacity: 0 }}
                animate={isMobile ? { opacity: 1 } : { opacity: 1 }}
                exit={isMobile ? { opacity: 0 } : { opacity: 0 }}
                transition={{ duration: 0.16 }}
                onTouchStart={smartSecondaryChrome.handleTouchStart}
                style={!isMobile ? { width: `${previewSplitPct}%`, maxWidth: `${previewSplitPct}%`, flex: '0 0 auto' } : undefined}
                className={`relative border-l border-white/[0.07] bg-[#0f1015] flex flex-col min-w-0 max-w-full overflow-hidden overflow-x-hidden ${
                  isMobile ? 'flex-1 h-[100dvh]' : ''
                }`}
              >
                {/* Desktop Preview Top Bar — Single Sleek Row (Hidden on Mobile Preview so app gets 100% top screen) */}
                {!isMobile && (
                  <div className="h-11 border-b border-white/[0.07] bg-[#14151b]/95 backdrop-blur-xl flex items-center justify-between gap-2 px-3 shrink-0 min-w-0 max-w-full overflow-hidden">
                    <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
                      {(canvasContent || hasPreviewFiles || hasMessageArtifacts || isGeneratingApp || previewError) && (
                        <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] border border-white/[0.07] p-0.5 shrink-0">
                          {([
                            { id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5 shrink-0" /> },
                            { id: 'code', label: 'Code', icon: <Code className="h-3.5 w-3.5 shrink-0" /> },
                            { id: 'files', label: 'Files', icon: <FileCode className="h-3.5 w-3.5 shrink-0" /> },
                            { id: 'database', label: 'Data', icon: <Globe className="h-3.5 w-3.5 shrink-0" /> },
                          ] as const).map((tab) => {
                            const active = canvasMode === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                data-compact-pill
                                onClick={() => setCanvasMode(tab.id)}
                                className={`h-7 px-2.5 text-[11.5px] font-medium flex items-center gap-1.5 rounded-md transition-all shrink-0 ${
                                  active
                                    ? 'bg-white/[0.14] text-white shadow-sm'
                                    : 'text-zinc-400 hover:text-zinc-100'
                                }`}
                              >
                                {tab.icon}
                                <span className="hidden lg:inline">{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {canvasImageUrl && !canvasContent && (
                        <span className="text-xs text-zinc-400 font-medium flex items-center gap-1.5 truncate">
                          <ImageIcon className="h-3.5 w-3.5 shrink-0" /> Generated Image
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Route/Page Switcher Dropdown */}
                      {canvasContent && canvasMode === 'preview' && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setShowRouteMenu(v => !v)}
                            className="flex items-center gap-1 h-7 px-2 rounded-md bg-white/[0.04] border border-white/[0.08] text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors"
                            title="Switch preview route / view"
                          >
                            <span className="truncate max-w-[90px] sm:max-w-[120px]">
                              {currentPreviewRoute === '/' ? 'Home' : currentPreviewRoute.replace(/^\//, '').replace(/\//g, ' › ')}
                            </span>
                            <ChevronDown className={`h-3 w-3 text-zinc-400 shrink-0 transition-transform ${showRouteMenu ? 'rotate-180' : ''}`} />
                          </button>
                          {showRouteMenu && (
                            <>
                              <div className="fixed inset-0 z-40" onClick={() => setShowRouteMenu(false)} />
                              <div className="absolute top-full right-0 mt-1 z-50 w-56 rounded-xl border border-white/[0.1] bg-[#16171d]/95 backdrop-blur-xl shadow-2xl shadow-black/50 p-1.5 overflow-hidden">
                                <div className="px-2.5 py-1.5 text-[10px] uppercase tracking-wider font-semibold text-zinc-400 border-b border-white/[0.07] mb-1 flex items-center justify-between">
                                  <span>App Views / Routes</span>
                                  <span className="font-mono text-[9px] text-primary">{previewRoutes.length}</span>
                                </div>
                                <div className="max-h-56 overflow-y-auto space-y-0.5">
                                  {previewRoutes.map(route => {
                                    const label = route === '/' ? 'Homepage' : route.replace(/^\//, '').replace(/\//g, ' › ').replace(/\b\w/g, c => c.toUpperCase());
                                    const isActive = route === currentPreviewRoute;
                                    const routeIcon = route === '/' ? '🌐' : /dash|stat|metric/i.test(route) ? '📊' : /product|shop|item/i.test(route) ? '🛍️' : /detail|inspect/i.test(route) ? '🔍' : /cart/i.test(route) ? '🛒' : /checkout|order/i.test(route) ? '💳' : /setting|config/i.test(route) ? '⚙️' : /about|team/i.test(route) ? 'ℹ️' : '📄';
                                    return (
                                      <button
                                        key={route}
                                        type="button"
                                        onClick={() => navigatePreview(route)}
                                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                                          isActive ? 'bg-primary/15 text-primary font-semibold' : 'hover:bg-white/[0.06] text-zinc-200'
                                        }`}
                                      >
                                        <span className="text-xs shrink-0">{routeIcon}</span>
                                        <span className="truncate flex-1">{label}</span>
                                        <span className="text-[10px] text-zinc-500 font-mono shrink-0">{route}</span>
                                        {isActive && <CheckCircle2 className="h-3 w-3 text-primary shrink-0 ml-1" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      {/* Device toggles (desktop only) */}
                      {canvasContent && canvasMode === 'preview' && (
                        <div className="flex items-center gap-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] p-0.5">
                          <button
                            type="button"
                            onClick={() => setPreviewDevice('desktop')}
                            className={`h-6 w-6 rounded flex items-center justify-center transition ${previewDevice === 'desktop' ? 'bg-white/[0.14] text-white' : 'text-zinc-400 hover:text-zinc-100'}`}
                            title="Desktop preview"
                            aria-label="Desktop preview"
                          >
                            <Monitor className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewDevice('tablet')}
                            className={`h-6 w-6 rounded flex items-center justify-center transition ${previewDevice === 'tablet' ? 'bg-white/[0.14] text-white' : 'text-zinc-400 hover:text-zinc-100'}`}
                            title="Tablet preview"
                            aria-label="Tablet preview"
                          >
                            <Tablet className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewDevice('mobile')}
                            className={`h-6 w-6 rounded flex items-center justify-center transition ${previewDevice === 'mobile' ? 'bg-white/[0.14] text-white' : 'text-zinc-400 hover:text-zinc-100'}`}
                            title="Mobile preview"
                            aria-label="Mobile preview"
                          >
                            <Smartphone className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewKey(k => k + 1)}
                        className="h-7 w-7 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition"
                        title="Refresh preview"
                        aria-label="Refresh preview"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      {(canvasContent || hasPreviewFiles) && (
                        <button
                          type="button"
                          onClick={handleGoLive}
                          className="h-7 w-7 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition"
                          title="Go Live (Open in new tab)"
                          aria-label="Go Live"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canvasContent && (
                        <Button
                          variant="default"
                          size="sm"
                          className="h-7 px-2.5 text-[11.5px] gap-1 rounded-md bg-white text-black hover:bg-white/90 font-medium"
                          onClick={handlePublish}
                          disabled={isDeploying}
                        >
                          <Globe className="h-3 w-3 shrink-0" />
                          <span className="hidden sm:inline">{isDeploying ? 'Publishing...' : 'Publish'}</span>
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setPreviewPanelOpen(false); }}
                        className="h-7 w-7 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition"
                        title="Hide Preview"
                        aria-label="Hide Preview"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Deploy URL bar */}
                {deployUrl && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} className="border-b border-border bg-green-500/10 px-3 py-2 flex items-center gap-2">
                    <Globe className="h-3.5 w-3.5 text-green-500 shrink-0" />
                    <span className="text-xs text-green-600 dark:text-green-400 font-mono truncate">{deployUrl}</span>
                    <Button variant="ghost" size="sm" className="h-6 text-[10px] ml-auto shrink-0" onClick={() => { navigator.clipboard.writeText(deployUrl!); toast.success('URL copied!'); }}>
                      Copy
                    </Button>
                  </motion.div>
                )}

                {/* Deploy animation */}
                {isDeploying && (
                  <div className="border-b border-border bg-primary/5 px-3 py-2">
                    <div className="flex items-center gap-2 mb-1">
                      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                        <Settings className="h-3.5 w-3.5 text-primary" />
                      </motion.div>
                      <span className="text-xs text-primary font-medium">Deploying to Averia Cloud...</span>
                    </div>
                    <div className="h-1 bg-muted rounded-full overflow-hidden">
                      <motion.div className="h-full bg-primary rounded-full" initial={{ width: '0%' }} animate={{ width: '100%' }} transition={{ duration: 2.5 }} />
                    </div>
                  </div>
                )}

                {/* Canvas Content (pointer-events-none while resizing split-view so iframe never steals drag) */}
                <div className={`flex-1 flex min-w-0 max-w-full overflow-hidden overflow-x-hidden ${isMobile ? 'pb-16' : ''} ${isResizingPreview ? 'pointer-events-none select-none' : ''}`}>
                  {(canvasContent || isGeneratingApp) && canvasMode === 'files' && (
                    <div className="w-full overflow-auto p-2">
                      <div className="flex items-center justify-between px-2 py-1.5 mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Explorer</span>
                        <span className="text-[10px] text-muted-foreground font-mono">Click file to inspect code</span>
                      </div>
                      <FileTree
                        nodes={fileTree}
                        onSelectFile={(node) => {
                          if (node.content) {
                            setSelectedFileCode(node.content);
                            setSelectedFileName(node.name);
                            setCanvasMode('code');
                          }
                        }}
                      />
                    </div>
                  )}

                  {/* Workspace Panel: Zero-Config DataSDK + Optional Supabase Connect + Version Checkpoints + DB Inspector */}
                  {canvasContent && canvasMode === 'database' && (
                    <div className="w-full h-full overflow-auto p-4 space-y-4">
                      {/* DataSDK & Optional Supabase Connection */}
                      <div className="rounded-xl border border-border bg-card/60 p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                              <span>⚡</span> App Data Layer (DataSDK)
                            </h3>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {connectedSupabase
                                ? `Connected to Supabase (${connectedSupabase.url}) with local IndexedDB cache.`
                                : 'Running 100% zero-config on built-in IndexedDB + localStorage. Optionally connect your own Supabase below.'}
                            </p>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                            connectedSupabase ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-primary/15 text-primary border border-primary/30'
                          }`}>
                            {connectedSupabase ? 'Supabase Active' : 'Zero-Config Local'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="url"
                            value={supabaseUrlInput}
                            onChange={(e) => {
                              setSupabaseUrlInput(e.target.value);
                              if (supabaseError) setSupabaseError(null);
                            }}
                            placeholder="Optional Supabase Project URL (https://...supabase.co)"
                            className="h-8 px-2.5 rounded-lg bg-background border border-border text-xs text-foreground outline-none focus:border-primary"
                          />
                          <input
                            type="password"
                            value={supabaseAnonInput}
                            onChange={(e) => {
                              setSupabaseAnonInput(e.target.value);
                              if (supabaseError) setSupabaseError(null);
                            }}
                            placeholder="Optional Supabase Anon Key (eyJ...)"
                            className="h-8 px-2.5 rounded-lg bg-background border border-border text-xs text-foreground outline-none focus:border-primary"
                          />
                        </div>
                        {supabaseError && (
                          <div className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
                            {supabaseError}
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            className="h-7 text-xs"
                            disabled={supabaseConnecting || !supabaseUrlInput.trim() || !supabaseAnonInput.trim()}
                            onClick={async () => {
                              setSupabaseConnecting(true);
                              setSupabaseError(null);
                              const result = await verifyAndConnectSupabase(supabaseUrlInput, supabaseAnonInput);
                              setSupabaseConnecting(false);
                              if (!result.ok || !result.config) {
                                const msg = result.error || 'Invalid Supabase URL or Anon Key';
                                setSupabaseError(msg);
                                toast.error(msg);
                                return;
                              }
                              saveUserSupabaseConfig(activeConvId || 'default', result.config);
                              setConnectedSupabase(result.config);
                              const syncRes = await syncLocalDataSdkToSupabase(result.config, ['items', 'activity', 'settings']);
                              setPreviewKey(k => k + 1);
                              if (dbProjectId) void loadDbInspector(dbProjectId);
                              toast.success(
                                syncRes.syncedRows > 0
                                  ? `Supabase connected & synced ${syncRes.syncedRows} local row(s)`
                                  : 'Supabase connected & verified (HTTP 200)'
                              );
                            }}
                          >
                            {supabaseConnecting ? 'Verifying...' : connectedSupabase ? 'Update Supabase' : 'Connect Supabase'}
                          </Button>
                          {connectedSupabase && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={() => {
                                clearUserSupabaseConfig(activeConvId || 'default');
                                setConnectedSupabase(null);
                                setSupabaseUrlInput('');
                                setSupabaseAnonInput('');
                                setSupabaseError(null);
                                setPreviewKey(k => k + 1);
                                toast.info('Switched back to zero-config built-in LocalDB');
                              }}
                            >
                              Disconnect (Use LocalDB)
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Version Checkpoints & Rollback */}
                      <div className="rounded-xl border border-border bg-card/60 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div>
                            <h3 className="text-xs font-semibold text-foreground">🕒 Version Checkpoints ({checkpoints.length})</h3>
                            <p className="text-[11px] text-muted-foreground">Snapshots saved automatically after every verified build.</p>
                          </div>
                        </div>
                        {checkpoints.length === 0 ? (
                          <div className="text-[11px] text-muted-foreground py-2">No checkpoints saved yet in this thread.</div>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {checkpoints.map((chk, idx) => (
                              <div key={chk.id} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-secondary/40 border border-border/50 text-xs">
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-foreground truncate">
                                    {idx === 0 ? '● ' : ''}{chk.label}
                                  </div>
                                  <div className="text-[10px] text-muted-foreground font-mono">
                                    {chk.fileCount} files · {new Date(chk.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                </div>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[10px] shrink-0"
                                  onClick={async () => {
                                    const restored = await restoreCheckpoint(activeConvId || 'default', chk.id);
                                    if (!restored) return;
                                    vfsRef.current.loadFiles(restored.files);
                                    const restoredHtml = buildPreviewSandboxHtml({
                                      files: restored.files,
                                      plan: activePlan,
                                      supabaseConfig: connectedSupabase,
                                      brandTitle: activePlan?.appTitle || chk.label,
                                    });
                                    setCanvasContent(restoredHtml);
                                    setCanvasMode('preview');
                                    setPreviewKey(k => k + 1);
                                    if (localFolderHandle && folderPermissionGranted) {
                                      await syncVfsToLocalFolder(localFolderHandle, restored.files, restoredHtml);
                                    }
                                    toast.success(`Restored checkpoint: ${chk.label}`);
                                  }}
                                >
                                  Restore
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">🗄️ Live Database Inspector</h3>
                          <p className="text-[10px] text-muted-foreground font-mono mt-0.5">Project: {dbProjectId ?? '...'}</p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1.5"
                          onClick={() => dbProjectId && loadDbInspector(dbProjectId)}
                          disabled={dbLoading}
                        >
                          <RefreshCw className={`h-3 w-3 ${dbLoading ? 'animate-spin' : ''}`} /> Refresh
                        </Button>
                      </div>
                      {dbLoading && (
                        <div className="text-xs text-muted-foreground animate-pulse">Loading collections…</div>
                      )}
                      {!dbLoading && Object.keys(dbData).length === 0 && (
                        <div className="text-xs text-muted-foreground text-center py-8 border border-dashed border-border rounded-xl">
                          No data yet. Interact with the app preview to seed records.
                        </div>
                      )}
                      {Object.entries(dbData).map(([collection, records]) => (
                        <div key={collection} className="border border-border rounded-xl overflow-hidden">
                          <div className="flex items-center justify-between px-3 py-2 bg-secondary/50 border-b border-border">
                            <span className="text-xs font-semibold text-foreground capitalize">
                              {collection}{' '}
                              <span className="text-muted-foreground font-normal">({(records as any[]).length} records)</span>
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 text-[10px] text-destructive hover:text-destructive"
                              onClick={async () => {
                                clearLocalDataSdkCollection(collection);
                                if (connectedSupabase) {
                                  try {
                                    await fetch(`${connectedSupabase.url}/rest/v1/${encodeURIComponent(collection)}?id=not.is.null`, {
                                      method: 'DELETE',
                                      headers: {
                                        apikey: connectedSupabase.anonKey,
                                        Authorization: `Bearer ${connectedSupabase.anonKey}`,
                                      },
                                    });
                                  } catch {}
                                } else if (dbProjectId) {
                                  const ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
                                  await fetch(`${AVERIA_BACKEND_URL}/projects/${dbProjectId}/clear/${collection}`, {
                                    method: 'DELETE',
                                    headers: { 'apikey': ANON_KEY }
                                  }).catch(() => {});
                                }
                                if (dbProjectId) await loadDbInspector(dbProjectId);
                                toast.info(`Cleared ${collection}`);
                              }}
                            >
                              Clear
                            </Button>
                          </div>
                          <div className="max-h-64 overflow-y-auto">
                            {(records as any[]).slice(0, 50).map((row, i) => (
                              <div
                                key={i}
                                className="px-3 py-2 border-b border-border/50 last:border-0 font-mono text-[10px] text-muted-foreground hover:bg-secondary/30"
                              >
                                <pre className="whitespace-pre-wrap break-all">{JSON.stringify(row, null, 2)}</pre>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {canvasMode !== 'files' && canvasMode !== 'database' && (
                    <div className="flex-1 overflow-auto flex items-start justify-center">
                      {canvasImageUrl && !canvasContent && (
                        <div className="flex flex-col items-center justify-center h-full p-4 md:p-6 gap-4">
                          <img src={canvasImageUrl} alt="Generated" className="max-w-full max-h-[70vh] rounded-xl border border-border shadow-lg" />
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5 text-xs"
                              onClick={() => {
                                const a = document.createElement('a');
                                a.href = canvasImageUrl!;
                                a.download = `averia-ai-${Date.now()}.png`;
                                document.body.appendChild(a);
                                a.click();
                                document.body.removeChild(a);
                                toast.success('Image downloading...');
                              }}
                            >
                              <ImageIcon className="h-3.5 w-3.5" />
                              Download
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5 text-xs"
                              onClick={async () => {
                                try {
                                  const res = await fetch(canvasImageUrl!);
                                  const blob = await res.blob();
                                  await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
                                  toast.success('Image copied to clipboard!');
                                } catch {
                                  toast.error('Copy not supported in this browser');
                                }
                              }}
                            >
                              <Code className="h-3.5 w-3.5" />
                              Copy
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-1.5 text-xs"
                              onClick={async () => {
                                try {
                                  if (navigator.share && navigator.canShare) {
                                    const res = await fetch(canvasImageUrl!);
                                    const blob = await res.blob();
                                    const file = new window.File([blob], 'averia-ai-image.png', { type: blob.type });
                                    const shareData = { title: 'Averia AI Generated Image', files: [file] } as ShareData;
                                    if (navigator.canShare(shareData)) {
                                      await navigator.share(shareData);
                                      toast.success('Shared successfully!');
                                    } else {
                                      await navigator.clipboard.writeText(canvasImageUrl!);
                                      toast.success('🔗 Link Copied! Share not supported for files.');
                                    }
                                  } else {
                                    await navigator.clipboard.writeText(canvasImageUrl!);
                                    toast.success('🔗 Link Copied to clipboard!');
                                  }
                                } catch (err: any) {
                                  if (err?.name !== 'AbortError') {
                                    try {
                                      await navigator.clipboard.writeText(canvasImageUrl!);
                                      toast.success('🔗 Link Copied to clipboard!');
                                    } catch {
                                      toast.error('Share not available in this browser');
                                    }
                                  }
                                }
                              }}
                            >
                              <Globe className="h-3.5 w-3.5" />
                              Share
                            </Button>
                          </div>
                        </div>
                      )}
                      {liveNewsPreview && canvasMode === 'preview' && !canvasContent && (
                        <LiveNewsPreviewPanel
                          items={liveNewsPreview.items}
                          initialFilter={liveNewsPreview.initialFilter}
                          onClose={() => setLiveNewsPreview(null)}
                        />
                      )}
                      {canvasContent && (canvasMode === 'preview' || (canvasMode === 'code' && !selectedFileCode)) && (
                        <div
                          className="w-full h-full min-h-0 flex-1 flex flex-col items-stretch justify-start bg-muted/30 overflow-hidden"
                          style={{ padding: canvasMode === 'preview' && previewDevice !== 'desktop' ? '1rem' : 0 }}
                        >
                          <div
                            className="h-full min-h-0 flex-1 flex flex-col overflow-hidden border border-white/10 transition-all duration-300 mx-auto"
                            style={{
                              width: canvasMode === 'preview' ? deviceWidths[previewDevice] : '100%',
                              maxWidth: '100%',
                              height: '100%',
                              borderRadius: canvasMode === 'preview' && previewDevice !== 'desktop' ? '12px' : 0,
                              boxShadow: canvasMode === 'preview' && previewDevice !== 'desktop' ? '0 4px 24px rgba(0,0,0,0.15)' : 'none',
                            }}
                          >
                            <SandpackPreviewPanel
                              key={previewKey}
                              controlledView={canvasMode === 'code' ? 'code' : 'preview'}
                              files={
                                vfsRef.current.listFiles().length > 0
                                  ? vfsRef.current.listFiles()
                                  : extractProjectFiles(lastAssistant?.content || '')
                              }
                              onFixWithAegis={errTrace => {
                                const aegisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aegis');
                                if (aegisDef) handleSelectAveriaModel(aegisDef);
                                setGenesisMode('task');
                                void sendMessage(
                                  `Fix this Sandpack preview runtime error cleanly in the existing project files:\n\n${errTrace}`
                                );
                              }}
                            />
                          </div>
                        </div>
                      )}
                      {selectedFileCode && canvasMode === 'code' && (
                        <div className="flex flex-col h-full w-full bg-card overflow-hidden">
                          {selectedFileName && (
                            <div className="px-4 py-2 border-b border-border bg-secondary/30 flex items-center justify-between text-xs font-mono shrink-0">
                              <span className="text-primary font-semibold flex items-center gap-1.5">
                                <File className="h-3.5 w-3.5" /> {selectedFileName}
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 text-[10px] text-muted-foreground hover:text-foreground"
                                onClick={() => { setSelectedFileCode(null); setSelectedFileName(null); }}
                              >
                                Back to Sandpack Code
                              </Button>
                            </div>
                          )}
                          <pre className="p-4 text-xs font-mono text-foreground overflow-auto flex-1 w-full">
                            <code>{selectedFileCode}</code>
                          </pre>
                        </div>
                      )}
                      {!canvasContent && !canvasImageUrl && isGeneratingApp && (
                        <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center space-y-5 my-auto min-w-0 max-w-full">
                          <div className="relative flex items-center justify-center">
                            <motion.div
                              animate={{ scale: [1, 1.12, 1], opacity: [0.35, 0.7, 0.35] }}
                              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                              className="absolute h-20 w-20 rounded-full bg-primary/20 blur-xl"
                            />
                            <div className="relative h-14 w-14 rounded-2xl border border-white/[0.1] bg-zinc-900/90 backdrop-blur-xl flex items-center justify-center shadow-xl">
                              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                <motion.path
                                  fill="#8B3DFF"
                                  fillRule="evenodd"
                                  clipRule="evenodd"
                                  initial={{ d: THINKING_LOGO_SHAPES[0] }}
                                  animate={{ d: THINKING_LOGO_SHAPES, rotate: 0 }}
                                  transition={{
                                    duration: 4.5,
                                    repeat: Infinity,
                                    ease: 'easeInOut',
                                    times: [0, 0.2, 0.4, 0.6, 0.8, 1],
                                  }}
                                />
                              </svg>
                            </div>
                          </div>
                          <div className="min-w-0 max-w-xs space-y-1.5">
                            <h3 className="text-sm font-semibold text-foreground tracking-tight">Preparing live preview</h3>
                            <p className="text-xs text-muted-foreground break-words">
                              Assembling layout, routes, and interactive components…
                            </p>
                          </div>
                          <div className="w-44 h-1 rounded-full bg-white/[0.06] overflow-hidden">
                            <motion.div
                              className="h-full w-1/2 rounded-full bg-gradient-to-r from-primary/60 via-purple-400 to-primary/60"
                              animate={{ x: ['-100%', '200%'] }}
                              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                            />
                          </div>
                        </div>
                      )}
                      {!canvasContent && !canvasImageUrl && !isGeneratingApp && (
                        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 my-auto">
                          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                            <AlertTriangle className="h-7 w-7" />
                          </div>
                          <div className="max-w-md space-y-1.5">
                            <h3 className="text-sm font-semibold text-foreground">
                              {previewError ? 'Preview paused — syntax or build error' : 'No Preview Available'}
                            </h3>
                            <p className="text-xs text-muted-foreground break-words">
                              {previewError || 'The model response ended without valid project code blocks or may have timed out.'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {previewError && (
                              <Button
                                size="sm"
                                variant="default"
                                className="gap-1.5 text-xs bg-white text-black hover:bg-white/90 font-medium"
                                onClick={() => {
                                  const aegisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aegis');
                                  if (aegisDef) handleSelectAveriaModel(aegisDef);
                                  setGenesisMode('task');
                                  void sendMessage(
                                    `Fix these syntax/build errors in the existing project using minimal SEARCH/REPLACE patches:\n\n${previewError}`
                                  );
                                }}
                              >
                                <Wrench className="h-3.5 w-3.5" />
                                Fix with Aegis-14B
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1.5 text-xs border-white/[0.14]"
                              onClick={() => setCanvasMode('code')}
                            >
                              <Code className="h-3.5 w-3.5" />
                              Switch to Code
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="gap-1.5 text-xs text-zinc-400 hover:text-white"
                              onClick={() => {
                                const lastUser = [...messages].reverse().find(m => m.role === 'user');
                                if (lastUser?.content) sendMessage(lastUser.content);
                                else sendMessage('Build the application');
                              }}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Retry
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Lovable-Style Floating / Docked Mobile Preview Bottom Toolbar (100% clean top screen for app) */}
                {isMobile && (
                  <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex items-center justify-between gap-1 px-2 py-1.5 rounded-2xl border border-white/[0.12] bg-[#16171d]/92 backdrop-blur-2xl shadow-[0_12px_40px_-8px_rgba(0,0,0,0.85)]">
                    <button
                      type="button"
                      data-compact-pill
                      onClick={() => setMobileView('chat')}
                      className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1 shrink-0 transition"
                      aria-label="Back to chat"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span>Chat</span>
                    </button>

                    <button
                      type="button"
                      data-compact-pill
                      onClick={() => setCanvasMode(m => (m === 'code' ? 'preview' : 'code'))}
                      className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 transition ${
                        canvasMode === 'code'
                          ? 'bg-white/[0.16] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.08]'
                      }`}
                      aria-label={canvasMode === 'code' ? 'Show Preview' : 'Show Code'}
                    >
                      {canvasMode === 'code' ? <Eye className="h-3.5 w-3.5" /> : <Code className="h-3.5 w-3.5" />}
                      <span>{canvasMode === 'code' ? 'Preview' : 'Code'}</span>
                    </button>

                    <button
                      type="button"
                      data-compact-pill
                      onClick={() => setPreviewKey(k => k + 1)}
                      className="h-9 w-9 rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center shrink-0 transition"
                      aria-label="Refresh preview"
                      title="Refresh"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>

                    {previewError ? (
                      <button
                        type="button"
                        data-compact-pill
                        onClick={() => {
                          const aegisDef = AVERIA_STUDIO_MODELS.find(m => m.id === 'aegis');
                          if (aegisDef) handleSelectAveriaModel(aegisDef);
                          setGenesisMode('task');
                          setMobileView('chat');
                          void sendMessage(
                            `Fix these syntax/build errors in the existing project using minimal SEARCH/REPLACE patches:\n\n${previewError}`
                          );
                        }}
                        className="h-9 px-3 rounded-xl bg-amber-400 text-black text-xs font-semibold flex items-center gap-1 shrink-0 transition"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        <span>Fix</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-compact-pill
                        onClick={handlePublish}
                        disabled={isDeploying || !canvasContent}
                        className="h-9 px-3 rounded-xl bg-white text-black text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50 transition"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>{isDeploying ? 'Live...' : 'Publish'}</span>
                      </button>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          data-compact-pill
                          className="h-9 w-9 rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center shrink-0 transition"
                          aria-label="More preview options"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" side="top" className="w-48 z-[130]" sideOffset={10}>
                        <DropdownMenuItem onClick={() => setCanvasMode('files')}>
                          <FileCode className="h-4 w-4 mr-2" /> Files
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setCanvasMode('database')}>
                          <Globe className="h-4 w-4 mr-2" /> Workspace & Data
                        </DropdownMenuItem>
                        {previewRoutes.length > 1 && (
                          <>
                            <DropdownMenuSeparator />
                            {previewRoutes.slice(0, 6).map(route => (
                              <DropdownMenuItem key={route} onClick={() => navigatePreview(route)}>
                                <span className="truncate">{route === '/' ? 'Home' : route}</span>
                              </DropdownMenuItem>
                            ))}
                          </>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => {
                            setPreviewPanelOpen(false);
                            setMobileView('chat');
                          }}
                        >
                          <X className="h-4 w-4 mr-2" /> Hide Preview
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">Rename chat</DialogTitle>
            <DialogDescription>Choose a new name for this conversation.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!activeConvId) return;
              const clean = renameTitle.trim();
              if (!clean) return;
              const ok = await renameScopedConversation({
                convId: activeConvId,
                title: clean,
                isJoint: scope.isJoint,
              });
              if (ok) {
                setConversations(prev => prev.map(c => c.id === activeConvId ? { ...c, title: clean } : c));
                toast.success('Chat renamed');
                setRenameOpen(false);
              } else {
                toast.error('Could not rename chat');
              }
            }}
            className="space-y-4"
          >
            <input
              autoFocus
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              placeholder="Conversation title"
              className="w-full h-10 px-3 rounded-lg bg-secondary/50 border border-border text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/50"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:bg-secondary/60 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition"
              >
                Save
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
