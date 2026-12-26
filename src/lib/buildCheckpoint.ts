export interface AegisBuildCheckpoint {
  chatId: string;
  userPrompt: string;
  plannedFiles: string[];
  completedFiles: Record<string, string>;
  currentBatchIndex: number;
  failedDueToError?: boolean;
  updatedAt: string;
}

const CHECKPOINT_PREFIX = 'averia:build-checkpoint:';

export function getCheckpointStorageKey(chatId: string): string {
  return `${CHECKPOINT_PREFIX}${chatId || 'default'}`;
}

export function saveBuildCheckpoint(checkpoint: AegisBuildCheckpoint): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      getCheckpointStorageKey(checkpoint.chatId),
      JSON.stringify({
        ...checkpoint,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Gracefully ignore storage quota / private mode errors
  }
}

export function loadBuildCheckpoint(chatId: string): AegisBuildCheckpoint | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(getCheckpointStorageKey(chatId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AegisBuildCheckpoint;
    if (!parsed || !Array.isArray(parsed.plannedFiles) || parsed.plannedFiles.length === 0) {
      return null;
    }
    return {
      chatId: parsed.chatId || chatId,
      userPrompt: typeof parsed.userPrompt === 'string' ? parsed.userPrompt : '',
      plannedFiles: parsed.plannedFiles,
      completedFiles: parsed.completedFiles && typeof parsed.completedFiles === 'object' ? parsed.completedFiles : {},
      currentBatchIndex: typeof parsed.currentBatchIndex === 'number' && parsed.currentBatchIndex >= 0 ? parsed.currentBatchIndex : 0,
      failedDueToError: Boolean(parsed.failedDueToError),
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearBuildCheckpoint(chatId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(getCheckpointStorageKey(chatId));
  } catch {
    // Ignore storage errors
  }
}
