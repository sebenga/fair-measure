const AUTH_PATHS = new Set(['/login', '/register']);

/**
 * A path on this site to resume after sign-in.
 * Rejects other sites, protocol-relative URLs, and the auth screens themselves.
 */
export function safeReturnUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const url = value.trim();
  if (!url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  if (/[\s\\]/.test(url) || url.includes('://')) return null;
  const path = url.split(/[?#]/)[0];
  if (AUTH_PATHS.has(path)) return null;
  return url;
}
