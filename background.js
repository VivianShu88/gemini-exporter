// Gemini Exporter - Background Service Worker
// 负责协调 Gemini 页面 content script 和 NotebookLM content script 之间的通信

// ============================================================
// 插件安装/更新时自动向已有标签页注入最新 content script
// ============================================================
chrome.runtime.onInstalled.addListener(async (details) => {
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
                        files: ['notebooklm-content.js']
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

});

/**
 * 打开或激活 NotebookLM 标签页，强制注入最新脚本，然后发送消息
 */
async function handleNLMAction(action, data, sendResponse) {
    try {
        const tabId = await getOrCreateNLMTab();

        // 🔑 关键：强制注入最新 notebooklm-content.js，确保去重等新逻辑生效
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

        const response = await sendToNLMTab(tabId, { action, ...data });
        sendResponse({ success: true, ...response });
    } catch (e) {
        sendResponse({ success: false, error: e.message });
    }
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

                // 如果不在首页（notebook 内页），先导航回首页以便 DOM 读取 notebook 列表
                const isHomepage = !tab.url || tab.url === 'https://notebooklm.google.com/' ||
                    tab.url === 'https://notebooklm.google.com';
                if (!isHomepage) {
                    console.log('[GeminiExport BG] NLM 不在首页，导航到首页...');
                    chrome.tabs.update(tab.id, { url: 'https://notebooklm.google.com/' });
                    const listener = (tabId, info) => {
                        if (tabId === tab.id && info.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(listener);
                            setTimeout(() => resolve(tabId), 1000);
                        }
                    };
                    chrome.tabs.onUpdated.addListener(listener);
                } else if (tab.status === 'complete') {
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
                chrome.tabs.create({ url: 'https://notebooklm.google.com', active: true }, (tab) => {
                    const listener = (tabId, info) => {
                        if (tabId === tab.id && info.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(listener);
                            setTimeout(() => resolve(tabId), 1000);
                        }
                    };
                    chrome.tabs.onUpdated.addListener(listener);
                });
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
