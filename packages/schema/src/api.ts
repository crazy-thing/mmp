import { z } from 'zod';
import type { Loader } from './manifest';

// ---------- Shared enums ----------

/**
 * released: listed for everyone.
 * dev: listed only for players in the Developers group.
 * unreleased: hidden from the launcher.
 */
export const PACK_STATUSES = ['released', 'dev', 'unreleased'] as const;
export type PackStatus = (typeof PACK_STATUSES)[number];

/** stable is what v4 called "Current". dev is only served to the Developers group. */
export const CHANNELS = ['stable', 'dev'] as const;
export type ChannelName = (typeof CHANNELS)[number];

export const RELEASE_STATUSES = ['importing', 'needs_files', 'ready', 'failed'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export const MEDIA_KINDS = ['thumbnail', 'banner', 'background', 'screenshot', 'logo', 'release'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** major: a highlighted changelog card with its own title, description, colours and image. minor: a one-line entry. */
export const RELEASE_TYPES = ['major', 'minor'] as const;
export type ReleaseType = (typeof RELEASE_TYPES)[number];

/** Title a minor release gets until the creator writes one. */
export const DEFAULT_MINOR_TITLE = '🔧 Tweaks/Fixes/Updates';

export const ADMIN_ROLES = ['owner', 'admin'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

// ---------- Errors ----------

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

// ---------- Public (launcher-facing) DTOs ----------

export interface LauncherConfig {
  /** Stays the same when the panel's address changes, so launchers can tell it's the same panel. Missing before 5.0.0-alpha.7. */
  id?: string;
  name: string;
  /** Title art shown on the loading screen. Without one the launcher shows `name` as text. */
  logoUrl: string | null;
  backgroundUrl: string | null;
  links: { label: string; url: string }[];
}

export interface PublicReleaseSummary {
  id: string;
  name: string;
  displayDate: string;
  /** Sanitised HTML. Null when the creator hid this changelog. */
  changelogHtml: string | null;
  releaseType: ReleaseType;
  title: string;
  description: string;
  /** Hex colours for a major release's card. */
  primaryColor: string | null;
  secondaryColor: string | null;
  imageUrl: string | null;
  minecraft: string;
  loader: Loader;
  sizeBytes: number;
}

export interface PublicPack {
  id: string;
  slug: string;
  name: string;
  status: PackStatus;
  thumbnailUrl: string | null;
  bannerUrl: string | null;
  backgroundUrl: string | null;
  /** Channels this player may install, with the release each one points at. */
  channels: Partial<Record<ChannelName, PublicReleaseSummary>>;
  /** Changelog history: ready releases with a visible changelog, newest first. */
  changelogs: PublicChangelog[];
}

export interface PublicChangelog {
  id: string;
  name: string;
  displayDate: string;
  changelogHtml: string;
  releaseType: ReleaseType;
  title: string;
  description: string;
  /** Hex colours for a major release's card. */
  primaryColor: string | null;
  secondaryColor: string | null;
  imageUrl: string | null;
}

export interface PublicScreenshot {
  id: string;
  url: string;
}

export const playerVerifyBodySchema = z.object({
  username: z.string().min(1).max(32),
  serverId: z.string().min(1).max(64),
});

export interface PlayerChallenge {
  serverId: string;
}

/** Members of this group see dev packs and the dev channel. */
export const DEVELOPERS_GROUP = 'Developers';

export interface PlayerSession {
  token: string;
  expiresAt: string;
  player: { uuid: string; username: string; groups: string[] };
}

// ---------- Admin DTOs ----------

export interface AdminUser {
  id: string;
  username: string;
  role: AdminRole;
}

export interface SetupStatus {
  needsSetup: boolean;
  communityName: string;
}

/** The one-time code the server prints in its log on first start. Dashes and spaces are ignored. */
const setupCode = z.string().trim().min(1).max(64);

export const setupCheckBodySchema = z.object({ code: setupCode });

const newUsername = z.string().trim().min(3, 'Usernames need at least 3 characters').max(32);
const newPassword = z.string().min(10, 'Passwords need at least 10 characters').max(200);

export const setupBodySchema = z.object({
  code: setupCode,
  username: newUsername,
  password: newPassword,
  communityName: z.string().trim().min(1).max(64),
});

export const loginBodySchema = z.object({
  username: z.string().trim().min(1).max(32),
  password: z.string().min(1).max(200),
});

export interface AdminList {
  admins: (AdminUser & { createdAt: string })[];
  invites: AdminInvite[];
}

/** Someone the owner invited who hasn't opened their link yet. */
export interface AdminInvite {
  id: string;
  username: string;
  expiresAt: string;
}

/** The token is only ever sent once, when the link is made. */
export interface AdminInviteLink extends AdminInvite {
  token: string;
}

export interface InviteInfo {
  username: string;
  communityName: string;
}

const inviteToken = z.string().min(1).max(200);

export const adminInviteBodySchema = z.object({ username: newUsername });
export const inviteCheckBodySchema = z.object({ token: inviteToken });
export const inviteAcceptBodySchema = z.object({ token: inviteToken, password: newPassword });

export interface AdminPack {
  id: string;
  slug: string;
  name: string;
  status: PackStatus;
  thumbnail: string | null;
  banner: string | null;
  background: string | null;
  sortOrder: number;
  channels: Record<ChannelName, string | null>;
  createdAt: string;
  updatedAt: string;
}

/** Image fields hold a media sha256, or null to clear. */
export const packBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  status: z.enum(PACK_STATUSES),
  thumbnail: z.string().nullable(),
  banner: z.string().nullable(),
  background: z.string().nullable(),
  sortOrder: z.number().int().optional(),
});
export type PackBody = z.infer<typeof packBodySchema>;

export interface MissingFile {
  path: string;
  fileName: string;
  size: number;
  sha1: string;
  projectName: string;
  /** Where the creator can download the file by hand. */
  pageUrl: string | null;
}

/** Every pack id in the order players see them. */
export const packOrderBodySchema = z.object({ packIds: z.array(z.string()).max(10_000) });

export interface AdminRelease {
  id: string;
  packId: string;
  name: string;
  displayDate: string;
  changelogHtml: string;
  changelogVisible: boolean;
  releaseType: ReleaseType;
  title: string;
  description: string;
  /** Hex colours for a major release's card. */
  primaryColor: string | null;
  secondaryColor: string | null;
  /** sha256 of the major release's card image. */
  image: string | null;
  /** Launchers wipe the instance folder before installing this release over a different one. */
  cleanInstall: boolean;
  status: ReleaseStatus;
  importProgress: number;
  importMessage: string;
  error: string | null;
  sourceFilename: string;
  /** The original zip can be downloaded. */
  hasZip: boolean;
  sourceFormat: 'curseforge' | 'modrinth' | null;
  minecraft: string | null;
  loader: Loader | null;
  sizeBytes: number;
  fileCount: number;
  missing: MissingFile[];
  channels: ChannelName[];
  createdAt: string;
}

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb colour');
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const releaseCreateBodySchema = z.object({
  uploadId: z.string().min(1),
  name: z.string().trim().min(1).max(64),
  displayDate: z.string().trim().max(64).default(''),
  changelogHtml: z.string().max(500_000).default(''),
  changelogVisible: z.boolean().default(true),
  cleanInstall: z.boolean().default(false),
  releaseType: z.enum(RELEASE_TYPES).default('minor'),
  title: z.string().trim().max(120).default(DEFAULT_MINOR_TITLE),
  description: z.string().trim().max(500).default(''),
  primaryColor: hexColor.nullable().default(null),
  secondaryColor: hexColor.nullable().default(null),
  image: sha256.nullable().default(null),
});
export type ReleaseCreateBody = z.infer<typeof releaseCreateBodySchema>;

export const releaseUpdateBodySchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  displayDate: z.string().trim().max(64).optional(),
  changelogHtml: z.string().max(500_000).optional(),
  changelogVisible: z.boolean().optional(),
  cleanInstall: z.boolean().optional(),
  releaseType: z.enum(RELEASE_TYPES).optional(),
  title: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).optional(),
  primaryColor: hexColor.nullable().optional(),
  secondaryColor: hexColor.nullable().optional(),
  image: sha256.nullable().optional(),
});
export type ReleaseUpdateBody = z.infer<typeof releaseUpdateBodySchema>;

export const releaseReimportBodySchema = z.object({ uploadId: z.string().min(1) });

export const resolveMissingBodySchema = z.object({
  path: z.string().min(1),
  uploadId: z.string().min(1),
});

/** One pack found in a v4 panel's database. */
export interface LegacyPackPreview {
  id: string;
  name: string;
  status: PackStatus;
  versions: number;
  currentVersion: string | null;
  /** A pack with this name is already here, so only versions it lacks are added. */
  exists: boolean;
  /** Versions still to import and their size, leaving out the ones already here. */
  newVersions: number;
  newBytes: number;
  /** The same for the current version alone. */
  newCurrent: number;
  newCurrentBytes: number;
  /** Versions already here whose original zip can't be downloaded yet, so only that is added. Counted in the bytes above. */
  newZips: number;
  newCurrentZips: number;
}

export interface LegacyPreview {
  packs: LegacyPackPreview[];
  usernames: number;
}

export const legacyPreviewBodySchema = z.object({ uploadId: z.string().min(1) });

export const legacyImportBodySchema = z.object({
  uploadId: z.string().min(1),
  /** The old server's address. Its images and zips are downloaded from `<sourceUrl>/uploads`. */
  sourceUrl: z.url({ protocol: /^https?$/, error: 'Enter the old server\'s address, starting with http:// or https://' }),
  packIds: z.array(z.string()).min(1, 'Choose at least one modpack'),
  currentOnly: z.boolean().default(false),
  usernames: z.boolean().default(false),
});
export type LegacyImportBody = z.input<typeof legacyImportBodySchema>;

export interface LegacyImportStatus {
  state: 'idle' | 'running' | 'finished' | 'stopped' | 'failed';
  message: string;
  /** Versions handled so far, out of `total`. */
  done: number;
  total: number;
  ready: number;
  needsFiles: number;
  failed: number;
  /** Already on this server. */
  skipped: number;
  /** Of those, how many got their original zip added. */
  zips: number;
  warnings: string[];
}

export const channelBodySchema = z.object({ releaseId: z.string().nullable() });

export const uploadCreateBodySchema = z.object({
  filename: z.string().trim().min(1).max(255),
  size: z.number().int().positive().max(20 * 1024 ** 3),
});

export interface UploadSession {
  id: string;
  received: number;
  size: number;
  chunkSize: number;
}

export interface Media {
  id: string;
  sha256: string;
  kind: MediaKind;
  /** Set for screenshots that belong to one pack. Null for the server-wide (website) set. */
  packId: string | null;
  url: string;
}

export interface GroupMember {
  uuid: string;
  username: string;
  addedAt: string;
}

export const groupMemberBodySchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9_]{1,16}$/, 'Not a valid Minecraft username'),
});

export interface AdminSettings {
  communityName: string;
  publicUrl: string;
  hasCurseforgeApiKey: boolean;
  /** Media sha256 of the launcher's title art and background. */
  launcherLogo: string | null;
  launcherBackground: string | null;
}

export const settingsBodySchema = z.object({
  communityName: z.string().trim().min(1).max(64).optional(),
  publicUrl: z.union([z.literal(''), z.url()]).optional(),
  launcherLogo: z.string().nullable().optional(),
  launcherBackground: z.string().nullable().optional(),
  /** Empty string clears the key. */
  curseforgeApiKey: z.string().trim().max(200).optional(),
});
export type SettingsBody = z.infer<typeof settingsBodySchema>;

// ---------- server status ----------

export type HealthLevel = 'ok' | 'warn' | 'error' | 'off';

export interface HealthCheck {
  id: string;
  label: string;
  level: HealthLevel;
  message: string;
}

export interface ServerHealth {
  version: string;
  checks: HealthCheck[];
}

export interface UpdateStatus {
  current: string;
  /** Newest server release on the update feed, or null if it couldn't be read. */
  latest: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  checkedAt: string | null;
  /** Why the check failed, or that it's switched off. */
  error: string | null;
}

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(10).max(200),
});

export const REPORT_KINDS = ['crash', 'bug'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** What the launcher posts. The server fills in the player from the token, if there is one. */
export const reportBodySchema = z
  .object({
    kind: z.enum(REPORT_KINDS),
    message: z.string().trim().max(2000).default(''),
    sessionLog: z.string().max(100_000),
    gameLog: z.string().max(120_000).nullable().optional(),
    packSlug: z.string().max(64).nullable().optional(),
    packName: z.string().max(80).nullable().optional(),
    releaseName: z.string().max(64).nullable().optional(),
    launcherVersion: z.string().trim().min(1).max(32),
  })
  .refine((body) => body.kind === 'crash' || body.message.length > 0, { message: 'Describe the bug' });
export type ReportBody = z.infer<typeof reportBodySchema>;

export interface ReportSummary {
  id: string;
  kind: ReportKind;
  message: string;
  packSlug: string | null;
  packName: string | null;
  releaseName: string | null;
  launcherVersion: string;
  playerName: string | null;
  createdAt: string;
}

export interface ReportDetail extends ReportSummary {
  sessionLog: string;
  gameLog: string | null;
  playerUuid: string | null;
}

export interface ReportCreated {
  id: string;
  createdAt: string;
}
