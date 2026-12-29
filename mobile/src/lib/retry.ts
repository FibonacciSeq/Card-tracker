/**
 * Tries again when the connection or the server failed. Any other answer from
 * the server, such as "signed out" or "not found", would only come back the same.
 */
export function retryLoad(count: number, error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return count < 2 && (status === undefined || status >= 500);
}
