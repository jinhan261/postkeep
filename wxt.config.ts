import { defineConfig } from 'wxt';

const extensionKey = process.env.XSTASH_STORE === '1'
  ? undefined
  : process.env.XSTASH_EXTENSION_KEY;

export default defineConfig({
  manifest: {
    name: '__MSG_extensionName__',
    short_name: 'XStash',
    default_locale: 'en',
    minimum_chrome_version: '102',
    description: '__MSG_extensionDescription__',
    action: {
      default_popup: 'popup.html',
      default_icon: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    },
    permissions: ['downloads', 'storage'],
    host_permissions: ['*://x.com/*', '*://twitter.com/*', 'https://pbs.twimg.com/*', 'https://api.notion.com/*'],
    web_accessible_resources: [
      { resources: ['net-tap.js'], matches: ['*://x.com/*', '*://twitter.com/*'] },
    ],
    // Contributors may opt into a stable unpacked ID; store builds always omit it.
    ...(extensionKey ? { key: extensionKey } : {}),
  },
});
