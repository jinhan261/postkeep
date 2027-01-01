import { browser } from 'wxt/browser';
import { FILENAME_STYLES, type FilenameStyle } from './naming';
import { resolveLanguage, type Language } from './i18n';

export type ExportFormat = 'markdown' | 'pdf' | 'notion';

export interface Settings {
  notionToken?: string;
  notionParentPageId?: string;
  notionDbId?: string;
  exportFormats?: ExportFormat[];
  uiLanguage?: Language;
  markdownFrontmatter?: boolean;
  filenameStyle?: FilenameStyle;
  privacyConsentVersion?: number;
}

export const PRIVACY_CONSENT_VERSION = 1;
export const ALL_EXPORT_FORMATS: ExportFormat[] = ['markdown', 'pdf', 'notion'];
const SYNC_KEYS: (keyof Settings)[] = ['notionParentPageId', 'notionDbId', 'exportFormats', 'uiLanguage', 'markdownFrontmatter', 'filenameStyle', 'privacyConsentVersion'];
const LOCAL_KEYS: (keyof Settings)[] = ['notionToken'];
const SESSION_KEYS: (keyof Settings)[] = ['notionToken'];

/** Keep persistent settings available to extension pages/SW, not X content scripts. */
export async function restrictLocalSettingsAccess(): Promise<void> {
  await browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
}

/** The formats on offer. There is always one, so that the menu is never empty. */
export function resolveExportFormats(settings: Settings): ExportFormat[] {
  const selected = (settings.exportFormats ?? []).filter((format): format is ExportFormat =>
    ALL_EXPORT_FORMATS.includes(format as ExportFormat));
  return selected.length ? [...new Set(selected)] : ['markdown'];
}

export interface PagePreferences {
  formats: ExportFormat[];
  lang: Language;
  frontmatter: boolean;
  filenameStyle: FilenameStyle;
}

let lastLanguage: Language = 'en';
/** The language last read, for when the storage can no longer be reached. */
export const knownLanguage = (): Language => lastLanguage;

/** Read only non-sensitive preferences; safe to call from an X content script. */
export async function getPagePreferences(): Promise<PagePreferences> {
  const synced = await browser.storage.sync.get(['exportFormats', 'uiLanguage', 'markdownFrontmatter', 'filenameStyle']) as Settings;
  return {
    formats: resolveExportFormats(synced),
    lang: (lastLanguage = resolveLanguage(synced.uiLanguage)),
    frontmatter: synced.markdownFrontmatter === true,
    filenameStyle: FILENAME_STYLES.find((style) => style === synced.filenameStyle) ?? 'title',
  };
}

export async function getSettings(): Promise<Settings> {
  const [synced, local, session] = await Promise.all([
    // Read both legacy locations once so existing installs keep their token.
    browser.storage.sync.get([...SYNC_KEYS, 'notionToken']),
    browser.storage.local.get(LOCAL_KEYS),
    browser.storage.session.get(SESSION_KEYS),
  ]);
  const notionToken = [local.notionToken, session.notionToken, synced.notionToken]
    .find((value): value is string => typeof value === 'string' && value.length > 0);
  if (notionToken && local.notionToken !== notionToken) {
    await browser.storage.local.set({ notionToken });
  }
  await Promise.all([
    session.notionToken ? browser.storage.session.remove('notionToken') : Promise.resolve(),
    synced.notionToken ? browser.storage.sync.remove('notionToken') : Promise.resolve(),
  ]);
  delete synced.notionToken;
  return { ...synced, ...(notionToken ? { notionToken } : {}) };
}

export async function setSettings(patch: Partial<Settings>): Promise<void> {
  const tokenPatch = Object.prototype.hasOwnProperty.call(patch, 'notionToken')
    ? { notionToken: patch.notionToken }
    : null;
  if (tokenPatch) {
    if (tokenPatch.notionToken === undefined) await browser.storage.local.remove('notionToken');
    else await browser.storage.local.set(tokenPatch);
    // The token is persistent on this Chrome profile, but never synced to another device.
    await Promise.all([
      browser.storage.session.remove('notionToken'),
      browser.storage.sync.remove('notionToken'),
    ]);
  }

  const syncedPatch = Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'notionToken')) as Partial<Settings>;
  const toRemove = (Object.keys(syncedPatch) as (keyof Settings)[]).filter((key) => syncedPatch[key] === undefined);
  const toSet = Object.fromEntries(Object.entries(syncedPatch).filter(([, value]) => value !== undefined));
  if (toRemove.length) await browser.storage.sync.remove(toRemove as string[]);
  if (Object.keys(toSet).length) await browser.storage.sync.set(toSet);
}

export async function hasPrivacyConsent(): Promise<boolean> {
  const { privacyConsentVersion } = await browser.storage.sync.get(['privacyConsentVersion']);
  return privacyConsentVersion === PRIVACY_CONSENT_VERSION;
}

/**
 * After an update: did someone agree to an older disclosure than the current one? People who
 * never agreed, or withdrew, already made their choice and are not asked again.
 */
export async function needsNewConsent(): Promise<boolean> {
  const { privacyConsentVersion } = await browser.storage.sync.get(['privacyConsentVersion']);
  return typeof privacyConsentVersion === 'number' && privacyConsentVersion < PRIVACY_CONSENT_VERSION;
}

/** Call `listener` whenever consent is given or withdrawn, on this or another synced device. */
export function onPrivacyConsentChange(listener: (consented: boolean) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.privacyConsentVersion) return;
    listener(changes.privacyConsentVersion.newValue === PRIVACY_CONSENT_VERSION);
  });
}

/** Remove every trace of the Notion connection from this browser and from Chrome Sync. */
export async function disconnectNotion(): Promise<void> {
  const { exportFormats } = await getSettings();
  await setSettings({
    notionToken: undefined,
    notionParentPageId: undefined,
    notionDbId: undefined,
    exportFormats: resolveExportFormats({ exportFormats }).filter((format) => format !== 'notion'),
  });
}

/**
 * Pull a Notion id out of a pasted URL or raw id. Handles a dashed UUID, and a
 * bare 32-hex id embedded in a page-slug URL (e.g. `.../My-Page-<32hex>?pvs=4`)
 * without being fooled by a hex letter that happens to abut the id.
 */
export function parseNotionId(input: string): string | null {
  const s = (input ?? '').trim();
  const uuid = s.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (uuid) return uuid[0].replace(/-/g, '').toLowerCase();
  const token = s.split(/[^0-9a-fA-F]+/).find((t) => t.length === 32);
  return token ? token.toLowerCase() : null;
}
