import type { Env } from '../discord/types';
import type { EquipmentLoanSyncInternalEvent } from '../internal-events/types';
import { getOptionalEnv } from '../utils/env';
import { BadRequestError, DiscordApiError } from '../utils/errors';
import {
  editDiscordMessage,
  sendDiscordMessage,
} from './discordMessageService';

export const EQUIPMENT_LOAN_REQUESTS_CHANNEL_ID = '1517861087947657389';

export async function syncEquipmentRequestMessage(
  env: Env,
  event: EquipmentLoanSyncInternalEvent,
): Promise<string | null> {
  if (
    !event.isPpcOwned ||
    event.reminderKind ||
    (event.status !== 'pending' && !event.reviewMessageId)
  ) {
    return null;
  }
  const payload = buildRequestPayload(env, event);
  if (event.reviewMessageId) {
    try {
      await editDiscordMessage(env, {
        ...payload,
        messageId: event.reviewMessageId,
      });
      return event.reviewMessageId;
    } catch (error) {
      if (!(error instanceof DiscordApiError) || error.status !== 404)
        throw error;
    }
  }
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(event.loanId),
  );
  const nonce = `eq-rq-${Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  const result = (await sendDiscordMessage(env, { ...payload, nonce })) as {
    id?: string;
  };
  if (!result.id)
    throw new BadRequestError(
      'Discord did not return an equipment review message ID.',
    );
  return result.id;
}

function buildRequestPayload(env: Env, event: EquipmentLoanSyncInternalEvent) {
  const websiteUrl = (
    getOptionalEnv(env, 'WEBSITE_URL') ?? 'https://purduephotoclub.org'
  ).replace(/\/+$/, '');
  const pending = event.status === 'pending';
  return {
    channelId: EQUIPMENT_LOAN_REQUESTS_CHANNEL_ID,
    components: [
      {
        type: 1,
        components: [
          ...(pending
            ? [
                {
                  type: 2,
                  style: 3,
                  label: 'Approve',
                  custom_id: `equipment_loan:approve:${event.loanId}`,
                },
                {
                  type: 2,
                  style: 4,
                  label: 'Deny',
                  custom_id: `equipment_loan:reject:${event.loanId}`,
                },
              ]
            : []),
          {
            type: 2,
            style: 5,
            label: 'Equipment dashboard',
            url: `${websiteUrl}/dashboard/admin/equipment`,
          },
        ],
      },
    ],
    embeds: [
      {
        color: pending
          ? 0xf2c94c
          : event.status === 'rejected'
            ? 0xef4444
            : 0x3b82f6,
        title: `${event.status === 'rejected' ? 'Denied' : event.status === 'pending_return' ? 'Pending return' : event.status.charAt(0).toUpperCase() + event.status.slice(1)} PPC equipment request`,
        description:
          event.notes?.slice(0, 1_000) || 'No request note provided.',
        fields: [
          ...(event.reviewNote
            ? [{ name: 'Manager note', value: event.reviewNote.slice(0, 500) }]
            : []),
          {
            name: 'Borrower',
            value:
              `${event.borrower.name} (<@${event.borrower.discordId}>)`.slice(
                0,
                1_024,
              ),
          },
          {
            name: 'Equipment',
            value:
              `${event.equipment.name}${event.equipment.assetTag ? ` (${event.equipment.assetTag})` : ''}`.slice(
                0,
                1_024,
              ),
          },
          ...(event.dueDate
            ? [
                {
                  name: 'Due',
                  value: `<t:${Math.floor(Date.parse(event.dueDate) / 1_000)}:f>`,
                },
              ]
            : []),
        ],
        footer: { text: `Equipment loan ${event.loanId}` },
        timestamp: event.requestedAt,
      },
    ],
  };
}
