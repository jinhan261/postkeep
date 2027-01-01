import { describe, it, expect, beforeEach, vi } from 'vitest';

const { synced, local, session, area } = vi.hoisted(() => {
  const makeArea = (store: Record<string, any>) => ({
    get: vi.fn(async (keys: string[]) => Object.fromEntries(keys.map((key) => [key, store[key]]))),
    set: vi.fn(async (patch: any) => { for (const [key, value] of Object.entries(patch)) if (value !== undefined) store[key] = value; }),
    remove: vi.fn(async (keys: string[] | string) => { for (const key of (Array.isArray(keys) ? keys : [keys])) delete store[key]; }),
    setAccessLevel: vi.fn(async () => {}),
  });
  return {
    synced: {} as Record<string, any>,
    local: {} as Record<string, any>,
    session: {} as Record<string, any>,
    area: makeArea,
  };
});
vi.mock('wxt/browser', () => ({
  browser: { storage: { sync: area(synced), local: area(local), session: area(session) } },
}));

import { browser } from 'wxt/browser';
import {
  getSettings, getPagePreferences, knownLanguage, setSettings, disconnectNotion, parseNotionId, hasPrivacyConsent, needsNewConsent,
  resolveExportFormats, restrictLocalSettingsAccess, PRIVACY_CONSENT_VERSION,
} from './settings';

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(synced)) delete synced[key];
  for (const key of Object.keys(local)) delete local[key];
  for (const key of Object.keys(session)) delete session[key];
});

describe('settings storage access', () => {
  it('restricts persistent settings to trusted extension contexts', async () => {
    await restrictLocalSettingsAccess();
    expect(browser.storage.local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  });
});

describe('parseNotionId', () => {
  it('extracts a 32-hex id from a Notion URL (slug ending in id)', () => {
    expect(parseNotionId('https://www.notion.so/My-Page-0123456789abcdef0123456789abcdef?pvs=4'))
      .toBe('0123456789abcdef0123456789abcdef');
  });
  it('accepts a dashed UUID', () => {
    expect(parseNotionId('01234567-89ab-cdef-0123-456789abcdef')).toBe('0123456789abcdef0123456789abcdef');
  });
  it('accepts a bare 32-hex id', () => {
    expect(parseNotionId('0123456789abcdef0123456789abcdef')).toBe('0123456789abcdef0123456789abcdef');
  });
  it('returns null when no id present', () => {
    expect(parseNotionId('not an id')).toBeNull();
  });
});

describe('settings round-trip', () => {
  it('sets and gets values', async () => {
    await setSettings({ notionToken: 't', notionParentPageId: 'p' });
    const s = await getSettings();
    expect(s.notionToken).toBe('t');
    expect(s.notionParentPageId).toBe('p');
    expect(local.notionToken).toBe('t');
    expect(session.notionToken).toBeUndefined();
    expect(synced.notionToken).toBeUndefined();
    expect(s.notionDbId).toBeUndefined();
  });
  it('removes a key when set to undefined (Chrome semantics)', async () => {
    await setSettings({ notionDbId: 'db1' });
    expect((await getSettings()).notionDbId).toBe('db1');
    await setSettings({ notionDbId: undefined });
    expect((await getSettings()).notionDbId).toBeUndefined();
  });
  it('migrates a legacy synced token into persistent local storage', async () => {
    synced.notionToken = 'legacy';
    expect((await getSettings()).notionToken).toBe('legacy');
    expect(local.notionToken).toBe('legacy');
    expect(synced.notionToken).toBeUndefined();
  });
  it('migrates the previous session-only token into persistent local storage', async () => {
    session.notionToken = 'session-legacy';
    expect((await getSettings()).notionToken).toBe('session-legacy');
    expect(local.notionToken).toBe('session-legacy');
    expect(session.notionToken).toBeUndefined();
  });
  it('checks the current privacy-consent version', async () => {
    expect(await hasPrivacyConsent()).toBe(false);
    await setSettings({ privacyConsentVersion: PRIVACY_CONSENT_VERSION });
    expect(await hasPrivacyConsent()).toBe(true);
  });
  it('asks again after an update only when an older disclosure was accepted', async () => {
    expect(await needsNewConsent()).toBe(false); // never agreed, or withdrew
    synced.privacyConsentVersion = PRIVACY_CONSENT_VERSION;
    expect(await needsNewConsent()).toBe(false);
    synced.privacyConsentVersion = PRIVACY_CONSENT_VERSION - 1;
    expect(await needsNewConsent()).toBe(true);
  });
  it('keeps the Notion token after the browser session is cleared', async () => {
    await setSettings({ notionToken: 'persistent-token' });
    for (const key of Object.keys(session)) delete session[key];
    expect((await getSettings()).notionToken).toBe('persistent-token');
    expect(local.notionToken).toBe('persistent-token');
  });
  it('removes the token from every storage area when cleared', async () => {
    local.notionToken = 'current';
    session.notionToken = 'old-session';
    synced.notionToken = 'old-sync';
    await setSettings({ notionToken: undefined });
    expect(local.notionToken).toBeUndefined();
    expect(session.notionToken).toBeUndefined();
    expect(synced.notionToken).toBeUndefined();
  });
  it('stores the selected export formats in sync settings', async () => {
    await setSettings({ exportFormats: ['markdown', 'notion'] });
    expect((await getSettings()).exportFormats).toEqual(['markdown', 'notion']);
  });
});

describe('language', () => {
  it('is English until someone chooses Chinese, whatever the browser speaks', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
    expect((await getPagePreferences()).lang).toBe('en');
    synced.uiLanguage = 'zh';
    expect((await getPagePreferences()).lang).toBe('zh');
  });
  it('is remembered for when the storage can no longer be reached', async () => {
    synced.uiLanguage = 'zh';
    await getPagePreferences();
    vi.mocked(browser.storage.sync.get).mockRejectedValueOnce(new Error('Extension context invalidated.'));
    await expect(getPagePreferences()).rejects.toThrow();
    expect(knownLanguage()).toBe('zh');
  });
});

describe('disconnectNotion', () => {
  it('deletes the token, the page ids and the Notion format, and leaves other choices alone', async () => {
    await setSettings({ notionToken: 't', notionParentPageId: 'p', notionDbId: 'd', exportFormats: ['markdown', 'notion'], uiLanguage: 'en' });
    await disconnectNotion();
    expect(local.notionToken).toBeUndefined();
    expect(synced).toEqual({ exportFormats: ['markdown'], uiLanguage: 'en' });
  });
});

describe('resolveExportFormats', () => {
  it('always leaves one format, so that the menu is never empty', () => {
    expect(resolveExportFormats({})).toEqual(['markdown']);
    expect(resolveExportFormats({ exportFormats: [] })).toEqual(['markdown']);
  });
  it('does not infer a format from existing Notion configuration', () => {
    expect(resolveExportFormats({ notionParentPageId: 'parent' })).toEqual(['markdown']);
  });
  it('uses the explicit non-empty selection and ignores invalid values', () => {
    expect(resolveExportFormats({ exportFormats: ['notion', 'bad' as any, 'markdown'] }))
      .toEqual(['notion', 'markdown']);
  });
  it('reads menu preferences without touching persistent token storage', async () => {
    synced.exportFormats = ['markdown', 'pdf'];
    vi.mocked(browser.storage.local.get).mockRejectedValueOnce(new Error('menu must not read the token store'));
    await expect(getPagePreferences()).resolves.toMatchObject({ formats: ['markdown', 'pdf'], frontmatter: false, filenameStyle: 'title' });
  });
});
