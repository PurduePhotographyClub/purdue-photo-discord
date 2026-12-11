import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { Env } from '../discord/types';
import type { EquipmentLoanSyncInternalEvent } from '../internal-events/types';
import { parseInternalEvent } from '../internal-events/parser';
import { handleInternalEventsRoute } from '../routes/internalEvents';
import {
  handleEquipmentLoanActionButton,
  isEquipmentLoanActionButtonCustomId,
  syncEquipmentLoanChannel,
} from './discordEquipmentLoanService';
import { sendDiscordMessage } from './discordMessageService';
import { syncEquipmentRequestMessage } from './discordEquipmentRequestService';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('pending club equipment requests post a review card with Discord approval controls', async () => {
  const bodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === 'POST' && url.pathname.endsWith('/messages')) {
      assert.equal(
        url.pathname,
        '/api/v10/channels/1517861087947657389/messages',
      );
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Response.json({ id: '444444444444444444' });
    }
    if (url.pathname.endsWith('/messages')) return Response.json([]);
    throw new Error(`Unexpected request ${url.pathname}`);
  };
  const event = {
    ...createLoanEvent(),
    status: 'pending' as const,
  };
  assert.equal(
    await syncEquipmentRequestMessage(createEnv(), event),
    '444444444444444444',
  );
  const body = JSON.stringify(bodies[0]);
  assert.match(body, /equipment_loan:approve:loan-123/);
  assert.match(body, /equipment_loan:reject:loan-123/);
  assert.match(body, /Camera/);
  assert.match(body, /Borrower/);
  assert.equal(bodies[0]?.enforce_nonce, true);
});

test('equipment denial opens a modal before calling the loan action API', async () => {
  for (const action of ['reject']) {
    const customId = `equipment_loan:${action}:loan-123`;
    assert.equal(isEquipmentLoanActionButtonCustomId(customId), true);
    const result = await handleEquipmentLoanActionButton(
      {
        data: { custom_id: customId },
        member: { user: { id: '222222222222222222' } },
      } as Parameters<typeof handleEquipmentLoanActionButton>[0],
      {
        ...createEnv(),
        INTERNAL_TOKEN: 'test-internal-token',
        API_WORKER: {
          async fetch(_request: Request): Promise<Response> {
            throw new Error('Opening a review modal must not change a loan.');
          },
        } as Fetcher,
      },
    );
    assert.equal(result.type, 9);
    assert.equal(
      result.data?.custom_id,
      `equipment_review_modal:${action}:loan-123`,
    );
  }
});

test('equipment review cards update in place and remove approval controls after resolution', async () => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init?.method, 'PATCH');
    assert.equal(
      url.pathname,
      '/api/v10/channels/1517861087947657389/messages/444444444444444444',
    );
    const body = String(init.body);
    assert.doesNotMatch(body, /equipment_loan:(approve|reject):/);
    return Response.json({ id: '444444444444444444' });
  };
  for (const status of ['approved', 'rejected', 'returned'] as const) {
    assert.equal(
      await syncEquipmentRequestMessage(createEnv(), {
        ...createLoanEvent(),
        reviewMessageId: '444444444444444444',
        status,
      }),
      '444444444444444444',
    );
  }
});

test('equipment review cards replace missing messages but preserve other Discord errors', async () => {
  let missing = true;
  let posts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === 'PATCH') {
      return Response.json(
        { message: 'error' },
        { status: missing ? 404 : 403 },
      );
    }
    if (init?.method === 'POST') {
      posts += 1;
      return Response.json({ id: '555555555555555555' });
    }
    if (url.pathname.endsWith('/messages')) return Response.json([]);
    throw new Error(`Unexpected request ${url.pathname}`);
  };
  const event = {
    ...createLoanEvent(),
    reviewMessageId: '444444444444444444',
    reviewNote: 'Bring the camera case.',
    status: 'pending' as const,
  };
  assert.equal(
    await syncEquipmentRequestMessage(createEnv(), event),
    '555555555555555555',
  );
  missing = false;
  await assert.rejects(syncEquipmentRequestMessage(createEnv(), event));
  assert.equal(posts, 1);
});

test('personal gear and reminders do not post club review cards', async () => {
  globalThis.fetch = async () => {
    throw new Error('Unexpected Discord request');
  };
  assert.equal(
    await syncEquipmentRequestMessage(createEnv(), createReminderEvent()),
    null,
  );
  assert.equal(
    await syncEquipmentRequestMessage(createEnv(), {
      ...createLoanEvent(),
      status: 'pending',
      isPpcOwned: false,
    }),
    null,
  );
  assert.equal(
    await syncEquipmentRequestMessage(createEnv(), createLoanEvent()),
    null,
  );
});

test('equipment reminder keys survive parsing and reject invalid input', () => {
  const payload = {
    ...createReminderEvent(),
    borrower: {
      discordId: '111111111111111111',
      name: 'Borrower',
      userId: 'borrower',
    },
    channelId: null,
    messageId: null,
    reminderKey: '2026-12-10T12:00:00.000Z',
    reviewNote: 'Bring the camera case.',
    reviewMessageId: '444444444444444444',
  };
  const parsed = parseInternalEvent(payload);
  assert.equal(parsed.kind, 'equipmentLoan');
  assert.equal(
    parsed.kind === 'equipmentLoan' ? parsed.event.reminderKey : undefined,
    payload.reminderKey,
  );
  assert.equal(
    parsed.kind === 'equipmentLoan' ? parsed.event.reviewMessageId : undefined,
    payload.reviewMessageId,
  );
  assert.equal(
    parsed.kind === 'equipmentLoan' ? parsed.event.reviewNote : undefined,
    payload.reviewNote,
  );
  const dueToday = parseInternalEvent({
    ...payload,
    reminderKind: 'due_today',
  });
  assert.equal(
    dueToday.kind === 'equipmentLoan' ? dueToday.event.reminderKind : undefined,
    'due_today',
  );
  assert.throws(
    () => parseInternalEvent({ ...payload, reminderKind: 'every_half_hour' }),
    /reminderKind/,
  );
  assert.throws(
    () => parseInternalEvent({ ...payload, reviewNote: 'x'.repeat(501) }),
    /reviewNote/,
  );
  assert.throws(
    () => parseInternalEvent({ ...payload, reviewMessageId: 'wrong' }),
    /reviewMessageId/,
  );
  for (const reminderKey of [123, 'x'.repeat(129)]) {
    assert.throws(
      () => parseInternalEvent({ ...payload, reminderKey }),
      /reminderKey/,
    );
  }
});

test('the final equipment reminder says DUE TODAY! in the channel and borrower DM', async () => {
  const contents: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (
      init?.method === 'POST' &&
      url.pathname.endsWith('/users/@me/channels')
    ) {
      return Response.json({ id: 'dm-channel-123' });
    }
    if (init?.method === 'POST' && url.pathname.endsWith('/messages')) {
      const body = JSON.parse(String(init.body)) as { content: string };
      contents.push(body.content);
      return Response.json({ id: 'reminder-message' });
    }
    if (url.pathname.endsWith('/messages')) return Response.json([]);
    throw new Error(`Unexpected request ${url.pathname}`);
  };
  const result = await syncEquipmentLoanChannel(createEnv(), {
    ...createReminderEvent(),
    reminderKind: 'due_today',
  });
  assert.equal(result.reminderDelivered, true);
  assert.equal(contents.length, 2);
  for (const content of contents) {
    assert.match(content, /DUE TODAY!/);
    assert.match(content, /Camera/);
    assert.match(content, /Jul 13, 2026, 8:00 AM/);
    assert.doesNotMatch(content, /overdue|was due/);
  }
});

for (const scenario of [
  { kind: 'due_soon', channelStatus: 200, dmStatus: 200 },
  { kind: 'due_today', channelStatus: 200, dmStatus: 200 },
  { kind: 'overdue', channelStatus: 200, dmStatus: 200 },
  { kind: 'due_today', channelStatus: 200, dmStatus: 403 },
  { kind: 'due_today', channelStatus: 404, dmStatus: 200 },
  { kind: 'due_today', channelStatus: 404, dmStatus: 403 },
] as const) {
  test(`equipment reminder ingress preserves delivery state for ${scenario.kind}, channel ${scenario.channelStatus}, DM ${scenario.dmStatus}`, async () => {
    let messageAttempts = 0;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (
        init?.method === 'POST' &&
        url.pathname.endsWith('/users/@me/channels')
      ) {
        return Response.json({ id: 'dm-channel-123' });
      }
      if (init?.method === 'POST' && url.pathname.endsWith('/messages')) {
        messageAttempts += 1;
        const status = url.pathname.includes('/dm-channel-123/')
          ? scenario.dmStatus
          : scenario.channelStatus;
        return Response.json(
          status === 200
            ? { id: 'reminder-message' }
            : { message: 'Unavailable' },
          { status },
        );
      }
      if (url.pathname.endsWith('/messages')) return Response.json([]);
      throw new Error(`Unexpected request ${url.pathname}`);
    };
    const event: EquipmentLoanSyncInternalEvent = {
      ...createReminderEvent(),
      borrower: {
        discordId: '111111111111111111',
        name: 'Borrower',
        userId: 'user-123',
      },
      channelId: '222222222222222222',
      messageId: '333333333333333333',
      reminderKind: scenario.kind,
    };
    const response = await handleInternalEventsRoute(
      await createSignedEquipmentRequest(event),
      {
        ...createEnv(),
        ENVIRONMENT: 'local',
        WORKER_SECRET: 'test-worker-secret',
      },
    );
    assert.equal(response.status, 200);
    assert.equal(messageAttempts, 2);
    assert.deepEqual(await response.json(), {
      channelId: scenario.channelStatus === 404 ? null : event.channelId,
      messageId: scenario.channelStatus === 404 ? null : event.messageId,
      reminderDelivered:
        scenario.channelStatus === 200 || scenario.dmStatus === 200,
      staleChannel: scenario.channelStatus === 404,
      ok: true,
      type: event.type,
    });
  });
}

test('daily equipment reminders reuse retry nonces and change them after delivery', async () => {
  const nonces: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      return Response.json({ id: 'dm-channel-123' });
    }
    if (method === 'GET' && url.pathname.endsWith('/messages')) {
      return Response.json([]);
    }
    if (method === 'POST' && url.pathname.endsWith('/messages')) {
      const body = JSON.parse(String(init?.body)) as { nonce: string };
      nonces.push(body.nonce);
      return Response.json({ id: 'reminder-message' });
    }
    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };
  const event = { ...createReminderEvent(), reminderKey: 'first-reminder' };
  await syncEquipmentLoanChannel(createEnv(), event);
  await syncEquipmentLoanChannel(createEnv(), event);
  await syncEquipmentLoanChannel(createEnv(), {
    ...event,
    reminderKind: 'overdue',
  });
  await syncEquipmentLoanChannel(createEnv(), {
    ...event,
    reminderKey: 'next-reminder',
  });

  assert.equal(nonces.length, 8);
  assert.deepEqual(nonces.slice(0, 2), nonces.slice(2, 4));
  assert.deepEqual(nonces.slice(0, 2), nonces.slice(4, 6));
  assert.notEqual(nonces[0], nonces[1]);
  assert.notEqual(nonces[0], nonces[6]);
  assert.notEqual(nonces[1], nonces[7]);
});

test('equipment reminder sync reports failure when every delivery fails', async () => {
  let directMessageAttempts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (method === 'PUT' && url.pathname.includes('/permissions/')) {
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH' && url.pathname.endsWith('/messages/message-123')) {
      return Response.json({ id: 'message-123' });
    }
    if (method === 'GET' && url.pathname.endsWith('/messages')) {
      return Response.json({ message: 'unavailable' }, { status: 500 });
    }
    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      directMessageAttempts += 1;
      return Response.json({ message: 'unavailable' }, { status: 500 });
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await syncEquipmentLoanChannel(
    createEnv(),
    createReminderEvent(),
  );

  assert.deepEqual(result, {
    channelId: 'channel-123',
    messageId: 'message-123',
    reminderDelivered: false,
    staleChannel: false,
  });
  assert.equal(directMessageAttempts, 1);
});

test('equipment reminder succeeds by DM and clears a missing channel', async () => {
  const messageBodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/channel-123/messages'
    ) {
      return Response.json([]);
    }
    if (
      method === 'POST' &&
      url.pathname === '/api/v10/channels/channel-123/messages'
    ) {
      messageBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>,
      );
      return Response.json({ message: 'unknown channel' }, { status: 404 });
    }
    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      return Response.json({ id: 'dm-channel-123' });
    }
    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/dm-channel-123/messages'
    ) {
      return Response.json([]);
    }
    if (
      method === 'POST' &&
      url.pathname === '/api/v10/channels/dm-channel-123/messages'
    ) {
      messageBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>,
      );
      return Response.json({ id: 'dm-message-123' });
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await syncEquipmentLoanChannel(
    createEnv(),
    createReminderEvent(),
  );

  assert.deepEqual(result, {
    channelId: null,
    messageId: null,
    reminderDelivered: true,
    staleChannel: true,
  });
  assert.equal(messageBodies.length, 2);
  assert.equal(
    messageBodies.every(
      (body) => body.enforce_nonce === true && typeof body.nonce === 'string',
    ),
    true,
  );
});

test('equipment reminder without a channel delivers by DM without creating one', async () => {
  let guildChannelCreates = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (method === 'POST' && url.pathname.endsWith('/guild-123/channels')) {
      guildChannelCreates += 1;
      return Response.json({ id: 'unexpected-loan-channel' });
    }
    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      return Response.json({ id: 'dm-channel-123' });
    }
    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/dm-channel-123/messages'
    ) {
      return Response.json([]);
    }
    if (
      method === 'POST' &&
      url.pathname === '/api/v10/channels/dm-channel-123/messages'
    ) {
      return Response.json({ id: 'dm-message-123' });
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await syncEquipmentLoanChannel(createEnv(), {
    ...createReminderEvent(),
    channelId: null,
    messageId: null,
  });

  assert.deepEqual(result, {
    channelId: null,
    messageId: null,
    reminderDelivered: true,
    staleChannel: false,
  });
  assert.equal(guildChannelCreates, 0);
});

test('a lender-only DM reports that the primary reminder was not delivered', async () => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      const body = JSON.parse(String(init?.body)) as { recipient_id?: string };
      return body.recipient_id === 'borrower-123'
        ? Response.json({ message: 'dm closed' }, { status: 500 })
        : Response.json({ id: 'lender-dm-channel' });
    }
    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/lender-dm-channel/messages'
    ) {
      return Response.json([]);
    }
    if (
      method === 'POST' &&
      url.pathname === '/api/v10/channels/lender-dm-channel/messages'
    ) {
      return Response.json({ id: 'lender-dm-message' });
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await syncEquipmentLoanChannel(createEnv(), {
    ...createReminderEvent(),
    channelId: null,
    lender: {
      discordId: 'lender-123',
      name: 'Lender',
      userId: 'lender-user-123',
    },
    messageId: null,
  });

  assert.deepEqual(result, {
    channelId: null,
    messageId: null,
    reminderDelivered: false,
    staleChannel: false,
  });
});

test('a stale channel is reported even when the borrower delivery fails', async () => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/channel-123/messages'
    ) {
      return Response.json({ message: 'unknown channel' }, { status: 404 });
    }
    if (method === 'POST' && url.pathname.endsWith('/users/@me/channels')) {
      return Response.json({ message: 'dm closed' }, { status: 500 });
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await syncEquipmentLoanChannel(
    createEnv(),
    createReminderEvent(),
  );

  assert.deepEqual(result, {
    channelId: null,
    messageId: null,
    reminderDelivered: false,
    staleChannel: true,
  });
});

test('nonce-bearing messages reconcile an ambiguous Discord delivery after posting', async () => {
  let postAttempts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (method === 'POST' && url.pathname.endsWith('/messages')) {
      postAttempts += 1;
      throw new Error('Connection closed after request upload');
    }
    if (
      method === 'GET' &&
      url.pathname === '/api/v10/channels/channel-123/messages'
    ) {
      assert.equal(url.searchParams.get('limit'), '100');
      return Response.json([
        {
          author: { bot: true, id: 'application-123' },
          id: 'existing-message',
          nonce: 'stable-reminder-nonce',
        },
      ]);
    }
    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  const result = await sendDiscordMessage(createEnv(), {
    channelId: 'channel-123',
    content: 'Reminder',
    nonce: 'stable-reminder-nonce',
  });

  assert.deepEqual(result, {
    author: { bot: true, id: 'application-123' },
    id: 'existing-message',
    nonce: 'stable-reminder-nonce',
  });
  assert.equal(postAttempts, 1);
});

test('nonce reconciliation never adopts another author message', async () => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';

    if (method === 'POST' && url.pathname.endsWith('/messages')) {
      throw new Error('Connection closed after request upload');
    }
    if (method === 'GET' && url.pathname.endsWith('/messages')) {
      return Response.json([
        {
          author: { bot: false, id: 'foreign-user' },
          id: 'foreign-message',
          nonce: 'stable-reminder-nonce',
        },
      ]);
    }

    throw new Error(`Unexpected Discord API call: ${method} ${url.pathname}`);
  };

  await assert.rejects(
    sendDiscordMessage(createEnv(), {
      channelId: 'channel-123',
      content: 'Reminder',
      nonce: 'stable-reminder-nonce',
    }),
    /Connection closed after request upload/,
  );
});

function createEnv(): Env {
  return {
    DISCORD_TOKEN: 'test-discord-token',
    DISCORD_GUILD_ID: 'guild-123',
    DISCORD_APPLICATION_ID: 'application-123',
  };
}

async function createSignedEquipmentRequest(
  event: EquipmentLoanSyncInternalEvent,
) {
  const body = JSON.stringify(event);
  const nonce = crypto.randomUUID();
  const timestamp = String(Date.now());
  const path = '/internal/events';
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('test-worker-secret'),
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(['POST', path, timestamp, nonce, body].join('\n')),
  );
  const signatureHex = [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return new Request(`https://discord.internal${path}`, {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      'x-pccbot-nonce': nonce,
      'x-pccbot-timestamp': timestamp,
      'x-pccbot-signature': `sha256=${signatureHex}`,
    },
  });
}

function createReminderEvent(): EquipmentLoanSyncInternalEvent {
  return { ...createLoanEvent(), reminderKind: 'due_soon' };
}

function createLoanEvent(): EquipmentLoanSyncInternalEvent {
  return {
    borrower: {
      discordId: 'borrower-123',
      name: 'Borrower',
      userId: 'user-123',
    },
    channelId: 'channel-123',
    dueDate: '2026-07-13T12:00:00.000Z',
    equipment: {
      assetTag: 'CAM-1',
      category: 'camera',
      id: 'equipment-123',
      model: 'Model',
      name: 'Camera',
    },
    isPpcOwned: true,
    lender: null,
    loanId: 'loan-123',
    messageId: 'message-123',
    notes: null,
    requestedAt: '2026-07-01T12:00:00.000Z',
    approvedAt: '2026-07-02T12:00:00.000Z',
    returnedAt: null,
    status: 'active',
    syncRevision: 1,
    termsSnapshot: null,
    type: 'website.equipment.loan.sync',
    updateChannel: false,
  };
}
