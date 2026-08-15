/**
 * Reads the SSE API key from the page location, preferring the hash fragment.
 *
 * A fragment is never sent to the overlay's own host or leaked through a
 * `Referer` header, so `#key=…` keeps the secret out of every log but the
 * metrics API's own — which necessarily sees it, since `EventSource` cannot
 * send an Authorization header. `?key=…` stays supported for existing links.
 */
export function readKeyFromLocation(location: Location): string | null {
  return readParam(location, "key");
}

/** Reads the SSE endpoint override from the page location. */
export function readServerFromLocation(location: Location): string | null {
  return readParam(location, "server");
}

function readParam(location: Location, name: string): string | null {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(location.search);
  return hash.get(name) || query.get(name) || null;
}

/** Appends the API key to the SSE endpoint, preserving any existing query. */
export function withApiKey(serverUrl: string, apiKey: string): string {
  if (!apiKey) return serverUrl;
  const url = new URL(serverUrl, window.location.href);
  url.searchParams.set("key", apiKey);
  return url.toString();
}
