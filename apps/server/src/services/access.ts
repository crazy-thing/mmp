import type { ChannelName, PackStatus } from '@mmp/schema';
import { isDeveloper, type PlayerIdentity } from './auth';

/**
 * released packs are visible to everyone, dev packs only to the Developers group,
 * and unreleased packs to nobody.
 */
export function canSeePack(status: PackStatus, player: PlayerIdentity | null): boolean {
  if (status === 'released') return true;
  if (status === 'dev') return isDeveloper(player);
  return false;
}

/**
 * Only the stable channel (the pack's Current version) is served, and it follows the pack's visibility.
 * Developer access comes from the pack being marked Development, not from a per-version Dev Build,
 * so the old dev channel is never served even if an older panel left a release on it.
 */
export function canUseChannel(status: PackStatus, channel: ChannelName, player: PlayerIdentity | null): boolean {
  return channel === 'stable' && canSeePack(status, player);
}
