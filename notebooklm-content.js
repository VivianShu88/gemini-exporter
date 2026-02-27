// Gemini Exporter - NotebookLM Content Script
// 注入到 notebooklm.google.com，在其域名上下文中执行 RPC 调用（自动携带 Google Cookie）

// 防止重复注入（background.js 会通过 scripting.executeScript 强制注入）
if (window.__GE_NLM_LOADED) {
    console.log('Gemini Exporter: NLM content script 已加载，跳过重复注入');
} else {
    window.__GE_NLM_LOADED = true;
    console.log('Gemini Exporter: NotebookLM content script loaded.');

    // ============================================================
    // RPC 配置
    // ============================================================
    const NLM_ENDPOINT = 'https://notebooklm.google.com/_/LabsTailwindUi/data/batchexecute';

    // BL 版本号动态从页面中提取（Google 频繁轮换此参数）
    function getNLM_BL() {
        try {
            // 方式一：从页面 HTML 中匹配 cfb2h 变量
            const match = document.documentElement.innerHTML.match(/"cfb2h":"([^"]+)"/);
            if (match) return match[1];
        } catch (e) { }
        try {
            // 方式二：匹配 boq_ 前缀的版本字符串
            const match2 = document.documentElement.innerHTML.match(/(boq_labs-tailwind-frontend_\d{8}\.\d+_p\d+)/);
            if (match2) return match2[1];
        } catch (e) { }
        
        // 尝试方式三：在 script 标签中查找
        try {
             const scripts = document.querySelectorAll('script');
             for (const s of scripts) {
                 const m = s.textContent.match(/(boq_labs-tailwind-frontend_\d{8}\.\d+_p\d+)/);
                 if (m) return m[1];
             }
        } catch (e) {}

        // 兜底：更新到 2025 年 2 月可能的版本
        console.warn('Gemini Exporter: 无法动态获取 BL 版本，使用兜底值');
        return 'boq_labs-tailwind-frontend_20250218.00_p1';
    }

    // RPC 方法 ID（来自 notebooklm-kit 逆向工程）
    const RPC = {
        LIST_NOTEBOOKS: 'wXbhsf',  // listMyNotebooks
        CREATE_NOTEBOOK: 'CCqFvf',  // createProject
        ADD_SOURCES: 'izAoDd',  // addSources
    };
    
    // 工具：递归查找 UUID
    function deepFindUUIDs(obj, results = []) {
        if (!obj || typeof obj !== 'object') return results;
        if (Array.isArray(obj)) {
            for (const item of obj) {
                if (typeof item === 'string') {
                    // 匹配 Notebook ID 格式 (UUID)
                    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item)) {
                        results.push(item);
                    }
                } else {
                    deepFindUUIDs(item, results);
                }
            }
        } else {
            // 对象遍历
             for (const key in obj) {
                 deepFindUUIDs(obj[key], results);
             }
        }
        return results;
    }

    // ============================================================
    // 获取 at token（Google 页面内标准位置）
    // ============================================================
    function getAuthToken() {
        try {
            if (window.WIZ_global_data?.SNlM0e) return window.WIZ_global_data.SNlM0e;
        } catch (e) { }
        try {
            const el = document.querySelector('[name="at"]');
            if (el?.value) return el.value;
        } catch (e) { }
        try {
            const match = document.documentElement.innerHTML.match(/"SNlM0e":"([^"]+)"/);
            if (match) return match[1];
        } catch (e) { }
        console.warn('Gemini Exporter: 无法获取 at token，RPC 可能失败');
        return '';
    }

    // ============================================================
    // 核心 RPC 调用函数
    // ============================================================
    async function nlmRPC(rpcId, args, notebookId) {
        const at = getAuthToken();

        const url = new URL(NLM_ENDPOINT);
        url.searchParams.set('rpcids', rpcId);
        url.searchParams.set('bl', getNLM_BL());
        url.searchParams.set('hl', 'en');
        url.searchParams.set('source-path', notebookId ? `/notebook/${notebookId}` : '/');
        url.searchParams.set('_reqid', String(Math.floor(Math.random() * 900000) + 100000));

        const fReq = JSON.stringify([[[rpcId, JSON.stringify(args), null, '1']]]);
        const body = new URLSearchParams({ 'f.req': fReq, 'at': at });

        const response = await fetch(url.toString(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                'x-same-domain': '1',
                'origin': 'https://notebooklm.google.com',
                'referer': 'https://notebooklm.google.com/',
            },
            credentials: 'include',
            body: body.toString()
        });

        if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);

        const text = await response.text();

        // batchexecute 响应格式：)]}'\n\n[[["rpcId","jsonStr",null,"1"]]]
        const cleaned = text.replace(/^\)]\}'\s*/, '').trim();
        try {
            const outer = JSON.parse(cleaned);
            // outer[0] = first response chunk
            // outer[0][0] = [rpcId, dataStr, null, "1"]
            // outer[0][0][2] = dataStr (JSON encoded)
            const dataStr = outer?.[0]?.[2];
            if (dataStr) return JSON.parse(dataStr);
            return null;
        } catch (e) {
            console.error('Gemini Exporter: RPC 响应解析失败', e, text.substring(0, 200));
            return null;
        }
    }

    // ============================================================
    // Notebook 操作
    // ============================================================

    async function listNotebooks() {
        console.log('Gemini Exporter (NLM): 正在调用 listNotebooks RPC...');
        const data = await nlmRPC(RPC.LIST_NOTEBOOKS, [null, 1, null, [2]]);
        const notebooks = [];

        if (!Array.isArray(data)) {
            console.warn('Gemini Exporter (NLM): listNotebooks 响应非数组', data);
            return notebooks;
        }

        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

        // 改进的遍历逻辑
        function traverse(arr, depth = 0) {
            if (depth > 8 || !Array.isArray(arr)) return; // 增加深度限制
            
            // 检查当前数组是否看起来像是一个 Notebook 条目
            // 特征：包含一个 UUID 和一个短字符串标题
            let id = null;
            let title = null;
            
            for (const item of arr) {
                if (typeof item === 'string') {
                    if (!id && uuidRegex.test(item) && item.length > 20) {
                         id = item;
                    } else if (!title && !uuidRegex.test(item) && item.length > 0 && item.length < 100) {
                         // 排除一些特定的干扰词
                         if (!['notebook', 'user', 'google'].includes(item.toLowerCase())) {
                             title = item;
                         }
                    }
                }
            }

            if (id && title) {
                 if (!notebooks.find(n => n.id === id)) {
                    notebooks.push({ id, title });
                }
            }

            // 继续递归
            for (const item of arr) {
                if (Array.isArray(item)) traverse(item, depth + 1);
            }
        }
        traverse(data);

        // 过滤掉官方示例 Notebook
        const EXCLUDED_TITLES = [
            'Archive 1945',
            'Jane Austen: The Complete Works',
            'How To Build A Life, from The Atlantic',
            'Introduction to NotebookLM',
            'Invention of the Telephone',
            'Financial Analysis'
        ];
        
        const filtered = notebooks.filter(n => !EXCLUDED_TITLES.includes(n.title));

        console.log('Gemini Exporter (NLM): 解析 notebooks 结果:', JSON.stringify(filtered));
        return filtered;
    }

    async function createNotebook(title) {
        console.log('Gemini Exporter (NLM): 正在创建 Notebook:', title);
        const data = await nlmRPC(RPC.CREATE_NOTEBOOK, [
            title,
            null, null, [2],
            [1, null, null, null, null, null, null, null, null, [1]]
        ]);

        if (!data) throw new Error('创建 Notebook 失败：服务器无响应');

        // 使用通用查找工具寻找 ID
        const ids = deepFindUUIDs(data);
        // 通常 ID 会出现多次，取第一个唯一的
        const notebookId = ids[0];
        
        console.log('Gemini Exporter (NLM): 创建响应中找到的 IDs:', ids);

        if (!notebookId) throw new Error('创建 Notebook 成功，但无法从响应中解析 ID');
        return notebookId;
    }

    async function addTextSource(notebookId, title, content) {
        const data = await nlmRPC(RPC.ADD_SOURCES, [
            [[null, [title, content], null, 2, null, null, null, null, null, null, 1]],
            notebookId
        ], notebookId);
        return data;
    }

    // ============================================================
    // 页面内 Toast 通知
    // ============================================================
    function showToast(message, type = 'info') {
        const existing = document.getElementById('gem-exporter-toast-nlm');
        if (existing) existing.remove();

        const colors = { info: '#202124', success: '#137333', error: '#d93025' };
        const toast = document.createElement('div');
        toast.id = 'gem-exporter-toast-nlm';
        toast.style.cssText = `
    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
    background: ${colors[type] || colors.info};
    color: white; padding: 12px 24px; border-radius: 24px;
    font-family: 'Google Sans', Roboto, sans-serif; font-size: 14px;
    z-index: 99999; box-shadow: 0 4px 12px rgba(0,0,0,0.25);
    transition: opacity 0.3s; user-select: none; white-space: nowrap;
  `;
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }

    // ============================================================
    // 消息监听（来自 background.js）
    // ============================================================
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        console.log('Gemini Exporter (NLM):', msg.action);

        if (msg.action === 'nlm_create_and_import') {
            const { notebookTitle, sourceTitle, content } = msg;
            (async () => {
                try {
                    showToast('🔍 正在检查当前 Notebook...');

                    // === 0. 检查当前上下文 ===
                    const urlMatch = window.location.href.match(/\/notebook\/([a-zA-Z0-9-]+)/);
                    const isInNotebookPage = !!urlMatch;
                    let notebookId = null;
                    
                    if (isInNotebookPage) {
                        const currentId = urlMatch[1];
                        // 尝试获取当前 Notebook 标题
                        let currentTitle = '';
                        const titleEl = document.querySelector('.title-label-inner'); 
                        if (titleEl) {
                            currentTitle = titleEl.textContent.trim();
                        } else {
                            currentTitle = document.title.split(' - ')[0].trim();
                        }

                        console.log(`Gemini Exporter (NLM): 当前在 Notebook「${currentTitle}」 (ID: ${currentId})`);

                        if (currentTitle === notebookTitle) {
                            notebookId = currentId;
                            showToast(`📓 当前已在「${currentTitle}」，直接导入...`);
                        }
                    }

                    // === 1. 如果不在目标 Notebook，查找目标 Notebook ID ===
                    if (!notebookId) {
                        showToast('🔍 正在查找目标 Notebook...');
                        
                        // 尝试 RPC 查找
                        try {
                            const notebooks = await listNotebooks();
                            const existing = notebooks.find(n => {
                                const t = n.title?.trim() || '';
                                return t === notebookTitle || t.startsWith(notebookTitle);
                            });
                            
                            if (existing) {
                                notebookId = existing.id;
                                showToast(`📓 找到 Notebook「${existing.title}」，准备导入...`);
                            }
                        } catch (e) {
                            console.warn('List notebooks failed:', e);
                        }
                    }

                    // === 2. 如果仍未找到，创建新 Notebook ===
                    if (!notebookId) {
                        showToast('🔄 正在创建新 Notebook...');
                        notebookId = await createNotebook(notebookTitle);
                        console.log('Gemini Exporter (NLM): 已创建新 Notebook:', notebookId);
                    }

                    // === 3. 执行导入 ===
                    showToast('🔄 正在导入对话内容...');
                    
                    // 无论是否在当前 Notebook，都尝试直接通过 RPC 导入
                    // NotebookLM 的 addSources RPC 通常支持跨 Notebook 操作 (只要提供了正确的 notebookId)
                    await addTextSource(notebookId, sourceTitle, content);
                    
                    showToast(`✅ 已成功导入到「${notebookTitle}」`, 'success');
                    sendResponse({ success: true, notebookId });
                    
                    // === 4. 如果不在当前 Notebook，跳转过去 ===
                    if (!isInNotebookPage || urlMatch[1] !== notebookId) {
                        setTimeout(() => {
                            window.location.href = `https://notebooklm.google.com/notebook/${notebookId}`;
                        }, 1000);
                    }

                } catch (e) {
                    console.error('Import failed:', e);
                    showToast(`❌ 导入失败：${e.message}`, 'error');
                    sendResponse({ success: false, error: e.message });
                }
            })();
            return true; // Keep channel open
        }

        if (msg.action === 'nlm_list_notebooks') {
            (async () => {
                try {
                    const notebooks = await listNotebooks();
                    sendResponse({ success: true, notebooks });
                } catch (e) {
                    sendResponse({ success: false, error: e.message });
                }
            })();
            return true;
        }
    });

} // end of if (!window.__GE_NLM_LOADED)
