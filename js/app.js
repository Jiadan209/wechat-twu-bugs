/* 入口：初始化、事件绑定、提交编排 */
import { $, debounce } from './utils.js';
import { state } from './store.js';
import { isConfigValid } from './api.js';
import { initTabs, activateTab } from './tab.js';
import * as form from './form.js';
import * as issues from './issues.js';
import * as modal from './modal.js';
import { renderMarkdown } from './markdown.js';

let rateLimitTimer = null;

/* ---------- 限流 Toast ---------- */
function showRateLimitToast(remain) {
  const container = $('#messageContainer');
  clearInterval(rateLimitTimer);
  let left = remain;

  container.innerHTML =
    '<div class="toast-message toast-error">' +
      '<span aria-hidden="true">⏳</span>' +
      '<div><strong>提交太频繁啦～</strong><br>请等待 <strong id="rateRemain">' + left + '</strong> 秒后再试。</div>' +
    '</div>';

  container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  rateLimitTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(rateLimitTimer);
      container.innerHTML = '';
      return;
    }
    const node = document.getElementById('rateRemain');
    if (node) node.textContent = String(left);
  }, 1000);
}

/* ---------- 提交 ---------- */
function submitToGitHub() {
  const result = form.validateForm();
  if (!result.ok) return;

  const rl = form.checkRateLimit();
  if (!rl.ok) {
    showRateLimitToast(rl.remain);
    return;
  }

  if (!isConfigValid()) {
    $('#messageContainer').innerHTML =
      '<div class="toast-message toast-error"><span aria-hidden="true">⚠️</span>' +
      '<div>GitHub 仓库尚未配置，暂时无法提交。</div></div>';
    return;
  }

  const issueUrl = form.buildIssueUrl();

  const container = $('#messageContainer');
  const submitBtn = $('#submitBtn');
  const originalText = submitBtn.innerHTML;

  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span aria-hidden="true">⏳</span> 正在跳转…';

  /*
   * 不能用 window.open(url, '_blank', 'noopener,...')：
   * 带 noopener 特性时规范要求返回 null，会被误判为"被拦截"。
   * 这里拿到引用后立即把 opener 置 null。
   */
  let opened = null;
  try {
    opened = window.open(issueUrl, '_blank');
    if (opened) {
      try { opened.opener = null; } catch (e) { /* 某些浏览器可能禁止访问 */ }
    }
  } catch (e) {
    opened = null;
  }

  if (!opened) {
    // 真正被拦截 —— 恢复按钮，让用户立即点手动链接
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalText;
    container.innerHTML =
      '<div class="toast-message toast-error">' +
        '<span aria-hidden="true">🚫</span>' +
        '<div><strong>浏览器拦截了弹出窗口</strong><br>' +
        '请 <a href="' + issueUrl + '" target="_blank" rel="noopener noreferrer" ' +
        'class="toast-link">点击此链接手动打开 GitHub Issues 页面</a>。</div>' +
      '</div>';
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  // 只有确认打开了新窗口才记录提交时间
  form.recordSubmitTime();
  form.rememberNickname();

  container.innerHTML =
    '<div class="toast-message toast-info">' +
      '<span aria-hidden="true">🔗</span>' +
      '<div><strong>正在打开 GitHub Issues 页面…</strong><br>' +
      '如果浏览器没有自动跳转，请 <a href="' + issueUrl + '" target="_blank" rel="noopener noreferrer" ' +
      'class="toast-link">点击此链接手动打开</a>。<br>' +
      '<span class="toast-tip">在 GitHub 页面上确认后点 "Submit new issue" 发布。</span></div>' +
    '</div>';

  container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  let settled = false;

  const restoreButton = () => {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalText;
  };

  const onFocusBack = () => {
    if (settled) return;
    settled = true;
    window.removeEventListener('focus', onFocusBack);
    // 延迟 3 秒：给用户从新窗口切回的缓冲；返回即视为已提交
    setTimeout(() => {
      restoreButton();
      form.discardDraft();
      issues.loadIssues({ force: true });
    }, 3000);
  };

  window.addEventListener('focus', onFocusBack);

  // 30 秒兜底：仅恢复按钮，不清草稿
  setTimeout(() => {
    if (settled) return;
    settled = true;
    window.removeEventListener('focus', onFocusBack);
    restoreButton();
  }, 30000);
}

/* ---------- 清空 ---------- */
function clearForm() {
  form.resetFormFields();
  clearInterval(rateLimitTimer);
  $('#messageContainer').innerHTML = '';

  const hint = $('#duplicateHint');
  hint.classList.remove('active');
  hint.innerHTML = '';
  $('#titleHealth').textContent = '';
  $('#previewPanel').hidden = true;

  form.updateAllCounters();
  form.discardDraft();
  form.restoreNickname();      // 清空后仍保留上次的昵称，省得重打
  $('#draftNotice').classList.remove('active');
  $('#nickname').focus();
}

/* ---------- 草稿 ---------- */
function restoreDraftFromStorage() {
  const data = form.loadDraftFromStorage();
  if (!form.hasDraftContent(data)) return;
  form.applyDraftToForm(data);
  form.updateAllCounters();
  issues.checkDuplicate();
  $('#draftNotice').classList.remove('active');
}

function discardDraftFromStorage() {
  form.discardDraft();
  $('#draftNotice').classList.remove('active');
}

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  $('#bugReportForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitToGitHub();
  });

  $('#clearBtn').addEventListener('click', clearForm);
  $('#refreshBtn').addEventListener('click', () => issues.loadIssues({ force: true }));

  $('#searchInput').addEventListener('input', debounce(() => {
    issues.resetPaging();
    issues.renderIssues();
    syncFilterUrl();
  }, 250));

  $('#sortFilter').addEventListener('change', () => {
    issues.resetPaging();
    issues.renderIssues();
    syncFilterUrl();
  });

  /* ---- 按运行环境筛选 ---- */
  $('#envFilter').addEventListener('change', () => {
    state.env = $('#envFilter').value;
    issues.resetPaging();
    issues.renderIssues();
    syncFilterUrl();
  });

  /* ---- 提交前预览 ---- */
  $('#previewBtn').addEventListener('click', () => {
    const panel = $('#previewPanel');
    if (!panel.hidden) {
      panel.hidden = true;
      return;
    }
    const preview = form.getPreview();
    $('#previewTitle').textContent = preview.title;
    $('#previewBody').innerHTML = renderMarkdown(preview.body);
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  $('#previewCloseBtn').addEventListener('click', () => {
    $('#previewPanel').hidden = true;
  });

  /* ---- 快捷筛选芯片：点一下切换筛选条件 ---- */
  $('#quickChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    issues.setQuickFilter(chip.dataset.chip);
    syncFilterUrl();
  });

  /* ---- 表单输入：统一一个监听器 ---- */
  const COUNTER_CONFIG = {
    bugTitle: ['titleCounter', 80],
    bugDescription: ['descCounter', 1000],
    steps: ['stepsCounter', 600],
    screenshot: ['screenshotCounter', 2000]
  };
  const FORM_FIELDS = [
    'nickname', 'email', 'bugTitle', 'bugType', 'env',
    'bugDescription', 'steps', 'screenshot'
  ];

  FORM_FIELDS.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const handleInput = () => {
      form.clearFieldError(el);
      const counter = COUNTER_CONFIG[id];
      if (counter) form.updateCounter(id, counter[0], counter[1]);
      if (id === 'bugTitle') {
        issues.debouncedDuplicate();
        $('#titleHealth').textContent = form.titleHealth(el.value);
      }
      $('#draftNotice').classList.remove('active');
      form.saveDraft();
    };
    el.addEventListener('input', handleInput);
    el.addEventListener('change', handleInput);
  });

  /* ---- 严重程度是单选组，单独监听 ---- */
  Array.prototype.forEach.call(
    document.querySelectorAll('input[name="severity"]'),
    (radio) => {
      radio.addEventListener('change', () => {
        $('#draftNotice').classList.remove('active');
        form.saveDraft();
      });
    }
  );

  $('#restoreDraftBtn').addEventListener('click', restoreDraftFromStorage);
  $('#discardDraftBtn').addEventListener('click', discardDraftFromStorage);

  /* ---- 列表点击 -> 弹窗 ---- */
  const issuesContainer = $('#issuesContainer');
  issuesContainer.addEventListener('click', (e) => {
    const banner = e.target.closest('.announce-banner');
    if (banner) {
      modal.openIssueModal(Number(banner.dataset.issue));
      return;
    }
    const item = e.target.closest('.issue-item');
    if (item) modal.openIssueModal(Number(item.dataset.issue));
  });
  issuesContainer.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const banner = e.target.closest ? e.target.closest('.announce-banner') : null;
    if (banner) {
      e.preventDefault();
      modal.openIssueModal(Number(banner.dataset.issue));
      return;
    }
    const item = e.target.closest('.issue-item');
    if (!item) return;
    e.preventDefault();
    modal.openIssueModal(Number(item.dataset.issue));
  });

  $('#duplicateHint').addEventListener('click', (e) => {
    const btn = e.target.closest('.dup-link');
    if (btn) modal.openIssueModal(Number(btn.dataset.issue));
  });

  /* ---- 弹窗 ---- */
  $('#modalCloseBtn').addEventListener('click', modal.closeModal);
  $('#modalFooterCloseBtn').addEventListener('click', modal.closeModal);
  $('#issueModal').addEventListener('click', (e) => {
    if (e.target.id === 'issueModal') modal.closeModal();
  });

  /* ---- 复制单条链接 / 复制 Markdown ---- */
  $('#modalCopyLinkBtn').addEventListener('click', (e) => {
    modal.copyLinkWithFeedback(e.currentTarget);
  });
  $('#modalCopyMdBtn').addEventListener('click', (e) => {
    modal.copyMarkdownWithFeedback(e.currentTarget);
  });

  /* ---- 移动端悬浮「去填写」按钮 ---- */
  $('#fabSubmit').addEventListener('click', () => {
    activateTab('form', { scroll: true });
    const cardBody = $('.card-body');
    if (cardBody) cardBody.scrollTo({ top: 0, behavior: 'smooth' });
    const nickname = $('#nickname');
    if (nickname) {
      nickname.scrollIntoView({ behavior: 'smooth', block: 'center' });
      nickname.focus({ preventScroll: true });
    }
  });

  document.addEventListener('keydown', (e) => {
    const m = $('#issueModal');
    if (!m.classList.contains('active')) return;
    if (e.key === 'Escape') {
      modal.closeModal();
      return;
    }
    if (e.key === 'Tab') modal.trapFocus(e);
  });

  /* 页面隐藏时只清定时器；不写草稿（避免覆盖 discardDraft 的结果） */
  window.addEventListener('pagehide', () => {
    clearInterval(rateLimitTimer);
  });
}

/* ---------- 键盘快捷键：/ 搜索、↑↓ 移动、Esc 关弹窗 ---------- */
function bindShortcuts() {
  document.addEventListener('keydown', (e) => {
    if ($('#issueModal').classList.contains('active')) return;  // 弹窗自己有 Esc / Tab 逻辑

    const el = e.target || {};
    const tag = el.tagName || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;

    if (e.key === '/' && !typing) {
      e.preventDefault();
      const search = $('#searchInput');
      if (!search) return;
      search.focus();
      search.select();
      return;
    }

    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !typing) {
      const items = Array.prototype.slice.call(
        document.querySelectorAll('#issuesContainer .issue-item')
      );
      if (!items.length) return;
      e.preventDefault();
      const idx = items.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown'
        ? Math.min(idx + 1, items.length - 1)
        : Math.max(idx - 1, 0);
      items[next].focus();
      items[next].scrollIntoView({ block: 'nearest' });
    }
  });
}

/* ---------- 深链：?issue=5 直接打开对应报告 ---------- */
function openFromUrl() {
  let n = 0;
  try {
    n = Number(new URLSearchParams(window.location.search).get('issue'));
  } catch (e) { return; }
  if (!Number.isInteger(n) || n <= 0) return;
  modal.openIssueModal(n);
}

/* ---------- 筛选状态进 URL：?chip=urgent&q=关键词&sort=severity ---------- */
const CHIPS = ['all', 'open', 'urgent', 'closed', 'mine'];
const SORTS = ['created', 'severity', 'comments', 'updated'];

function readFiltersFromUrl() {
  let params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }

  const sort = params.get('sort');
  if (SORTS.indexOf(sort) !== -1) $('#sortFilter').value = sort;

  const q = params.get('q');
  if (q) $('#searchInput').value = q;

  const chip = params.get('chip');
  issues.setQuickFilter(CHIPS.indexOf(chip) !== -1 ? chip : 'all');

  const env = params.get('env');
  if (env) {
    state.env = env;
    $('#envFilter').value = env;
  }
}

/* 只在这三个键上改 URL，别碰弹窗留下的 ?issue=N */
function syncFilterUrl() {
  try {
    const url = new URL(window.location.href);
    const chip = state.quick || 'all';
    const q = ($('#searchInput').value || '').trim();
    const sort = $('#sortFilter').value;

    if (chip !== 'all') url.searchParams.set('chip', chip); else url.searchParams.delete('chip');
    if (q) url.searchParams.set('q', q); else url.searchParams.delete('q');
    if (sort !== 'created') url.searchParams.set('sort', sort); else url.searchParams.delete('sort');
    if (state.env) url.searchParams.set('env', state.env); else url.searchParams.delete('env');

    window.history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));
  } catch (e) { /* 隐私模式下可能不可用，忽略 */ }
}

/* ---------- 页脚版本号：读 version.json ---------- */
function showVersionBadge() {
  const badge = $('#versionBadge');
  if (!badge) return;
  fetch('version.json', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.version) badge.textContent = 'v' + data.version;
    })
    .catch(() => { /* 拿不到就不显示，不影响页面 */ });
}

/* ---------- 全局错误兜底：不让用户只看到一片空白 ---------- */
let errorBannerShown = false;

function showGlobalError(message) {
  if (errorBannerShown || typeof document === 'undefined' || !document.body) return;
  errorBannerShown = true;

  const bar = document.createElement('div');
  bar.className = 'global-error';
  bar.setAttribute('role', 'alert');

  const text = document.createElement('span');
  text.textContent = '⚠️ 页面出了点问题' + (message ? '：' + message : '') + '。可以先刷新试试。';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'global-error-retry';
  btn.textContent = '刷新';
  btn.addEventListener('click', () => window.location.reload());

  bar.appendChild(text);
  bar.appendChild(btn);
  document.body.insertBefore(bar, document.body.firstChild);
}

/* 只显示第一条：同一个错误可能连报几十次，没必要刷屏 */
function installErrorGuard() {
  window.addEventListener('error', (e) => {
    const msg = e && e.message ? String(e.message).slice(0, 80) : '';
    showGlobalError(msg);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e && e.reason;
    const msg = reason && reason.message ? String(reason.message).slice(0, 80) : '';
    showGlobalError(msg);
  });
}

installErrorGuard();

/* ---------- 初始化 ---------- */
function init() {
  bindEvents();
  bindShortcuts();
  initTabs();
  readFiltersFromUrl();
  form.updateAllCounters();
  showVersionBadge();

  const draft = form.loadDraftFromStorage();
  if (form.hasDraftContent(draft)) {
    $('#draftNotice').classList.add('active');
  } else {
    form.restoreNickname();
    /* 没草稿时按 UA 猜一下运行环境，省一步选择 */
    const envSelect = $('#env');
    if (envSelect && (!envSelect.value || envSelect.value === '未说明')) {
      envSelect.value = form.detectEnv();
    }
  }

  /* 先等列表就位再处理 ?issue=N：这样弹窗能立刻用上缓存里的数据 */
  issues.loadIssues().then(() => openFromUrl());
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
