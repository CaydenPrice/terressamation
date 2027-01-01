/** Pages that stay open on a locked server: forms, chat, sponsors, and legal pages. */
const PUBLIC_EXACT_PATHS = new Set(['/privacy', '/terms', '/cookies', '/accessibility', '/licenses', '/sponsors']);

/** True when the route does not need the studio access key. */
export function isPublicPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return pathname.startsWith('/forms/') || pathname.startsWith('/chat/') || PUBLIC_EXACT_PATHS.has(clean);
}
