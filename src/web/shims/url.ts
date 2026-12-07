/** `node:url` for the browser build. Paths are POSIX inside the in-memory volume. */
export function pathToFileURL(path: string): URL {
  return new URL(`file://${encodeURI(path.startsWith('/') ? path : `/${path}`)}`);
}

export function fileURLToPath(url: string | URL): string {
  const parsed = typeof url === 'string' ? new URL(url) : url;
  return decodeURIComponent(parsed.pathname);
}

const NodeURL = globalThis.URL;
export { NodeURL as URL };
export default { pathToFileURL, fileURLToPath, URL: NodeURL };
