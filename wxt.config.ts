import { defineConfig } from 'wxt';

const extensionKey = process.env.XSTASH_STORE === '1'
  ? undefined
  : process.env.XSTASH_EXTENSION_KEY;

export default defineConfig({
  manifest: {
    name: '__MSG_extensionName__',
    short_name: 'Postkeep',
    default_locale: 'en',
    // storage.session holds PDF jobs (10 MB quota from 112); offscreen needs 109, color-mix 111.
    minimum_chrome_version: '112',
    description: '__MSG_extensionDescription__',
    action: {
      default_popup: 'popup.html',
      default_icon: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    },
    permissions: ['downloads', 'offscreen', 'storage'],
    host_permissions: ['*://x.com/*', '*://twitter.com/*', 'https://pbs.twimg.com/*', 'https://api.notion.com/*'],
    web_accessible_resources: [
      { resources: ['net-tap.js'], matches: ['*://x.com/*', '*://twitter.com/*'] },
    ],
    // Contributors may opt into a stable unpacked ID; store builds always omit it.
    ...(extensionKey ? { key: extensionKey } : {}),
  },
});
