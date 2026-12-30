export type Language = 'zh' | 'en';

/** The saved choice wins; otherwise follow the browser. */
export function resolveLanguage(saved?: string, browserLanguage = globalThis.navigator?.language ?? 'en'): Language {
  if (saved === 'zh' || saved === 'en') return saved;
  return /^zh\b/i.test(browserLanguage) ? 'zh' : 'en';
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Text that ends up inside exported files. */
const zhDoc = {
  originalPost: '原帖',
  video: '视频/GIF',
  watchVideo: '查看原视频 / GIF',
  quote: '引用',
  quotedPost: '引用的帖子',
  replyTo: '回复',
  threadNote: (n: number) => `串帖：包含导出时页面已加载的 ${n} 条`,
  link: '链接',
  poll: '投票',
  votes: (n: number) => `${n} 票`,
  imageLoading: '图片加载中…',
  imageMissing: '图片加载失败',
  viewOriginal: '查看原图',
  unsupported: '此处有一段 XStash 无法导出的内容，请查看原帖',
  truncated: '导出时页面只显示了部分正文，完整内容请查看原帖',
  likes: '喜欢', reposts: '转发', replies: '回复', views: '浏览', quotes: '引用', bookmarks: '书签',
  source: '来源：',
};
const enDoc: typeof zhDoc = {
  originalPost: 'Original post',
  video: 'Video/GIF',
  watchVideo: 'Watch the original video / GIF',
  quote: 'Quoting',
  quotedPost: 'Quoted post',
  replyTo: 'Replying to',
  threadNote: (n) => `Thread: the ${count(n, 'post')} loaded on the page at export`,
  link: 'Link',
  poll: 'Poll',
  votes: (n) => count(n, 'vote'),
  imageLoading: 'Loading image…',
  imageMissing: 'Image could not be loaded',
  viewOriginal: 'View original image',
  unsupported: 'XStash could not export the content here. See the original post',
  truncated: 'Only part of this post was visible when it was exported. See the original post for the full text',
  likes: 'likes', reposts: 'reposts', replies: 'replies', views: 'views', quotes: 'quotes', bookmarks: 'bookmarks',
  source: 'Source: ',
};
export const docText = (lang: Language) => (lang === 'zh' ? zhDoc : enDoc);

/** "12 / 77 MB", or "12 MB" when the size is unknown. */
const megabytes = (done: number, total: number): string => {
  const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1024 / 1024));
  return total ? `${Math.min(mb(done), mb(total))} / ${mb(total)} MB` : `${mb(done)} MB`;
};

interface Contents { images: number; videos: number; posts: number }

/** Text shown by the content script on X. */
const zhPage = {
  buttonLabel: 'XStash：打开保存菜单',
  menuLabel: 'XStash 保存菜单',
  contents: ({ images, videos, posts }: Contents) => ['正文', images && `${images} 张图片`, videos && `${videos} 个视频`, posts && `${posts} 条引用`].filter(Boolean).join('、'),
  unreadable: '没有读取到内容，请刷新页面',
  markdown: 'Markdown', markdownDesc: '下载文件，包含图片和视频',
  pdf: 'PDF', pdfDesc: 'A4 文档，带图片',
  notion: 'Notion', notionDesc: '保存到您的工作区',
  thread: (n: number) => `一起保存串帖，已加载 ${n} 条`,
  threadHint: '向下滚动页面可以加载更多',
  settings: '设置',
  notFound: '没有读取到这条内容，请刷新页面后重试',
  packing: (done: number, total: number) => (total ? `正在下载图片 ${done}/${total}` : '正在生成文件…'),
  packingVideo: (done: number, total: number) => `正在下载视频 ${megabytes(done, total)}`,
  saved: '已保存到下载文件夹',
  showFile: '打开文件夹',
  savePending: '下载已开始，请在浏览器的下载列表中查看',
  savedMissing: (n: number, total: number) => `已保存，但 ${total} 张图片中有 ${n} 张下载失败，文件里保留了原图链接`,
  videosLinked: (n: number) => `有 ${n} 个视频太大或下载失败，文件里保留了视频链接`,
  savedTextOnly: '图片打包失败，已改为保存纯文本，图片以链接保留',
  cancelling: '正在取消…',
  cancelled: '已取消',
  downloadFailed: '下载失败，请重试',
  exportFailed: '导出失败，请重试',
  openingPdf: '已在新标签页打开 PDF 预览',
  pdfFailed: '无法打开 PDF 预览，请重试',
  notionWorking: '正在保存到 Notion…',
  notionImages: (done: number, total: number) => `正在上传图片到 Notion ${done}/${total}`,
  notionSaved: '已保存到 Notion',
  notionLinked: (n: number) => `已保存到 Notion，其中 ${n} 个图片或视频无法上传，仅保留链接`,
  notionExisting: 'Notion 中已有这条内容，已更新互动数据',
  notionPartial: (n: number) => `Notion 中已有的那份不完整，这次的 ${n} 条串帖还没有保存`,
  saveThread: '保存这份串帖',
  open: '打开', saveAgain: '仍然新建一份', openSettings: '打开设置', retry: '重试', cancel: '取消', close: '关闭', hide: '隐藏，导出会继续',
  busy: '正在导出，请稍候',
  truncated: '页面只显示了部分正文，导出内容不完整。请先点击“显示更多”或打开原帖。',
  unsupported: (n: number) => `有 ${n} 处内容无法导出，已在文件中标出`,
  reloaded: 'XStash 已更新，请刷新此页面后再试',
  errors: {
    'no-token': '请先在设置中连接 Notion',
    'no-parent': '请先在设置中选好 Notion 的保存位置',
    'invalid-token': 'Notion 令牌已失效，请在设置中重新连接',
    'parent-inaccessible': 'Notion 连接打不开存档的页面。请在 Notion 的“内容访问权限”里重新勾选它',
    'network-error': '无法连接 Notion，请检查网络后重试',
    'no-response': '扩展没有响应，请刷新页面后重试',
  } as Record<string, string>,
  notionFailed: (detail: string) => `Notion 保存失败：${detail}`,
};
const enPage: typeof zhPage = {
  buttonLabel: 'XStash: open save menu',
  menuLabel: 'XStash save menu',
  contents: ({ images, videos, posts }) => ['Text', images && count(images, 'image'), videos && count(videos, 'video'), posts && count(posts, 'quoted post')].filter(Boolean).join(', '),
  unreadable: 'Nothing could be read. Reload the page.',
  markdown: 'Markdown', markdownDesc: 'File with images, videos',
  pdf: 'PDF', pdfDesc: 'A4 pages with images',
  notion: 'Notion', notionDesc: 'Save to your workspace',
  thread: (n) => `Include thread, ${n} posts loaded`,
  threadHint: 'Scroll down the page to load more',
  settings: 'Settings',
  notFound: 'Could not read this post. Reload the page and try again.',
  packing: (done, total) => (total ? `Downloading images ${done}/${total}` : 'Preparing the file…'),
  packingVideo: (done, total) => `Downloading video ${megabytes(done, total)}`,
  saved: 'Saved to your downloads',
  showFile: 'Show file',
  savePending: 'Download started. See your browser’s download list.',
  savedMissing: (n, total) => `Saved, but ${n} of ${count(total, 'image')} could not be downloaded. The file links to the originals.`,
  videosLinked: (n) => `${count(n, 'video')} could not be included because of size or a failed download. The file links to ${n === 1 ? 'it' : 'them'}.`,
  savedTextOnly: 'Images could not be bundled, so a text-only file was saved with image links.',
  cancelling: 'Cancelling…',
  cancelled: 'Cancelled',
  downloadFailed: 'Download failed. Try again.',
  exportFailed: 'Export failed. Try again.',
  openingPdf: 'PDF preview opened in a new tab',
  pdfFailed: 'Could not open the PDF preview. Try again.',
  notionWorking: 'Saving to Notion…',
  notionImages: (done, total) => `Uploading images to Notion ${done}/${total}`,
  notionSaved: 'Saved to Notion',
  notionLinked: (n) => `Saved to Notion. ${count(n, 'image or video', 'images or videos')} could not be uploaded and ${n === 1 ? 'is' : 'are'} linked instead.`,
  notionExisting: 'Already in Notion. Its stats were updated.',
  notionPartial: (n) => `The copy in Notion is incomplete. This thread of ${n} posts has not been saved yet.`,
  saveThread: 'Save this thread',
  open: 'Open', saveAgain: 'Save another copy', openSettings: 'Open settings', retry: 'Retry', cancel: 'Cancel', close: 'Close', hide: 'Hide. The export continues.',
  busy: 'Already exporting. One moment.',
  truncated: 'Only part of this post was visible, so the export is incomplete. Select “Show more” or open the post first.',
  unsupported: (n) => `${count(n, 'item')} could not be exported and ${n === 1 ? 'is' : 'are'} marked in the file`,
  reloaded: 'XStash was updated. Reload this page and try again.',
  errors: {
    'no-token': 'Connect Notion in settings first.',
    'no-parent': 'Choose where to save in Notion in settings first.',
    'invalid-token': 'Your Notion token no longer works. Reconnect it in settings.',
    'parent-inaccessible': 'Your Notion connection cannot open the archive. Select its page again under Content access in Notion.',
    'network-error': 'Could not reach Notion. Check your connection and try again.',
    'no-response': 'The extension did not respond. Reload the page and try again.',
  },
  notionFailed: (detail) => `Could not save to Notion: ${detail}`,
};
export const pageText = (lang: Language) => (lang === 'zh' ? zhPage : enPage);
export type PageText = typeof zhPage;

/** Text on the PDF preview tab. */
const zhPdf = {
  loading: (done: number, total: number) => (total ? `正在加载图片 ${done}/${total}` : '正在准备文档…'),
  ready: '预览已就绪。在打印对话框中选择“另存为 PDF”。',
  print: '保存为 PDF',
  failed: (n: number, total: number) => `${total} 张图片中有 ${n} 张加载失败`,
  failedHelp: '可以重试，也可以继续生成。缺少的图片会在文档中标出并附上原图链接。',
  retry: '重试', continue: '继续生成',
  expired: '这份预览已过期，请回到 X 重新导出。',
};
const enPdf: typeof zhPdf = {
  loading: (done, total) => (total ? `Loading images ${done}/${total}` : 'Preparing the document…'),
  ready: 'Preview ready. Choose “Save as PDF” in the print dialog.',
  print: 'Save as PDF',
  failed: (n, total) => `${n} of ${count(total, 'image')} could not be loaded`,
  failedHelp: 'Retry, or continue without them. Missing images are marked in the document with a link to the original.',
  retry: 'Retry', continue: 'Continue',
  expired: 'This preview has expired. Go back to X and export again.',
};
export const pdfText = (lang: Language) => (lang === 'zh' ? zhPdf : enPdf);
