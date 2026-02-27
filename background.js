// Gemini Exporter - Background Service Worker
// 负责协调 Gemini 页面 content script 和 NotebookLM content script 之间的通信

// ============================================================
// 插件安装/更新时自动向已有标签页注入最新 content script，并注册右键菜单
// ============================================================
chrome.runtime.onInstalled.addListener(async (details) => {
    // 注册右键菜单
    chrome.contextMenus.create({
        id: "gemini_export_root",
        title: "GeminiExport: 处理选中文本",
        contexts: ["selection"],
        documentUrlPatterns: ["https://gemini.google.com/*", "https://notebooklm.google.com/*"]
    });
    chrome.contextMenus.create({
        id: "export_selection_md",
        parentId: "gemini_export_root",
        title: "下载为 Markdown 文件",
        contexts: ["selection"]
    });
    chrome.contextMenus.create({
        id: "export_selection_nlm",
        parentId: "gemini_export_root",
        title: "发送至其他 NotebookLM",
        contexts: ["selection"]
    });

    if (details.reason === 'install' || details.reason === 'update') {
        console.log('[GeminiExport BG] 插件更新，重新注入 content scripts...');

        // 注入 Gemini 标签页
        try {
            const geminiTabs = await chrome.tabs.query({ url: 'https://gemini.google.com/*' });
            for (const tab of geminiTabs) {
                try {
                    await chrome.scripting.executeScript({
                        target: { tabId: tab.id },
                        files: ['turndown.js', 'content.js']
                    });
                    console.log('[GeminiExport BG] 已注入 Gemini 标签页:', tab.id);
                } catch (e) {
                    console.warn('[GeminiExport BG] 注入 Gemini 标签页失败:', tab.id, e.message);
                }
            }
        } catch (e) { console.warn('[GeminiExport BG] 查询 Gemini 标签页失败:', e.message); }

        // 注入 NotebookLM 标签页
        try {
            const nlmTabs = await chrome.tabs.query({ url: 'https://notebooklm.google.com/*' });
            for (const tab of nlmTabs) {
                try {
                    await chrome.scripting.executeScript({
                        target: { tabId: tab.id },
                        files: ['turndown.js', 'notebooklm-content.js', 'notebooklm-inject.js']
                    });
                    console.log('[GeminiExport BG] 已注入 NLM 标签页:', tab.id);
                } catch (e) {
                    console.warn('[GeminiExport BG] 注入 NLM 标签页失败:', tab.id, e.message);
                }
            }
        } catch (e) { console.warn('[GeminiExport BG] 查询 NLM 标签页失败:', e.message); }
    }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

    // === 1. 创建新 Notebook 并导入 ===
    if (msg.action === 'bg_create_and_import') {
        handleNLMAction('nlm_create_and_import', msg.data, sendResponse);
        return true;
    }

    // === 2. 获取已有 Notebook 列表 ===
    if (msg.action === 'bg_list_notebooks') {
        handleNLMAction('nlm_list_notebooks', msg.data, sendResponse);
        return true;
    }

    // === 3. 导入到已有 Notebook ===
    if (msg.action === 'bg_import_to_existing') {
        handleNLMAction('nlm_import_to_existing', msg.data, sendResponse);
        return true;
    }

    // === 4. 通用下载文件 (支持子目录) ===
    if (msg.action === 'download_file') {
        chrome.downloads.download({
            url: msg.url,
            filename: msg.filename,
            conflictAction: 'uniquify',
            saveAs: false
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error('[GeminiExport BG] 下载失败:', chrome.runtime.lastError);
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                sendResponse({ success: true, downloadId });
            }
        });
        return true;
    }

});

/**
 * 打开或激活 NotebookLM 标签页，强制注入最新脚本，然后发送消息
 */
async function handleNLMAction(action, data, sendResponse) {
    try {
        let tabId = await getOrCreateNLMTab();

        // 🔑 关键：强制注入最新 notebooklm-content.js
        try {
            await chrome.scripting.executeScript({
                target: { tabId },
                files: ['notebooklm-content.js']
            });
            console.log('[GeminiExport BG] 已强制注入 NLM 脚本到标签页:', tabId);
        } catch (injectErr) {
            console.warn('[GeminiExport BG] 注入 NLM 脚本失败:', injectErr.message);
        }

        // 等待脚本初始化
        await new Promise(r => setTimeout(r, 300));

        let response = await sendToNLMTab(tabId, { action, ...data });

        // 如果 content script 返回 retryInNewTab，说明当前在别的笔记本中，需新建标签页处理
        if (response.retryInNewTab) {
            console.log('[GeminiExport BG] 目标不匹配且在具体笔记本中，切换到新标签页重试...');
            tabId = await createNewNLMTab();
            
            // 再次注入
            await chrome.scripting.executeScript({
                target: { tabId },
                files: ['notebooklm-content.js']
            });
            await new Promise(r => setTimeout(r, 500));
            
            // 再次发送（此时在新标签页，必定不是具体笔记本，会走 RPC 查找流程）
            response = await sendToNLMTab(tabId, { action, ...data });
        }

        sendResponse({ success: true, ...response });
    } catch (e) {
        sendResponse({ success: false, error: e.message });
    }
}

/**
 * 创建全新的 NotebookLM 标签页
 */
function createNewNLMTab() {
    return new Promise((resolve) => {
        chrome.tabs.create({ url: 'https://notebooklm.google.com/', active: true }, (tab) => {
             const listener = (tabId, info) => {
                if (tabId === tab.id && info.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(listener);
                    setTimeout(() => resolve(tabId), 1500); // 稍微多等一会儿确保加载
                }
            };
            chrome.tabs.onUpdated.addListener(listener);
        });
    });
}

/**
 * 找到已有的 NotebookLM 标签页，或创建一个新的
 */
function getOrCreateNLMTab() {
    return new Promise((resolve, reject) => {
        chrome.tabs.query({ url: 'https://notebooklm.google.com/*' }, (tabs) => {
            if (tabs.length > 0) {
                const tab = tabs[0];
                chrome.tabs.update(tab.id, { active: true });
                chrome.windows.update(tab.windowId, { focused: true });
                
                // 移除强制导航到首页的逻辑，优先保留用户当前上下文
                if (tab.status === 'complete') {
                    resolve(tab.id);
                } else {
                    const listener = (tabId, info) => {
                        if (tabId === tab.id && info.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(listener);
                            setTimeout(() => resolve(tabId), 500);
                        }
                    };
                    chrome.tabs.onUpdated.addListener(listener);
                }
            } else {
                // 创建新标签页
                createNewNLMTab().then(resolve);
            }
        });
    });
}

/**
 * 向 NotebookLM 标签页发送消息（带重试）
 */
function sendToNLMTab(tabId, message, retries = 3) {
    return new Promise((resolve, reject) => {
        const attempt = (remaining) => {
            chrome.tabs.sendMessage(tabId, message, (response) => {
                if (chrome.runtime.lastError) {
                    if (remaining > 0) {
                        setTimeout(() => attempt(remaining - 1), 800);
                    } else {
                        reject(new Error('无法连接 NotebookLM 页面，请确保 NotebookLM 已登录后重试'));
                    }
                } else {
                    resolve(response || {});
                }
            });
        };
        attempt(retries);
    });
}

/**
 * 监听右键划词菜单点击事件 (方案 C)
 */
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!info.selectionText) return;

    if (info.menuItemId === "export_selection_md") {
        const titleText = info.selectionText.substring(0, 10).replace(/[\r\n]+/g, ' ').trim() || 'Snippet';
        const safeTitle = titleText.replace(/[<>:"/\\|?*：？]/g, '-');
        const filename = `${safeTitle}.md`;

        let mdText = info.selectionText;
        const dataUrl = 'data:text/markdown;charset=utf-8,' + encodeURIComponent(mdText);

        chrome.downloads.download({
            url: dataUrl,
            filename: filename,
            saveAs: false
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error('[GeminiExport BG] 右键下载失败:', chrome.runtime.lastError.message);
            } else {
                console.log('[GeminiExport BG] 右键下载成功');
            }
        });
    } else if (info.menuItemId === "export_selection_nlm") {
        // 由于 Background 无法直接执行 prompt，委托当前选中的 Tab 前端进行弹窗提示
        chrome.tabs.sendMessage(tab.id, {
            action: 'prompt_for_notebook',
            text: info.selectionText
        }, (response) => {
            if (chrome.runtime.lastError) {
                console.error('[GeminiExport BG] 请求 NLM 转移失败', chrome.runtime.lastError.message);
            }
        });
    }
});
