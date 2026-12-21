/**
 * Parsed contracts for signed internal events.
 *
 * The shared package owns the cross-process wire shape. These local types are
 * the Worker's validated, dispatch-ready view of that input.
 */
import type { DiscordEmbed, GatewayInternalEvent } from '@pccbot/shared';
import type { DiscordMembershipRoleConfiguration } from '../config/discord-role-ids';

export interface MessageInternalEvent {
  channelId?: string;
  content?: string;
  embeds?: DiscordEmbed[];
  messageId?: string;
  nonce?: string;
  type: string;
}

export interface ScheduledEventInternalEvent {
  description?: string | null;
  discordEventId?: string;
  endsAt?: string | null;
  location?: string | null;
  startsAt?: string;
  title?: string;
  type:
    'website.event.create' | 'website.event.delete' | 'website.event.update';
}

export interface DiscordGuildStatsInternalEvent {
  type: 'website.discord.guild_stats';
}

export interface CompetitionSyncResult {
  description: string;
  discordUserId: string;
  messageId: string;
  place: 1 | 2 | 3;
  threadId: string;
  title: string;
}

export interface CompetitionSyncEntry {
  description?: string;
  discordUserId?: string;
  messageId: string;
  threadId: string;
  title?: string;
}

export interface CompetitionDeleteInternalEvent {
  forumChannelId: string;
  type: 'website.competition.delete';
}

export interface CompetitionArchiveInternalEvent {
  competitionId: string;
  forumChannelId: string;
  syncRevision: number;
  type: 'website.competition.archive';
}

export interface CompetitionSyncInternalEvent {
  competition: {
    description: string | null;
    entries: CompetitionSyncEntry[];
    forumChannelId: string | null;
    id: string;
    results: CompetitionSyncResult[];
    status: 'closed' | 'draft' | 'judging' | 'open';
    statusMessageId: string | null;
    statusThreadId: string | null;
    submissionDeadline: string | null;
    syncRevision: number;
    theme: string | null;
    title: string;
  };
  type: 'website.competition.sync';
}

export interface DarkroomStatsRank {
  name: string;
  rolls: number;
}

export interface DarkroomStatsRecentLog {
  createdAt: string;
  filmStockName: string;
  format: '120' | '35mm';
  process: 'B&W' | 'C-41' | 'E-6 Slide';
  rollCount: number;
  userName: string;
}

export interface DarkroomStatsSyncInternalEvent {
  bw: number;
  c41: number;
  format120: number;
  format35mm: number;
  logCount: number;
  messageId?: string | null;
  recentLogs: DarkroomStatsRecentLog[];
  rollsThisMonth: number;
  slide: number;
  topDevelopers: DarkroomStatsRank[];
  topStocks: DarkroomStatsRank[];
  totalRolls: number;
  type: 'website.darkroom.stats.sync';
  updatedAt: string;
  userCount: number;
}

export interface DarkroomScheduleRegistrant {
  discordId: string;
  name: string;
  registeredAt: string;
  userId: string;
}

export interface DarkroomScheduleSyncInternalEvent {
  capacity: number;
  channelId?: string | null;
  deleteChannel?: boolean;
  endsAt: string;
  managerDiscordIds?: string[];
  messageId?: string | null;
  notificationAction?: 'cancel' | 'end';
  registeredCount: number;
  registrants: DarkroomScheduleRegistrant[];
  removeDiscordIds?: string[];
  removeManagerDiscordIds?: string[];
  slotId: string;
  startsAt: string;
  status: 'cancelled' | 'open';
  syncRevision: number;
  title: string;
  type: 'website.darkroom.schedule.sync';
  updateChannel?: boolean;
}

export interface DarkroomScheduleWeeklyJoinSlot {
  availableCapacity: number;
  capacity: number;
  endsAt: string;
  registeredCount: number;
  slotId: string;
  startsAt: string;
  title: string;
}

export interface DarkroomScheduleWeeklyJoinMessageInternalEvent {
  allowCreate?: boolean;
  channelId?: string | null;
  messageId?: string | null;
  projectionHash?: string;
  projectionRevision?: number;
  slots: DarkroomScheduleWeeklyJoinSlot[];
  truncated?: boolean;
  type: 'website.darkroom.schedule.weekly_join_message';
  weeklyMessageId?: string;
  windowEnd: string;
  windowStart: string;
}

export interface StudioScheduleRequester {
  discordId?: string | null;
  name: string;
  userId: string;
}

export interface StudioScheduleSyncInternalEvent {
  adminNote?: string | null;
  channelId?: string | null;
  deleteChannel?: boolean;
  endsAt: string;
  managerDiscordIds?: string[];
  messageId?: string | null;
  removeDiscordId?: string | null;
  removeManagerDiscordIds?: string[];
  requestId: string;
  requester: StudioScheduleRequester;
  startsAt: string;
  status: 'approved' | 'cancelled';
  syncRevision: number;
  type: 'website.studio.schedule.sync';
  updateChannel?: boolean;
}

export interface StudioScheduleMessageInternalEvent {
  channelId?: string | null;
  messageId?: string | null;
  type: 'website.studio.schedule.message';
}

export interface StudioPendingReviewInternalEvent {
  adminNote?: string | null;
  channelId?: string | null;
  endsAt: string;
  memberNote?: string | null;
  messageId?: string | null;
  needsStudioManager: boolean;
  requestId: string;
  requester: {
    discordId?: string | null;
    name: string;
    userId: string;
  };
  startsAt: string;
  status: 'approved' | 'cancelled' | 'pending' | 'rejected';
  type: 'website.studio.request.review';
}

export interface EquipmentLoanParty {
  discordId?: string | null;
  name: string;
  userId: string;
}

export interface EquipmentLoanSyncInternalEvent {
  approvedAt?: string | null;
  borrower: EquipmentLoanParty;
  channelId?: string | null;
  dueDate?: string | null;
  equipment: {
    assetTag?: string | null;
    category: string;
    id: string;
    model?: string | null;
    name: string;
  };
  isPpcOwned: boolean;
  lender?: EquipmentLoanParty | null;
  loanId: string;
  managerDiscordIds?: string[];
  messageId?: string | null;
  notes?: string | null;
  reminderKey?: string;
  reminderKind?: 'due_soon' | 'due_today' | 'overdue';
  reviewMessageId?: string | null;
  reviewNote?: string | null;
  removeManagerDiscordIds?: string[];
  requestedAt: string;
  returnedAt?: string | null;
  status:
    | 'active'
    | 'approved'
    | 'pending'
    | 'pending_return'
    | 'rejected'
    | 'returned';
  syncRevision: number;
  termsSnapshot?: string | null;
  type: 'website.equipment.loan.sync';
  updateChannel?: boolean;
}

export interface FilmRequestReviewInternalEvent {
  adminNote?: string | null;
  channelId?: string | null;
  createdAt: string;
  messageId?: string | null;
  reason?: string | null;
  requestId: string;
  requester: {
    discordId?: string | null;
    name: string;
    userId: string;
  };
  rollsRequested: number;
  status: 'denied' | 'fulfilled' | 'pending';
  type: 'website.film.request.review';
}

export interface PhotographerRequestExpirySweepInternalEvent {
  type: 'website.photographer_request.expired_sweep';
}

export interface EventCarpoolExpiryInternalEvent {
  eventId: string;
  forumChannelId: string | null;
  rootMessageId: string | null;
  threadId: string | null;
  type: 'website.event_carpool.expire';
}

export interface MemberReportProjection {
  behavior: string;
  matchMethod: 'exact' | 'manual' | 'similar' | 'unmatched';
  messageId?: string | null;
  reason: string | null;
  relatedReportCount: number;
  reportId: string;
  reportedName: string;
  submittedAt: string;
  submittedName: string;
  type: 'website.member_report.sync';
}

export interface DiscordMemberRolesSyncInternalEvent {
  discordId: string;
  expiredTier?: 'facilities' | 'member';
  membershipExpired?: boolean;
  nickname?: string;
  preserveExpiredMarker?: boolean;
  roleConfiguration: DiscordMembershipRoleConfiguration;
  tier?: 'facilities' | 'member' | null;
  type: 'website.discord.member_roles.sync';
}

export interface DiscordMemberRolesRemoveInternalEvent {
  discordId: string;
  roleConfiguration: DiscordMembershipRoleConfiguration;
  type: 'website.discord.member_roles.remove';
}

export interface DiscordServerVerificationCompleteInternalEvent {
  applicationId?: string;
  discordId: string;
  interactionToken?: string;
  nickname?: string;
  type: 'website.discord.server_verification.complete';
}

export interface DiscordWebsiteStaffRoleResolveInternalEvent {
  discordId: string;
  type: 'website.discord.staff_role.resolve';
}

export type MemberRolesInternalEvent =
  | DiscordMemberRolesRemoveInternalEvent
  | DiscordMemberRolesSyncInternalEvent
  | DiscordServerVerificationCompleteInternalEvent
  | DiscordWebsiteStaffRoleResolveInternalEvent;

export type ParsedInternalEvent =
  | {
      event: CompetitionArchiveInternalEvent;
      kind: 'competitionArchive';
    }
  | {
      event: CompetitionDeleteInternalEvent;
      kind: 'competitionDelete';
    }
  | {
      event: CompetitionSyncInternalEvent;
      kind: 'competitionSync';
    }
  | {
      event: GatewayInternalEvent;
      kind: 'gateway';
    }
  | {
      event: MessageInternalEvent;
      kind: 'message';
    }
  | {
      event: ScheduledEventInternalEvent;
      kind: 'scheduledEvent';
    }
  | {
      event: DiscordGuildStatsInternalEvent;
      kind: 'guildStats';
    }
  | {
      event: DarkroomStatsSyncInternalEvent;
      kind: 'darkroomStats';
    }
  | {
      event: DarkroomScheduleSyncInternalEvent;
      kind: 'darkroomSchedule';
    }
  | {
      event: DarkroomScheduleWeeklyJoinMessageInternalEvent;
      kind: 'darkroomWeeklyJoinMessage';
    }
  | {
      event: StudioScheduleSyncInternalEvent;
      kind: 'studioSchedule';
    }
  | {
      event: StudioScheduleMessageInternalEvent;
      kind: 'studioScheduleMessage';
    }
  | {
      event: StudioPendingReviewInternalEvent;
      kind: 'studioPendingReview';
    }
  | {
      event: EquipmentLoanSyncInternalEvent;
      kind: 'equipmentLoan';
    }
  | {
      event: FilmRequestReviewInternalEvent;
      kind: 'filmRequestReview';
    }
  | {
      event: PhotographerRequestExpirySweepInternalEvent;
      kind: 'photographerRequestExpirySweep';
    }
  | {
      event: EventCarpoolExpiryInternalEvent;
      kind: 'eventCarpoolExpiry';
    }
  | {
      event: MemberReportProjection;
      kind: 'memberReport';
    }
  | {
      event: MemberRolesInternalEvent;
      kind: 'memberRoles';
    };
