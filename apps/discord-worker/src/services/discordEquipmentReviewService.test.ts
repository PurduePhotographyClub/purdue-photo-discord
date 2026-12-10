import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InteractionType } from 'discord-interactions';
import type {
  ComponentInteraction,
  Env,
  ModalSubmitInteraction,
} from '../discord/types';
import { handleButtonInteraction } from '../components/buttons';
import { handleModalSubmitInteraction } from '../components/modals';
import { shouldDeferDiscordInteraction } from '../routes/discordInteractions';
import {
  createEquipmentReviewModal,
  handleEquipmentReviewModalSubmit,
  isEquipmentReviewButtonCustomId,
  isEquipmentReviewModalCustomId,
} from './discordEquipmentReviewService';

function button(action = 'approve'): ComponentInteraction {
  return {
    type: InteractionType.MESSAGE_COMPONENT,
    member: { user: { id: 'manager' } },
    data: { custom_id: `equipment_loan:${action}:loan-123`, component_type: 2 },
  };
}

function modal(
  action = 'reject',
  components: unknown[] = [
    {
      type: 18,
      component: {
        type: 4,
        custom_id: 'equipment_review_note',
        value: '  Pick up after the meeting.  ',
      },
    },
  ],
): ModalSubmitInteraction {
  return {
    type: InteractionType.MODAL_SUBMIT,
    member: { user: { id: 'manager' } },
    data: {
      custom_id: `equipment_review_modal:${action}:loan-123`,
      components,
    },
  };
}

function apiEnv(fetcher: (request: Request) => Promise<Response>): Env {
  return {
    INTERNAL_TOKEN: 'test-internal-token',
    API_WORKER: { fetch: fetcher } as Fetcher,
  };
}

test('Approve acts directly without opening a popup or sending review inputs', async () => {
  const interaction = button();
  assert.equal(shouldDeferDiscordInteraction(interaction), true);
  let requests = 0;
  const response = await handleButtonInteraction(
    interaction,
    apiEnv(async (request) => {
      requests += 1;
      assert.deepEqual(await request.json(), {
        action: 'approve',
        discordId: 'manager',
      });
      return Response.json({ ok: true, message: 'Request approved.' });
    }),
  );
  assert.equal(requests, 1);
  assert.equal(response.type, 4);
  assert.equal(response.data?.custom_id, undefined);
  assert.equal(response.data?.content, 'Request approved.');
});

test('Deny opens a note modal without requiring a return date', async () => {
  const response = await handleButtonInteraction(button('reject'), {});
  assert.equal(response.type, 9);
  assert.doesNotMatch(
    JSON.stringify(response.data),
    /equipment_review_due_date/,
  );
  assert.equal(shouldDeferDiscordInteraction(button('reject')), false);
});

test('denial modal submits its note to authenticated API review', async () => {
  const interaction = modal();
  assert.equal(shouldDeferDiscordInteraction(interaction), true);
  let requests = 0;
  const response = await handleModalSubmitInteraction(
    interaction,
    apiEnv(async (request) => {
      requests += 1;
      assert.equal(
        new URL(request.url).pathname,
        '/api/v1/loans/loan-123/action-by-discord',
      );
      assert.equal(
        request.headers.get('x-internal-token'),
        'test-internal-token',
      );
      assert.deepEqual(await request.json(), {
        action: 'reject',
        discordId: 'manager',
        reviewNote: 'Pick up after the meeting.',
      });
      return Response.json({ ok: true, message: 'Request denied.' });
    }),
  );
  assert.equal(requests, 1);
  assert.equal(response.data?.content, 'Request denied.');
});

test('denial submits a note without setting a due date and accepts legacy action rows', async () => {
  const interaction = modal('reject', [
    {
      type: 1,
      components: [
        {
          type: 4,
          custom_id: 'equipment_review_note',
          value: 'Needs repairs.',
        },
      ],
    },
  ]);
  const response = await handleModalSubmitInteraction(
    interaction,
    apiEnv(async (request) => {
      assert.deepEqual(await request.json(), {
        action: 'reject',
        discordId: 'manager',
        reviewNote: 'Needs repairs.',
      });
      return Response.json({ ok: true, message: 'Request denied.' });
    }),
  );
  assert.equal(response.data?.content, 'Request denied.');
});

test('stale approval modals and missing actors cannot change loans', async () => {
  const env = apiEnv(async () => {
    throw new Error('Unexpected request');
  });
  const missingDate = await handleEquipmentReviewModalSubmit(
    modal('approve', []),
    env,
  );
  assert.match(missingDate.data?.content ?? '', /equipment request/i);
  const noActor = await handleEquipmentReviewModalSubmit(
    { type: InteractionType.MODAL_SUBMIT, data: modal().data },
    env,
  );
  assert.match(noActor.data?.content ?? '', /Discord account/);
});

test('review modal failures and API validation errors produce useful responses', async (t) => {
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  const denied = await handleEquipmentReviewModalSubmit(
    modal(),
    apiEnv(async () =>
      Response.json({
        ok: false,
        message: 'Only equipment managers can deny.',
      }),
    ),
  );
  assert.equal(denied.data?.content, 'Only equipment managers can deny.');
  const failed = await handleEquipmentReviewModalSubmit(
    modal(),
    apiEnv(async () => {
      throw new Error('offline');
    }),
  );
  assert.match(failed.data?.content ?? '', /could not/i);
});

test('malformed review IDs and non-text modal values fail safely', async () => {
  for (const id of [
    'other:approve:loan-123',
    'equipment_loan:return:loan-123',
    'equipment_loan:approve:loan-123',
    'equipment_loan:approve:',
  ]) {
    assert.equal(isEquipmentReviewButtonCustomId(id), false);
  }
  assert.equal(isEquipmentReviewModalCustomId('other:approve:loan-123'), false);
  const response = createEquipmentReviewModal({
    ...button(),
    data: { custom_id: 'equipment_loan:approve:' },
  });
  assert.equal(response.type, 4);
  const interaction = {
    type: InteractionType.MODAL_SUBMIT,
    user: { id: 'manager' },
    data: {
      custom_id: 'equipment_review_modal:reject:loan-123',
      components: [
        null,
        {},
        {
          components: [
            null,
            { custom_id: 'equipment_review_note', value: 123 },
          ],
        },
      ],
    },
  };
  const result = await handleEquipmentReviewModalSubmit(
    interaction,
    apiEnv(async (request) => {
      assert.deepEqual(await request.json(), {
        action: 'reject',
        discordId: 'manager',
        reviewNote: '',
      });
      return Response.json(null);
    }),
  );
  assert.match(result.data?.content ?? '', /could not/i);
});

test('review submissions surface saved-loan Discord sync warnings', async () => {
  const result = await handleEquipmentReviewModalSubmit(
    modal(),
    apiEnv(async () =>
      Response.json({
        message: 'Request denied.',
        discordSyncWarning: 'Discord sync pending.',
      }),
    ),
  );
  assert.equal(result.data?.content, 'Request denied.\nDiscord sync pending.');
});
