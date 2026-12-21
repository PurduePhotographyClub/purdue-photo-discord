/**
 * Checks signed Worker-to-Gateway API calls.
 *
 * We do not send WORKER_SECRET as a bearer token. The Worker signs the
 * body, path, method, and timestamp; the Gateway recomputes that signature.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

const SIGNATURE_HEADER = 'x-pccbot-signature';
const TIMESTAMP_HEADER = 'x-pccbot-timestamp';
const NONCE_HEADER = 'x-pccbot-nonce';
const MAX_CLOCK_SKEW_MS = 60_000;
const NONCE_TTL_MS = MAX_CLOCK_SKEW_MS * 2 + 15_000;
const MAX_NONCE_LENGTH = 128;
const MAX_STORED_NONCES = 4_096;
const seenNonces = new Map<string, number>();

export function isSignedGatewayRequest(
  request: IncomingMessage,
  options: {
    body: string;
    path: string;
    secret: string;
  },
): boolean {
  // The route passes the already-read body so the signature covers exactly what
  // will be parsed and applied.
  const timestamp = getHeader(request, TIMESTAMP_HEADER);
  const nonce = getHeader(request, NONCE_HEADER);
  const signature = getHeader(request, SIGNATURE_HEADER);

  // Missing, malformed, or stale auth data is a fast no. The timestamp and
  // single-use nonce prevent replayed requests if a signed call is captured.
  if (
    !timestamp ||
    !nonce ||
    !signature ||
    !isFreshTimestamp(timestamp) ||
    !isValidNonce(nonce)
  ) {
    return false;
  }

  const expectedSignature = signGatewayRequest({
    body: options.body,
    method: request.method ?? '',
    nonce,
    path: options.path,
    secret: options.secret,
    timestamp,
  });

  if (!safeEqual(signature, expectedSignature)) {
    return false;
  }

  return claimNonce(nonce);
}

function signGatewayRequest(options: {
  body: string;
  method: string;
  nonce: string;
  path: string;
  secret: string;
  timestamp: string;
}): string {
  // Keep this private to the verifier. The Worker has the matching signer in its
  // gateway API service.
  const digest = createHmac('sha256', options.secret)
    .update(
      // This exact order is shared with the Worker signer.
      [
        options.method.toUpperCase(),
        options.path,
        options.timestamp,
        options.nonce,
        options.body,
      ].join('\n'),
    )
    .digest('hex');

  return `sha256=${digest}`;
}

function isFreshTimestamp(timestamp: string): boolean {
  // A small skew window is enough for normal Worker/VPS clock drift while making
  // captured requests age out quickly.
  const parsed = Number(timestamp);

  return (
    Number.isFinite(parsed) &&
    Math.abs(Date.now() - parsed) <= MAX_CLOCK_SKEW_MS
  );
}

function isValidNonce(nonce: string): boolean {
  return nonce.length > 0 && nonce.length <= MAX_NONCE_LENGTH;
}

function claimNonce(nonce: string): boolean {
  const now = Date.now();
  for (const [storedNonce, expiresAt] of seenNonces) {
    if (expiresAt <= now) {
      seenNonces.delete(storedNonce);
    }
  }

  const existingExpiry = seenNonces.get(nonce);
  if (existingExpiry !== undefined && existingExpiry > now) {
    return false;
  }

  if (seenNonces.size >= MAX_STORED_NONCES) {
    const oldestKey = seenNonces.keys().next().value;
    if (oldestKey !== undefined) {
      seenNonces.delete(oldestKey);
    }
  }

  seenNonces.set(nonce, now + NONCE_TTL_MS);
  return true;
}

function getHeader(
  request: IncomingMessage,
  headerName: string,
): string | undefined {
  // Node can expose repeated headers as arrays; these auth headers should be
  // single values, so arrays are treated as missing.
  const value = request.headers[headerName];

  return typeof value === 'string' ? value : undefined;
}

function safeEqual(left: string, right: string): boolean {
  // timingSafeEqual throws when lengths differ, so check length first while still
  // using constant-time comparison for same-sized signatures.
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return (
    leftBuffer.byteLength === rightBuffer.byteLength &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}
