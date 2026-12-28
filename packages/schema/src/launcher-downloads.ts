const RELEASES = 'https://github.com/crazy-thing/mml/releases/latest';

/**
 * Where players download the launcher, shown in the panel and on the /join page. These always point at the
 * newest release, so its files need these exact names. Add a system here once it has a v5 build.
 */
export const LAUNCHER_DOWNLOADS: { system: string; url: string }[] = [{ system: 'Windows', url: `${RELEASES}/download/MML-Setup.exe` }];

/** What's new in the newest launcher release. */
export const LAUNCHER_CHANGELOG = RELEASES;

/** The launcher's URL scheme. `mml://connect?server=<url>` opens the launcher and offers to add the server. */
export const LAUNCHER_PROTOCOL = 'mml';

export const connectLink = (serverUrl: string) =>
  `${LAUNCHER_PROTOCOL}://connect?server=${encodeURIComponent(serverUrl)}`;
