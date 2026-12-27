import { AEGIS_TASK_NO_ROUTE_RULE } from '@/services/aegisProvider';
import type { SessionBufferFile, SessionBufferMessage } from '@/lib/aegisSessionBuffer';

export type AegisTaskMode = 'create' | 'edit_fix';

export const AEGIS_THINKING_POLICY = {
  planner: true,
  codeBatch: false,
  autoContinue: false,
  editFixMode: true,
  qaFixBatch: true,
} as const;

export const AEGIS_CONTINUATION_SYSTEM_PROMPT =
  'The previous file output was truncated. Continue EXACTLY from the very last character below. Do NOT repeat previous lines. Output only the remaining code until the file is complete.';

const ERROR_OR_FIX_RE =
  /\b(fix|debug|error|exception|crash|broken|bug|syntax|unexpected token|unterminated|is not defined|cannot read|typeerror|referenceerror|sandpack|stack trace|compile|compilation|parse error)\b/i;

const MODIFY_REQUEST_RE =
  /\b(edit|modify|update|change|add|remove|delete|replace|rename|refactor|adjust|tweak|move|hide|show|enable|disable|make the|change the|put a|swap|improve|style|restyle|patch)\b/i;

const EXPLICIT_FRESH_CREATE_RE =
  /\b(from scratch|new app|brand new|start over|rebuild everything|create a completely new)\b/i;

/**
 * Decides whether Aegis should run full CREATE MODE (Planner -> Batches) or
 * TARGETED EDIT / FIX MODE (Patch only target file(s), NEVER overwrite unrelated files).
 */
export function routeAegisTaskMode(params: {
  prompt: string;
  existingFilesCount: number;
  isExplicitFix?: boolean;
}): { mode: AegisTaskMode; isErrorFix: boolean } {
  const { prompt, existingFilesCount, isExplicitFix = false } = params;
  const text = (prompt || '').trim();
  const isErrorFix = isExplicitFix || ERROR_OR_FIX_RE.test(text);

  if (existingFilesCount <= 0) {
    return { mode: 'create', isErrorFix };
  }

  if (isExplicitFix) {
    return { mode: 'edit_fix', isErrorFix: true };
  }

  if (EXPLICIT_FRESH_CREATE_RE.test(text) && !isErrorFix) {
    return { mode: 'create', isErrorFix: false };
  }

  if (isErrorFix || MODIFY_REQUEST_RE.test(text)) {
    return { mode: 'edit_fix', isErrorFix };
  }

  return { mode: 'create', isErrorFix: false };
}

export interface TruncationCheckResult {
  truncated: boolean;
  reasons: string[];
}

/**
 * Detects whether a generated file output was cut off mid-stream:
 * - API returned `finish_reason === "length"`
 * - Unclosed triple-backtick code fence
 * - Unclosed string literal (`'`, `"`, `` ` ``)
 * - Unmatched `{ }`, `( )`, or `[ ]`
 * - Unclosed JSX tag (for `.tsx`/`.jsx`)
 */
export function detectCodeTruncation(params: {
  code: string;
  filePath?: string;
  finishReason?: string | null;
  rawResponse?: string;
}): TruncationCheckResult {
  const { code = '', filePath = '', finishReason = null, rawResponse = '' } = params;
  const reasons: string[] = [];

  if (finishReason === 'length') {
    reasons.push('finish_reason=length');
  }

  if (rawResponse) {
    const fenceCount = (rawResponse.match(/```/g) || []).length;
    if (fenceCount % 2 !== 0) {
      reasons.push('unclosed_code_fence');
    }
  }

  const trimmed = code.trim();
  if (!trimmed) {
    return { truncated: reasons.length > 0, reasons };
  }

  // Only perform brace/string/JSX balance on JS/TS/JSX/TSX/CSS files
  const lower = filePath.toLowerCase();
  const isCodeFile = !lower || /\.(tsx|ts|jsx|js|mjs|cjs|css)$/i.test(lower);
  if (!isCodeFile) {
    return { truncated: reasons.length > 0, reasons };
  }

  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1] || '';
    const prev = code[i - 1] || '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && prev !== '\\') inSingle = false;
      else if (ch === '\n') {
        reasons.push('unclosed_single_string');
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"' && prev !== '\\') inDouble = false;
      else if (ch === '\n') {
        reasons.push('unclosed_double_string');
        inDouble = false;
      }
      continue;
    }
    if (inTemplate) {
      if (ch === '`' && prev !== '\\') inTemplate = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '`') { inTemplate = true; continue; }

    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
  }

  if (inSingle) reasons.push('unclosed_single_string');
  if (inDouble) reasons.push('unclosed_double_string');
  if (inTemplate) reasons.push('unclosed_template_literal');
  if (brace !== 0) reasons.push(`unmatched_braces(${brace})`);
  if (paren !== 0) reasons.push(`unmatched_parens(${paren})`);
  if (bracket !== 0) reasons.push(`unmatched_brackets(${bracket})`);

  // Basic JSX unclosed-tag check for TSX/JSX (skips TS generics)
  if (/\.(tsx|jsx)$/i.test(lower)) {
    const voidTags = new Set([
      'img', 'input', 'br', 'hr', 'meta', 'link', 'source',
      'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse',
    ]);
    const stripped = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""')
      .replace(/\b(?:interface|type)\s+[A-Za-z0-9_$]+[\s\S]*?(?:;|\n(?=[a-z#\n\r]|$|\}))/g, '')
      .replace(/\b(?:useState|useRef|useMemo|useCallback|useReducer|useContext|createContext|forwardRef|Array|Record|Map|Set|Promise|Partial|Pick|Omit|Readonly|ReturnType)<[^;{}\n]*?>/g, '')
      .replace(/:\s*React\.[A-Za-z0-9_$]+<[^>]+>/g, '')
      .replace(/<[A-Za-z0-9_$]*(?:Props|State|Context|Type|Config|Params|Record|Event)>/g, '')
      .replace(/<[A-Z]>/g, '');

    const tagStack: string[] = [];
    const tagRe = /<\/?([a-z][a-z0-9_-]*|[A-Z][A-Za-z0-9_]*)(?:\s[^<>]*?)?(\/?)>/g;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(stripped)) !== null) {
      const full = m[0];
      const tag = m[1];
      const selfClosing = m[2] === '/';
      if (selfClosing || voidTags.has(tag.toLowerCase())) continue;
      if (full.startsWith('</')) {
        if (tagStack.length > 0 && tagStack[tagStack.length - 1] === tag) {
          tagStack.pop();
        }
      } else {
        tagStack.push(tag);
      }
    }
    if (tagStack.length > 0) {
      reasons.push(`unclosed_jsx_tag(<${tagStack[tagStack.length - 1]}>)`);
    }
  }

  return {
    truncated: reasons.length > 0,
    reasons: Array.from(new Set(reasons)),
  };
}

/**
 * Returns the last ~40 lines of a partial file to use as assistant prefill / tail context.
 */
export function buildTailContext(partialCode: string, lineCount = 40): string {
  if (!partialCode) return '';
  const lines = partialCode.replace(/\r\n/g, '\n').split('\n');
  return lines.slice(-Math.max(1, lineCount)).join('\n');
}

/**
 * Strips stray markdown code fences (e.g. ```tsx) and accidental bare filename headers
 * (e.g. `src/App.tsx` on line 1 without comments) before syntax validation or saving to VFS.
 */
export function stripAccidentalFileHeaderAndFences(rawCode: string, filePath = ''): string {
  if (!rawCode) return '';
  let text = rawCode
    .replace(/\r\n/g, '\n')
    .replace(/^\s*```(?:tsx|jsx|ts|js|css|html|json)?[^\n]*\n?/i, '')
    .replace(/\n?```\s*$/i, '');

  const lines = text.split('\n');
  const firstLine = (lines[0] || '').trim();
  const cleanTarget = filePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
  const baseName = cleanTarget.split('/').pop() || '';
  const strippedHeader = firstLine
    .replace(/^#+\s*/, '')
    .replace(/^file:\s*/i, '')
    .replace(/^[`"']+|[`"']+$/g, '')
    .replace(/:$/, '')
    .trim()
    .toLowerCase();

  if (
    firstLine &&
    !firstLine.startsWith('//') &&
    !firstLine.startsWith('/*') &&
    !firstLine.startsWith('<!--') &&
    (
      (cleanTarget && strippedHeader === cleanTarget) ||
      (baseName && strippedHeader === baseName) ||
      /^(?:src\/)?[\w./-]+\.(tsx|jsx|ts|js|css|html|json)$/i.test(strippedHeader)
    )
  ) {
    lines.shift();
    text = lines.join('\n');
  }

  return text;
}

/**
 * Seamlessly stitches a continuation chunk onto a partial file string.
 * Strips accidental outer code fences, accidental leading filename headers, and
 * removes accidental overlap at the join seam.
 */
export function stitchCodeContinuation(partialCode: string, rawContinuation: string, filePath = ''): string {
  const base = stripAccidentalFileHeaderAndFences(partialCode || '', filePath);
  if (!rawContinuation) return base;

  // Strip optional leading opening fence like ```tsx or ``` and bare filename header
  let cont = stripAccidentalFileHeaderAndFences(rawContinuation, filePath);

  if (!cont) return base;

  // Check if the model repeated the tail suffix of `base` and trim the exact overlap
  const maxOverlap = Math.min(base.length, cont.length, 400);
  let overlapLen = 0;
  for (let len = maxOverlap; len >= 16; len--) {
    if (base.slice(base.length - len) === cont.slice(0, len)) {
      overlapLen = len;
      break;
    }
  }
  if (overlapLen > 0) {
    cont = cont.slice(overlapLen);
  }

  return base + cont;
}

export interface SearchReplaceHunk {
  filePath?: string;
  search: string;
  replace: string;
}

/**
 * Parses minimal Search/Replace diff blocks:
 *   src/App.tsx
 *   <<<<<<< SEARCH
 *   old lines
 *   =======
 *   new lines
 *   >>>>>>> REPLACE
 */
export function parseSearchReplaceBlocks(rawText: string, defaultFilePath?: string): SearchReplaceHunk[] {
  if (!rawText) return [];
  const hunks: SearchReplaceHunk[] = [];
  const normalized = rawText.replace(/\r\n/g, '\n');

  const blockRe = /<<<<<<<\s*SEARCH\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>>\s*REPLACE/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(normalized)) !== null) {
    const before = normalized.slice(0, match.index);
    const beforeLines = before.split('\n').map(l => l.trim()).filter(Boolean);
    let detectedPath: string | undefined;

    for (let i = beforeLines.length - 1; i >= Math.max(0, beforeLines.length - 4); i--) {
      const line = beforeLines[i];
      const pathMatch = line.match(
        /(?:^```[a-zA-Z0-9_-]*\s+|^#{1,4}\s+|^\/\/\s*|^file:\s*|^)([\w./-]+\.(?:tsx|jsx|ts|js|css|html|json))\b/i
      );
      if (pathMatch?.[1]) {
        detectedPath = pathMatch[1].replace(/^\.\//, '').replace(/^\/+/, '');
        break;
      }
    }

    hunks.push({
      filePath: detectedPath || defaultFilePath,
      search: match[1],
      replace: match[2],
    });
  }

  return hunks;
}

/**
 * Applies exact Search/Replace diff hunks to an existing file, leaving all other lines 100% untouched.
 * Falls back to trailing-whitespace-tolerant line-window matching if exact substring differs only by spaces.
 */
export function applySearchReplacePatch(
  originalContent: string,
  hunks: SearchReplaceHunk[]
): { ok: boolean; content: string; appliedCount: number; failedCount: number } {
  let content = (originalContent || '').replace(/\r\n/g, '\n');
  let appliedCount = 0;
  let failedCount = 0;

  for (const hunk of hunks) {
    const searchNorm = (hunk.search || '').replace(/\r\n/g, '\n');
    const replaceNorm = (hunk.replace || '').replace(/\r\n/g, '\n');

    if (!searchNorm) {
      failedCount++;
      continue;
    }

    if (content.includes(searchNorm)) {
      content = content.replace(searchNorm, () => replaceNorm);
      appliedCount++;
      continue;
    }

    // Whitespace-tolerant line-window fallback
    const contentLines = content.split('\n');
    const searchLines = searchNorm.split('\n');
    const norm = (s: string) => s.replace(/[ \t]+/g, ' ').trim();
    const targetNorm = searchLines.map(norm);
    let foundIdx = -1;

    if (searchLines.length > 0 && contentLines.length >= searchLines.length) {
      for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
        let allMatch = true;
        for (let j = 0; j < searchLines.length; j++) {
          if (norm(contentLines[i + j]) !== targetNorm[j]) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          foundIdx = i;
          break;
        }
      }
    }

    if (foundIdx !== -1) {
      const nextLines = [
        ...contentLines.slice(0, foundIdx),
        replaceNorm,
        ...contentLines.slice(foundIdx + searchLines.length),
      ];
      content = nextLines.join('\n');
      appliedCount++;
    } else {
      failedCount++;
    }
  }

  return {
    ok: appliedCount > 0 && failedCount === 0,
    content,
    appliedCount,
    failedCount,
  };
}

/**
 * HARD-BLOCKING Anti-Overwrite & QA Safety Guard.
 * Rejects bare filename stubs, catastrophic file shrinkage (>75% drop or >20 lines -> <10 lines),
 * and any file that fails Babel/TypeScript syntax parsing BEFORE saving to VFS or Sandpack.
 */
export function validatePatchSafety(params: {
  filePath: string;
  originalContent?: string | null;
  nextContent: string;
  syntaxError?: string | null;
}): { allowed: boolean; reason?: string } {
  const { filePath, originalContent, nextContent, syntaxError } = params;
  const cleaned = stripAccidentalFileHeaderAndFences(nextContent || '', filePath).trim();

  if (!cleaned) {
    return { allowed: false, reason: `${filePath}: patch output is empty` };
  }

  const cleanTarget = filePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
  const baseName = cleanTarget.split('/').pop() || '';
  if (
    cleaned.toLowerCase() === cleanTarget ||
    cleaned.toLowerCase() === baseName ||
    /^(?:src\/)?[\w./-]+\.(tsx|jsx|ts|js|css|html|json)$/i.test(cleaned)
  ) {
    return { allowed: false, reason: `${filePath}: output is only a bare filename stub` };
  }

  if (originalContent && originalContent.trim().length > 0) {
    const origLines = originalContent.replace(/\r\n/g, '\n').split('\n').length;
    const nextLines = cleaned.replace(/\r\n/g, '\n').split('\n').length;
    if (origLines > 20 && (nextLines < 10 || cleaned.length < originalContent.length * 0.25)) {
      return {
        allowed: false,
        reason: `${filePath}: anti-overwrite guard blocked shrinkage (${origLines} -> ${nextLines} lines, ${cleaned.length}/${originalContent.length} chars)`,
      };
    }
  }

  if (syntaxError) {
    return { allowed: false, reason: `${filePath}: syntax error — ${syntaxError}` };
  }

  return { allowed: true };
}

/**
 * Builds the Targeted Patch Mode prompt for Edit / Fix Mode.
 * Uses Minimal Search/Replace Diff Blocks as the primary format so unrelated lines stay 100% untouched.
 */
export function buildTargetedEditFixPrompt(params: {
  userPrompt: string;
  isErrorFix: boolean;
  fileTreeText: string;
  targetFiles: SessionBufferFile[];
  dependencyFiles: SessionBufferFile[];
  chatHistory?: SessionBufferMessage[];
}): string {
  const { userPrompt, isErrorFix, fileTreeText, targetFiles, dependencyFiles, chatHistory = [] } = params;

  const recentHistoryBlock = chatHistory.length > 0
    ? `\nRecent Conversation Context:\n${chatHistory
        .slice(-8)
        .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 600)}`)
        .join('\n')}\n`
    : '';

  const targetBlock = targetFiles.length > 0
    ? targetFiles
        .map(f => `=== ${f.path} ===\n\`\`\`\n${f.content}\n\`\`\``)
        .join('\n\n')
    : '(No specific target file pre-matched — pick only the minimum file(s) needed from the tree above.)';

  const depsBlock = dependencyFiles.length > 0
    ? `\nDirectly Imported Dependencies (read-only reference — do NOT modify unless strictly required):\n${dependencyFiles
        .map(f => `=== ${f.path} ===\n\`\`\`\n${f.content}\n\`\`\``)
        .join('\n\n')}\n`
    : '';

  return `[Targeted ${isErrorFix ? 'Fix' : 'Edit'} Mode — Minimal SEARCH/REPLACE Diff Patch]
${AEGIS_TASK_NO_ROUTE_RULE}
PRIMARY OUTPUT FORMAT (use this exact format for every edit — DO NOT rewrite the entire file):
src/path/to/File.tsx
<<<<<<< SEARCH
exact existing lines (with 2-3 lines of context from the Target File below)
=======
exact updated fixed lines
>>>>>>> REPLACE

STRICT RULES:
- DO NOT rewrite or overwrite whole files for small fixes (like adding a missing import or fixing a typo).
- Match the SEARCH block character-for-character from the Target File(s) below.
- Leave every unrelated line and file 100% untouched.
- Only output a full fenced file block if you are creating a brand new file that does not exist yet.
- STRICTLY React + TypeScript + Vite + Tailwind CSS + lucide-react.
${recentHistoryBlock}
Existing Project File Tree:
${fileTreeText}

Target File(s) (full source code):
${targetBlock}
${depsBlock}
${isErrorFix ? 'Error / Fix Request' : 'Modification Request'}:
${userPrompt}`;
}

/**
 * Builds the Final +1 QA / Fix Batch prompt containing ONLY broken files and exact compiler errors.
 * Requests minimal SEARCH/REPLACE diff blocks first.
 */
export function buildQaFixBatchPrompt(params: {
  brokenFiles: SessionBufferFile[];
  compilerErrors: Array<{ file: string; line: number; message: string }>;
}): string {
  const { brokenFiles, compilerErrors } = params;

  const errList = compilerErrors
    .map(e => `- ${e.file}:${e.line} — ${e.message}`)
    .join('\n');

  const filesBlock = brokenFiles
    .map(f => `=== ${f.path} ===\n\`\`\`tsx\n${f.content}\n\`\`\``)
    .join('\n\n');

  return `[Final +1 QA / Fix Batch — Minimal SEARCH/REPLACE Diff Patch]
${AEGIS_TASK_NO_ROUTE_RULE}
Fix ALL compiler / syntax errors listed below (unclosed strings/JSX tags, missing imports, typos like \`conststartIndex\`, missing braces, etc.).
Use this exact format (DO NOT rewrite unrelated lines):
src/path/to/File.tsx
<<<<<<< SEARCH
exact broken lines (with 2-3 lines of context)
=======
exact fixed lines
>>>>>>> REPLACE

Compiler Errors:
${errList}

Broken File(s):
${filesBlock}`;
}
