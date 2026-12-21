/**
 * Shared admin-command permission check.
 *
 * Discord sends role IDs on interactions, not role names. Keep club role IDs in
 * one config file and compare directly against the member role list.
 */
import type { ApplicationCommandInteraction, Env } from '../../discord/types';
import { DISCORD_ROLE_IDS } from '../../config/discord-role-ids';

export function isQuarantinedDiscordRoleSet(
  roleIds: readonly string[] | ReadonlySet<string> | undefined,
): boolean {
  if (!roleIds) {
    return false;
  }

  return roleIds instanceof Set
    ? roleIds.has(DISCORD_ROLE_IDS.honeypotRestricted)
    : Array.isArray(roleIds)
      ? roleIds.includes(DISCORD_ROLE_IDS.honeypotRestricted)
      : false;
}

export function getExecutiveRoleError(
  interaction: ApplicationCommandInteraction,
  _env: Env,
): string | undefined {
  const roles = interaction.member?.roles;
  if (
    !roles?.includes(DISCORD_ROLE_IDS.executive) ||
    isQuarantinedDiscordRoleSet(roles)
  ) {
    return 'Only the Executive role can use this command.';
  }

  return undefined;
}

export function getDiscordAdminRoleError(
  interaction: ApplicationCommandInteraction,
  _env: Env,
): string | undefined {
  const roles = interaction.member?.roles;
  if (
    !roles?.includes(DISCORD_ROLE_IDS.admin) ||
    isQuarantinedDiscordRoleSet(roles)
  ) {
    return 'Only the Discord Admin role can use this command.';
  }

  return undefined;
}
