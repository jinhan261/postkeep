import { pageText } from '../i18n';
import { extractStatusId, isDetailPath, isMediaViewerPath } from '../ids';
import { openSettings, reloadNeeded, runExport } from '../export';
import { previewOf } from '../preview';
import { resolveDocument, threadLength } from '../resolve';
import { getPagePreferences } from '../settings';
import { actionBar, findBarePost, findPosts, postId, shareButton } from '../x-page';
import { JobStatus } from './job-status';
import { closeMenu, toggleMenu } from './menu';
import { assignButton, BUTTON_CLASS } from './post-button';
import { Ribbon } from './ribbon';

// The logo's two stacked bookmarks. The solid front one tells it apart from X's own outlined bookmark button.
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M8.7 3.7H16a2.9 2.9 0 0 1 2.9 2.9v10.6"/><path fill="currentColor" d="M6.4 7h6.7a2.2 2.2 0 0 1 2.2 2.2v11.2a1 1 0 0 1-1.55.84l-4-2.64-4 2.64A1 1 0 0 1 4.2 20.4V9.2A2.2 2.2 0 0 1 6.4 7z"/></svg>';

/** The button sits among X's own, so it is quiet like them. It is orange once the post is kept: X has no orange in that row. */
const CSS = `
  .${BUTTON_CLASS} { display:grid; place-items:center; align-self:center; margin:0; padding:0; border:0; border-radius:999px; outline:none; background:transparent; line-height:0; cursor:pointer; user-select:none; transition:color 150ms,background-color 150ms,scale 250ms cubic-bezier(.22,1,.36,1); }
  .${BUTTON_CLASS} svg { display:block; }
  .${BUTTON_CLASS}[data-kept] { color:#ec5f05 !important; }
  .${BUTTON_CLASS}[aria-expanded="true"] { background:color-mix(in srgb,currentColor 14%,transparent); }
  .${BUTTON_CLASS}:active { scale:.95; transition-duration:80ms; }
  .${BUTTON_CLASS}:focus-visible { box-shadow:0 0 0 2px var(--x-fg-brand,rgb(29 155 240)); }
  @media (hover:hover) and (pointer:fine) { .${BUTTON_CLASS}:hover { background:color-mix(in srgb,currentColor 14%,transparent); } }
  @media (prefers-reduced-motion:reduce) { .${BUTTON_CLASS}:active { scale:1; } }
`;
function addStyles(): void {
  if (document.querySelector('style[data-xstash]')) return;
  const style = Object.assign(document.createElement('style'), { textContent: CSS });
  style.dataset.xstash = '';
  document.head.appendChild(style);
}

/** The post this page is about, together with its element. */
export function pagePost(): { id: string; article: HTMLElement | null } | null {
  if (!isDetailPath(location.pathname)) return null;
  const id = extractStatusId(location.pathname)!;
  const posts = findPosts();
  const article = posts.find((post) => postId(post) === id) ?? findBarePost() ?? (posts.length === 1 ? posts[0] : null);
  return { id, article };
}

/** The mouse button went down on one of our buttons and is still down. */
let held = false;

async function openMenu(button: HTMLElement, article: HTMLElement, fallbackId: string, byKeyboard = false): Promise<void> {
  // X can reuse an element for another post; an Article on a full-screen page has no link to itself.
  const id = (article.tagName === 'ARTICLE' ? postId(article) : extractStatusId(location.pathname)) ?? fallbackId;
  let prefs;
  try { prefs = await getPagePreferences(); } catch {
    const text = pageText(document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');
    new JobStatus(text, reloadNeeded(text), new Ribbon(() => button));
    return;
  }
  const text = pageText(prefs.lang);
  toggleMenu(button, {
    text,
    formats: prefs.formats,
    threadLength: threadLength(id),
    preview: (wholeThread) => {
      const doc = resolveDocument(id, article, wholeThread);
      return doc && previewOf(doc);
    },
    held,
    byKeyboard,
    onSelect: (format, wholeThread, ribbon) => void runExport(format, { id, article, wholeThread }, { ribbon }),
    onSettings: () => openSettings(),
  });
}

function injectButton(article: HTMLElement, id: string | null, label: string): void {
  if (!id) return;
  const group = actionBar(article);
  const present = group?.querySelector<HTMLElement>(`.${BUTTON_CLASS}`);
  if (present && present.dataset.post !== id) assignButton(present, id);
  if (!group || present) return;

  const btn = document.createElement('button');
  btn.className = BUTTON_CLASS;
  btn.type = 'button';
  btn.innerHTML = ICON;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  assignButton(btn, id);
  const nativeShare = shareButton(group);
  const shareRect = nativeShare?.getBoundingClientRect();
  const nativeIconRect = nativeShare?.querySelector('svg')?.getBoundingClientRect();
  const controlSize = shareRect && shareRect.width >= 28 && shareRect.width <= 48 ? `${shareRect.width}px` : '34px';
  const iconSize = nativeIconRect && nativeIconRect.width >= 16 && nativeIconRect.width <= 24 ? `${nativeIconRect.width}px` : '20px';
  Object.assign(btn.style, { flex: `0 0 ${controlSize}`, width: controlSize, minWidth: controlSize, height: controlSize });
  const svg = btn.querySelector<SVGElement>('svg')!;
  Object.assign(svg.style, { width: iconSize, height: iconSize });
  // Ask X's icon, since X may set the colour inside its button. Ask again now and then: the theme can change without a reload.
  const matchShare = () => { btn.style.color = nativeShare?.isConnected ? getComputedStyle(nativeShare.querySelector('svg') ?? nativeShare).color : 'rgb(83,100,113)'; };
  matchShare();
  btn.addEventListener('pointerleave', matchShare);
  // A mouse opens the menu as it goes down, so that one movement can go on to a format. The click that follows is part of it.
  let openedByPress = false;
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // or the browser takes the movement for a text selection
  btn.addEventListener('pointerdown', (e) => {
    if (e.button || e.pointerType !== 'mouse' || btn.getAttribute('aria-expanded') === 'true') return;
    openedByPress = held = true;
    window.addEventListener('pointerup', () => { held = false; setTimeout(() => { openedByPress = false; }); }, { once: true, capture: true });
    void openMenu(btn, article, id);
  });
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!openedByPress) void openMenu(btn, article, id, e.detail === 0);
  });
  // The newer client keeps Bookmark and Share together at the end of the row; join them there.
  if (nativeShare?.matches('[data-engagement-action]')) nativeShare.after(btn);
  else group.appendChild(btn);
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
  const removeAll = () => document.querySelectorAll(`.${BUTTON_CLASS},style[data-xstash]`).forEach((el) => el.remove());
  const scan = () => {
    if (stopped || !label) return;
    if (!isDetailPath(location.pathname)) { closeMenu(); removeAll(); return; }
    const scope = isMediaViewerPath(location.pathname)
      ? document.querySelector('[role="dialog"]') ?? document
      : document;
    addStyles();
    for (const post of findPosts(scope)) injectButton(post, postId(post), label);
    const bare = findBarePost();
    if (bare) injectButton(bare, extractStatusId(location.pathname), label);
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
