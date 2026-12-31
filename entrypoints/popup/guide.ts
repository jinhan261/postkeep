import type { Language } from '@/lib/i18n';

/**
 * Small pictures of Notion's own pages and of Chrome's question about a folder, with the places to click numbered
 * in order. They are drawn instead of photographed: that way they are sharp, come in both languages, and show
 * nobody's workspace. The words on them must be the ones that Notion and Chrome use.
 */
const WORDS = {
  zh: {
    list: '开发者连接', add: '新连接', form: '连接名称', create: '创建连接',
    config: '配置', access: '内容访问权限', edit: '编辑权限', pages: ['X 收藏', '读书笔记'], save: '保存', token: 'API 令牌',
    asks: '查看和修改您上次访问此网站时的文件：', once: '仅此一次', always: '每次访问时都允许', never: '不允许',
  },
  en: {
    list: 'Connections', add: 'New connection', form: 'Connection name', create: 'Create connection',
    config: 'Configuration', access: 'Content access', edit: 'Edit access', pages: ['Saved from X', 'Reading notes'], save: 'Save', token: 'API token',
    asks: 'View and edit files from the last time you visited this site:', once: 'Allow this time', always: 'Allow on every visit', never: 'Don’t allow',
  },
} satisfies Record<Language, unknown>;

/** Something to click. The number stands on its corner; without others beside it, it needs none. */
const click = (n: number, className: string, content: string) => `<span class="click ${className}">${content}${n ? `<i>${n}</i>` : ''}</span>`;
const COPY_ICON = '<svg viewBox="0 0 16 16"><path d="M5.5 5.5V3.6c0-.6.5-1.1 1.1-1.1h5.8c.6 0 1.1.5 1.1 1.1v5.8c0 .6-.5 1.1-1.1 1.1h-1.9M3.6 5.5h5.8c.6 0 1.1.5 1.1 1.1v5.8c0 .6-.5 1.1-1.1 1.1H3.6c-.6 0-1.1-.5-1.1-1.1V6.6c0-.6.5-1.1 1.1-1.1z"/></svg>';

export type GuideStep = 'create' | 'access' | 'token' | 'folder';

export function guidePicture(step: GuideStep, language: Language): string {
  const t = WORDS[language];
  const tabs = (open: 'config' | 'access') => `<div class="line">${(['config', 'access'] as const)
    .map((tab) => (tab === open ? click(1, 'tab', t[tab]) : `<span class="tab">${t[tab]}</span>`)).join('')}</div>`;
  switch (step) {
    case 'create': return `<div class="line"><b>${t.list}</b>${click(1, 'blue end', `+ ${t.add}`)}</div>
      <div class="sheet"><small>${t.form}</small>${click(2, 'field', 'Postkeep')}<div class="line">${click(3, 'blue end', t.create)}</div></div>`;
    case 'access': return `${tabs('access')}<div class="line"><b>${t.access}</b>${click(2, 'link end', t.edit)}</div>
      <div class="sheet">${click(3, 'item', `<u class="on"></u>${t.pages[0]}`)}<span class="item"><u></u>${t.pages[1]}</span><div class="line">${click(4, 'blue end', t.save)}</div></div>`;
    case 'folder': return `<div class="sheet"><b>Postkeep</b><small>${t.asks}</small><span class="answer">${t.once}</span>${click(0, 'answer', t.always)}<span class="answer">${t.never}</span></div>`;
    case 'token': return `${tabs('config')}<small>${t.token}</small><div class="field line">••••••••••••••••••••${click(2, 'copy end', COPY_ICON)}</div>`;
  }
}
