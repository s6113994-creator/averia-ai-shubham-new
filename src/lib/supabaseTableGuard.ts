const missingTables = new Set<string>();

export function isSupabaseTableMissingError(error: unknown): boolean {
  if (!error) return false;
  const err = error as { status?: number; statusCode?: number; code?: string; message?: string };
  const status = err.status ?? err.statusCode;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    status === 404 ||
    code === 'PGRST205' ||
    code === '42P01' ||
    /not found|does not exist|schema cache/i.test(msg)
  );
}

export function isTableUnavailableForSession(tableName: string): boolean {
  return missingTables.has(tableName);
}

export function markTableUnavailableIf404(tableName: string, error: unknown): boolean {
  if (isSupabaseTableMissingError(error)) {
    missingTables.add(tableName);
    return true;
  }
  return false;
}
