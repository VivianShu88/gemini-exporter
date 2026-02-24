document.addEventListener('DOMContentLoaded', () => {
  const convTitleEl = document.getElementById('convTitle');
  const subfolderInput = document.getElementById('subfolder');
  const saveBtn = document.getElementById('saveBtn');
  const savedIndicator = document.getElementById('savedIndicator');
  const exportMdBtn = document.getElementById('exportMd');
  const exportNlmBtn = document.getElementById('exportNlm');
  const statusMsg = document.getElementById('statusMsg');

  let activeTabId = null;

  // ===== 加载设置 =====
  chrome.storage.sync.get(['downloadSubfolder'], (result) => {
    subfolderInput.value = result.downloadSubfolder !== undefined
      ? result.downloadSubfolder
      : 'GeminiChats';
  });

  // ===== 保存设置 =====
  saveBtn.addEventListener('click', () => {
    const val = subfolderInput.value.trim()
      .replace(/[<>:"|?*\\]/g, '')
      .replace(/^\/+|\/+$/g, '');
    subfolderInput.value = val;
    chrome.storage.sync.set({ downloadSubfolder: val }, () => {
      savedIndicator.style.display = 'block';
      setTimeout(() => { savedIndicator.style.display = 'none'; }, 2000);
    });
  });

  // ===== 查询当前 tab =====
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs.length || !tabs[0].url?.includes('gemini.google.com')) {
      convTitleEl.textContent = '请在 Gemini 页面使用';
      convTitleEl.classList.add('loading');
      setButtons(false);
      return;
    }
    activeTabId = tabs[0].id;

    chrome.tabs.sendMessage(activeTabId, { action: 'get_title' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        convTitleEl.textContent = '请刷新 Gemini 页面后重试';
        setButtons(false);
        return;
      }
      convTitleEl.textContent = response.title || 'Gemini_Chat';
      convTitleEl.classList.remove('loading');
    });
  });

  function setButtons(enabled) {
    exportMdBtn.disabled = !enabled;
    exportNlmBtn.disabled = !enabled;
  }
  setButtons(true);

  function showStatus(msg, type = '') {
    statusMsg.textContent = msg;
    statusMsg.className = 'status-msg' + (type ? ' ' + type : '');
  }

  // ===== 导出 Markdown（Popup 直接调用下载API，支持子目录） =====
  exportMdBtn.addEventListener('click', () => {
    if (!activeTabId) return;
    showStatus('正在导出…');
    setButtons(false);

    const subfolder = subfolderInput.value.trim();

    // 1. 仅向 Content Script 索取 Markdown 内容，不委派下载
    chrome.tabs.sendMessage(activeTabId, { action: 'extract_markdown' }, (result) => {
      if (chrome.runtime.lastError || !result) {
        setButtons(true);
        showStatus('请刷新 Gemini 页面后重试', 'error');
        return;
      }
      if (!result.success) {
        setButtons(true);
        showStatus(result.error || '提取内容失败', 'error');
        return;
      }

      // 2. 获取到巨大的纯内容后，在此处（独立稳定的扩展进程中）发起下载
      try {
        const md = result.content;
        const title = result.title;
        // 过滤文件名，但保留 / 用于子目录
        let safeFilename = (subfolder ? `${subfolder}/${title}` : title).replace(/[<>:"|?*：？]/g, '-');
        if (!safeFilename.trim() || safeFilename === '/') safeFilename = 'GeminiExport';

        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        chrome.downloads.download({
          url: url,
          filename: `${safeFilename}.md`,
          saveAs: false
        }, (downloadId) => {
          setButtons(true);
          URL.revokeObjectURL(url); // 清理内存

          if (chrome.runtime.lastError) {
            console.error('[GeminiExport Popup] 下载失败:', chrome.runtime.lastError.message);
            showStatus('下载失败: ' + chrome.runtime.lastError.message, 'error');
          } else {
            showStatus('✅ Markdown 已下载', 'success');
          }
        });
      } catch (e) {
        setButtons(true);
        console.error('[GeminiExport Popup] 处理下载异常:', e);
        showStatus('处理异常: ' + e.message, 'error');
      }
    });
  });

  // ===== 导出到 NotebookLM（委托给 content script 核心函数） =====
  exportNlmBtn.addEventListener('click', () => {
    if (!activeTabId) return;
    showStatus('正在导出…');
    setButtons(false);

    const notebookTitle = subfolderInput.value.trim() || 'GeminiChats';
    chrome.tabs.sendMessage(activeTabId, {
      action: 'do_export_nlm',
      notebookTitle
    }, (result) => {
      setButtons(true);
      if (chrome.runtime.lastError || !result) {
        showStatus('请刷新 Gemini 页面后重试', 'error');
        return;
      }
      if (result.success) {
        showStatus('✅ 已导入到 NotebookLM', 'success');
      } else {
        showStatus('❌ ' + (result.error || '导入失败'), 'error');
      }
    });
  });
});
