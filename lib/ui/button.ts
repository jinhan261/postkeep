import { pageText } from '../i18n';
import { extractStatusId, isDetailPath, isMediaViewerPath } from '../ids';
import { openSettings, runExport } from '../export';
import { threadLength } from '../resolve';
import { getPagePreferences } from '../settings';
import { closeMenu, toggleMenu } from './menu';
import { Toast } from './toast';

const BTN_CLASS = 'xstash-export-btn';
const POST_SELECTOR = 'article[data-testid="tweet"]';
// The logo's two stacked bookmarks. The front one is solid green so it is not mistaken for X's own outlined bookmark button.
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M8.7 3.7H16a2.9 2.9 0 0 1 2.9 2.9v10.6"/><path fill="#00ba7c" d="M6.4 7h6.7a2.2 2.2 0 0 1 2.2 2.2v11.2a1 1 0 0 1-1.55.84l-4-2.64-4 2.64A1 1 0 0 1 4.2 20.4V9.2A2.2 2.2 0 0 1 6.4 7z"/></svg>';

function tweetIdFromArticle(article: HTMLElement): string | null {
  // Prefer the tweet's own timestamp permalink: in a quote-tweet the quoted tweet's
  // /status/ link can appear first in DOM order, so "first link wins" picks the wrong id.
  // (Selectors article[data-testid="tweet"] / time / div[role="group"] are X's current
  // markup — the first thing to check if buttons stop appearing after an X redesign.)
  const timeLink = article.querySelector<HTMLAnchorElement>('a[href*="/status/"] time')?.closest('a');
  const fromTime = timeLink && extractStatusId(timeLink.getAttribute('href') ?? '');
  if (fromTime) return fromTime;
  const links = article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]');
  for (const a of links) {
    const id = extractStatusId(a.getAttribute('href') ?? '');
    if (id) return id;
  }
  return null;
}

function findNativeShare(group: HTMLElement): HTMLElement | null {
  const legacy = group.querySelector<HTMLElement>('[data-testid="share"]');
  if (legacy) return legacy;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
  for (let i = buttons.length - 1; i >= 0; i -= 1) {
    if (!buttons[i].getAttribute('data-testid')) return buttons[i];
  }
  return null;
}

/** Prefer the action bar currently visible to the reader on X's Article pages. */
export function pickActionBar(article: HTMLElement): HTMLElement | null {
  const groups = [...article.querySelectorAll<HTMLElement>('div[role="group"]')];
  const isBar = (g: HTMLElement) => !!g.querySelector(
    '[data-testid="like"],[data-testid="unlike"],[data-testid="bookmark"],[data-testid="removeBookmark"],[data-testid="reply"]',
  ) && !!findNativeShare(g);
  const candidates = groups.filter(isBar);
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight || 800;
  return candidates
    .map((group) => {
      const top = group.getBoundingClientRect().top;
      const distance = top < 0 ? -top : top > vh ? top - vh : 0;
      return { group, distance };
    })
    .sort((a, b) => a.distance - b.distance)[0]?.group ?? null;
}

/** The post this page is about, together with its element. */
export function pagePost(): { id: string; article: HTMLElement | null } | null {
  if (!isDetailPath(location.pathname)) return null;
  const id = extractStatusId(location.pathname)!;
  const posts = [...document.querySelectorAll<HTMLElement>(POST_SELECTOR)];
  const article = posts.find((post) => tweetIdFromArticle(post) === id) ?? (posts.length === 1 ? posts[0] : null);
  return { id, article };
}

async function openMenu(button: HTMLElement, article: HTMLElement, fallbackId: string): Promise<void> {
  const id = tweetIdFromArticle(article) ?? fallbackId;
  let prefs;
  try { prefs = await getPagePreferences(); } catch {
    const text = pageText(document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');
    new Toast(text, { kind: 'error', message: text.reloaded });
    return;
  }
  toggleMenu(button, {
    text: pageText(prefs.lang),
    formats: prefs.formats,
    threadLength: threadLength(id),
    onSelect: (action, wholeThread) => {
      if (action === 'settings') openSettings();
      else void runExport(action, { id, article, wholeThread });
    },
  });
}

function injectButton(article: HTMLElement, label: string): void {
  if (article.querySelector(`.${BTN_CLASS}`)) return;
  const id = tweetIdFromArticle(article);
  if (!id) return;
  const group = pickActionBar(article);
  if (!group) return;

  const btn = document.createElement('button');
  btn.className = BTN_CLASS;
  btn.type = 'button';
  btn.innerHTML = ICON;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  const nativeShare = findNativeShare(group);
  const shareRect = nativeShare?.getBoundingClientRect();
  const nativeIconRect = nativeShare?.querySelector('svg')?.getBoundingClientRect();
  const controlSize = shareRect && shareRect.width >= 28 && shareRect.width <= 48 ? `${shareRect.width}px` : '34px';
  const iconSize = nativeIconRect && nativeIconRect.width >= 16 && nativeIconRect.width <= 24 ? `${nativeIconRect.width}px` : '20px';
  // Read on demand: X can switch theme without reloading. Ask the icon, since X may set the colour inside the button.
  const idleColor = () => (nativeShare?.isConnected ? getComputedStyle(nativeShare.querySelector('svg') ?? nativeShare).color : 'rgb(83,100,113)');
  Object.assign(btn.style, {
    display: 'grid', placeItems: 'center', flex: `0 0 ${controlSize}`, width: controlSize, minWidth: controlSize, height: controlSize,
    alignSelf: 'center', margin: '0', padding: '0', cursor: 'pointer', border: '1px solid transparent', borderRadius: '999px',
    background: 'transparent', color: idleColor(),
    lineHeight: '0', outline: 'none', transition: 'color 120ms ease, background 120ms ease, border-color 120ms ease',
  } as CSSStyleDeclaration);
  const svg = btn.querySelector<SVGElement>('svg')!;
  Object.assign(svg.style, { width: iconSize, height: iconSize, display: 'block' });
  btn.addEventListener('mouseenter', () => { btn.style.color = 'rgb(29,155,240)'; btn.style.background = 'rgba(29,155,240,.1)'; });
  btn.addEventListener('mouseleave', () => { btn.style.color = idleColor(); btn.style.background = 'transparent'; });
  btn.addEventListener('focus', () => { btn.style.borderColor = 'rgba(29,155,240,.55)'; btn.style.boxShadow = '0 0 0 2px rgba(29,155,240,.16)'; });
  btn.addEventListener('blur', () => { btn.style.borderColor = 'transparent'; btn.style.boxShadow = 'none'; });
  btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); void openMenu(btn, article, id); });
  group.appendChild(btn);
  const alignWithShare = () => {
    btn.style.transform = 'none';
    const targetRect = (nativeShare?.querySelector('svg') ?? nativeShare)?.getBoundingClientRect();
    if (!targetRect) return;
    const logoRect = svg.getBoundingClientRect();
    const centerDelta = targetRect.top + targetRect.height / 2 - (logoRect.top + logoRect.height / 2);
    btn.style.transform = `translateY(${Math.max(-16, Math.min(16, centerDelta)).toFixed(1)}px)`;
  };
  alignWithShare();
  setTimeout(alignWithShare, 0);
}

/**
 * Keep an export button on every post of the open detail page. Timelines are left alone:
 * X shortens long posts there, so an export would silently lose text.
 */
export function mountExportButtons(): () => void {
  let label = '';
  let stopped = false;
  const removeAll = () => document.querySelectorAll(`.${BTN_CLASS}`).forEach((button) => button.remove());
  const scan = () => {
    if (stopped || !label) return;
    if (!isDetailPath(location.pathname)) { closeMenu(); removeAll(); return; }
    const scope = isMediaViewerPath(location.pathname)
      ? document.querySelector('[role="dialog"]') ?? document
      : document;
    scope.querySelectorAll<HTMLElement>(POST_SELECTOR).forEach((post) => injectButton(post, label));
  };

  void getPagePreferences().then(({ lang }) => { label = pageText(lang).buttonLabel; scan(); }).catch(() => {});
  // Coalesce bursts of DOM mutations into one debounced scan. setTimeout (not
  // requestAnimationFrame) so injection also runs in background tabs, where rAF is paused.
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 150);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    stopped = true;
    observer.disconnect();
    closeMenu();
    removeAll();
  };
}
