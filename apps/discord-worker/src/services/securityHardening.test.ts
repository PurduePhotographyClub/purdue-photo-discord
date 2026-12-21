import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DISCORD_ROLE_IDS } from '../config/discord-role-ids';
import { verifyDiscordRequest } from '../discord/signature';
import type { Env } from '../discord/types';
import { parseInternalEvent } from '../internal-events/parser';
import { redactSensitiveString } from '../utils/logger';
import { deleteDiscordCompetition } from './discordCompetitionService';
import {
  completeDiscordServerVerification,
  resolveWebsiteStaffRoleForDiscordMember,
  syncDiscordMemberRoles,
} from './discordMemberRoleService';
import { requestWebsiteApi } from './websiteApiService';

const originalFetch = globalThis.fetch;
const DISCORD_ID = '123456789012345678';
const GUILD_ID = '223456789012345678';
const MEMBER_ROLE_ID = '1519105703736770600';
const FACILITIES_ROLE_ID = '1519105558127575141';

const roleConfiguration = {
  facilitiesRoleId: FACILITIES_ROLE_ID,
  managedRoleIds: [MEMBER_ROLE_ID, FACILITIES_ROLE_ID],
  memberRoleId: MEMBER_ROLE_ID,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('redactSensitiveString scrubs Authorization Bearer and Bot credentials completely', () => {
  const redactedBot = redactSensitiveString(
    'Failed request Authorization: Bot MTExMjIyMzMz.secret.token123',
  );
  const redactedBearer = redactSensitiveString(
    'Upstream header authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
  );

  assert.equal(redactedBot.includes('MTExMjIyMzMz'), false);
  assert.equal(redactedBot.includes('secret.token123'), false);
  assert.equal(redactedBearer.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(redactedBearer.includes('payload.sig'), false);
  assert.equal(
    redactSensitiveString(
      'The bot lacks required basic moderation permissions.',
    ),
    'The bot lacks required basic moderation permissions.',
  );
  assert.equal(
    redactSensitiveString('Cookie: a=1; __Host-sid=SUPER_SECRET_SESSION'),
    'Cookie: [redacted]',
  );
});

test('verifyDiscordRequest rejects stale timestamps and oversized payloads before verification', async () => {
  const staleTimestamp = String(Math.floor(Date.now() / 1_000) - 600);
  const staleRequest = new Request('https://discord.example/interactions', {
    body: JSON.stringify({ type: 1 }),
    headers: {
      'x-signature-ed25519': '00'.repeat(64),
      'x-signature-timestamp': staleTimestamp,
    },
    method: 'POST',
  });
  const staleResult = await verifyDiscordRequest(staleRequest, {
    DISCORD_PUBLIC_KEY: '00'.repeat(32),
  });
  assert.equal(staleResult.ok, false);
  assert.equal(staleResult.status, 401);

  const freshTimestamp = String(Math.floor(Date.now() / 1_000));
  const oversizedRequest = new Request('https://discord.example/interactions', {
    body: 'a'.repeat(130 * 1_024),
    headers: {
      'x-signature-ed25519': '00'.repeat(64),
      'x-signature-timestamp': freshTimestamp,
    },
    method: 'POST',
  });
  const oversizedResult = await verifyDiscordRequest(oversizedRequest, {
    DISCORD_PUBLIC_KEY: '00'.repeat(32),
  });
  assert.equal(oversizedResult.ok, false);
  assert.equal(oversizedResult.status, 413);
});

test('parseInternalEvent rejects path traversal in gateway and message snowflake IDs', () => {
  assert.throws(
    () =>
      parseInternalEvent({
        channelId: '../guilds/123/channels',
        eventType: 'MESSAGE_CREATE',
        payload: {},
        type: 'discord.gateway.event',
      }),
    /snowflake/i,
  );
  assert.throws(
    () =>
      parseInternalEvent({
        channelId: '123456789012345678',
        content: 'hello',
        messageId: '../../roles/123',
        type: 'website.discord.message',
      }),
    /snowflake/i,
  );
});

test('syncDiscordMemberRoles revokes jobsAccess on revocation without membershipExpired and blocks quarantined members', async () => {
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${url.pathname}`);
    if (method === 'GET' && url.pathname.endsWith(`/members/${DISCORD_ID}`)) {
      return Response.json({
        roles: [
          DISCORD_ROLE_IDS.websiteVerified,
          MEMBER_ROLE_ID,
          DISCORD_ROLE_IDS.jobsAccess,
        ],
      });
    }
    return new Response(null, { status: 204 });
  };

  const result = await syncDiscordMemberRoles(createEnv(), {
    discordId: DISCORD_ID,
    membershipExpired: false,
    roleConfiguration,
    tier: null,
  });

  assert.ok(result.removedRoleIds.includes(DISCORD_ROLE_IDS.jobsAccess));
  assert.ok(result.removedRoleIds.includes(MEMBER_ROLE_ID));

  // Quarantined member must not be re-granted verified or membership roles.
  const quarantinedRequests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    quarantinedRequests.push(`${method} ${url.pathname}`);
    if (method === 'GET' && url.pathname.endsWith(`/members/${DISCORD_ID}`)) {
      return Response.json({
        roles: [
          DISCORD_ROLE_IDS.honeypotRestricted,
          DISCORD_ROLE_IDS.executive,
        ],
      });
    }
    if (method === 'GET' && url.pathname.endsWith('/roles')) {
      return Response.json([
        { id: MEMBER_ROLE_ID, permissions: '0' },
        { id: FACILITIES_ROLE_ID, permissions: '0' },
      ]);
    }
    return new Response(null, { status: 204 });
  };

  const verifyResult = await completeDiscordServerVerification(
    createEnv(),
    DISCORD_ID,
  );
  assert.deepEqual(verifyResult.addedRoleIds, []);

  const syncQuarantined = await syncDiscordMemberRoles(createEnv(), {
    discordId: DISCORD_ID,
    roleConfiguration,
    tier: 'member',
  });
  assert.deepEqual(syncQuarantined.addedRoleIds, []);

  const staffResult = await resolveWebsiteStaffRoleForDiscordMember(
    createEnv(),
    DISCORD_ID,
  );
  assert.equal(staffResult.websiteRole, null);
  assert.deepEqual(staffResult.matchedRoleIds, []);
  assert.equal(
    quarantinedRequests.some((entry) => entry.startsWith('PUT ')),
    false,
  );
});

test('deleteDiscordCompetition refuses to delete channels that are not managed competition forums', async () => {
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${url.pathname}`);
    return Response.json({
      guild_id: GUILD_ID,
      id: '999999999999999999',
      parent_id: '888888888888888888',
      topic: 'general chat',
      type: 0,
    });
  };

  await assert.rejects(
    () => deleteDiscordCompetition(createEnv(), '999999999999999999'),
    /not a managed competition forum/i,
  );
  assert.deepEqual(requests, ['GET /api/v10/channels/999999999999999999']);
});

test('requestWebsiteApi prefers DISCORD_WORKER_INTERNAL_TOKEN over shared INTERNAL_TOKEN', async () => {
  let receivedToken: string | null = null;
  const env: Env = {
    API_WORKER: {
      fetch: async (request: Request) => {
        receivedToken = request.headers.get('x-internal-token');
        return Response.json({ ok: true });
      },
    } as unknown as Fetcher,
    DISCORD_WORKER_INTERNAL_TOKEN: 'dedicated-discord-token',
    INTERNAL_TOKEN: 'legacy-shared-token',
  };

  await requestWebsiteApi(env, '/health');
  assert.equal(receivedToken, 'dedicated-discord-token');
});

function createEnv(): Env {
  return {
    DISCORD_APPLICATION_ID: '323456789012345678',
    DISCORD_GUILD_ID: GUILD_ID,
    DISCORD_TOKEN: 'test-discord-token',
  };
}
