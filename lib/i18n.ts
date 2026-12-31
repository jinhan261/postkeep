export type Language = 'zh' | 'en';

/** The saved choice wins; otherwise follow the browser. */
export function resolveLanguage(saved?: string, browserLanguage = globalThis.navigator?.language ?? 'en'): Language {
  if (saved === 'zh' || saved === 'en') return saved;
  return /^zh\b/i.test(browserLanguage) ? 'zh' : 'en';
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Keep numbers and their units on one line. */
const list = (parts: (string | 0)[], comma: string) => parts.filter((part) => part).map((part) => `${part}`.replaceAll(' ', '\u00a0')).join(comma);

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
  unsupported: '此处有一段 Postkeep 无法导出的内容，请查看原帖',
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
  unsupported: 'Postkeep could not export the content here. See the original post',
  truncated: 'Only part of this post was visible when it was exported. See the original post for the full text',
  likes: 'likes', reposts: 'reposts', replies: 'replies', views: 'views', quotes: 'quotes', bookmarks: 'bookmarks',
  source: 'Source: ',
};
export const docText = (lang: Language) => (lang === 'zh' ? zhDoc : enDoc);

/** How far a download is: the number to show large, and the rest. */
type Count = [string, string];
const megabytes = (done: number, total: number): Count => {
  const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1024 / 1024));
  return total ? [`${Math.min(mb(done), mb(total))}`, `/ ${mb(total)} MB`] : [`${mb(done)}`, 'MB'];
};

export interface Contents { images: number; videos: number; posts: number }
type FormatWords = Record<'markdown' | 'pdf' | 'notion', string>;

/** Text shown by the content script on X. */
const zhPage = {
  buttonLabel: 'Postkeep：打开保存菜单',
  menuLabel: 'Postkeep 保存菜单',
  contents: ({ images, videos, posts }: Contents) => list(['正文', images && `${images} 张图片`, videos && `${videos} 个视频`, posts && `${posts} 条引用`], '、'),
  unreadable: '没有读取到这条内容', reload: '刷新页面',
  /** What the formats give for this post. The first is a folder only when something goes into it besides the text. */
  formats: ({ images, videos }: Contents): FormatWords => ({ markdown: images || videos ? '文件夹' : 'Markdown 文件', pdf: 'PDF', notion: 'Notion' }),
  formatNotes: ({ images, videos }: Contents): FormatWords => ({
    markdown: images && videos ? 'Markdown 文字、图片和视频' : images ? 'Markdown 文字和图片' : videos ? 'Markdown 文字和视频' : '只有文字',
    pdf: videos ? '视频换成封面和链接' : '排好版，方便打印',
    notion: '存进您的工作区',
  }),
  thread: '整条串帖', threadHint: (n: number) => `已加载 ${n} 条，向下滚动加载更多`,
  settings: '设置',
  notFound: '没有读取到这条内容',
  preparing: '正在生成文件…',
  gettingImages: '正在下载图片', gettingVideo: '正在下载视频',
  images: (done: number, total: number): Count => [`${done}`, `/ ${total} 张`], megabytes,
  saved: '已保存到下载文件夹', savedTo: (folder: string) => `已保存到“${folder}”`,
  folderProblems: {
    permission: (folder: string) => `Chrome 收回了“${folder}”的写入权限，这次存到了下载文件夹`,
    gone: (folder: string) => `找不到“${folder}”，这次存到了下载文件夹`,
    failed: (folder: string) => `没能写入“${folder}”，这次存到了下载文件夹`,
  },
  allowFolder: '重新允许', chooseFolder: '选择文件夹',
  savedZip: 'Chrome 会逐个询问文件的保存位置，所以这次存成了一个压缩包',
  showFile: '打开文件夹',
  savePending: '下载已开始，请在浏览器的下载列表中查看',
  savedMissing: (n: number, total: number) => `已保存，但 ${total} 张图片中有 ${n} 张下载失败，文件里保留了原图链接`,
  videosLinked: (n: number) => `有 ${n} 个视频太大或下载失败，文件里保留了视频链接`,
  videosLower: (n: number) => `有 ${n} 个视频太大或下载太慢，存的是较低的清晰度`,
  savedTextOnly: '图片和视频没能存下来，已改为只保存文字，它们以链接保留',
  cancelling: '正在取消…',
  cancelled: '已取消',
  downloadFailed: '下载失败，请重试',
  exportFailed: '导出失败，请重试',
  openingPdf: '已在新标签页打开 PDF 预览',
  pdfFailed: '无法打开 PDF 预览，请重试',
  notionWorking: '正在保存到 Notion…',
  notionImages: '正在上传到 Notion',
  notionSaved: '已保存到 Notion',
  notionLinked: (n: number) => `已保存到 Notion，其中 ${n} 个图片或视频无法上传，仅保留链接`,
  notionExisting: 'Notion 中已有这条内容，已更新互动数据',
  notionPartial: (n: number) => `Notion 中已有的那份不完整，这次的 ${n} 条串帖还没有保存`,
  saveThread: '保存这份串帖',
  open: '打开', saveAgain: '仍然新建一份', openSettings: '打开设置', retry: '重试', cancel: '取消', close: '关闭', hide: '隐藏，导出会继续',
  busy: '正在导出，请稍候',
  truncated: '页面只显示了部分正文，导出内容不完整。请先点击“显示更多”或打开原帖。',
  unsupported: (n: number) => `有 ${n} 处内容无法导出，已在文件中标出`,
  reloaded: 'Postkeep 已更新，刷新页面后就能继续用',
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
  buttonLabel: 'Postkeep: open save menu',
  menuLabel: 'Postkeep save menu',
  contents: ({ images, videos, posts }) => list(['Text', images && count(images, 'image'), videos && count(videos, 'video'), posts && count(posts, 'quoted post')], ', '),
  unreadable: 'Nothing could be read here', reload: 'Reload page',
  formats: ({ images, videos }) => ({ markdown: images || videos ? 'Folder' : 'Markdown file', pdf: 'PDF', notion: 'Notion' }),
  formatNotes: ({ images, videos }) => ({
    markdown: images && videos ? 'Markdown text, images and videos' : images ? 'Markdown text and images' : videos ? 'Markdown text and video' : 'Text only',
    pdf: videos ? 'Videos become a cover and link' : 'Laid out for printing',
    notion: 'Into your workspace',
  }),
  thread: 'Whole thread', threadHint: (n) => `${n} posts loaded. Scroll down for more`,
  settings: 'Settings',
  notFound: 'Could not read this post',
  preparing: 'Preparing the file…',
  gettingImages: 'Downloading images', gettingVideo: 'Downloading video',
  images: (done, total) => [`${done}`, `/ ${total}`], megabytes,
  saved: 'Saved to your downloads', savedTo: (folder) => `Saved to “${folder}”`,
  folderProblems: {
    permission: (folder) => `Chrome no longer allows writing to “${folder}”, so this went to your downloads.`,
    gone: (folder) => `“${folder}” is not there any more, so this went to your downloads.`,
    failed: (folder) => `Could not write to “${folder}”, so this went to your downloads.`,
  },
  allowFolder: 'Allow again', chooseFolder: 'Choose folder',
  savedZip: 'Chrome asks where to save each file, so this is one ZIP instead of a folder.',
  showFile: 'Show file',
  savePending: 'Download started. See your browser’s download list.',
  savedMissing: (n, total) => `Saved, but ${n} of ${count(total, 'image')} could not be downloaded. The file links to the originals.`,
  videosLower: (n) => `${count(n, 'video')} ${n === 1 ? 'is' : 'are'} in a lower quality, because the best was too large or too slow.`,
  videosLinked: (n) => `${count(n, 'video')} could not be included because of size or a failed download. The file links to ${n === 1 ? 'it' : 'them'}.`,
  savedTextOnly: 'Images and videos could not be saved, so this is the text alone, with links to them.',
  cancelling: 'Cancelling…',
  cancelled: 'Cancelled',
  downloadFailed: 'Download failed. Try again.',
  exportFailed: 'Export failed. Try again.',
  openingPdf: 'PDF preview opened in a new tab',
  pdfFailed: 'Could not open the PDF preview. Try again.',
  notionWorking: 'Saving to Notion…',
  notionImages: 'Uploading to Notion',
  notionSaved: 'Saved to Notion',
  notionLinked: (n) => `Saved to Notion. ${count(n, 'image or video', 'images or videos')} could not be uploaded and ${n === 1 ? 'is' : 'are'} linked instead.`,
  notionExisting: 'Already in Notion. Its stats were updated.',
  notionPartial: (n) => `The copy in Notion is incomplete. This thread of ${n} posts has not been saved yet.`,
  saveThread: 'Save this thread',
  open: 'Open', saveAgain: 'Save another copy', openSettings: 'Open settings', retry: 'Retry', cancel: 'Cancel', close: 'Close', hide: 'Hide. The export continues.',
  busy: 'Already exporting. One moment.',
  truncated: 'Only part of this post was visible, so the export is incomplete. Select “Show more” or open the post first.',
  unsupported: (n) => `${count(n, 'item')} could not be exported and ${n === 1 ? 'is' : 'are'} marked in the file`,
  reloaded: 'Postkeep was updated. Reload this page to go on.',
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
  preparing: '正在准备文档…', loading: '正在加载图片', images: zhPage.images,
  ready: '可以保存了', readyHelp: '在打印窗口里，把目标选成“另存为 PDF”。',
  print: '保存为 PDF',
  failed: (n: number, total: number) => `${total} 张图片中有 ${n} 张加载失败`,
  failedHelp: '直接生成的话，缺少的图片会在文档里标出，并附上原图链接。',
  retry: '重新加载', continue: '直接生成',
  expired: '这份预览已过期，请回到 X 重新导出。',
};
const enPdf: typeof zhPdf = {
  preparing: 'Preparing the document…', loading: 'Loading images', images: enPage.images,
  ready: 'Ready to save', readyHelp: 'In the print window, choose “Save as PDF” as the destination.',
  print: 'Save as PDF',
  failed: (n, total) => `${n} of ${count(total, 'image')} could not be loaded`,
  failedHelp: 'If you go on without them, the document marks each missing image and links to the original.',
  retry: 'Load again', continue: 'Go on without',
  expired: 'This preview has expired. Go back to X and export again.',
};
export const pdfText = (lang: Language) => (lang === 'zh' ? zhPdf : enPdf);
