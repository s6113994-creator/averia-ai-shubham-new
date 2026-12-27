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
 * Seamlessly stitches a continuation chunk onto a partial file string.
 * Strips accidental outer code fences and removes accidental overlap at the join seam.
 */
export function stitchCodeContinuation(partialCode: string, rawContinuation: string): string {
  const base = partialCode || '';
  if (!rawContinuation) return base;

  // Strip optional leading opening fence like ```tsx or ```
  let cont = rawContinuation
    .replace(/^\s*```(?:tsx|jsx|ts|js|css|html|json)?[^\n]*\r?\n?/i, '')
    .replace(/\r?\n?```\s*$/i, '');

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

/**
 * Builds the Targeted Patch Mode prompt for Edit / Fix Mode.
 * Passes full file tree, target file(s), directly imported dependencies, and relevant chat history.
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

  return `[Targeted ${isErrorFix ? 'Fix' : 'Edit'} Mode — Patch ONLY Affected File(s)]
${AEGIS_TASK_NO_ROUTE_RULE}
STRICT RULES:
- DO NOT redesign the whole app or rewrite unrelated files.
- Output ONLY the specific file(s) you are updating or adding.
- Format EVERY updated/new file as its own fenced code block with its exact path on the fence line (e.g. \`\`\`tsx src/pages/OrderPage.tsx).
- Output the COMPLETE updated content for each modified file (no "// ... rest of file" placeholders).
- STRICTLY React + TypeScript + Vite + Tailwind CSS + lucide-react. Always preserve existing exports and imports.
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

  return `[Final +1 QA / Fix Batch — Targeted Patch Mode]
${AEGIS_TASK_NO_ROUTE_RULE}
Fix ALL compiler / syntax errors listed below (unclosed strings/JSX tags, typos like \`conststartIndex\`, missing braces, etc.).
Output ONLY the fixed file(s), each as a complete fenced code block with its exact file path on the fence line (e.g. \`\`\`tsx src/pages/OrderPage.tsx).
Do NOT alter unrelated files or remove working features.

Compiler Errors:
${errList}

Broken File(s):
${filesBlock}`;
}
