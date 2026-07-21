import {
  getSettings, setSettings, parseNotionId, resolveExportFormats, PRIVACY_CONSENT_VERSION,
  type ExportFormat, type Settings,
} from '@/lib/settings';
import { sendNotionValidation } from '@/lib/notion/messaging';
import type { NotionValidationResult } from '@/lib/notion/client';

type Language = 'zh' | 'en';
type NotionConnectionState = 'disconnected' | 'checking' | 'connected' | 'error';
type CopyKey = keyof typeof COPY.zh;

const COPY = {
  zh: {
    subtitle: 'X 内容导出与归档', formatsEyebrow: '第一步', formatsTitle: '选择保存方式',
    formatsHelp: '可多选；X 页面菜单只显示你选中的方式。',
    markdownDesc: '本地文件 · 图片打包', pdfDesc: 'A4 文档 · 图片内嵌', notionDesc: '保存到你的工作区',
    notionEyebrow: 'NOTION · 可选配置',
    notionTitle: '连接你的工作区', connected: '已连接', disconnected: '未连接', checking: '验证中…', attention: '需检查',
    tokenHint: '仅保存在此 Chrome；不跨设备同步', parentLabel: '父页面', parentHint: 'URL 或 32 位 ID',
    parentPlaceholder: '粘贴 Notion 页面链接', parentShort: '父页面', databaseShort: '数据库',
    unset: '未设置', localReady: '已验证 · 本机保存', pending: '待创建', created: '已创建',
    privacyEyebrow: '隐私承诺', privacyTitle: '您的内容不经过我们的服务器',
    privacyCopy: 'Markdown 与 PDF 完全在浏览器本地生成。只有当您主动选择 Notion 时，所选内容和图片才会直接发送到您的 Notion 工作区。Token 仅保存在此 Chrome 配置中，不会同步或上传给我们。我们没有服务器，不收集、上传、出售或分析您的数据。',
    consentTitle: '我已阅读并同意', consentHelp: '同意后 XStash 才会读取您当前查看的 X 页面内容。',
    save: '保存并启用', saving: '正在保存…', validating: '正在验证 Notion…', saved: '设置已保存。请刷新已打开的 X 页面，然后点击分享旁的 XStash 标记。',
    formatsError: '请至少选择一种保存方式。',
    tokenRequired: '选择 Notion 后，请填写 Integration Token。',
    parentRequired: '选择 Notion 后，请填写父页面 URL 或 ID。',
    parentError: '无法识别父页面，请粘贴完整 URL 或 32 位页面 ID。',
    invalidToken: 'Integration Token 无效，请检查后重试。',
    parentAccessError: '无法访问该父页面。请确认页面 ID 正确，并在 Notion「连接」中添加此集成。',
    notionNetworkError: '无法连接 Notion，请检查网络后重试。',
    notionServiceError: 'Notion 暂时无法验证此配置，请稍后重试。',
    consentError: '请先阅读并勾选隐私说明，XStash 才能读取页面内容。', saveError: '保存失败，请重试。',
    notionGuideTitle: '如何配置 Notion',
    notionStep1: '在 <a href="https://www.notion.so/my-integrations" target="_blank" rel="noreferrer">Notion Integrations</a> 创建内部集成并复制 Token。',
    notionStep2: '打开目标父页面，在「连接」中添加该集成。',
    notionStep3: '首次导出会自动创建「XStash Archive」数据库。',
    nextStepEyebrow: '第二步', nextStepTitle: '保存后回到 X',
    nextStepText: '刷新内容详情页，点击分享旁的 XStash 标记。',
    disclaimer: 'XStash 是独立工具，与 X Corp. 或 Notion 无隶属关系。',
  },
  en: {
    subtitle: 'Export and archive X content', formatsEyebrow: 'STEP ONE', formatsTitle: 'Choose how to save',
    formatsHelp: 'Select one or more. The X menu shows only your choices.',
    markdownDesc: 'Local file · images bundled', pdfDesc: 'A4 document · images embedded', notionDesc: 'Save to your workspace',
    notionEyebrow: 'NOTION · OPTIONAL SETUP',
    notionTitle: 'Connect your workspace', connected: 'Connected', disconnected: 'Not connected', checking: 'Checking…', attention: 'Needs attention',
    tokenHint: 'Saved only in this Chrome profile; never synced to another device', parentLabel: 'Parent page', parentHint: 'URL or 32-character ID',
    parentPlaceholder: 'Paste a Notion page URL', parentShort: 'Parent', databaseShort: 'Database',
    unset: 'Not set', localReady: 'Verified · saved locally', pending: 'Created on export', created: 'Created',
    privacyEyebrow: 'PRIVACY PROMISE', privacyTitle: 'Your content never passes through our servers',
    privacyCopy: 'Markdown and PDF are generated entirely in your browser. Only when you choose Notion is the selected content sent directly to your Notion workspace. Your token stays in this Chrome profile and is never synced or uploaded to us. We run no data server and never collect, upload, sell, or analyze your data.',
    consentTitle: 'I have read and agree', consentHelp: 'XStash reads the current X page only after you consent.',
    save: 'Save and enable', saving: 'Saving…', validating: 'Checking Notion…', saved: 'Settings saved. Reload any open X page, then click the XStash mark beside Share.',
    formatsError: 'Select at least one save format.',
    tokenRequired: 'Enter an Integration Token when Notion is selected.',
    parentRequired: 'Enter a parent page URL or ID when Notion is selected.',
    parentError: 'We could not read that parent page. Paste a full URL or 32-character page ID.',
    invalidToken: 'That Integration Token is invalid. Check it and try again.',
    parentAccessError: 'That parent page is not accessible. Check the ID and add this integration under Notion Connections.',
    notionNetworkError: 'Could not reach Notion. Check your connection and try again.',
    notionServiceError: 'Notion could not verify this setup right now. Try again later.',
    consentError: 'Read and accept the privacy notice before XStash can read page content.', saveError: 'Could not save settings. Try again.',
    notionGuideTitle: 'How to configure Notion',
    notionStep1: 'Create an internal integration at <a href="https://www.notion.so/my-integrations" target="_blank" rel="noreferrer">Notion Integrations</a> and copy its token.',
    notionStep2: 'Open the parent page and add your integration under Connections.',
    notionStep3: 'The first export creates an “XStash Archive” database automatically.',
    nextStepEyebrow: 'STEP TWO', nextStepTitle: 'Return to X after saving',
    nextStepText: 'Reload the content detail page, then click the XStash mark beside Share.',
    disclaimer: 'XStash is an independent tool and is not affiliated with X Corp. or Notion.',
  },
} as const;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let language: Language = 'zh';
let currentSettings: Settings = {};
let notionConnectionState: NotionConnectionState = 'disconnected';

const t = (key: CopyKey): string => COPY[language][key];

function compactId(id?: string): string {
  if (!id) return t('unset');
  return id.length > 16 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

function applyLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as CopyKey);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as CopyKey);
  });
  document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder as CopyKey);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-language]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.language === next));
  });
  renderStatus();
}

function setFeedback(message = '', error = false): void {
  const el = $('feedback');
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle('error', error);
}

function setReady(id: string, ready: boolean): void {
  $(id).classList.toggle('ready', ready);
}

function selectedExportFormats(): ExportFormat[] {
  return [...document.querySelectorAll<HTMLInputElement>('input[name="exportFormat"]:checked')]
    .map((input) => input.value as ExportFormat);
}

function renderNotionVisibility(): void {
  const notionEnabled = selectedExportFormats().includes('notion');
  $('notionSettings').hidden = !notionEnabled;
  $('notionGuide').hidden = !notionEnabled;
  $<HTMLInputElement>('token').disabled = !notionEnabled;
  $<HTMLInputElement>('parent').disabled = !notionEnabled;
}

function renderStatus(): void {
  const configured = !!currentSettings.notionToken && !!currentSettings.notionParentPageId;
  const connected = configured && notionConnectionState === 'connected';
  const connectionLabel = !configured || notionConnectionState === 'disconnected' ? t('disconnected')
    : notionConnectionState === 'checking' ? t('checking')
      : connected ? t('connected') : t('attention');
  $('connectionBadge').classList.toggle('connected', connected);
  $('connectionText').textContent = connectionLabel;
  $('tokenStatus').textContent = currentSettings.notionToken
    ? connected ? t('localReady') : notionConnectionState === 'checking' ? t('checking') : t('attention')
    : t('unset');
  $('parentStatus').textContent = compactId(currentSettings.notionParentPageId);
  $('databaseStatus').textContent = currentSettings.notionDbId ? `${t('created')} · ${compactId(currentSettings.notionDbId)}` : t('pending');
  setReady('tokenStatusItem', connected);
  setReady('parentStatusItem', connected);
  setReady('databaseStatusItem', connected && !!currentSettings.notionDbId);
}

function notionValidationMessage(result: NotionValidationResult): string {
  if ('ok' in result) return '';
  if (result.error === 'invalid-token') return t('invalidToken');
  if (result.error === 'parent-inaccessible') return t('parentAccessError');
  if (result.error === 'network-error' || result.error === 'no-response') return t('notionNetworkError');
  return t('notionServiceError');
}

async function render(validateExisting = true): Promise<void> {
  currentSettings = await getSettings();
  const formats = resolveExportFormats(currentSettings);
  document.querySelectorAll<HTMLInputElement>('input[name="exportFormat"]').forEach((input) => {
    input.checked = formats.includes(input.value as ExportFormat);
  });
  $<HTMLInputElement>('token').value = currentSettings.notionToken ?? '';
  $<HTMLInputElement>('parent').value = currentSettings.notionParentPageId ?? '';
  $<HTMLInputElement>('consent').checked = currentSettings.privacyConsentVersion === PRIVACY_CONSENT_VERSION;
  const canValidate = formats.includes('notion') && !!currentSettings.notionToken && !!currentSettings.notionParentPageId;
  if (!canValidate) notionConnectionState = 'disconnected';
  else if (validateExisting) notionConnectionState = 'checking';
  applyLanguage(currentSettings.uiLanguage ?? 'zh');
  renderNotionVisibility();
  if (canValidate && validateExisting) {
    const result = await sendNotionValidation(currentSettings.notionToken!, currentSettings.notionParentPageId!);
    notionConnectionState = 'ok' in result ? 'connected' : 'error';
    renderStatus();
    if (!('ok' in result)) setFeedback(notionValidationMessage(result), true);
  }
}

document.querySelectorAll<HTMLInputElement>('input[name="exportFormat"]').forEach((input) => {
  input.addEventListener('change', () => {
    $('formatsCard').removeAttribute('aria-invalid');
    setFeedback();
    renderNotionVisibility();
  });
});

for (const id of ['token', 'parent']) {
  $<HTMLInputElement>(id).addEventListener('input', () => {
    notionConnectionState = 'disconnected';
    $<HTMLInputElement>(id).removeAttribute('aria-invalid');
    setFeedback();
    renderStatus();
  });
}

document.querySelectorAll<HTMLButtonElement>('[data-language]').forEach((button) => {
  button.addEventListener('click', async () => {
    const next = button.dataset.language as Language;
    applyLanguage(next);
    await setSettings({ uiLanguage: next });
    currentSettings.uiLanguage = next;
  });
});

$<HTMLFormElement>('settingsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const tokenInput = $<HTMLInputElement>('token');
  const parentInput = $<HTMLInputElement>('parent');
  const consentInput = $<HTMLInputElement>('consent');
  const save = $<HTMLButtonElement>('save');
  const formats = selectedExportFormats();
  const notionEnabled = formats.includes('notion');
  const token = tokenInput.value.trim() || currentSettings.notionToken || '';
  const parentRaw = notionEnabled ? parentInput.value.trim() : '';
  const parentId = parentRaw ? parseNotionId(parentRaw) : '';

  $('formatsCard').removeAttribute('aria-invalid');
  parentInput.removeAttribute('aria-invalid');
  consentInput.removeAttribute('aria-invalid');
  setFeedback();
  if (!formats.length) {
    $('formatsCard').setAttribute('aria-invalid', 'true');
    setFeedback(t('formatsError'), true);
    document.querySelector<HTMLInputElement>('input[name="exportFormat"]')?.focus();
    return;
  }
  if (notionEnabled && !token) {
    tokenInput.setAttribute('aria-invalid', 'true');
    setFeedback(t('tokenRequired'), true);
    tokenInput.focus();
    return;
  }
  if (notionEnabled && !parentRaw) {
    parentInput.setAttribute('aria-invalid', 'true');
    setFeedback(t('parentRequired'), true);
    parentInput.focus();
    return;
  }
  if (notionEnabled && parentRaw && !parentId) {
    parentInput.setAttribute('aria-invalid', 'true');
    setFeedback(t('parentError'), true);
    parentInput.focus();
    return;
  }
  if (!consentInput.checked) {
    consentInput.setAttribute('aria-invalid', 'true');
    setFeedback(t('consentError'), true);
    consentInput.focus();
    return;
  }

  save.disabled = true;
  $('saveLabel').textContent = t('saving');
  try {
    if (notionEnabled) {
      notionConnectionState = 'checking';
      renderStatus();
      $('saveLabel').textContent = t('validating');
      const validation = await sendNotionValidation(token, parentId!);
      if (!('ok' in validation)) {
        notionConnectionState = 'error';
        renderStatus();
        const field = validation.error === 'invalid-token' ? tokenInput : parentInput;
        field.setAttribute('aria-invalid', 'true');
        setFeedback(notionValidationMessage(validation), true);
        field.focus();
        return;
      }
      notionConnectionState = 'connected';
    }
    const patch: Partial<Settings> = {
      exportFormats: formats,
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      uiLanguage: language,
    };
    if (notionEnabled) {
      patch.notionParentPageId = parentId || undefined;
      patch.notionToken = token;
      if (parentId !== currentSettings.notionParentPageId) patch.notionDbId = undefined;
    }
    await setSettings(patch);
    await render(false);
    setFeedback(t('saved'));
  } catch (error) {
    console.error('[XStash] settings save failed', error);
    setFeedback(t('saveError'), true);
  } finally {
    save.disabled = false;
    $('saveLabel').textContent = t('save');
  }
});

void render();
