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
  action = 'approve',
  components: unknown[] = [
    {
      type: 18,
      component: {
        type: 4,
        custom_id: 'equipment_review_due_date',
        value: '2026-12-16 18:00',
      },
    },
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

test('Approve opens immediately with a required return date and optional note', async () => {
  const interaction = button();
  assert.equal(shouldDeferDiscordInteraction(interaction), false);
  const response = await handleButtonInteraction(interaction, {});
  assert.equal(response.type, 9);
  assert.equal(
    response.data?.custom_id,
    'equipment_review_modal:approve:loan-123',
  );
  const payload = JSON.stringify(response.data);
  assert.match(payload, /Eastern/);
  assert.match(payload, /YYYY-MM-DD HH:mm/);
  assert.doesNotMatch(payload, /14 days/);
  const fields = response.data?.components as Array<{
    component: { custom_id: string; required: boolean; value?: string };
  }>;
  assert.equal(
    fields.find(
      ({ component }) => component.custom_id === 'equipment_review_due_date',
    )?.component.required,
    true,
  );
  assert.equal(
    fields.find(
      ({ component }) => component.custom_id === 'equipment_review_note',
    )?.component.required,
    false,
  );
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

test('modal submission routes the chosen local date and note to authenticated API review', async () => {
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
        action: 'approve',
        discordId: 'manager',
        dueDateLocal: '2026-12-16 18:00',
        reviewNote: 'Pick up after the meeting.',
      });
      return Response.json({ ok: true, message: 'Request approved.' });
    }),
  );
  assert.equal(requests, 1);
  assert.equal(response.data?.content, 'Request approved.');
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

test('review modals reject missing dates and actors before changing loans', async () => {
  const env = apiEnv(async () => {
    throw new Error('Unexpected request');
  });
  const missingDate = await handleEquipmentReviewModalSubmit(
    modal('approve', []),
    env,
  );
  assert.match(missingDate.data?.content ?? '', /return date/i);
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
      Response.json({ ok: false, message: 'Choose a future date.' }),
    ),
  );
  assert.equal(denied.data?.content, 'Choose a future date.');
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
        message: 'Request approved.',
        discordSyncWarning: 'Discord sync pending.',
      }),
    ),
  );
  assert.equal(
    result.data?.content,
    'Request approved.\nDiscord sync pending.',
  );
});
