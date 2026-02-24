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
        // 兜底：使用最后已知版本（可能过期）
        console.warn('Gemini Exporter: 无法动态获取 BL 版本，使用兜底值');
        return 'boq_labs-tailwind-frontend_20250129.00_p0';
    }

    // RPC 方法 ID（来自 notebooklm-kit 逆向工程）
    const RPC = {
        LIST_NOTEBOOKS: 'wXbhsf',  // listMyNotebooks
        CREATE_NOTEBOOK: 'CCqFvf',  // createProject
        ADD_SOURCES: 'izAoDd',  // addSources
    };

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
        const data = await nlmRPC(RPC.LIST_NOTEBOOKS, [null, 1, null, [2]]);
        const notebooks = [];

        if (!Array.isArray(data)) return notebooks;

        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

        // 从包含 UUID 的数组条目中提取 {id, title}
        // RPC 响应结构不固定，需要智能查找
        function traverse(arr, depth = 0) {
            if (depth > 5 || !Array.isArray(arr)) return;
            for (const item of arr) {
                if (!Array.isArray(item)) continue;

                // 查找包含 UUID（id）的条目
                let id = null, title = null;
                for (let i = 0; i < Math.min(item.length, 10); i++) {
                    if (typeof item[i] === 'string') {
                        if (!id && uuidRegex.test(item[i]) && item[i].length > 20) {
                            id = item[i];  // 第一个 UUID 是 notebook ID
                        } else if (id && !title && !uuidRegex.test(item[i]) && item[i].length > 0 && item[i].length < 200) {
                            title = item[i];  // ID 之后的第一个非 UUID 短字符串是标题
                        }
                    }
                }
                if (id && title) {
                    // 确保不重复
                    if (!notebooks.find(n => n.id === id)) {
                        notebooks.push({ id, title });
                    }
                } else {
                    traverse(item, depth + 1);
                }
            }
        }
        traverse(data);
        console.log('Gemini Exporter (NLM): 原始解析 notebooks:', JSON.stringify(notebooks));
        return notebooks;
    }

    async function createNotebook(title) {
        const data = await nlmRPC(RPC.CREATE_NOTEBOOK, [
            title,
            null, null, [2],
            [1, null, null, null, null, null, null, null, null, [1]]
        ]);

        if (!data) throw new Error('创建 Notebook 失败：服务器无响应');

        // 從响应中提取 notebookId（uuid 格式）
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        function findId(obj, depth = 0) {
            if (depth > 5) return null;
            if (typeof obj === 'string' && uuidRegex.test(obj)) return obj;
            if (Array.isArray(obj)) {
                for (const item of obj) {
                    const found = findId(item, depth + 1);
                    if (found) return found;
                }
            }
            return null;
        }
        const notebookId = findId(data);
        if (!notebookId) throw new Error('创建 Notebook 成功，但无法获取 ID');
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
                    showToast('🔍 正在查找已有 Notebook...');
                    let notebookId = null;

                    // === 方式一：从 DOM 直接读取（更可靠） ===
                    // HTML: <span class="project-button-title" id="project-{UUID}-title">标题</span>
                    try {
                        // 等待 DOM 渲染完成（最多 5 秒）
                        let titleSpans = document.querySelectorAll('.project-button-title');
                        for (let retry = 0; retry < 10 && titleSpans.length === 0; retry++) {
                            await new Promise(r => setTimeout(r, 500));
                            titleSpans = document.querySelectorAll('.project-button-title');
                        }
                        const domNotebooks = [];
                        for (const span of titleSpans) {
                            const t = span.textContent?.trim() || '';
                            const idMatch = span.id?.match(/^project-(.+)-title$/);
                            if (idMatch && t) domNotebooks.push({ id: idMatch[1], title: t });
                        }
                        console.log('Gemini Exporter (NLM): DOM 方式找到', domNotebooks.length, '个 Notebook:',
                            domNotebooks.map(n => `"${n.title}"`).join(', '));
                        if (domNotebooks.length > 0) {
                            const existing = domNotebooks.find(n => n.title === notebookTitle);
                            if (existing) {
                                notebookId = existing.id;
                                console.log('Gemini Exporter (NLM): DOM 匹配到:', existing.title, existing.id);
                                showToast(`📓 找到已有 Notebook「${existing.title}」，直接导入...`);
                            }
                        }
                    } catch (domErr) {
                        console.warn('Gemini Exporter (NLM): DOM 查询失败:', domErr.message);
                    }

                    // === 方式二：RPC 回退（DOM 未找到时） ===
                    if (!notebookId) {
                        try {
                            const notebooks = await listNotebooks();
                            console.log('Gemini Exporter (NLM): RPC 方式找到', notebooks.length, '个:',
                                notebooks.map(n => `"${n.title}"`).join(', '));
                            const existing = notebooks.find(n => {
                                const t = n.title?.trim() || '';
                                return t === notebookTitle || t.startsWith(notebookTitle);
                            });
                            if (existing) {
                                notebookId = existing.id;
                                console.log('Gemini Exporter (NLM): RPC 匹配到:', existing.title, existing.id);
                                showToast(`📓 找到已有 Notebook「${existing.title}」，直接导入...`);
                            } else {
                                console.log('Gemini Exporter (NLM): 未找到同名 Notebook');
                            }
                        } catch (listErr) {
                            console.warn('Gemini Exporter (NLM): RPC 查询失败:', listErr.message);
                        }
                    }
                    if (!notebookId) {
                        showToast('🔄 正在创建 Notebook...');
                        notebookId = await createNotebook(notebookTitle);
                        console.log('Gemini Exporter (NLM): 已创建新 Notebook:', notebookId);
                    }
                    showToast('🔄 正在导入对话内容...');
                    await addTextSource(notebookId, sourceTitle, content);
                    showToast(`✅ 已成功导入到「${notebookTitle}」`, 'success');
                    sendResponse({ success: true, notebookId });
                    setTimeout(() => {
                        window.location.href = `https://notebooklm.google.com/notebook/${notebookId}`;
                    }, 1800);
                } catch (e) {
                    showToast(`❌ 导入失败：${e.message}`, 'error');
                    sendResponse({ success: false, error: e.message });
                }
            })();
            return true;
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

        if (msg.action === 'nlm_import_to_existing') {
            const { notebookId, notebookTitle, sourceTitle, content } = msg;
            (async () => {
                try {
                    showToast('🔄 正在导入对话内容...');
                    await addTextSource(notebookId, sourceTitle, content);
                    showToast(`✅ 已成功导入到「${notebookTitle}」`, 'success');
                    sendResponse({ success: true });
                    setTimeout(() => {
                        window.location.href = `https://notebooklm.google.com/notebook/${notebookId}`;
                    }, 1800);
                } catch (e) {
                    showToast(`❌ 导入失败：${e.message}`, 'error');
                    sendResponse({ success: false, error: e.message });
                }
            })();
            return true;
        }
    });

} // end of if (!window.__GE_NLM_LOADED)
