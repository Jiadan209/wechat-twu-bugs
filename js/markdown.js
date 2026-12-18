import { escapeHtml } from './utils.js';

/* 允许出现在 href / src 里的协议：只放行 http / https，避免 javascript:、data: 等注入 */
const SAFE_URL_RE = /^https?:\/\/[^\s<>"']+$/i;

/*
 * 校验 URL：入参来自已转义后的 Markdown 文本（引号已是 &quot;），
 * 所以这里只做协议白名单校验，不再二次转义，避免 & 被转义成 &amp;quot;。
 * 校验不通过返回空串，由调用方决定如何渲染。
 */
function safeUrl(raw) {
  const url = String(raw || '').trim();
  return SAFE_URL_RE.test(url) ? url : '';
}

function mdInline(text) {
  return text
    .replace(/`([^`]+)`/g, '<code class="md-code">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const safe = safeUrl(url);
      if (!safe) return escapeHtml('[' + label + '](' + url + ')');
      return '<a href="' + safe + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
}

export function renderMarkdown(src) {
  // 归一化换行：\r\n 与孤立 \r 统一为 \n（GitHub 有时返回 \r\n 或混合换行）
  const normalized = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
  const escaped = escapeHtml(normalized);
  const lines = escaped.split('\n');
  const out = [];
  let inFence = false;
  let fenceBuf = [];
  let listType = null;
  let listBuf = [];

  function flushList() {
    if (listType) {
      out.push('<' + listType + '>' + listBuf.join('') + '</' + listType + '>');
      listType = null;
      listBuf = [];
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      if (inFence) {
        out.push('<pre class="md-pre"><code>' + fenceBuf.join('\n') + '</code></pre>');
        fenceBuf = [];
        inFence = false;
      } else {
        flushList();
        inFence = true;
      }
      continue;
    }

    if (inFence) { fenceBuf.push(line); continue; }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushList();
      const level = h[1].length;
      out.push('<h' + level + '>' + mdInline(h[2]) + '</h' + level + '>');
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ul) {
      if (listType !== 'ul') { flushList(); listType = 'ul'; }
      listBuf.push('<li>' + mdInline(ul[1]) + '</li>');
      continue;
    }

    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) {
      if (listType !== 'ol') { flushList(); listType = 'ol'; }
      listBuf.push('<li>' + mdInline(ol[1]) + '</li>');
      continue;
    }

    flushList();

    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { out.push('<hr>'); continue; }
    if (!line.trim()) { continue; }

    out.push('<p>' + mdInline(line) + '</p>');
  }

  flushList();
  if (inFence && fenceBuf.length) {
    out.push('<pre class="md-pre"><code>' + fenceBuf.join('\n') + '</code></pre>');
  }
  return out.join('\n');
}
