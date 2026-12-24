import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../db/schema';
import { newId, newToken } from '../lib/ids';

interface SettingsShape {
  /** Public and permanent. Launchers use it to recognise this panel at a new address. */
  panelId: string;
  communityName: string;
  publicUrl: string;
  curseforgeApiKey: string;
  launcherLogo: string | null;
  launcherBackground: string | null;
  playerTokenSecret: string;
  /** One-time code required to finish first-run setup. Empty once an owner exists. */
  setupCode: string;
}

const DEFAULTS: Omit<SettingsShape, 'panelId' | 'playerTokenSecret'> = {
  communityName: 'My Community',
  publicUrl: '',
  curseforgeApiKey: '',
  launcherLogo: null,
  launcherBackground: null,
  setupCode: '',
};

export class SettingsService {
  constructor(private readonly db: Db) {}

  get<K extends keyof SettingsShape>(key: K): SettingsShape[K] {
    const row = this.db.select().from(settings).where(eq(settings.key, key)).get();
    if (row) return JSON.parse(row.value) as SettingsShape[K];
    // Made on first use, then kept.
    if (key === 'playerTokenSecret' || key === 'panelId') {
      const value = (key === 'panelId' ? newId() : newToken()) as SettingsShape[K];
      this.set(key, value);
      return value;
    }
    return DEFAULTS[key as keyof typeof DEFAULTS] as SettingsShape[K];
  }

  set<K extends keyof SettingsShape>(key: K, value: SettingsShape[K]): void {
    const json = JSON.stringify(value);
    this.db
      .insert(settings)
      .values({ key, value: json })
      .onConflictDoUpdate({ target: settings.key, set: { value: json } })
      .run();
  }
}
