/**
 * Dispatches validated internal events to Worker services.
 *
 * Routes should not know whether a Discord event creates a message, syncs a
 * role, or proxies to the website API. This module keeps those workflows in one
 * service-facing switch.
 */
import {
  editDiscordMessage,
  sendDiscordMessage,
} from '../services/discordMessageService';
import { getDiscordGuildStats } from '../services/discordGuildStatsService';
import {
  completeDiscordServerVerification,
  removeDiscordManagedRoles,
  resolveWebsiteStaffRoleForDiscordMember,
  syncDiscordMemberRoles,
} from '../services/discordMemberRoleService';
import {
  createDiscordScheduledEvent,
  deleteDiscordScheduledEvent,
  updateDiscordScheduledEvent,
} from '../services/discordScheduledEventService';
import {
  syncDarkroomScheduleChannel,
  syncDarkroomWeeklyJoinMessageAndPersist,
} from '../services/discordDarkroomScheduleService';
import { syncDarkroomStatsMessage } from '../services/discordDarkroomStatsService';
import { syncEquipmentLoanChannel } from '../services/discordEquipmentLoanService';
import { postFilmRequestReviewMessage } from '../services/discordFilmRequestService';
import {
  postStudioPendingReviewMessage,
  postStudioScheduleMessage,
  syncStudioScheduleChannel,
} from '../services/discordStudioScheduleService';
import { sendDiscordVerificationWelcomeMessage } from '../services/discordVerificationService';
import { handleGatewayEvent } from '../services/gatewayEventService';
import { sweepExpiredPhotographerRequests } from '../services/photographerRequestStatusService';
import { syncMemberReportProjection } from '../services/discordMemberReportService';
import { expireDiscordEventCarpool } from '../services/discordEventCarpoolService';
import {
  archiveDiscordCompetition,
  deleteDiscordCompetition,
  syncDiscordCompetition,
} from '../services/discordCompetitionService';
import type { Env } from '../discord/types';
import { createLogger } from '../utils/logger';
import { PHOTOGRAPHER_REQUEST_CHANNEL_IDS } from '../config/discord-channel-ids';
import { DISCORD_ROLE_IDS } from '../config/discord-role-ids';
import type {
  DiscordMemberRolesSyncInternalEvent,
  DiscordServerVerificationCompleteInternalEvent,
  MemberRolesInternalEvent,
  MessageInternalEvent,
  ParsedInternalEvent,
  ScheduledEventInternalEvent,
} from './types';

const logger = createLogger('internal-events');

export async function dispatchInternalEvent(
  parsedEvent: ParsedInternalEvent,
  env: Env,
  context?: ExecutionContext,
): Promise<Record<string, unknown>> {
  switch (parsedEvent.kind) {
    case 'competitionArchive':
      return handleCompetitionArchiveEvent(parsedEvent.event, env);
    case 'competitionDelete':
      return handleCompetitionDeleteEvent(parsedEvent.event, env);
    case 'competitionSync':
      return handleCompetitionSyncEvent(parsedEvent.event, env);
    case 'gateway':
      return handleGatewayInternalEvent(parsedEvent.event, env);
    case 'guildStats':
      return handleGuildStatsEvent(env, parsedEvent.event.type);
    case 'darkroomStats':
      return handleDarkroomStatsEvent(parsedEvent.event, env);
    case 'darkroomSchedule':
      return handleDarkroomScheduleEvent(parsedEvent.event, env);
    case 'darkroomWeeklyJoinMessage':
      return handleDarkroomWeeklyJoinMessageEvent(parsedEvent.event, env);
    case 'studioSchedule':
      return handleStudioScheduleEvent(parsedEvent.event, env);
    case 'studioScheduleMessage':
      return handleStudioScheduleMessageEvent(parsedEvent.event, env);
    case 'studioPendingReview':
      return handleStudioPendingReviewEvent(parsedEvent.event, env);
    case 'equipmentLoan':
      return handleEquipmentLoanEvent(parsedEvent.event, env);
    case 'filmRequestReview':
      return handleFilmRequestReviewEvent(parsedEvent.event, env);
    case 'photographerRequestExpirySweep':
      return handlePhotographerRequestExpirySweepEvent(parsedEvent.event, env);
    case 'eventCarpoolExpiry':
      return handleEventCarpoolExpiryEvent(parsedEvent.event, env);
    case 'memberReport':
      return handleMemberReportEvent(parsedEvent.event, env);
    case 'memberRoles':
      return handleMemberRolesEvent(parsedEvent.event, env, context);
    case 'scheduledEvent':
      return handleScheduledEvent(parsedEvent.event, env);
    case 'message':
      return handleMessageEvent(parsedEvent.event, env);
  }
}

async function handleCompetitionArchiveEvent(
  event: Extract<ParsedInternalEvent, { kind: 'competitionArchive' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await archiveDiscordCompetition(env, event);
  return { ...result, ok: true, type: event.type };
}

async function handleCompetitionDeleteEvent(
  event: Extract<ParsedInternalEvent, { kind: 'competitionDelete' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  await deleteDiscordCompetition(env, event.forumChannelId);
  return { ok: true, type: event.type };
}

async function handleCompetitionSyncEvent(
  event: Extract<ParsedInternalEvent, { kind: 'competitionSync' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncDiscordCompetition(env, event);
  return { ...result, ok: true, type: event.type };
}

async function handleMemberReportEvent(
  event: Extract<ParsedInternalEvent, { kind: 'memberReport' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncMemberReportProjection(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handleDarkroomStatsEvent(
  event: Extract<ParsedInternalEvent, { kind: 'darkroomStats' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncDarkroomStatsMessage(env, event);

  return {
    channelId: result.channelId,
    discordMemberCount: result.discordMemberCount,
    messageId: result.messageId,
    ok: true,
    type: event.type,
    userCount: result.userCount,
    voiceChannelId: result.voiceChannelId,
    voiceChannelName: result.voiceChannelName,
  };
}

async function handleDarkroomWeeklyJoinMessageEvent(
  event: Extract<
    ParsedInternalEvent,
    { kind: 'darkroomWeeklyJoinMessage' }
  >['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncDarkroomWeeklyJoinMessageAndPersist(env, event, {
    allowCreate: event.allowCreate === true,
  });

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: result.ok,
    slotCount: event.slots.length,
    stale: result.stale,
    type: event.type,
  };
}

async function handleDarkroomScheduleEvent(
  event: Extract<ParsedInternalEvent, { kind: 'darkroomSchedule' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncDarkroomScheduleChannel(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handleStudioScheduleMessageEvent(
  event: Extract<
    ParsedInternalEvent,
    { kind: 'studioScheduleMessage' }
  >['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await postStudioScheduleMessage(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handleStudioScheduleEvent(
  event: Extract<ParsedInternalEvent, { kind: 'studioSchedule' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncStudioScheduleChannel(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handleStudioPendingReviewEvent(
  event: Extract<ParsedInternalEvent, { kind: 'studioPendingReview' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await postStudioPendingReviewMessage(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handleFilmRequestReviewEvent(
  event: Extract<ParsedInternalEvent, { kind: 'filmRequestReview' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await postFilmRequestReviewMessage(env, event);

  return {
    channelId: result.channelId,
    messageId: result.messageId,
    ok: true,
    type: event.type,
  };
}

async function handlePhotographerRequestExpirySweepEvent(
  event: Extract<
    ParsedInternalEvent,
    { kind: 'photographerRequestExpirySweep' }
  >['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await sweepExpiredPhotographerRequests(env);

  return {
    ...result,
    ok: true,
    type: event.type,
  };
}

async function handleEventCarpoolExpiryEvent(
  event: Extract<ParsedInternalEvent, { kind: 'eventCarpoolExpiry' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await expireDiscordEventCarpool(env, event);
  return { ...result, ok: true, type: event.type };
}

async function handleEquipmentLoanEvent(
  event: Extract<ParsedInternalEvent, { kind: 'equipmentLoan' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await syncEquipmentLoanChannel(env, event);

  return {
    ...result,
    ok: true,
    type: event.type,
  };
}

async function handleGatewayInternalEvent(
  event: Extract<ParsedInternalEvent, { kind: 'gateway' }>['event'],
  env: Env,
): Promise<Record<string, unknown>> {
  const result = await handleGatewayEvent(event, env);

  return {
    eventType: event.eventType,
    handled: result.handled,
    ok: true,
    type: event.type,
  };
}

async function handleGuildStatsEvent(
  env: Env,
  type: string,
): Promise<Record<string, unknown>> {
  const stats = await getDiscordGuildStats(env);

  return {
    discordMemberCount: stats.memberCount,
    discordPresenceCount: stats.presenceCount,
    ok: true,
    type,
  };
}

async function handleMemberRolesEvent(
  event: MemberRolesInternalEvent,
  env: Env,
  context: ExecutionContext | undefined,
): Promise<Record<string, unknown>> {
  const result = await runMemberRoleEvent(event, env);

  const isQuarantined = 'quarantined' in result && result.quarantined === true;
  if (
    event.type === 'website.discord.server_verification.complete' &&
    result.inGuild &&
    !isQuarantined
  ) {
    queueVerificationWelcomeMessage(env, event, context);
  }

  return {
    ...result,
    ok: !isQuarantined,
    type: event.type,
  };
}

async function runMemberRoleEvent(event: MemberRolesInternalEvent, env: Env) {
  if (event.type === 'website.discord.member_roles.remove') {
    return removeDiscordManagedRoles(
      env,
      event.discordId,
      event.roleConfiguration,
    );
  }

  if (event.type === 'website.discord.staff_role.resolve') {
    return resolveWebsiteStaffRoleForDiscordMember(env, event.discordId);
  }

  if (event.type === 'website.discord.server_verification.complete') {
    return completeDiscordServerVerification(env, event.discordId, {
      nickname: event.nickname,
    });
  }

  return syncDiscordMemberRoles(env, buildMemberRolesSyncInput(event));
}

function queueVerificationWelcomeMessage(
  env: Env,
  event: DiscordServerVerificationCompleteInternalEvent,
  context: ExecutionContext | undefined,
): void {
  const welcomeMessagePromise = sendDiscordVerificationWelcomeMessage(env, {
    applicationId: event.applicationId,
    discordId: event.discordId,
    interactionToken: event.interactionToken,
  }).catch((error) => {
    logger.error('Failed to send Discord verification welcome message.', error);
  });

  if (context) {
    context.waitUntil(welcomeMessagePromise);
    return;
  }

  void welcomeMessagePromise;
}

function buildMemberRolesSyncInput(event: DiscordMemberRolesSyncInternalEvent) {
  return {
    discordId: event.discordId,
    ...(event.expiredTier !== undefined
      ? { expiredTier: event.expiredTier }
      : {}),
    ...(event.membershipExpired !== undefined
      ? { membershipExpired: event.membershipExpired }
      : {}),
    ...(event.nickname ? { nickname: event.nickname } : {}),
    ...(event.preserveExpiredMarker !== undefined
      ? { preserveExpiredMarker: event.preserveExpiredMarker }
      : {}),
    roleConfiguration: event.roleConfiguration,
    ...(event.tier !== undefined ? { tier: event.tier } : {}),
  };
}

async function handleScheduledEvent(
  event: ScheduledEventInternalEvent,
  env: Env,
): Promise<Record<string, unknown>> {
  if (event.type === 'website.event.delete') {
    await deleteDiscordScheduledEvent(env, {
      discordEventId: event.discordEventId ?? '',
    });

    return {
      ok: true,
      type: event.type,
    };
  }

  const scheduledEventInput = buildScheduledEventInput(event);
  const result =
    event.type === 'website.event.update'
      ? await updateDiscordScheduledEvent(env, {
          ...scheduledEventInput,
          discordEventId: event.discordEventId ?? '',
        })
      : await createDiscordScheduledEvent(env, scheduledEventInput);

  return {
    discordEventId: result.id,
    ok: true,
    type: event.type,
  };
}

function buildScheduledEventInput(event: ScheduledEventInternalEvent) {
  return {
    startsAt: event.startsAt ?? '',
    title: event.title ?? '',
    ...(event.description !== undefined
      ? { description: event.description }
      : {}),
    ...(event.endsAt !== undefined ? { endsAt: event.endsAt } : {}),
    ...(event.location !== undefined ? { location: event.location } : {}),
  };
}

async function handleMessageEvent(
  event: MessageInternalEvent,
  env: Env,
): Promise<Record<string, unknown>> {
  const shouldMentionJobsRole =
    !event.messageId &&
    event.type === 'website.photographer_request.create' &&
    !!event.channelId &&
    PHOTOGRAPHER_REQUEST_CHANNEL_IDS.has(event.channelId);
  const content = shouldMentionJobsRole
    ? [`<@&${DISCORD_ROLE_IDS.jobsAccess}>`, event.content]
        .filter((value): value is string => Boolean(value))
        .join('\n')
    : event.content;
  const result = event.messageId
    ? await editDiscordMessage(env, {
        channelId: event.channelId ?? '',
        content,
        embeds: event.embeds,
        messageId: event.messageId,
      })
    : await sendDiscordMessage(env, {
        allowedRoleIds: shouldMentionJobsRole
          ? [DISCORD_ROLE_IDS.jobsAccess]
          : undefined,
        channelId: event.channelId,
        content,
        embeds: event.embeds,
        nonce: event.nonce,
      });

  return {
    messageId: readDiscordMessageId(result),
    ok: true,
    type: event.type,
  };
}

function readDiscordMessageId(result: unknown): string | undefined {
  if (!isRecord(result)) {
    return undefined;
  }

  const id = result.id;
  return typeof id === 'string' && id.trim().length > 0 ? id : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
