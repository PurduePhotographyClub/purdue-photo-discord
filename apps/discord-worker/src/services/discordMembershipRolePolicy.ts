import { DISCORD_ROLE_IDS } from '../config/discord-role-ids';
import type { DiscordMembershipRoleConfiguration } from '../config/discord-role-ids';
import { BadRequestError } from '../utils/errors';

export type MembershipTier = 'facilities' | 'member';

interface GuildRolePermissions {
  id?: string;
  permissions?: string;
}

export const DISCORD_PERMISSION_ADMINISTRATOR = 1n << 3n;
export const DISCORD_PERMISSION_MANAGE_NICKNAMES = 1n << 27n;
const DISCORD_DANGEROUS_MEMBERSHIP_ROLE_PERMISSIONS =
  (1n << 1n) | // Kick Members
  (1n << 2n) | // Ban Members
  DISCORD_PERMISSION_ADMINISTRATOR |
  (1n << 4n) | // Manage Channels
  (1n << 5n) | // Manage Guild
  (1n << 13n) | // Manage Messages
  DISCORD_PERMISSION_MANAGE_NICKNAMES |
  (1n << 28n) | // Manage Roles
  (1n << 29n) | // Manage Webhooks
  (1n << 33n) | // Manage Events
  (1n << 34n) | // Manage Threads
  (1n << 40n); // Moderate Members
const PROTECTED_STAFF_ROLE_IDS = new Set<string>([
  DISCORD_ROLE_IDS.admin,
  DISCORD_ROLE_IDS.executive,
]);
const TIER_EXPIRED_ROLE_IDS = Object.values(
  DISCORD_ROLE_IDS.membershipExpiredTiers,
);
export const EXPIRED_ROLE_IDS: ReadonlySet<string> = new Set([
  DISCORD_ROLE_IDS.membershipExpired,
  ...TIER_EXPIRED_ROLE_IDS,
]);
const BASE_MANAGED_ROLE_IDS = uniqueRoleIds([
  // Only these website-owned roles are added or removed, so unrelated Discord roles are untouched.
  DISCORD_ROLE_IDS.websiteVerified,
  ...EXPIRED_ROLE_IDS,
  ...DISCORD_ROLE_IDS.legacyMembershipTierIds,
  ...DISCORD_ROLE_IDS.membershipTiers.member,
  ...DISCORD_ROLE_IDS.membershipTiers.facilities,
]);

export function getDesiredRoleIds(
  activeTier: MembershipTier | null | undefined,
  expiredMarker: string | null,
  roleConfiguration: DiscordMembershipRoleConfiguration,
) {
  const roleIds: string[] = [DISCORD_ROLE_IDS.websiteVerified];

  if (expiredMarker) {
    roleIds.push(expiredMarker);
  } else if (activeTier === 'member') {
    roleIds.push(roleConfiguration.memberRoleId);
  } else if (activeTier === 'facilities') {
    roleIds.push(
      roleConfiguration.memberRoleId,
      roleConfiguration.facilitiesRoleId,
    );
  }

  return uniqueRoleIds(roleIds);
}

export function getExpiredRoleId(
  expiredTier: MembershipTier | undefined,
  existingRoleIds: Set<string>,
) {
  if (expiredTier) return DISCORD_ROLE_IDS.membershipExpiredTiers[expiredTier];

  const markers = TIER_EXPIRED_ROLE_IDS.filter((roleId) =>
    existingRoleIds.has(roleId),
  );
  if (markers.length === 1 && markers[0]) return markers[0];
  return DISCORD_ROLE_IDS.membershipExpired;
}

export function getManagedRoleIds(
  roleConfiguration: DiscordMembershipRoleConfiguration,
) {
  return uniqueRoleIds(
    [
      ...BASE_MANAGED_ROLE_IDS,
      ...roleConfiguration.managedRoleIds,
      roleConfiguration.memberRoleId,
      roleConfiguration.facilitiesRoleId,
    ].filter((roleId) => !PROTECTED_STAFF_ROLE_IDS.has(roleId)),
  );
}

export function resolveMembershipRoleConfiguration(
  value: DiscordMembershipRoleConfiguration | null | undefined,
): DiscordMembershipRoleConfiguration {
  if (!value) {
    throw new BadRequestError(
      'Discord membership role configuration is required.',
    );
  }

  const memberRoleId = value.memberRoleId.trim();
  const facilitiesRoleId = value.facilitiesRoleId.trim();
  const managedRoleIds = value.managedRoleIds.map((roleId) => roleId.trim());

  if (
    !isDiscordSnowflake(memberRoleId) ||
    !isDiscordSnowflake(facilitiesRoleId) ||
    memberRoleId === facilitiesRoleId ||
    EXPIRED_ROLE_IDS.has(memberRoleId) ||
    EXPIRED_ROLE_IDS.has(facilitiesRoleId)
  ) {
    throw new BadRequestError(
      'Discord membership role configuration is invalid.',
    );
  }
  if (
    managedRoleIds.length === 0 ||
    managedRoleIds.length > 25 ||
    new Set(managedRoleIds).size !== managedRoleIds.length ||
    managedRoleIds.some((roleId) => !isDiscordSnowflake(roleId)) ||
    !managedRoleIds.includes(memberRoleId) ||
    !managedRoleIds.includes(facilitiesRoleId)
  ) {
    throw new BadRequestError(
      'Discord membership managed role IDs are invalid.',
    );
  }

  return {
    facilitiesRoleId,
    managedRoleIds,
    memberRoleId,
  };
}

export function assertSafeMembershipRoles(
  assignableRoleIds: readonly string[],
  guildRoles: readonly GuildRolePermissions[],
) {
  if (
    assignableRoleIds.some((roleId) => PROTECTED_STAFF_ROLE_IDS.has(roleId))
  ) {
    throw new BadRequestError(
      'Discord membership configuration contains a protected Discord staff role.',
    );
  }

  const guildRolesById = new Map(
    guildRoles.flatMap((role) => (role.id ? [[role.id, role] as const] : [])),
  );
  for (const requiredRoleId of assignableRoleIds) {
    if (!guildRolesById.has(requiredRoleId)) {
      throw new BadRequestError(
        'A configured Discord membership role does not exist.',
      );
    }
  }

  for (const roleId of assignableRoleIds) {
    const role = guildRolesById.get(roleId)!;
    const permissions = parseDiscordRolePermissions(role.permissions);
    if (permissions === null) {
      throw new BadRequestError(
        'Discord membership role permissions could not be verified.',
      );
    }
    if ((permissions & DISCORD_DANGEROUS_MEMBERSHIP_ROLE_PERMISSIONS) !== 0n) {
      throw new BadRequestError(
        'Discord membership roles cannot have dangerous Discord permissions.',
      );
    }
  }
}

function parseDiscordRolePermissions(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function isDiscordSnowflake(value: string) {
  return /^\d{17,20}$/.test(value);
}

export function uniqueRoleIds(roleIds: readonly string[]) {
  return [...new Set(roleIds.filter(Boolean))];
}
