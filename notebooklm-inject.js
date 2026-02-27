// GeminiExport - NotebookLM Frontend Injector v1.6.0
// 负责在 NotebookLM 环境下接收来自 Background 的 prompt 请求并提供全量打包所需 DOM 注射。
if (window.__GE_NLM_INJECT_LOADED) {
    console.log('GeminiExport: NLM Injector 已加载，跳过重复注入');
} else {
    window.__GE_NLM_INJECT_LOADED = true;
    console.log('GeminiExport: NLM Injector loaded (v1.6.0).');

    // ====== UI Utilities ======

    // 引入内存缓存，避免频繁跨端 RPC
    let cachedNotebooks = null;
    let lastFetchTime = 0;
    const CACHE_TTL = 300000; // 缓存有效期：5 分钟 (300,000 毫秒)

    // Fetch notebooks via background -> content script RPC
    async function fetchNotebooks(forceRefresh = false) {
        if (!forceRefresh && cachedNotebooks && (Date.now() - lastFetchTime < CACHE_TTL)) {
            console.log('[Gemini Exporter] Using cached Notebook list.');
            return cachedNotebooks;
        }

        console.log('[Gemini Exporter] Fetching Notebook list from backend RPC...');
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ action: 'bg_list_notebooks' }, (res) => {
                if (res && res.success && Array.isArray(res.notebooks)) {
                    cachedNotebooks = res.notebooks;
                    lastFetchTime = Date.now();
                    resolve(res.notebooks);
                } else {
                    console.warn('GeminiExport: Failed to fetch notebooks', res);
                    resolve(cachedNotebooks || []); // 若失败，尽量返回过期的旧缓存保底
                }
            });
        });
    }

    // Helper to get current notebook title
    function getCurrentNotebookTitle() {
        // Try precise selector first (NotebookLM title element)
        const titleEl = document.querySelector('.title-label-inner');
        if (titleEl) return titleEl.textContent.trim();

        // Fallback to document title, stripping suffix
        const docTitle = document.title.split(' - ')[0].trim();
        // If it's the generic "NotebookLM", return default
        if (docTitle === 'NotebookLM') return 'GeminiChats';

        return docTitle || 'GeminiChats';
    }

    function showPopover(anchor, title, defaultValue = '', onSaveAsync = null, extraConfig = {}) {
        return new Promise((resolve) => {
            // Clear existing
            const existing = document.getElementById('ge-nlm-popover');
            if (existing) existing.remove();

            // Inject styles for spinner if needed
            if (!document.getElementById('ge-popover-style')) {
                const style = document.createElement('style');
                style.id = 'ge-popover-style';
                style.textContent = `
                    @keyframes ge-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
                    @keyframes ge-shimmer { 0% { background-position: -200px 0; } 100% { background-position: 200px 0; } }
                    .ge-skeleton {
                        background: #f6f7f8;
                        background-image: linear-gradient(to right, #f6f7f8 0%, #edeef1 20%, #f6f7f8 40%, #f6f7f8 100%);
                        background-repeat: no-repeat;
                        background-size: 800px 100%; 
                        display: inline-block;
                        position: relative; 
                        animation-duration: 1.5s;
                        animation-fill-mode: forwards; 
                        animation-iteration-count: infinite;
                        animation-name: ge-shimmer;
                        animation-timing-function: linear;
                    }
                `;
                document.head.appendChild(style);
            }

            const popover = document.createElement('div');
            popover.id = 'ge-nlm-popover';

            // Basic Styles
            Object.assign(popover.style, {
                position: 'fixed', zIndex: '10000',
                background: 'white', padding: '16px', borderRadius: '12px',
                boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
                width: '320px', border: '1px solid #dadce0',
                display: 'flex', flexDirection: 'column', gap: '12px',
                fontFamily: "'Google Sans', Roboto, Arial, sans-serif"
            });

            // Positioning logic
            let isFlipped = false;
            if (anchor) {
                const rect = anchor.getBoundingClientRect();
                let top = rect.bottom + 8;
                let left = rect.left;

                // Check if near bottom of screen (buffer 300px for list)
                if (window.innerHeight - rect.bottom < 300) {
                    // Flip upwards
                    top = rect.top - (extraConfig.secondaryInput ? 180 : 130);
                    isFlipped = true;
                }

                if (left + 340 > window.innerWidth) left = window.innerWidth - 350;

                popover.style.top = top + 'px';
                popover.style.left = left + 'px';
            } else {
                popover.style.top = '20%';
                popover.style.left = '50%';
                popover.style.transform = 'translateX(-50%)';
            }

            // List Style based on flip state
            const listStyle = isFlipped
                ? `bottom:100%; top:auto; border-top:1px solid #dadce0; border-bottom:none; border-radius:4px 4px 0 0; box-shadow:0 -4px 6px rgba(0,0,0,0.1); margin-bottom: -1px;`
                : `top:100%; bottom:auto; border-top:none; border-bottom:1px solid #dadce0; border-radius:0 0 4px 4px; box-shadow:0 4px 6px rgba(0,0,0,0.1); margin-top: -1px;`;

            // Content HTML
            popover.innerHTML = `
                <div style="font-size:14px;color:#202124;font-weight:500;">${title}</div>
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div style="position:relative;">
                        <input type="text" id="ge-primary-input" value="${defaultValue}" placeholder="${extraConfig.placeholder || '输入或选择 Notebook'}" 
                            style="width:100%;padding:10px 12px;border:1px solid #dadce0;borderRadius:6px;font-size:14px;outline:none;box-sizing:border-box;">
                        ${!extraConfig.hideAutocomplete ? `
                        <!-- Suggestion List -->
                        <ul id="ge-notebook-list" style="
                            display:none; position:absolute; left:0; width:100%; 
                            max-height:200px; overflow-y:auto; background:white; 
                            border:1px solid #dadce0; padding:0; margin:0; list-style:none; z-index:10001;
                            ${listStyle}
                        "></ul>
                        ` : ''}
                    </div>
                    ${extraConfig.secondaryInput ? `
                    <div style="position:relative;">
                        <input type="text" id="ge-secondary-input" value="${extraConfig.secondaryInput.defaultValue}" placeholder="${extraConfig.secondaryInput.placeholder}" 
                            style="width:100%;padding:10px 12px;border:1px solid #dadce0;borderRadius:6px;font-size:14px;outline:none;box-sizing:border-box;">
                    </div>
                    ` : ''}
                    <div style="display:flex;justify-content:flex-end;">
                        <button id="ge-pop-save" style="
                            padding:0 20px; border-radius:6px; background:#1a73e8; border:none; 
                            color:white; cursor:pointer; font-size:14px; font-weight:500; height:36px;
                            display:flex; align-items:center; justify-content:center; min-width:72px;
                        ">保存</button>
                    </div>
                </div>
            `;

            document.body.appendChild(popover);

            const input = popover.querySelector('#ge-primary-input');
            const btnSave = popover.querySelector('#ge-pop-save');
            const listEl = popover.querySelector('#ge-notebook-list');
            let allNotebooks = [];

            // Interactive Styles
            btnSave.onmouseover = () => { if (!btnSave.disabled) btnSave.style.background = '#1765cc'; }
            btnSave.onmouseout = () => { if (!btnSave.disabled) btnSave.style.background = '#1a73e8'; }
            // List Rendering
            const renderList = (items) => {
                if (!listEl) return;

                if (items === null) {
                    // Show skeleton loader
                    listEl.innerHTML = `
                        <li style="padding:10px 10px;">
                            <div class="ge-skeleton" style="height:12px; width:70%; margin-bottom:8px; border-radius:4px;"></div>
                            <div class="ge-skeleton" style="height:12px; width:40%; border-radius:4px;"></div>
                        </li>
                        <li style="padding:10px 10px;">
                            <div class="ge-skeleton" style="height:12px; width:60%; border-radius:4px;"></div>
                        </li>
                    `;
                    listEl.style.display = 'block';
                    return;
                }

                if (items.length === 0) {
                    listEl.style.display = 'none';
                    return;
                }
                listEl.innerHTML = items.map(nb => `
                    <li data-val="${nb.title}" style="padding:8px 10px;cursor:pointer;font-size:13px;color:#202124;">
                        ${nb.title}
                    </li>
                `).join('');
                listEl.style.display = 'block';

                // Bind click events
                listEl.querySelectorAll('li').forEach(li => {
                    li.onmouseover = () => li.style.background = '#f1f3f4';
                    li.onmouseout = () => li.style.background = 'white';
                    li.onmousedown = (e) => { // mousedown fires before blur
                        e.preventDefault(); // prevent blur
                        input.value = li.getAttribute('data-val');
                        listEl.style.display = 'none';
                    };
                });
            };

            // Loading & Fetching Flow
            let isLoading = true;

            input.onfocus = () => {
                input.style.border = '1px solid #1a73e8';
                if (isLoading) {
                    renderList(null); // Show skeleton if still loading
                } else if (allNotebooks.length > 0) {
                    renderList(allNotebooks);
                }
            };

            input.onblur = () => {
                if (!listEl) return;
                // Delay hiding to allow click event on list item
                setTimeout(() => {
                    input.style.border = '1px solid #dadce0';
                    listEl.style.display = 'none';
                }, 200);
            };

            // Immediately start fetching, and trigger UI if auto-focused
            if (!extraConfig.hideAutocomplete) {
                fetchNotebooks().then(notebooks => {
                    allNotebooks = notebooks;
                    isLoading = false;
                    // If input is currently focused, swap skeleton for real list
                    if (document.activeElement === input) {
                        renderList(allNotebooks);
                    }
                });

                // Filter Logic
                input.oninput = () => {
                    const val = input.value.trim().toLowerCase();
                    const filtered = allNotebooks.filter(nb => nb.title.toLowerCase().includes(val));
                    renderList(filtered);
                };
            }

            // Handlers
            const close = (val) => {
                popover.remove();
                document.removeEventListener('mousedown', checkClickOutside);
                resolve(val);
            };

            const checkClickOutside = (e) => {
                if (!popover.contains(e.target) && (!anchor || !anchor.contains(e.target))) {
                    close(null);
                }
            };
            setTimeout(() => document.addEventListener('mousedown', checkClickOutside), 100);

            btnSave.onclick = async () => {
                const primaryVal = input.value.trim();
                const secondaryInputEl = popover.querySelector('#ge-secondary-input');
                const secondaryVal = secondaryInputEl ? secondaryInputEl.value.trim() : null;

                if (!primaryVal) return;

                const valToReturn = extraConfig.secondaryInput ? { primary: primaryVal, secondary: secondaryVal } : primaryVal;

                if (onSaveAsync) {
                    const originalText = btnSave.innerText;
                    btnSave.disabled = true;
                    btnSave.style.cursor = 'wait';
                    // Spinner SVG
                    const spinnerSvg = `<svg viewBox="0 0 24 24" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;animation:ge-spin 1s linear infinite"><path d="M12 2V6M12 18V22M6 12H2M22 12H18M4.93 4.93L7.76 7.76M16.24 16.24L19.07 19.07M4.93 19.07L7.76 16.24M16.24 7.76L19.07 4.93" stroke="white" stroke-width="3" stroke-linecap="round"/></svg>`;
                    btnSave.innerHTML = `${spinnerSvg} 处理...`;

                    try {
                        const shouldClose = await onSaveAsync(valToReturn, btnSave);
                        if (shouldClose) {
                            close(valToReturn);
                        } else {
                            // Reset if callback returns false (keep open)
                            btnSave.innerText = originalText;
                            btnSave.disabled = false;
                            btnSave.style.cursor = 'pointer';
                        }
                    } catch (e) {
                        console.error(e);
                        alert('错误: ' + e.message);
                        btnSave.innerText = originalText;
                        btnSave.disabled = false;
                        btnSave.style.cursor = 'pointer';
                    }
                } else {
                    close(valToReturn);
                }
            };

            input.onkeydown = (e) => {
                if (e.key === 'Enter') btnSave.click();
                if (e.key === 'Escape') close(null);
            };

            input.focus();
        });
    }

    chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
        if (req.action === 'prompt_for_notebook') {
            (async () => {
                // Pass null as anchor for context menu trigger
                const nbName = await showPopover(null, '发送到 Notebook', getCurrentNotebookTitle());
                if (nbName) {
                    chrome.runtime.sendMessage({
                        action: 'bg_import_to_existing',
                        data: {
                            notebookTitle: nbName,
                            markdown: req.text
                        }
                    }, (res) => {
                        if (!res || !res.success) {
                            alert('流转失败: ' + (res?.error || '未知错误'));
                        } else {
                            // 成功后由 background 发起的流转脚本自行处理 UI
                        }
                    });
                }
                sendResponse({ received: true });
            })();
            return true;
        }
    });

    // ====== Phase 3 方案 A: DOM 气泡级 Inline 注入逻辑 ======
    let turndownService;
    function initTurndown() {
        if (turndownService) return true;
        if (typeof TurndownService !== 'undefined') {
            turndownService = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
            return true;
        }
        return false;
    }

    // 向上攀爬寻找包含当前对话文本的主容器
    function extractBubbleTarget(actionBar) {
        if (!actionBar) return null;
        // 在 NotebookLM 中，原生动作条通常是在对话内容的正下方。
        // 它可能和文本属于同一个父容器，或者是同级的一个兄弟块。
        // 我们往上找 2-3 层父节点，通常能包裹住整段对话
        let container = actionBar.parentElement;
        for (let i = 0; i < 3; i++) {
            if (container && container.parentElement) {
                container = container.parentElement;
            }
        }
        return container;
    }

    function extractBubbleHTML(container) {
        if (!container) return "";
        const clone = container.cloneNode(true);

        // 清除原生操作栏组件，严禁无差别清理 `[role="button"]`，这会使得 Angular 里同为 btn角色的合法内容块（如幻灯片外框）被连根拔起
        clone.querySelectorAll('button, svg, .ge-injected-bar, .action-bar, .chat-bubble-actions').forEach(e => e.remove());

        // 【核心提取增强】针对特殊制品 (如幻灯片)，提炼其富含高保真文本的无障碍属性，使得导出不再空洞
        clone.querySelectorAll('img').forEach(img => {
            const desc = img.getAttribute('aria-description') || img.getAttribute('alt');
            if (desc) {
                const p = document.createElement('p');
                p.innerText = "【图片内容解析/Transcript】\n" + desc;
                // 将深挖出的原生阅读理解附加在图片元素之后，提供给 turndown
                img.parentElement.insertBefore(p, img.nextSibling);
            }
        });

        return clone.innerHTML;
    }

    function getConversationTitle(snippetText = '') {
        // 1. 尝试从 snippet 内容中提取标题 (取前20个字)
        if (snippetText) {
            // 移除 Markdown 符号和多余空格
            let clean = snippetText.replace(/[#*`\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
            if (clean.length > 0) {
                // 截取前 20 个字符作为标题
                const snippetTitle = clean.substring(0, 20);
                // 获取当前 Notebook 名称作为前缀 (如果能获取到)
                const nbTitle = getCurrentNotebookTitle();
                if (nbTitle && nbTitle !== 'GeminiChats') {
                    return `${nbTitle}_${snippetTitle}`;
                }
                return snippetTitle;
            }
        }

        // 2. 回退到原有逻辑
        const titleEl = document.querySelector('title');
        let t = titleEl ? titleEl.innerText.replace('NotebookLM', '').trim() : '';
        if (!t || t === '-' || t === '') {
            t = 'NotebookLM_Chat_' + new Date().toISOString().slice(0, 10);
        }
        return t;
    }

    async function coreExportBubbleMD(btn, container, overrideTitle = null) {
        try {
            if (!initTurndown()) return;
            const html = extractBubbleHTML(container);
            if (!html || html.length < 5) return;

            const md = turndownService.turndown(html);
            // 传入 md 内容以生成更有意义的标题
            const title = overrideTitle || getConversationTitle(md);

            await showPopover(btn, '导出 Markdown', title, async (fileName, saveBtn) => {
                if (!fileName) return false;

                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                let safeTitle = fileName.replace(/[<>:"/\\|?*：？]/g, '-');
                // Ensure ends with .md
                if (!safeTitle.toLowerCase().endsWith('.md')) safeTitle += '.md';
                a.download = safeTitle;

                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                saveBtn.innerText = '✅ 已下载';
                return new Promise(r => setTimeout(() => r(true), 1000));
            }, {
                placeholder: '请输入导出的 Markdown 文件名',
                hideAutocomplete: true
            });

        } catch (e) {
            console.error(e);
        }
    }

    // --- 通用发送逻辑 ---
    async function sendToNotebook(btn, contentOrGetter, sourceTitle) {
        // 使用新的回调模式
        await showPopover(btn, '发送到 Notebook', getCurrentNotebookTitle(), async (vals, saveBtn) => {
            const nbName = vals.primary;
            const finalSourceTitle = vals.secondary;
            let finalContent = '';

            // 1. 执行内容获取
            if (typeof contentOrGetter === 'function') {
                const spinnerSvg = `<svg viewBox="0 0 24 24" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;animation:ge-spin 1s linear infinite"><path d="M12 2V6M12 18V22M6 12H2M22 12H18M4.93 4.93L7.76 7.76M16.24 16.24L19.07 19.07M4.93 19.07L7.76 16.24M16.24 7.76L19.07 4.93" stroke="white" stroke-width="3" stroke-linecap="round"/></svg>`;
                saveBtn.innerHTML = `${spinnerSvg} 正在提取...`;
                try {
                    finalContent = await contentOrGetter();
                } catch (e) {
                    alert('提取失败: ' + e.message);
                    return false; // 不关闭
                }
            } else {
                finalContent = contentOrGetter;
            }

            if (!finalContent) {
                alert('内容为空，无法发送。');
                return false;
            }

            // 2. 发送 RPC
            const spinnerSvg = `<svg viewBox="0 0 24 24" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;animation:ge-spin 1s linear infinite"><path d="M12 2V6M12 18V22M6 12H2M22 12H18M4.93 4.93L7.76 7.76M16.24 16.24L19.07 19.07M4.93 19.07L7.76 16.24M16.24 7.76L19.07 4.93" stroke="white" stroke-width="3" stroke-linecap="round"/></svg>`;
            saveBtn.innerHTML = `${spinnerSvg} 正在保存...`;

            return new Promise((resolve) => {
                chrome.runtime.sendMessage({
                    action: 'bg_create_and_import',
                    data: {
                        notebookTitle: nbName,
                        sourceTitle: finalSourceTitle, // 使用用户最终重命名的摘要标题
                        content: finalContent
                    }
                }, (res) => {
                    if (res && res.success) {
                        // 预期管理：提示单页应用隔离需要手动刷新
                        saveBtn.innerText = '✅ 添加成功(需手动刷新网页)';
                        // 延长展示时间，让用户看清提示
                        setTimeout(() => resolve(true), 2500);
                    } else {
                        alert('发送失败: ' + (res?.error || '未知错误'));
                        resolve(false);
                    }
                });
            });
        }, {
            secondaryInput: {
                placeholder: '最终保存的笔记/来源名称',
                defaultValue: sourceTitle
            }
        });
    }

    async function coreSendBubbleNLM(btn, container, overrideTitle = null) {
        const html = extractBubbleHTML(container);
        if (!html || html.length < 5) return;
        let md = '';
        if (initTurndown()) md = turndownService.turndown(html);

        // 调用通用发送逻辑
        await sendToNotebook(btn, md, overrideTitle || getConversationTitle(md));
    }

    // --- 类型识别逻辑 ---
    function detectItemType(container) {
        // 遍历容器内所有的 mat-icon，寻找匹配的类型
        // 排除 more_vert (操作菜单)
        const icons = container.querySelectorAll('mat-icon');

        for (const icon of icons) {
            const text = icon.innerText.trim().toLowerCase();
            if (text === 'more_vert') continue;

            const classes = icon.className;

            // PPT (Tablet icon, yellow)
            if (['tablet', 'slideshow', 'presentation', 'co_present'].includes(text)) return '演示文稿';

            // 表格 (Table icon, blue)
            if (text.includes('table') || text.includes('grid') || text === 'backup_table') return '数据表格';

            // 信息图 (Chart icon, purple/pink)
            // 用户反馈: stacked_bar_chart (pink) 也是信息图
            if (['chart', 'bar_chart', 'analytics', 'monitoring', 'insert_chart', 'leaderboard', 'ssid_chart', 'show_chart', 'stacked_bar_chart'].some(k => text.includes(k))) return '信息图';

            // 报告 (Description icon, yellow/orange)
            // 用户反馈: auto_tab_group 也是一种类型 (可能是生成的报告或集合)
            if ((['description', 'article', 'text_snippet', 'auto_tab_group'].includes(text)) && (classes.includes('yellow') || classes.includes('orange'))) return '报告';

            // 笔记 (Description icon, default color)
            if (['description', 'article', 'text_snippet', 'insert_drive_file', 'draft', 'auto_tab_group'].includes(text)) return '笔记';

            // 已保存回答
            if (['chat', 'forum', 'chat_bubble', 'question_answer', 'mark_chat_read'].includes(text)) return '已保存回答';

            // 音频
            if (['mic', 'campaign', 'graphic_eq', 'headphones', 'music_note'].includes(text)) return '音频概览';

            // 视频
            if (['play_circle', 'play_arrow', 'movie', 'smart_display', 'video_library'].includes(text)) return '视频概览';

            // 其他
            if (text === 'help') return '测验';
            if (text === 'style') return '闪卡';
        }

        return '未知类型';
    }

    // --- Studio 面板注入逻辑 ---
    function injectStudioButtons() {
        // 0. 前置检查：必须在具体的 Notebook 页面内
        if (!window.location.href.includes('/notebook/')) return;

        // 针对 Studio 面板中的 Item (笔记、Saved Response)
        // 策略调整：通过寻找 more_vert 图标来定位列表项
        // 优化：直接遍历 NodeList，避免 Array.from + filter 的额外开销
        const allIcons = document.querySelectorAll('mat-icon');

        for (let icon of allIcons) {
            // 0. 快速文本检查
            if (icon.innerText.trim() !== 'more_vert') continue;

            // 1. 快速找到父级容器，检查是否已注入 (避免昂贵的 getBoundingClientRect)
            const btnContainer = icon.closest('button') || icon.parentElement;
            if (!btnContainer) continue;

            // 找到潜在的列表项容器 (Parent)
            const parent = btnContainer.parentElement;
            if (!parent) continue;

            // 如果已经注入过，直接跳过 (关键性能优化：不再执行后续的重排操作)
            if (parent.dataset.geInjected) continue;

            // 2. 位置检测 (使用 DOM 结构特征替代不稳定的坐标检测)
            // 根据用户提供的 DOM 结构截图，Studio 面板的 Item 都位于 `artifact-library` 容器内
            // 且父级链包含 `artifact-library-item` 或 `artifact-library-note`

            // 向上查找最近的 artifact-library 容器
            const studioContainer = icon.closest('artifact-library');
            if (!studioContainer) continue; // 如果不在 artifact-library 内，说明不是 Studio 面板的内容

            // 再次确认它是一个列表项 (Item 或 Note)
            const itemContainer = icon.closest('artifact-library-item, artifact-library-note');
            if (!itemContainer) continue;

            // 此时已能精准定位到 Studio 面板，无需再进行坐标检测 (rect.left/top)
            // 既解决了响应式布局问题，也避免了 getBoundingClientRect 的性能开销

            // 3. 进一步确认容器 (Row Container)
            // ... (保持原有逻辑)

            // 检查这是否真的是一个 Studio Item
            const hasTitle = parent.querySelector('.title-container, .artifact-title, .mat-line, .title');
            const hasLabels = parent.querySelector('.artifact-labels, .artifact-labels-action-container');

            let rowContainer = parent;
            if (!hasTitle && !hasLabels) {
                rowContainer = parent.parentElement;
                // ...
            }

            parent.dataset.geInjected = "true";

            // 识别类型：必须使用最外层的 itemContainer 以确保包含左侧的 icon
            const itemType = detectItemType(itemContainer || rowContainer);

            // 过滤不支持的类型
            // 排除：信息图、音频、视频、测验、闪卡、源文件、演示文稿、数据表格
            // 既然列表隔空提取不能 100% 保证对重型组件（如带 Canvas 的 PPT 或无限滚动的 Grid）的读取，干脆在列表页隐藏按钮
            // 引导用户去详情页去拿，那里依然是百发百中的
            const unsupportedTypes = ['信息图', '音频概览', '视频概览', '测验', '闪卡', '源文件', '演示文稿', '数据表格'];
            if (unsupportedTypes.includes(itemType)) {
                // 明确不支持的类型，跳过
                continue;
            }

            // 注意：'未知类型' 也会被放行 (默认当作笔记处理)，以避免漏掉某些特殊图标的合法笔记
            // 如果后续发现 '未知类型' 中包含不支持的项，再针对性添加到 unsupportedTypes 中

            // 创建“添加到 Notebook”按钮 (Icon Only)
            const btn = document.createElement('div');
            // 使用原生“纸飞机”（Send Outline）图标，代表发送/导出
            btn.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                </svg>
            `;
            // 显示类型提示
            btn.title = `发送 [${itemType}] 到其他 Notebook`;

            // 样式调整：透明背景，灰色图标，hover 变深
            btn.style.cssText = `
                display: inline-flex; 
                align-items: center; 
                justify-content: center;
                cursor: pointer; 
                padding: 8px; 
                border-radius: 50%; 
                color: #5f6368; 
                transition: background-color 0.2s;
                margin-right: 4px;
            `;
            btn.onmouseover = () => {
                btn.style.backgroundColor = 'rgba(60,64,67,0.08)';
                btn.style.color = '#1a73e8'; // Google Blue
            };
            btn.onmouseout = () => {
                btn.style.backgroundColor = 'transparent';
                btn.style.color = '#5f6368';
            };

            btn.onclick = async (e) => {
                e.stopPropagation();
                e.preventDefault(); // 防止触发列表项点击

                try {
                    // 1. 基础信息准备
                    let title = 'Studio Item';
                    const titleEl = rowContainer.querySelector('.artifact-title, .title-container, .mat-card-title, h3, h4');
                    if (titleEl) title = titleEl.innerText.trim();
                    if (itemType !== '未知类型' && !title.startsWith('[')) {
                        title = `[${itemType}] ${title}`;
                    }

                    // ====== 时序倒置重构：先无感提取，后弹出输入框 ====== //

                    // 变化1：点击瞬间只显示原生 Loading (不弹出 Popover 抢夺焦点)
                    const originalHTML = btn.innerHTML;
                    const spinnerSvg = `<svg viewBox="0 0 24 24" style="width:20px;height:20px;animation:ge-spin 1s linear infinite"><path d="M12 2V6M12 18V22M6 12H2M22 12H18M4.93 4.93L7.76 7.76M16.24 16.24L19.07 19.07M4.93 19.07L7.76 16.24M16.24 7.76L19.07 4.93" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
                    btn.innerHTML = spinnerSvg;
                    btn.style.color = '#1a73e8'; // 处于活跃提取态
                    btn.title = `正在努力抓取全文...`;

                    console.log('[Gemini Exporter] Attempting to extract full content silently...', title);

                    // 获取基准文本
                    const initialViewer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer, main');
                    const initialText = initialViewer ? initialViewer.innerText.substring(0, 500) : '';

                    const cleanTitle = title.replace(/^\[.*?\]\s*/, '').trim();
                    const titleWords = cleanTitle.split(/[:：——_|\-\s]+/).filter(w => w.length >= 2);
                    const keyPhrase = titleWords.length > 0 ? titleWords[0].substring(0, 8) : cleanTitle.substring(0, 8);

                    // 变化2：模拟点击触发详情页加载 (由于没有 Popover，Angular此时能正常全速渲染)
                    const clickTarget = rowContainer.querySelector('.artifact-title, .title-container') || rowContainer;
                    clickTarget.click();

                    const fallbackExtraction = (rowContent, itemTitle, reason) => {
                        const metaEl = rowContent.querySelector('mat-card-subtitle, .mat-body-small');
                        let fallback = '';
                        if (metaEl && metaEl.innerText.trim().length > 0) {
                            fallback = metaEl.innerText.trim();
                        } else {
                            const tEl = rowContent.querySelector('.artifact-title, .title-container, .mat-card-title, h3, h4');
                            let allText = rowContent.innerText.trim();
                            if (tEl) allText = allText.replace(tEl.innerText.trim(), '').trim();
                            if (allText.length > 2) fallback = allText.substring(0, 100);
                        }
                        if (fallback) return `> ${itemTitle}\n> ${fallback}\n\n*[系统提示]* ${reason}`;
                        return `> ${itemTitle}\n\n*[系统提示]* ${reason}`;
                    };

                    // 执行阻塞提取
                    let finalContent = await new Promise((resolve) => {
                        let attempts = 0;
                        const maxAttempts = 12; // 2.4s

                        const checkInterval = setInterval(() => {
                            attempts++;
                            let isReady = false;
                            let targetContainer = null;
                            let isDialog = false;

                            const dialog = document.querySelector('.cdk-overlay-pane, .mat-dialog-container');
                            if (dialog && dialog.innerText.trim().length > 10) {
                                isReady = true; targetContainer = dialog; isDialog = true;
                            } else {
                                const docViewer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer');
                                if (docViewer) {
                                    const currentText = docViewer.innerText || '';
                                    if (keyPhrase && currentText.includes(keyPhrase)) {
                                        isReady = true; targetContainer = docViewer;
                                    } else if (currentText.substring(0, 500) !== initialText && currentText.length > 20) {
                                        isReady = true; targetContainer = docViewer;
                                    } else if (attempts >= 7 && currentText.length > 20) {
                                        isReady = true; targetContainer = docViewer;
                                    }
                                }
                            }

                            if (isReady || attempts >= maxAttempts) {
                                clearInterval(checkInterval);

                                setTimeout(() => {
                                    try {
                                        let extractedText = '';
                                        if (!targetContainer) {
                                            targetContainer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer, main');
                                            if (!targetContainer) return resolve(fallbackExtraction(rowContainer, title, '未能探测到阅读区域'));
                                        }

                                        const docViewerBlock = targetContainer.nodeName.toLowerCase() === 'labs-tailwind-doc-viewer' ?
                                            targetContainer : targetContainer.querySelector('labs-tailwind-doc-viewer');

                                        if (docViewerBlock) {
                                            const mdParts = [];
                                            const images = docViewerBlock.querySelectorAll('img');
                                            for (const img of images) {
                                                let desc = img.getAttribute('aria-description') || img.getAttribute('alt');
                                                if (desc && !desc.includes('Avatar')) {
                                                    desc = desc.replace(/\[.*?\]|【.*?】/g, '').trim();
                                                    if (desc.length > 5) mdParts.push(`> 📄 [幻灯片/图片内容]:\n${desc}`);
                                                }
                                            }

                                            const blocks = docViewerBlock.querySelectorAll('labs-tailwind-structural-element-view-v2');
                                            if (blocks.length > 0) {
                                                for (const block of blocks) {
                                                    const heading = block.querySelector('[role="heading"]');
                                                    const paragraph = block.querySelector('.paragraph');
                                                    if (heading) {
                                                        const level = parseInt(heading.getAttribute('aria-level') || '1');
                                                        const text = heading.innerText.trim();
                                                        if (text) mdParts.push(`${'#'.repeat(level)} ${text}`);
                                                    } else if (paragraph) {
                                                        const text = paragraph.innerText.trim();
                                                        if (text) mdParts.push(text);
                                                    } else {
                                                        const text = block.innerText.trim();
                                                        if (text) mdParts.push(text);
                                                    }
                                                }
                                            } else if (mdParts.length === 0) {
                                                extractedText = docViewerBlock.innerText;
                                            }

                                            if (mdParts.length > 0) extractedText = mdParts.join('\n\n');
                                        } else {
                                            const contentBody = targetContainer.querySelector('.artifact-content, .markdown-content, .prose, .content-body');
                                            extractedText = contentBody ? contentBody.innerText : targetContainer.innerText;
                                        }

                                        if (isDialog && targetContainer) {
                                            const closeBtn = targetContainer.querySelector('button[aria-label*="Close"], button[aria-label*="关闭"], mat-icon[data-mat-icon-name="close"]');
                                            if (closeBtn) closeBtn.click();
                                            else {
                                                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                                                const backdrop = document.querySelector('.cdk-overlay-backdrop');
                                                if (backdrop) backdrop.click();
                                            }
                                        }

                                        if (extractedText) extractedText = extractedText.replace(/\n\s*\n/g, '\n\n').trim();
                                        if (!extractedText || extractedText.length < 5) {
                                            resolve(fallbackExtraction(rowContainer, title, '该来源不包含可阅读的正文文本'));
                                        } else {
                                            resolve(extractedText);
                                        }
                                    } catch (errInner) {
                                        resolve(fallbackExtraction(rowContainer, title, `提取截断: ${errInner.message}`));
                                    }
                                }, 400); // end timeout
                            }
                        }, 200); // end interval
                    });

                    // 变化3：提取大功告成，恢复图标，主动呼出表单
                    btn.innerHTML = originalHTML;
                    btn.style.color = '#5f6368';
                    btn.title = `发送 [${itemType}] 到其他 Notebook`;

                    if (!finalContent) {
                        alert('兜底提取也失败了，内容为空。');
                        return;
                    }

                    // 变化4：手动接入 showPopover (避免传参函数，此时已经是纯文本)
                    await showPopover(btn, '发送到 Notebook', getCurrentNotebookTitle(), async (vals, saveBtn) => {
                        const nbName = vals.primary;
                        const finalSourceTitle = vals.secondary;

                        const saveSpinnerSvg = `<svg viewBox="0 0 24 24" style="width:14px;height:14px;vertical-align:middle;margin-right:4px;animation:ge-spin 1s linear infinite"><path d="M12 2V6M12 18V22M6 12H2M22 12H18M4.93 4.93L7.76 7.76M16.24 16.24L19.07 19.07M4.93 19.07L7.76 16.24M16.24 7.76L19.07 4.93" stroke="white" stroke-width="3" stroke-linecap="round"/></svg>`;
                        saveBtn.innerHTML = `${saveSpinnerSvg} 正在保存...`;

                        return new Promise((resolveSend) => {
                            chrome.runtime.sendMessage({
                                action: 'bg_create_and_import',
                                data: {
                                    notebookTitle: nbName,
                                    sourceTitle: finalSourceTitle,
                                    content: finalContent
                                }
                            }, (res) => {
                                if (res && res.success) {
                                    saveBtn.innerText = '✅ 添加成功(需手动刷新)';
                                    setTimeout(() => resolveSend(true), 2500);
                                } else {
                                    alert('发送失败: ' + (res?.error || '未知错误'));
                                    resolveSend(false);
                                }
                            });
                        });
                    }, {
                        secondaryInput: {
                            placeholder: '最终保存的笔记/来源名称',
                            defaultValue: title
                        }
                    });

                } catch (errOuter) {
                    console.error('Outer extraction flow error:', errOuter);
                    alert(`执行异常: ${errOuter.message}`);
                }
            };

            // 插入到 more_vert 按钮之前
            // btnContainer 是包裹 Icon 的按钮元素
            parent.insertBefore(btn, btnContainer);
        }
    }

    function injectInlineButtons() {
        // 寻遍页面中的所有具备 Button 特性的元素，识别原生的“保存到笔记 / Save to note” 按钮
        const buttons = document.querySelectorAll('button, [role="button"]');
        for (let btn of buttons) {
            if (btn.dataset.geObserved) continue;
            btn.dataset.geObserved = "true";

            const label = btn.getAttribute('aria-label') || btn.title || btn.innerText || '';
            if (label.includes('保存到笔记') || label.includes('Save to note') || label.includes('转换为该笔记本的来源') || label.includes('Convert to source')) {
                // 找到了那个原生的底栏！我们要塞在它的旁边
                const actionBar = btn.parentElement;
                if (actionBar && !actionBar.dataset.geInjected) {
                    actionBar.dataset.geInjected = "true";

                    const geBar = document.createElement('div');
                    geBar.className = 'ge-injected-bar';
                    geBar.style.display = 'inline-flex';
                    geBar.style.alignItems = 'center';
                    geBar.style.gap = '2px';
                    geBar.style.marginLeft = '4px';

                    // 制造极简的原生按钮 (SVG Icon + 文字)
                    const createNativeBtn = (text, svgPath, hoverColor) => {
                        const btn = document.createElement('div');
                        btn.innerHTML = `
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:4px;">
                            <path d="${svgPath}"/>
                          </svg>
                          ${text}
                        `;
                        Object.assign(btn.style, {
                            display: 'inline-flex', alignItems: 'center',
                            cursor: 'pointer', fontSize: '12px', color: '#5f6368', // 原生次级灰
                            fontWeight: '500', padding: '6px 10px', borderRadius: '16px',
                            transition: 'background-color 0.15s ease', userSelect: 'none'
                        });
                        btn.onmouseover = () => {
                            btn.style.background = 'rgba(60,64,67,0.08)';
                            btn.style.color = hoverColor;
                        };
                        btn.onmouseout = () => {
                            btn.style.background = 'transparent';
                            btn.style.color = '#5f6368';
                        };
                        return btn;
                    };

                    const btnMd = createNativeBtn('导出 Markdown', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3', '#1a73e8');
                    const btnSend = createNativeBtn('添加到 Notebook', 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z', '#188038');

                    btnMd.onclick = (e) => {
                        e.stopPropagation();
                        const targetContainer = extractBubbleTarget(actionBar);
                        coreExportBubbleMD(btnMd, targetContainer);
                    };

                    btnSend.onclick = (e) => {
                        e.stopPropagation();
                        const targetContainer = extractBubbleTarget(actionBar);
                        coreSendBubbleNLM(btnSend, targetContainer);
                    };

                    geBar.appendChild(btnMd);
                    geBar.appendChild(btnSend);

                    // 寻找适当的位置插入，通常 actionBar 内部是一个 Flex 容器，直接 appendChild 即可追加在最右侧
                    actionBar.appendChild(geBar);
                }
            }
        }
    }

    function injectPanelHeaderButtons() {
        // 专门侦测 Studio 详情页阅读面板的头部
        const headers = document.querySelectorAll('.panel-header');
        for (let header of headers) {
            if (header.dataset.geInjected) continue;

            // 🐛 修复 Bug：终极限定注入范围 —— 锚点寄生法
            // 不再判断名字（防止异步和重名误杀），我们只找阅读面板专属的“关闭/收起”按钮。
            // 只有存在关闭按钮的地方，才是合法的、可以注入的右侧详情卡片。
            const closeBtn = header.querySelector('button[aria-label*="关闭"], button[aria-label*="Close"], mat-icon[data-mat-icon-name="collapse_content"]')?.closest('button');

            if (!closeBtn) {
                // 如果还没渲染出关闭按钮，或者根本没有（来源/对话面板），我们目前跳过不处理，
                // 注意：这里绝不能打 'ignored' 标签，避免异步渲染导致真卡片初生时被冤枉。
                continue;
            }

            header.dataset.geInjected = "true";

            // 保持原本居中或弹性布局，在靠右位置追加按钮
            const geBar = document.createElement('div');
            geBar.className = 'ge-injected-panel-bar';
            geBar.style.display = 'inline-flex';
            geBar.style.alignItems = 'center';
            geBar.style.gap = '8px';
            geBar.style.marginLeft = 'auto'; // 自动推到最右侧
            geBar.style.marginRight = '8px'; // 与关闭按钮保持一段距离

            // 复用极简原生按钮组的创建逻辑 (现改为纯图标模式，节省空间)
            const createNativeBtn = (text, svgPath, hoverColor) => {
                const btn = document.createElement('div');
                btn.title = text; // 鼠标悬停时显示完整操作名称
                btn.innerHTML = `
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="${svgPath}"/>
                  </svg>
                `;
                Object.assign(btn.style, {
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', color: '#5f6368', // 原生次级灰
                    padding: '8px', borderRadius: '50%', // 改为圆形纯图标按钮
                    transition: 'background-color 0.15s ease'
                });
                btn.onmouseover = () => {
                    btn.style.background = 'rgba(60,64,67,0.08)';
                    btn.style.color = hoverColor;
                };
                btn.onmouseout = () => {
                    btn.style.background = 'transparent';
                    btn.style.color = '#5f6368';
                };
                return btn;
            };

            const btnMd = createNativeBtn('导出 Markdown', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3', '#1a73e8');
            const btnSend = createNativeBtn('添加到 Notebook', 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z', '#188038');

            const extractPanelTitle = () => {
                // 放宽提取范围，如果父元素里没有，在全局找通常也是准确的，因为界面只会激活一个编辑框。兼容幻灯片特殊制品标题 input.artifact-title
                const titleInput = header.parentElement.querySelector('input.note-header__editable-title, textarea.note-header__editable-title, input[aria-label*="名称"], input.artifact-title')
                    || document.querySelector('input.note-header__editable-title, textarea.note-header__editable-title, input[aria-label*="名称"], input.artifact-title');
                if (titleInput && titleInput.value) return titleInput.value.trim();
                const titleDiv = header.parentElement.querySelector('.artifact-title, .title-container') || document.querySelector('.artifact-title, .title-container');
                if (titleDiv && titleDiv.innerText) return titleDiv.innerText.trim();
                return null;
            };

            const getTargetContainer = () => {
                // 扩宽容错提取范围：涵盖来源侧边栏中的各种特殊视图级 DOM (.source-document-viewer, source-list, .bottom-container)
                const selectors = 'labs-tailwind-doc-viewer, .document-viewer, .artifact-content, .source-document-viewer, source-list, .bottom-container, .viewer-container';
                const contentNode = header.parentElement.querySelector(selectors) || document.querySelector(selectors);
                return contentNode || header.parentElement;
            };

            btnMd.onclick = (e) => {
                e.stopPropagation();
                coreExportBubbleMD(btnMd, getTargetContainer(), extractPanelTitle());
            };

            btnSend.onclick = (e) => {
                e.stopPropagation();
                coreSendBubbleNLM(btnSend, getTargetContainer(), extractPanelTitle());
            };

            geBar.appendChild(btnMd);
            geBar.appendChild(btnSend);

            // 将自定义栏无缝插入到原生的关闭按钮前面
            header.insertBefore(geBar, closeBtn);
        }
    }

    // 绑定观察者，以防无尽动态加载新对话
    const observer = new MutationObserver((mutations) => {
        let added = false;
        for (const m of mutations) {
            if (m.addedNodes.length > 0) { added = true; break; }
        }
        if (added) {
            // 防抖防止高频刷新
            clearTimeout(window._ge_nlm_timer);
            window._ge_nlm_timer = setTimeout(() => {
                injectInlineButtons();
                injectStudioButtons(); // 注入 Studio 面板按钮
                injectPanelHeaderButtons(); // 注入 详情面板顶部 按钮
            }, 500);
        }
    });

    if (document.body) {
        injectInlineButtons();
        injectStudioButtons(); // 初始注入
        injectPanelHeaderButtons();
        observer.observe(document.body, { childList: true, subtree: true });
    }

}
