import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { GatewayInternalEvent } from '@pccbot/shared';
import { DISCORD_ROLE_IDS } from '../config/discord-role-ids';
import type { Env } from '../discord/types';
import { handleGatewayEvent } from './gatewayEventService';

const WEBSITE_VERIFIED_ROLE_ID = DISCORD_ROLE_IDS.websiteVerified;
const UNVERIFIED_ROLE_ID = '1503180707550199999';
const DISCORD_ID = '123456789012345678';
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('gateway rejoin enqueues a sync for the member in the configured guild', async () => {
  const calls: Request[] = [];
  installDiscordFetchMock([WEBSITE_VERIFIED_ROLE_ID]);
  const env = joinedMemberEnv(async (request) => {
    calls.push(request);
    return Response.json({ queued: true });
  });
  assert.deepEqual(await handleGatewayEvent(memberJoinEvent(), env), {
    handled: true,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, 'POST');
  assert.equal(
    new URL(calls[0]!.url).pathname,
    '/api/v1/memberships/discord-rejoin',
  );
  assert.equal(
    calls[0]?.headers.get('x-internal-token'),
    'test-internal-token',
  );
  assert.equal(
    calls[0]?.headers.get('x-pcc-internal-source'),
    'discord-worker',
  );
  assert.deepEqual(await calls[0]?.json(), { discordId: DISCORD_ID });
});

test('gateway rejoin ignores member events from a different guild', async () => {
  const calls = installDiscordFetchMock([WEBSITE_VERIFIED_ROLE_ID]);
  const env = joinedMemberEnv(async () => {
    throw new Error('Unexpected API call');
  });
  assert.deepEqual(
    await handleGatewayEvent(memberJoinEvent('other-guild'), env),
    { handled: false },
  );
  assert.equal(calls.length, 0);
});

test('gateway rejoin still applies the configured distinct unverified role while the membership API is unavailable', async () => {
  const calls = installDiscordFetchMock([]);
  const env: Env = {
    ...joinedMemberEnv(async () => new Response(null, { status: 503 })),
    DISCORD_UNVERIFIED_ROLE_ID: UNVERIFIED_ROLE_ID,
  };
  assert.deepEqual(await handleGatewayEvent(memberJoinEvent(), env), {
    handled: true,
  });
  assert.ok(
    calls.includes(
      `PUT /api/v10/guilds/guild-123/members/${DISCORD_ID}/roles/${UNVERIFIED_ROLE_ID}`,
    ),
  );
  assert.equal(
    calls.includes(
      `PUT /api/v10/guilds/guild-123/members/${DISCORD_ID}/roles/${WEBSITE_VERIFIED_ROLE_ID}`,
    ),
    false,
  );
});

test('gateway rejoin never grants verified role when DISCORD_UNVERIFIED_ROLE_ID is unset or matches verified role', async () => {
  const callsUnset = installDiscordFetchMock([]);
  const envUnset = joinedMemberEnv(async () => Response.json({ queued: true }));
  assert.deepEqual(await handleGatewayEvent(memberJoinEvent(), envUnset), {
    handled: true,
  });
  assert.equal(
    callsUnset.some((call) => call.startsWith('PUT ')),
    false,
  );

  const callsMatching = installDiscordFetchMock([]);
  const envMatching: Env = {
    ...joinedMemberEnv(async () => Response.json({ queued: true })),
    DISCORD_UNVERIFIED_ROLE_ID: WEBSITE_VERIFIED_ROLE_ID,
  };
  assert.deepEqual(await handleGatewayEvent(memberJoinEvent(), envMatching), {
    handled: true,
  });
  assert.equal(
    callsMatching.some((call) => call.startsWith('PUT ')),
    false,
  );
});

function installDiscordFetchMock(existingRoleIds: string[]) {
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${url.pathname}`);
    return method === 'GET'
      ? Response.json({ roles: existingRoleIds })
      : new Response(null, { status: 204 });
  };
  return requests;
}

function memberJoinEvent(guildId = 'guild-123'): GatewayInternalEvent {
  return {
    eventType: 'GUILD_MEMBER_ADD',
    guildId,
    payload: {},
    receivedAt: '2026-12-16T18:00:00.000Z',
    type: 'discord.gateway.event',
    userId: DISCORD_ID,
  };
}

function joinedMemberEnv(
  fetcher: (request: Request) => Promise<Response>,
): Env {
  return {
    DISCORD_GUILD_ID: 'guild-123',
    DISCORD_TOKEN: 'test-discord-token',
    API_WORKER: { fetch: fetcher } as unknown as Fetcher,
    INTERNAL_TOKEN: 'test-internal-token',
  };
}
