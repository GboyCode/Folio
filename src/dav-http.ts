import type { DavWireRequest } from './webdav.ts';

export async function boundedText(response: Response, limit: number) {
  if (Number(response.headers.get('Content-Length')) > limit) { await response.body?.cancel(); throw new Error('WebDAV 响应超过大小限制。'); }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const parts: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw new Error('WebDAV 响应超过大小限制。'); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return new TextDecoder().decode(bytes);
}

export function davHeaders(request: DavWireRequest) {
  const auth = new TextEncoder().encode(`${request.username}:${request.password}`);
  const headers: Record<string, string> = { Authorization: `Basic ${btoa(String.fromCharCode(...auth))}`, Accept: 'application/json, application/xml;q=0.9, */*;q=0.1' };
  if (request.method === 'PROPFIND') headers.Depth = '0';
  if (request.method === 'PUT') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    headers[request.etag === null ? 'If-None-Match' : 'If-Match'] = request.etag ?? '*';
  }
  return headers;
}
