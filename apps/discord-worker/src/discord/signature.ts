/**
 * Discord request verification.
 *
 * This is the trust boundary for interaction requests. Nothing should parse or
 * dispatch Discord payloads until this module has checked the Ed25519 signature.
 */
import { verifyKey } from 'discord-interactions';
import type { DiscordInteraction, Env } from './types';
import { getRequiredEnv } from '../utils/env';

export type DiscordRequestVerification =
  | {
      ok: true;
      interaction: DiscordInteraction;
    }
  | {
      ok: false;
      message: string;
      status: number;
    };

const MAX_INTERACTION_BODY_BYTES = 128 * 1_024;
const MAX_DISCORD_SIGNATURE_AGE_SECONDS = 5 * 60;

export async function verifyDiscordRequest(
  request: Request,
  env: Env,
): Promise<DiscordRequestVerification> {
  const signature = request.headers.get('x-signature-ed25519')?.trim();
  const timestamp = request.headers.get('x-signature-timestamp')?.trim();

  if (!signature || !timestamp) {
    return {
      ok: false,
      message: 'Missing Discord request signature.',
      status: 401,
    };
  }

  if (!isFreshDiscordTimestamp(timestamp)) {
    return {
      ok: false,
      message: 'Stale Discord request signature timestamp.',
      status: 401,
    };
  }

  const declaredContentLength = Number(request.headers.get('content-length'));
  if (
    Number.isFinite(declaredContentLength) &&
    declaredContentLength > MAX_INTERACTION_BODY_BYTES
  ) {
    return {
      ok: false,
      message: 'Discord interaction payload is too large.',
      status: 413,
    };
  }

  // Read the body exactly once with a strict byte limit and verify that
  // byte-for-byte string. Re-parsing before verifyKey would break Ed25519.
  const body = await readBoundedRequestText(
    request,
    MAX_INTERACTION_BODY_BYTES,
  );
  if (body === null) {
    return {
      ok: false,
      message: 'Discord interaction payload is too large.',
      status: 413,
    };
  }

  const publicKey = getRequiredEnv(env, 'DISCORD_PUBLIC_KEY');
  const isValid = await verifyKey(body, signature, timestamp, publicKey);

  if (!isValid) {
    return {
      ok: false,
      message: 'Bad request signature.',
      status: 401,
    };
  }

  // Parsing happens only after the signature is trusted, keeping malformed or
  // spoofed payloads out of the normal interaction dispatcher.
  const interaction = parseDiscordInteraction(body);

  if (!interaction) {
    return {
      ok: false,
      message: 'Invalid Discord interaction payload.',
      status: 400,
    };
  }

  return {
    ok: true,
    interaction,
  };
}

function isFreshDiscordTimestamp(timestamp: string): boolean {
  if (!/^\d{1,12}$/u.test(timestamp)) {
    return false;
  }

  const parsedSeconds = Number(timestamp);
  const nowSeconds = Math.floor(Date.now() / 1_000);
  return (
    Number.isSafeInteger(parsedSeconds) &&
    Math.abs(nowSeconds - parsedSeconds) <= MAX_DISCORD_SIGNATURE_AGE_SECONDS
  );
}

async function readBoundedRequestText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  if (!request.body) {
    return '';
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

function parseDiscordInteraction(body: string): DiscordInteraction | undefined {
  // Return undefined instead of throwing so the route can send a clean 400.
  try {
    const payload = JSON.parse(body) as unknown;

    if (!isRecord(payload) || typeof payload.type !== 'number') {
      return undefined;
    }

    return payload as unknown as DiscordInteraction;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  // Avoid reading fields from arrays/null/primitive JSON.
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
