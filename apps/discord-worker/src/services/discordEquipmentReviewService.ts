import { InteractionResponseType } from 'discord-interactions';
import { isQuarantinedDiscordRoleSet } from '../commands/admin/permissions';
import type {
  ComponentInteraction,
  DiscordInteractionResponse,
  Env,
  ModalSubmitInteraction,
} from '../discord/types';
import { ephemeralResponse } from '../discord/responses';
import { getOptionalEnv } from '../utils/env';
import { createLogger } from '../utils/logger';
import { requestWebsiteApi } from './websiteApiService';

const MODAL_PREFIX = 'equipment_review_modal:';
const NOTE_INPUT = 'equipment_review_note';
const logger = createLogger('equipment-review');

export function isEquipmentReviewButtonCustomId(customId: string) {
  return readReview(customId, 'equipment_loan:') !== null;
}

export function isEquipmentReviewModalCustomId(customId: string) {
  return readReview(customId, MODAL_PREFIX) !== null;
}

export function createEquipmentReviewModal(
  interaction: ComponentInteraction,
): DiscordInteractionResponse {
  if (isQuarantinedDiscordRoleSet(interaction.member?.roles)) {
    return ephemeralResponse(
      'Your Discord account is currently restricted from reviewing equipment requests.',
    );
  }

  const review = readReview(interaction.data.custom_id, 'equipment_loan:');
  if (!review)
    return ephemeralResponse('I could not identify this equipment request.');
  return {
    type: InteractionResponseType.MODAL,
    data: {
      custom_id: `${MODAL_PREFIX}${review.action}:${review.loanId}`,
      title: 'Deny PPC equipment request',
      components: [
        {
          type: 18,
          label: 'Denial note',
          component: {
            type: 4,
            custom_id: NOTE_INPUT,
            style: 2,
            required: false,
            max_length: 500,
            placeholder: 'Optional reason for denying this request',
          },
        },
      ],
    },
  };
}

export async function handleEquipmentReviewModalSubmit(
  interaction: ModalSubmitInteraction,
  env: Env,
): Promise<DiscordInteractionResponse> {
  const review = readReview(interaction.data.custom_id, MODAL_PREFIX);
  const discordId = interaction.member?.user?.id ?? interaction.user?.id;
  if (!review || !discordId)
    return ephemeralResponse(
      'I could not identify your Discord account or equipment request.',
    );

  const configuredGuildId = getOptionalEnv(env, 'DISCORD_GUILD_ID');
  if (
    configuredGuildId &&
    interaction.guild_id &&
    interaction.guild_id !== configuredGuildId
  ) {
    return ephemeralResponse('This equipment review modal is not valid here.');
  }

  if (isQuarantinedDiscordRoleSet(interaction.member?.roles)) {
    return ephemeralResponse(
      'Your Discord account is currently restricted from reviewing equipment requests.',
    );
  }
  const values = readModalValues(interaction);
  try {
    const result = await requestWebsiteApi(
      env,
      `/loans/${encodeURIComponent(review.loanId)}/action-by-discord`,
      {
        body: {
          action: review.action,
          discordId,
          reviewNote: values[NOTE_INPUT] ?? '',
        },
        method: 'POST',
      },
    );
    const message =
      isRecord(result) && typeof result.message === 'string'
        ? result.message
        : 'I could not update that equipment request.';
    const warning =
      isRecord(result) && typeof result.discordSyncWarning === 'string'
        ? `\n${result.discordSyncWarning}`
        : '';
    return ephemeralResponse(`${message}${warning}`);
  } catch (error) {
    logger.warn('Equipment review modal API request failed.', { error });
    return ephemeralResponse(
      'I could not update that equipment request. Try again from the equipment dashboard.',
    );
  }
}

function readReview(customId: string, prefix: string) {
  if (!customId.startsWith(prefix)) return null;
  const [action, ...idParts] = customId.slice(prefix.length).split(':');
  const loanId = idParts.join(':').trim();
  return action === 'reject' && loanId ? { action, loanId } : null;
}

function readModalValues(interaction: ModalSubmitInteraction) {
  return Object.fromEntries(
    (interaction.data.components ?? []).flatMap((row) => {
      if (!isRecord(row)) return [];
      const components = isRecord(row.component)
        ? [row.component]
        : Array.isArray(row.components)
          ? row.components
          : [];
      return components.flatMap((component) =>
        isRecord(component) &&
        typeof component.custom_id === 'string' &&
        typeof component.value === 'string'
          ? [[component.custom_id, component.value.trim()]]
          : [],
      );
    }),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
