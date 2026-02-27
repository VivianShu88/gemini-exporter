// GeminiExport - Content Script v1.5.4
// 负责：提取对话 + 在 Gemini 顶栏注入配置面板（含 Notebook 名称设置和两个导出按钮）
if (window.__GE_CONTENT_LOADED) {
  console.log('GeminiExport: content script 已加载，跳过重复注入');
} else {
  window.__GE_CONTENT_LOADED = true;
  console.log('GeminiExport: Content script loaded (v1.5.4).');

  const VERSION = 'v1.5.4';
  let turndownService;

  // ============================================================
  // Turndown 初始化
  // ============================================================
  function initTurndown() {
    if (typeof TurndownService === 'undefined') return false;
    if (!turndownService) {
      turndownService = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
      turndownService.addRule('codeBlock', {
        filter: ['pre'],
        replacement: (content, node) => {
          const code = node.querySelector('code');
          const lang = (code?.getAttribute('class') || '').replace('language-', '');
          return '\n```' + lang + '\n' + (code ? code.textContent : content) + '\n```\n';
        }
      });
    }
    return true;
  }

  // ============================================================
  // 获取对话标题
  // ============================================================
  function getConversationTitle() {
    // 1. 尝试从侧边栏或标题栏获取
    const selectors = [
      'a[aria-current="true"] .conversation-title',
      'a.selected .conversation-title',
      '[aria-current="true"] [class*="conversation-title"]',
    ];
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el) {
          const text = el.textContent.trim();
          if (text.length > 1 && !['gemini', 'google gemini', 'google', 'chat'].includes(text.toLowerCase()))
            return text.replace(/[<>:"/\\|?*]+/g, '_');
        }
      } catch (e) { }
    }

    // 2. 尝试提取第一条用户提问内容 (截取前 30 字符)
    try {
        // 查找常见的用户提问容器 (根据 Gemini DOM 结构调整)
        const userQueries = document.querySelectorAll('.query-text-line, .user-query, [data-test-id="user-query"]');
        if (userQueries.length > 0) {
            const firstQuery = userQueries[0].textContent.trim();
            if (firstQuery) {
                // 移除换行，截取前 30 个字符
                let safe = firstQuery.replace(/\s+/g, ' ').substring(0, 30);
                return safe.replace(/[<>:"/\\|?*]+/g, '_');
            }
        }
    } catch (e) { }

    // 3. 兜底：使用 document.title 或时间戳
    let title = document.title || 'Gemini_Chat';
    title = title.replace(/\s*[-–—|]\s*(Gemini|Google DeepMind|Google).*$/i, '');
    if (['google gemini', 'gemini', 'google', 'notebooklm'].includes(title.toLowerCase())) {
        return 'Gemini_Chat_' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    }
    return title.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Gemini_Chat';
  }

  // ============================================================
  // 深度遍历（含 Shadow DOM）
  // ============================================================
  function deepQuery(root, predicate) {
    let results = [];
    if (root.nodeType === Node.ELEMENT_NODE && predicate(root)) results.push(root);
    if (root.children) for (const c of root.children) results = results.concat(deepQuery(c, predicate));
    if (root.shadowRoot) results = results.concat(deepQuery(root.shadowRoot, predicate));
    return results;
  }

  // ============================================================
  // 提取并格式化对话
  // ============================================================
  function extractChat() {
    const main = document.querySelector('main');
    if (!main) return [];
    const chats = [];
    const allLines = [...new Set(deepQuery(main, el =>
      el.tagName.toLowerCase() === 'p' && el.classList.contains('query-text-line')
    ))];
    const userMap = new Map();
    allLines.forEach(p => {
      const parent = p.parentElement;
      if (!userMap.has(parent)) userMap.set(parent, []);
      userMap.get(parent).push(p);
    });
    const userNodes = [...userMap.entries()].map(([parent, lines]) => ({
      type: 'User', node: parent,
      text: lines.map(p => p.textContent.trim()).filter(Boolean).join('\n')
    }));
    const aiNodes = [...new Set(deepQuery(main, el => el.tagName.toLowerCase() === 'message-content'))]
      .map(node => ({ type: 'Gemini', node }));

    const seen = new Set();
    [...userNodes, ...aiNodes]
      .sort((a, b) => a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
      .filter(item => { if (seen.has(item.node)) return false; seen.add(item.node); return true; })
      .forEach(item => {
        if (item.type === 'User') {
          if (item.text.trim()) chats.push({ role: 'User', content: item.text });
        } else {
          const clone = item.node.cloneNode(true);
          clone.querySelectorAll('button, mat-icon, svg, [class*="action"], [class*="toolbar"]').forEach(n => n.remove());
          const md = turndownService.turndown(clone.innerHTML);
          if (md.trim()) chats.push({ role: 'Gemini', content: md });
        }
      });
    return chats;
  }

  function formatMarkdown(chats) {
    const title = getConversationTitle();
    let out = `# ${title}\n\n> 导出时间：${new Date().toLocaleString()}\n\n`;
    chats.forEach(c => {
      out += `## ${c.role === 'User' ? '👤 User' : '🤖 Gemini'}\n\n${c.content}\n\n`;
    });
    return out;
  }

  // ============================================================
  // 核心导出函数（Panel 按钮 + Popup 委托 共用）
  // 定义在文件级作用域，确保 onMessage 也能访问
  // ============================================================

  /**
   * 核心 Markdown 导出（仅 Panel 按钮调用，限制为本地 Blob 根目录下载）
   * @param {Function} onStatus - 状态回调 (msg)
   * @param {Function} onDone - 完成回调 ({success, error?})
   */
  function coreExportMarkdown(onStatus, onDone) {
    try {
      if (!initTurndown()) { onDone({ success: false, error: '依赖缺失，请刷新页面' }); return; }
      onStatus('正在提取对话…');

      let chats;
      try {
        chats = extractChat();
        console.log('[GeminiExport] extractChat 完成，条数:', chats.length);
      } catch (ex) {
        console.error('[GeminiExport] extractChat 崩溃:', ex);
        onDone({ success: false, error: '提取失败：' + ex.message }); return;
      }
      if (!chats.length) { onDone({ success: false, error: '未找到对话内容' }); return; }

      const md = formatMarkdown(chats);
      const title = getConversationTitle();

      onStatus('正在下载…');

      // 执行纯本地 Blob 下载（必定成功，但由浏览器限制只能保存在根目录）
      console.log('[GeminiExport] 执行本地 Blob 下载');
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;

      let safeTitle = title.replace(/[<>:"/\\|?*：？]/g, '-');
      if (!safeTitle.trim()) safeTitle = 'GeminiExport';

      a.download = `${safeTitle}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      onDone({ success: true });
    } catch (outerErr) {
      console.error('[GeminiExport] 导出 Markdown 未捕获异常:', outerErr);
      onDone({ success: false, error: '导出异常：' + outerErr.message });
    }
  }

  /**
   * 核心 NLM 导出
   * @param {string} notebookTitle - Notebook 名称
   * @param {Function} onStatus - 状态回调 (msg)
   * @param {Function} onDone - 完成回调 ({success, error?})
   */
  function coreExportNLM(notebookTitle, onStatus, onDone) {
    try {
      if (!initTurndown()) { onDone({ success: false, error: '依赖缺失，请刷新页面' }); return; }
      onStatus('正在提取对话…');

      let chats;
      try {
        chats = extractChat();
        console.log('[GeminiExport] extractChat (NLM) 完成，条数:', chats.length);
      } catch (ex) {
        console.error('[GeminiExport] extractChat 崩溃:', ex);
        onDone({ success: false, error: '提取失败：' + ex.message }); return;
      }
      if (!chats.length) { onDone({ success: false, error: '未找到对话内容' }); return; }

      const md = formatMarkdown(chats);
      const title = getConversationTitle();
      onStatus('正在连接 NotebookLM…');

      chrome.runtime.sendMessage({
        action: 'bg_create_and_import',
        data: { notebookTitle, sourceTitle: title, content: md }
      }, (resp) => {
        if (resp?.success) {
          onDone({ success: true });
        } else {
          onDone({ success: false, error: resp?.error || '导入失败' });
        }
      });
    } catch (outerErr) {
      console.error('[GeminiExport] 导出 NLM 未捕获异常:', outerErr);
      onDone({ success: false, error: '导出异常：' + outerErr.message });
    }
  }

  // ============================================================
  // 注入面板 UI
  // ============================================================
  const BTN_ID = 'ge-trigger-btn';
  const PANEL_ID = 'ge-panel';

  const PANEL_CSS = `
  #${BTN_ID} {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 6px 14px; border: 1px solid #dadce0; border-radius: 20px;
    background: #fff; font-family: 'Google Sans', Roboto, Arial, sans-serif;
    font-size: 13px; font-weight: 500; color: #202124; cursor: pointer;
    user-select: none; box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    transition: box-shadow 0.15s, background 0.15s;
    margin: auto 8px auto 0;
  }
  #${BTN_ID}:hover { background: #f8f9fa; box-shadow: 0 2px 6px rgba(0,0,0,0.15); }

  #${PANEL_ID} {
    position: absolute; top: calc(100% + 8px); right: 0;
    width: 270px; background: #f8f9fa; border-radius: 12px;
    box-shadow: 0 4px 24px rgba(0,0,0,0.18); padding: 12px;
    font-family: 'Google Sans', Roboto, Arial, sans-serif;
    z-index: 99999; box-sizing: border-box;
  }
  #${PANEL_ID} .ge-card {
    background: white; border-radius: 8px;
    box-shadow: 0 1px 2px rgba(0,0,0,0.08);
    padding: 10px 12px; margin-bottom: 10px;
  }
  #${PANEL_ID} .ge-label {
    font-size: 11px; color: #9aa0a6; margin-bottom: 4px; display: block;
  }
  #${PANEL_ID} .ge-row { display: flex; align-items: center; gap: 6px; }
  #${PANEL_ID} input[type=text] {
    flex: 1; border: 1px solid #dadce0; border-radius: 6px;
    padding: 6px 8px; font-size: 12px; color: #202124;
    outline: none; font-family: inherit; transition: border-color 0.15s;
    box-sizing: border-box;
  }
  #${PANEL_ID} input[type=text]:focus { border-color: #1a73e8; }
  #${PANEL_ID} .ge-save {
    flex-shrink: 0; background: #e8f0fe; color: #1a73e8;
    border: none; border-radius: 6px; padding: 6px 12px;
    font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit;
    transition: background 0.15s;
  }
  #${PANEL_ID} .ge-save:hover { background: #d2e3fc; }
  #${PANEL_ID} .ge-hint { font-size: 10px; color: #9aa0a6; margin-top: 4px; }
  #${PANEL_ID} .ge-saved { font-size: 10px; color: #34a853; margin-top: 4px; display: none; }

  #${PANEL_ID} .ge-btn {
    width: 100%; border: none; border-radius: 8px;
    padding: 11px 0; font-size: 14px; font-weight: 500;
    cursor: pointer; font-family: inherit;
    transition: background 0.15s, box-shadow 0.15s; display: block;
    margin-bottom: 8px; text-align: center;
  }
  #${PANEL_ID} .ge-btn:last-of-type { margin-bottom: 0; }
  #${PANEL_ID} .ge-btn-md {
    background: #1a73e8; color: white;
  }
  #${PANEL_ID} .ge-btn-md:hover { background: #1765cc; box-shadow: 0 2px 6px rgba(26,115,232,.35); }
  #${PANEL_ID} .ge-btn-md:disabled { background: #9aa0a6; cursor: not-allowed; box-shadow: none; }

  #${PANEL_ID} .ge-btn-nlm {
    background: white; color: #1a73e8; border: 1.5px solid #1a73e8;
  }
  #${PANEL_ID} .ge-btn-nlm:hover { background: #e8f0fe; }
  #${PANEL_ID} .ge-btn-nlm:disabled { color: #9aa0a6; border-color: #9aa0a6; cursor: not-allowed; }

  #${PANEL_ID} .ge-status {
    font-size: 11px; text-align: center; margin-top: 8px;
    min-height: 14px; color: #5f6368;
  }
  #${PANEL_ID} .ge-status.ok  { color: #34a853; }
  #${PANEL_ID} .ge-status.err { color: #d93025; }
  #${PANEL_ID} .ge-version {
    text-align: center; font-size: 11px; color: #9aa0a6; margin-top: 10px;
  }

  /* wrapper 保持 relative 用于面板定位 */
  .ge-btn-wrapper { position: relative; display: inline-block; }
`;

  function injectStyles() {
    if (document.getElementById('ge-styles')) return;
    const s = document.createElement('style');
    s.id = 'ge-styles';
    s.textContent = PANEL_CSS;
    document.head.appendChild(s);
  }

  let panelOpen = false;

  function closePanel() {
    document.getElementById(PANEL_ID)?.remove();
    panelOpen = false;
  }

  function buildPanel(triggerBtn) {
    closePanel();
    panelOpen = true;

    const panel = document.createElement('div');
    panel.id = PANEL_ID;

    // --- Notebook 名称设置 ---
    const card1 = document.createElement('div');
    card1.className = 'ge-card';
    card1.innerHTML = `
    <span class="ge-label">Notebook 名称</span>
    <div class="ge-row">
      <input type="text" id="ge-subfolder" placeholder="GeminiChats">
      <button class="ge-save" id="ge-save-btn">保存</button>
    </div>
    <div class="ge-hint">用于作为新建 NotebookLM 的默认名称</div>
    <div class="ge-saved" id="ge-saved">✓ 已保存</div>
  `;

    // --- 导出按钮 ---
    const card2 = document.createElement('div');
    card2.className = 'ge-card';
    card2.innerHTML = `
    <button class="ge-btn ge-btn-md"  id="ge-export-md">导出 Markdown</button>
    <button class="ge-btn ge-btn-nlm" id="ge-export-nlm">导出到 NotebookLM</button>
    <div class="ge-status" id="ge-status"></div>
  `;

    const versionEl = document.createElement('div');
    versionEl.className = 'ge-version';
    versionEl.textContent = VERSION;

    panel.appendChild(card1);
    panel.appendChild(card2);
    panel.appendChild(versionEl);

    // ✅ 面板直接挂在 body，用 position:fixed + bounding rect 精确定位
    document.body.appendChild(panel);

    // 计算并设置面板位置（按钮正下方，右边对齐）
    const rect = triggerBtn.getBoundingClientRect();
    panel.style.cssText = `
    position: fixed;
    top: ${rect.bottom + 6}px;
    right: ${Math.max(8, window.innerWidth - rect.right)}px;
    z-index: 99999;
  `;

    // 读取已保存设置
    const input = panel.querySelector('#ge-subfolder');
    chrome.storage.sync.get(['downloadSubfolder'], (result) => {
      input.value = result.downloadSubfolder !== undefined ? result.downloadSubfolder : 'GeminiChats';
    });

    // 保存设置
    panel.querySelector('#ge-save-btn').addEventListener('click', () => {
      const val = input.value.trim().replace(/[<>:"|?*\\]/g, '').replace(/^\/+|\/+$/g, '');
      input.value = val;
      chrome.storage.sync.set({ downloadSubfolder: val }, () => {
        const saved = panel.querySelector('#ge-saved');
        saved.style.display = 'block';
        setTimeout(() => { saved.style.display = 'none'; }, 2000);
      });
    });

    // 状态提示
    const statusEl = panel.querySelector('#ge-status');
    function setStatus(msg, type = '') {
      statusEl.textContent = msg;
      statusEl.className = 'ge-status' + (type ? ' ' + type : '');
    }
    function setButtons(enabled) {
      panel.querySelector('#ge-export-md').disabled = !enabled;
      panel.querySelector('#ge-export-nlm').disabled = !enabled;
    }

    // ============================================================
    // Panel 按钮事件（调用核心函数）
    // ============================================================

    panel.querySelector('#ge-export-md').addEventListener('click', () => {
      setButtons(false);
      coreExportMarkdown(
        (msg) => setStatus(msg),
        (result) => {
          setButtons(true);
          if (result.success) setStatus('✅ Markdown 已下载', 'ok');
          else setStatus(result.error, 'err');
        }
      );
    });

    panel.querySelector('#ge-export-nlm').addEventListener('click', () => {
      setButtons(false);
      coreExportNLM(input.value.trim() || 'GeminiChats',
        (msg) => setStatus(msg),
        (result) => {
          setButtons(true);
          if (result.success) setStatus('✅ 已导入到 NotebookLM', 'ok');
          else setStatus('❌ ' + result.error, 'err');
        }
      );
    });

    // 点击面板外关闭
    setTimeout(() => {
      document.addEventListener('click', function handler(e) {
        const btn = document.getElementById(BTN_ID);
        if (!panel.contains(e.target) && e.target !== btn && !btn?.contains(e.target)) {
          closePanel();
          document.removeEventListener('click', handler);
        }
      });
    }, 0);
  }


  // ============================================================
  // 在 Gemini 顶栏注入触发按钮
  // ============================================================

  /**
   * 深度遍历 DOM（含 Shadow DOM），查找满足条件的第一个元素
   */
  function deepFindEl(root, predicate, maxDepth = 4, _d = 0) {
    if (_d > maxDepth) return null;
    const candidates = root.querySelectorAll ? [...root.querySelectorAll('button, [role="button"], a')] : [];
    for (const el of candidates) {
      if (predicate(el)) return el;
    }
    const children = root.children ? [...root.children] : [];
    for (const child of children) {
      if (child.shadowRoot) {
        const found = deepFindEl(child.shadowRoot, predicate, maxDepth, _d + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function findShareButton() {
    // ============================================================
    // 策略 0（最高优先，已从用户 HTML 确认）：
    //   分享按钮内含 <mat-icon data-mat-icon-name="share">
    //   直接通过 data 属性定位，向上找到最近的 button/role=button 父级
    // ============================================================
    try {
      const shareIcon = document.querySelector('[data-mat-icon-name="share"]');
      if (shareIcon) {
        const shareBtn = shareIcon.closest('button, [role="button"]') || shareIcon.parentElement;
        if (shareBtn) {
          console.log('[GeminiExport] ✅ 策略0 mat-icon 精准命中分享按钮:', shareBtn.tagName, shareBtn.className.slice(0, 50));
          return shareBtn;
        }
      }
    } catch (e) { }

    // ============================================================
    // 策略 A：用 Google 账号头像定位，再用 elementFromPoint 向左扫描
    // ============================================================
    try {
      const avatarEl =
        document.querySelector('a.gb_B[role="button"]') ||
        document.querySelector('a[href*="SignOutOptions"]') ||
        document.querySelector('[aria-label*="Google 账号"]') ||
        document.querySelector('[aria-label*="Google Account"]');

      if (avatarEl) {
        const avatarRect = avatarEl.getBoundingClientRect();
        if (avatarRect.top >= 0 && avatarRect.top < 120) {
          const midY = Math.round((avatarRect.top + avatarRect.bottom) / 2);
          let leftmostBtn = null;
          for (let x = Math.floor(avatarRect.left) - 4; x > window.innerWidth * 0.4; x -= 6) {
            const el = document.elementFromPoint(x, midY);
            if (!el || el === avatarEl || avatarEl.contains(el)) continue;
            const btn = el.closest('button, [role="button"]') ||
              (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' ? el : null);
            if (btn && btn.id !== BTN_ID) leftmostBtn = btn;
          }
          if (leftmostBtn) {
            console.log('[GeminiExport] ✅ 策略A elementFromPoint 找到:', leftmostBtn.tagName);
            return leftmostBtn;
          }
          // 🚨 不再当作兜底返回，如果分享图标还没渲染出来，返回null进行下一次重试
          console.log('[GeminiExport] 策略A：仅发现头像，分享按钮尚未渲染...');
        }
      }
    } catch (e) { }

    // ============================================================
    // 策略 B：aria-label Shadow DOM 穿透（放宽 top 限制到 200px）
    // ============================================================
    const ariaMatch = deepFindEl(document.body, el => {
      const label = (el.getAttribute('aria-label') || '').toLowerCase();
      const r = el.getBoundingClientRect();
      return r.top < 200 && r.top >= 0 && (label.includes('share') || label.includes('分享'));
    });
    if (ariaMatch) {
      console.log('[GeminiExport] 策略B aria-label 命中:', ariaMatch);
      return ariaMatch;
    }

    console.warn('[GeminiExport] 所有策略均未找到分享按钮，将重试...');
    return null;
  }




  let panelBtnRef = null;  // 用于面板定位的按钮引用

  function injectButton(attempts = 0) {
    if (document.getElementById(BTN_ID)) return;

    // 只在对话页面注入（URL 包含 /app/CONVERSATION_ID）
    const path = window.location.pathname;
    if (!path.match(/\/app\/[a-zA-Z0-9]/)) {
      // 不在对话页，移除已有的按钮（SPA 路由返回首页时）
      const existingBtn = document.getElementById(BTN_ID);
      if (existingBtn) existingBtn.remove();
      return;
    }

    const shareBtn = findShareButton();
    let isFixed = false;

    if (!shareBtn?.parentElement) {
      if (attempts < 20) {
        setTimeout(() => injectButton(attempts + 1), 500);
        return;
      } else {
        console.warn('[GeminiExport] 注入超时，触发 body fixed 兜底');
        isFixed = true;
      }
    }

    injectStyles();

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    // 图标：蓝色文件夹 + 白色上传箭头（对应附件1）
    const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="17" height="17" style="vertical-align:middle;margin-right:5px;flex-shrink:0;display:inline-block">
    <rect x="4" y="4" width="248" height="248" rx="44" fill="#4285f4"/>
    <g fill="none" stroke="white" stroke-width="26" stroke-linecap="round" stroke-linejoin="round">
      <line x1="128" y1="178" x2="128" y2="74"/>
      <polyline points="76,114 128,60 180,114"/>
      <line x1="72" y1="202" x2="184" y2="202"/>
    </g>
  </svg>`;
    btn.innerHTML = ICON_SVG + 'GeminiExport';
    btn.title = '导出 Gemini 对话';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      panelBtnRef = btn;
      panelOpen ? closePanel() : buildPanel(btn);
    });

    if (isFixed) {
      btn.style.cssText = 'position: fixed; top: 12px; right: 180px; z-index: 99998;';
      document.body.appendChild(btn);
      console.log('[GeminiExport] 按钮已按 fixed 定位注入');
    } else {
      // ✅ 直接插入 DOM，无 wrapper div
      shareBtn.parentElement.insertBefore(btn, shareBtn);
      console.log('[GeminiExport] 按钮已注入，位于分享按钮左侧');
    }
  }

  // MutationObserver：SPA 路由切换后重新注入
  function startObserver() {
    new MutationObserver(() => {
      if (!document.getElementById(BTN_ID)) setTimeout(() => injectButton(), 300);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // 初始化
  const init = () => { setTimeout(() => { injectButton(); startObserver(); }, 1000); };

  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();


  // ============================================================
  // 来自 popup 的消息（统一委托给核心函数）
  // ============================================================
  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'get_title') {
      sendResponse({ title: getConversationTitle() });
      return true;
    }

    // Popup 委托：提取并生成 Markdown 文本（由 Popup 自身完成下载，以获得最高权限和目录支持）
    if (req.action === 'extract_markdown') {
      try {
        if (!initTurndown()) { sendResponse({ success: false, error: '依赖缺失，请刷新页面' }); return true; }
        const chats = extractChat();
        if (!chats.length) { sendResponse({ success: false, error: '未找到对话内容' }); return true; }

        const md = formatMarkdown(chats);
        const title = getConversationTitle();
        sendResponse({ success: true, content: md, title: title });
      } catch (ex) {
        console.error('[GeminiExport] extract_markdown 崩溃:', ex);
        sendResponse({ success: false, error: '提取失败：' + ex.message });
      }
      return true;
    }

    // Popup 委托：导出到 NotebookLM（使用统一核心函数）
    if (req.action === 'do_export_nlm') {
      coreExportNLM(req.notebookTitle || 'GeminiChats',
        () => { },
        (result) => sendResponse(result)
      );
      return true;
    }

    // 兼容旧版 popup（如果有缓存）
    if (req.action === 'export_markdown') {
      if (!initTurndown()) { sendResponse({ error: 'turndown_missing' }); return true; }
      const chats = extractChat();
      if (!chats.length) { sendResponse({ error: 'no_content' }); return true; }
      sendResponse({ content: formatMarkdown(chats), filename: `${getConversationTitle()}.md` });
      return true;
    }
  });

} // end of if (!window.__GE_CONTENT_LOADED)
