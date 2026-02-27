const fs = require('fs');
const file = '/Users/shuling/SynologyDrive/1 - MyProject/6 - Plugins/gemini-exporter/notebooklm-inject.js';
let content = fs.readFileSync(file, 'utf8');

const newContentGetter = `const contentGetter = async () => {
                        console.log('[Gemini Exporter] Attempting to extract full content...', title);

                        // 记录点击前的左侧内容，用于比对是否发生了视图切换
                        const initialViewer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer, main');
                        const initialText = initialViewer ? initialViewer.innerText.substring(0, 500) : '';

                        // 提取极其简短的特征词来做匹配 (防截断混淆)
                        // 将 "[报告] 提示词工程已死：为什么..." 变成 ["提示词工程已死", "为什么"]
                        const cleanTitle = title.replace(/^\\[.*?\\]\\s*/, '').trim();
                        const titleWords = cleanTitle.split(/[:：——_|\\-\\s]+/).filter(w => w.length >= 2);
                        const keyPhrase = titleWords.length > 0 ? titleWords[0].substring(0, 8) : cleanTitle.substring(0, 8);
                        
                        // 模拟点击，触发左侧主视图刷新 (或弹出 Dialog)
                        const clickTarget = rowContainer.querySelector('.artifact-title, .title-container') || rowContainer;
                        clickTarget.click();

                        return await new Promise((resolve) => {
                            let attempts = 0;
                            const maxAttempts = 12; // 最多等 2.4 秒 (12 * 200ms)
                            
                            const checkInterval = setInterval(() => {
                                attempts++;
                                
                                let isReady = false;
                                let targetContainer = null;
                                let isDialog = false;

                                // 目标 A：探测旧版居中弹窗 (保留对 Gemini 气泡里引用卡片的兼容)
                                const dialog = document.querySelector('.cdk-overlay-pane, .mat-dialog-container');
                                if (dialog && dialog.innerText.trim().length > 10) {
                                    isReady = true;
                                    targetContainer = dialog;
                                    isDialog = true;
                                } else {
                                    // 目标 B：探测左侧常驻主阅读区 (SPA 路由场景)
                                    const docViewer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer');
                                    if (docViewer) {
                                        const currentText = docViewer.innerText || '';
                                        // 条件 1: 锚定词匹配
                                        if (keyPhrase && currentText.includes(keyPhrase)) {
                                            isReady = true;
                                            targetContainer = docViewer;
                                        } 
                                        // 条件 2: 文本发生了根本改变
                                        else if (currentText.substring(0, 500) !== initialText && currentText.length > 20) {
                                            isReady = true;
                                            targetContainer = docViewer;
                                        }
                                        // 条件 3: 等了 7 次 (1.4s) 还没报超时，那也是好了 (已激活状态)
                                        else if (attempts >= 7 && currentText.length > 20) {
                                            isReady = true;
                                            targetContainer = docViewer;
                                        }
                                    }
                                }

                                // 只要准备好，或者是真的无奈超时了
                                if (isReady || attempts >= maxAttempts) {
                                    clearInterval(checkInterval);
                                    
                                    // 给一点点缓冲时间让 DOM 完全停止闪烁
                                    setTimeout(() => {
                                        let extractedText = '';

                                        // 若压根没找到容器
                                        if (!targetContainer) {
                                            targetContainer = document.querySelector('labs-tailwind-doc-viewer, app-source-viewer, main');
                                            if (!targetContainer) {
                                                console.warn('[Gemini Exporter] Total extraction failure. Falling back to summary.');
                                                return resolve(fallbackExtraction(rowContainer, title, '未能探测到阅读区域'));
                                            }
                                        }

                                        // 开始真正的文字提取
                                        const docViewerBlock = targetContainer.nodeName.toLowerCase() === 'labs-tailwind-doc-viewer' ? 
                                            targetContainer : targetContainer.querySelector('labs-tailwind-doc-viewer');
                                            
                                        if (docViewerBlock) {
                                            const blocks = docViewerBlock.querySelectorAll('labs-tailwind-structural-element-view-v2');
                                            const mdParts = [];
                                            if (blocks.length > 0) {
                                                for (const block of blocks) {
                                                    const heading = block.querySelector('[role="heading"]');
                                                    const paragraph = block.querySelector('.paragraph');
                                                    if (heading) {
                                                        const level = parseInt(heading.getAttribute('aria-level') || '1');
                                                        const text = heading.innerText.trim();
                                                        if (text) mdParts.push(${"`"}${"#"}.repeat(level) ${"$"}{text}${"`"});
                                                    } else if (paragraph) {
                                                        const text = paragraph.innerText.trim();
                                                        if (text) mdParts.push(text);
                                                    } else {
                                                        const text = block.innerText.trim();
                                                        if (text) mdParts.push(text);
                                                    }
                                                }
                                                extractedText = mdParts.join('\\n\\n');
                                            } else {
                                                extractedText = docViewerBlock.innerText; // 纯文本兜底
                                            }
                                        } else {
                                            // 普通容器/弹窗的粗暴提取
                                            const contentBody = targetContainer.querySelector('.artifact-content, .markdown-content, .prose, .content-body');
                                            if (contentBody) {
                                                extractedText = contentBody.innerText;
                                            } else {
                                                extractedText = targetContainer.innerText;
                                            }
                                        }

                                        // 关掉可能存在的覆盖层
                                        if (isDialog && targetContainer) {
                                            const closeBtn = targetContainer.querySelector('button[aria-label*="Close"], button[aria-label*="关闭"], mat-icon[data-mat-icon-name="close"]');
                                            if (closeBtn) closeBtn.click();
                                            else {
                                                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                                                const backdrop = document.querySelector('.cdk-overlay-backdrop');
                                                if (backdrop) backdrop.click();
                                            }
                                        }

                                        // 最终质量筛查，少于20个字视为失败，进行摘要兜底
                                        if (!extractedText || extractedText.trim().length < 20) {
                                            console.log('[Gemini Exporter] Extraction empty or too short, using summary fallback');
                                            resolve(fallbackExtraction(rowContainer, title, '获取完整正文失败，仅提供带摘要的链接结构'));
                                        } else {
                                            resolve(extractedText);
                                        }

                                    }, 400); // 提取前最后缓冲 400ms
                                }
                            }, 200);
                        });
                    };

                    function fallbackExtraction(rowContent, itemTitle, reason) {
                        const detailsEl = rowContent.querySelector('.artifact-details, .mat-body-small, .summary');
                        const contentEl = rowContent.querySelector('.artifact-content, .content, p');
                        let fallback = '';
                        if (contentEl && contentEl.innerText.length > 5) fallback = contentEl.innerText;
                        else if (detailsEl) fallback = detailsEl.innerText;
                        
                        if (fallback) return ${"`"}${"$"}{fallback}\\n\\n(${"$"}{reason})${"`"};
                        return ${"`"}[Item Reference] ${"$"}{itemTitle}\\n(${"$"}{reason})${"`"};
                    }`;

const regex = /const contentGetter = async \(\) => \{[\s\S]*?resolve\(extractedText\);\s*\}, 300\);\s*\}\s*\}, 200\);\s*\}\);\s*\};/;
if (regex.test(content)) {
    content = content.replace(regex, newContentGetter);
    fs.writeFileSync(file, content, 'utf8');
    console.log('Successfully replaced contentGetter');
} else {
    console.log('Regex did not match');
}
