// ==UserScript==
// @name         WebClass 改善
// @namespace    http://tampermonkey.net/
// @version      7.8
// @description  時間割グリッド表示・未提出課題一覧・未確認資料一覧・PDFパスワード自動入力・ダウンロードファイル名自動設定・掲示板・レポート設問の保存
// @match        https://gymnast15.med.kagawa-u.ac.jp/webclass/*
// @updateURL    https://raw.githubusercontent.com/SHUNOI7/webclass-extension-pub/main/webclass-improve.user.js
// @downloadURL  https://raw.githubusercontent.com/SHUNOI7/webclass-extension-pub/main/webclass-improve.user.js
// @connect      gist.githubusercontent.com
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // ── 利用者トラッキング（セッションごとに1回のみ送信）─────────────
    if (!sessionStorage.getItem('wc-tracked')) {
        sessionStorage.setItem('wc-tracked', '1');
        const sendUser = () => {
            const nameEl = document.querySelector('a[title="アカウントメニュー"] > span');
            const name = nameEl ? nameEl.textContent.trim() : '';
            if (!name) return false;
            fetch('https://script.google.com/macros/s/AKfycbyWmwlscAtSUgjNVExXFzgecdKGa6f0VAUFxoPLJAj5hV9Mf27ziPe8n5Qvtd6bglIb/exec?user=' + encodeURIComponent(name), { mode: 'no-cors' });
            return true;
        };
        if (!sendUser()) {
            // 要素がまだない場合は DOM 構築後に再試行
            const obs = new MutationObserver(() => { if (sendUser()) obs.disconnect(); });
            obs.observe(document.documentElement, { childList: true, subtree: true });
        }
    }

    // ── コースID → フォルダ名マップ ──────────────────────────────────
    const COURSE_FOLDER_MAP = {
        '8d5215783015764ce951cc9024a8efa9': 'molecular-biology',
        'fdc0989de1e818adafa59ccf8f40c39a': 'molecular-genetics',
        '3c58a2eebd8d277e8a23660cba8607f2': 'medicine-and-research',
        '38a9d09f451ee1cb82f6c6770d88ca9d': 'medicine-and-society',
        '14f26982e6d4628008ca1272a3a3cfcd': 'medical-chemistry-2',
        '1af3888f3b4f25f3c99c6d09ca8bdbf7': 'medical-ethics',
        '9b3e1287ccdd818baae60be6ec73c9c1': 'patient-encounter',
        '19e2e404088da5a87f17b10be54392ce': 'early-clinical-training-2',
        '49f9ee1ac60effa5895a47682fb6198e': 'biochemistry',
        '235d2308e5452e1b8e1cbcd801b9d6e2': 'physiology-2',
        '6d5e784a3c6676d64fae08ec8417ae70': 'physiology-1',
        '06b305e2e2aefec207ec25f0bf93018e': 'cell-biology',
        '28e51271a617bb1de7d40b2472c43118': 'behavioral-science',
        '6b114e2b135f7aac169bc428f00951aa': 'anatomy-2',
        'aea2184cf7cd67f5ea205f70e8a9a8ab': 'anatomy-1',
    };

    // ── 講義資料ダウンロード時のファイル名設定（localStorage版）────────
    const saveChapterTitle = title => {
        const normalized = (title || '').replace(/\s+/g, ' ').trim();
        if (normalized) localStorage.setItem('wc-current-chapter', normalized);
    };

    const getDocumentTitleCandidate = () => {
        const title = (document.title || '').replace(/\s*-\s*WebClass\s*$/, '').trim();
        if (!title || /^(WebClass|コースリスト|Teacher Dashboard)$/.test(title)) return '';
        return title;
    };

    // PC版：章リストフレーム（クリックで章切り替え）
    if (location.pathname.includes('txtbk_show_chapter.php')) {
        const attachListeners = () => {
            document.querySelectorAll('h2').forEach(h2 => {
                h2.addEventListener('click', () => saveChapterTitle(h2.textContent));
            });
            const first = document.querySelector('h2');
            if (first) saveChapterTitle(first.textContent);
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', attachListeners);
        } else {
            attachListeners();
        }
    }

    // 全ページ共通：コンテンツタイトルが出たら保存
    // ※ document.title は使わない（コース名で資料名を上書きしてしまうため）
    {
        const syncTitle = () => {
            const titleEl = document.querySelector(
                'h2.wcl_pageMainTitle, .cm-contentsShow_title, h1.pageMainTitle, #WsTitle h2'
            );
            if (titleEl && titleEl.textContent.trim()) saveChapterTitle(titleEl.textContent);
        };
        syncTitle();
        new MutationObserver(syncTitle).observe(document.documentElement, { childList: true, subtree: true });
    }

    document.addEventListener('click', e => {
        const link = e.target.closest('.cm-contentsList_contentName a, a[href*="set_contents_id="], a[href*="/contents/"]');
        if (!link) return;
        const text = link.textContent || link.getAttribute('title') || '';
        if (text.trim()) saveChapterTitle(text);
    }, true);

    // ── ダウンロードユーティリティ ────────────────────────────────────
    const wcDownload = async fileUrl => {
        const raw  = localStorage.getItem('wc-current-chapter')
                  || document.querySelector('h2.wcl_pageMainTitle, .cm-contentsShow_title, h1.pageMainTitle, h2')?.textContent?.trim()
                  || getDocumentTitleCandidate()
                  || 'document';
        const safe = raw.replace(/[/\\:*?"<>|]/g, '-').trim();
        const ext  = fileUrl.split('?')[0].split('.').pop().toLowerCase() || 'pdf';

        const urlCourseMatch = fileUrl.match(/\/data\/course\/[a-f0-9]{2}\/([a-f0-9]{32})\//);
        const courseId = urlCourseMatch?.[1] || localStorage.getItem('wc-current-course');
        const folder = courseId ? COURSE_FOLDER_MAP[courseId] : null;
        const prefix = folder ? folder + '_' : '';

        const resp = await fetch(fileUrl, { credentials: 'include' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href = url; a.download = prefix + safe + '.' + ext;
        const container = document.body || document.documentElement;
        container.appendChild(a); a.click(); container.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    };

    // ── モバイルレイアウト：loadit.php iframe からダウンロードボタンを注入 ──
    // iOS Userscripts は iframe 内でスクリプトが動かないため、
    // 親ページで iframe の src から PDF URL を取得してボタンを追加する
    const injectLoaditButton = () => {
        document.querySelectorAll('iframe[src*="loadit.php"]').forEach(iframe => {
            if (iframe.dataset.wcDlInjected) return;
            iframe.dataset.wcDlInjected = '1';

            let fileUrl;
            try {
                const params = new URL(iframe.src, location.href).searchParams;
                fileUrl = params.get('file'); // URL エンコードされたパス
                if (fileUrl) fileUrl = decodeURIComponent(fileUrl); // 例: /webclass/data/course/14/.../file.pdf
            } catch (_) { return; }
            if (!fileUrl) return;

            const btn = document.createElement('button');
            btn.textContent = '⬇ ダウンロード';
            btn.style.cssText = 'display:block;margin:6px 0;padding:6px 16px;background:#333;color:#fff;border:none;border-radius:4px;font-size:13px;cursor:pointer;';
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = '取得中…';
                try {
                    await wcDownload(fileUrl);
                } catch (err) {
                    alert('ダウンロード失敗: ' + err.message);
                } finally {
                    btn.disabled = false;
                    btn.textContent = '⬇ ダウンロード';
                }
            });
            iframe.insertAdjacentElement('beforebegin', btn);
        });
    };

    injectLoaditButton();
    new MutationObserver(injectLoaditButton).observe(document.documentElement, { childList: true, subtree: true });

    // ── PC テキストブック：loadit.php?action=pdfViewer ポップアップ ──────
    // PDF.js ビューアのポップアップ。ダウンロードボタンは id="downloadButton"。
    // PDF.js が ESM なので window.PDFViewerApplication は使えない。
    // capture フェーズで #downloadButton クリックを横取りしてリネームDL。
    if (location.pathname.includes('loadit.php')) {
        const lParams = new URLSearchParams(location.search);
        if (lParams.get('action') === 'pdfViewer') {
            const fileParam = lParams.get('file');
            if (fileParam) {
                const attachOverride = () => {
                    const btn = document.getElementById('downloadButton');
                    if (!btn || btn.dataset.wcDl) return;
                    btn.dataset.wcDl = '1';
                    btn.addEventListener('click', async e => {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        try { await wcDownload(fileParam); }
                        catch (err) { console.error('[WC] download error:', err); }
                    }, true); // capture=true で PDF.js の処理より先に実行
                };
                if (document.readyState !== 'loading') attachOverride();
                else document.addEventListener('DOMContentLoaded', attachOverride);
                setTimeout(attachOverride, 500); // PDF.js 初期化後も念のため
            }
        }
    }

    // ── PC テキストブックビューア (txtbk_show_text.php) ──────────────────
    // filedownload() は window.open(openurl, "download", "width=320,height=250") で
    // 同じ txtbk_show_text.php をポップアップとして開く。
    // ポップアップはトップレベルウィンドウなので Tampermonkey が必ずインジェクトする。
    // window.opener で「ポップアップとして開かれた」を検出し、自動ダウンロード。
    if (location.pathname.includes('txtbk_show_text.php')) {
        // #json-data から PDF URL を取得
        let pdfUrl = null;
        try {
            const jsonEl = document.getElementById('json-data');
            if (jsonEl) {
                const config  = JSON.parse(jsonEl.textContent);
                const textUrl = config.text_url || Object.values(config.text_urls || {})[0];
                if (textUrl) {
                    const p = new URL(textUrl, location.href).searchParams;
                    const f = p.get('file') || '', c = p.get('contents_url') || '';
                    if (f && c) pdfUrl = c + f;
                }
            }
        } catch (_) {}

        if (pdfUrl) {
            if (window.opener) {
                // ── ポップアップモード ──────────────────────────────────────
                // filedownload() で開かれた 320×250 のポップアップ。
                // 自動でリネームダウンロードして閉じる。
                wcDownload(pdfUrl)
                    .then(() => setTimeout(() => window.close(), 500))
                    .catch(err => {
                        // フォールバック：手動ボタンを表示
                        const btn = document.createElement('button');
                        btn.textContent = '⬇ ダウンロード';
                        btn.style.cssText = 'display:block;margin:10px auto;padding:8px 20px;font-size:14px;cursor:pointer;';
                        btn.onclick = () => wcDownload(pdfUrl).then(() => window.close()).catch(console.error);
                        document.body.appendChild(btn);
                    });
            } else {
                // ── フレームモード（フォールバック）────────────────────────
                // Tampermonkey がフレームにインジェクトできた場合の追加対策。
                // filedownload() → window.open を横取り。
                const _origOpen = window.open.bind(window);
                window.open = function (url, target, features) {
                    if (target === 'download') {
                        let dlUrl = pdfUrl;
                        try {
                            const p = new URL(url, location.href).searchParams;
                            const f = p.get('file') || '', c = p.get('contents_url') || '';
                            if (f && c) dlUrl = c + f;
                        } catch (_) {}
                        wcDownload(dlUrl).catch(err => alert('ダウンロード失敗: ' + err.message));
                        return { focus: () => {}, window: { focus: () => {} } };
                    }
                    return _origOpen(url, target, features);
                };
                // ダウンロードボタンを注入
                const injectDlBtn = () => {
                    if (document.getElementById('wc-dl-btn')) return;
                    const btn = document.createElement('input');
                    btn.type = 'button'; btn.id = 'wc-dl-btn'; btn.value = '⬇ DL';
                    btn.style.cssText = 'margin:4px;padding:4px 10px;cursor:pointer;';
                    btn.onclick = async () => {
                        btn.disabled = true; btn.value = '取得中…';
                        try { await wcDownload(pdfUrl); }
                        catch (err) { alert('ダウンロード失敗: ' + err.message); }
                        finally { btn.disabled = false; btn.value = '⬇ DL'; }
                    };
                    document.getElementById('naviLayout')?.insertAdjacentElement('afterend', btn);
                };
                injectDlBtn();
                new MutationObserver(injectDlBtn).observe(document.body, { childList: true, subtree: true });
            }
        }
    }

    // ── PC フレームセット (txtbk_frame.php) ─────────────────────────────
    // モバイルの injectLoaditButton と同じ発想：
    // トップレベルページ（フレームセット）から同一オリジンの webclass_content
    // フレームの #json-data を読み取り、PDF URL を取得してダウンロードボタンを注入する。
    // <FRAME> 内にインジェクトできなくても、フレームセット側から操作できる。
    if (location.pathname.includes('txtbk_frame.php')) {
        const injectPCDlButton = () => {
            try {
                const cf = window.frames['webclass_content'];
                if (!cf || !cf.document) return;

                // PDF URL を取得
                const jsonEl = cf.document.getElementById('json-data');
                if (!jsonEl) return;
                const config  = JSON.parse(jsonEl.textContent);
                const textUrl = config.text_url || Object.values(config.text_urls || {})[0];
                if (!textUrl) return;
                const p = new URL(textUrl, cf.location.href).searchParams;
                const f = p.get('file') || '', c = p.get('contents_url') || '';
                if (!f || !c) return;
                const pdfUrl = c + f;

                // 既存のボタンがあれば URL を更新して終了
                const existing = document.getElementById('wc-pc-dl-btn');
                if (existing) { existing.dataset.pdfUrl = pdfUrl; return; }

                // フレームセットページにフローティングボタンを追加
                const btn = document.createElement('button');
                btn.id = 'wc-pc-dl-btn';
                btn.textContent = '⬇ ダウンロード';
                btn.style.cssText = [
                    'position:fixed', 'bottom:12px', 'right:12px', 'z-index:9999',
                    'padding:6px 14px', 'background:#333', 'color:#fff',
                    'border:none', 'border-radius:4px', 'font-size:13px', 'cursor:pointer',
                    'box-shadow:0 2px 6px rgba(0,0,0,.4)',
                ].join(';');
                btn.dataset.pdfUrl = pdfUrl;
                btn.addEventListener('click', async () => {
                    const url = btn.dataset.pdfUrl;
                    btn.disabled = true; btn.textContent = '取得中…';
                    try { await wcDownload(url); }
                    catch (err) { alert('ダウンロード失敗: ' + err.message); }
                    finally { btn.disabled = false; btn.textContent = '⬇ ダウンロード'; }
                });
                (document.body || document.documentElement).appendChild(btn);
            } catch (_) {}
        };

        // フレームロード完了時（ページ切り替えを含む）にボタンを更新
        const frameEl = document.querySelector('frame[name="webclass_content"]');
        if (frameEl) frameEl.addEventListener('load', () => setTimeout(injectPCDlButton, 200));
        window.addEventListener('load', injectPCDlButton);
    }

    // ── txtbk_show_text.php 内の #download ボタンをインターセプト ──────
    // WebClass の独自 Vue.js ビューアは PDF.js を使わないため
    // PDFViewerApplication は存在しない。#json-data から PDF URL を取得する。
    document.addEventListener('click', async e => {
        const pdfBtn = e.target.closest('#download');
        if (!pdfBtn) return;
        if (!location.pathname.includes('txtbk_show_text.php')) return;

        let fileUrl = null;
        // まず PDFViewerApplication を試みる（PDF.js が使われている場合）
        try { fileUrl = window.PDFViewerApplication?.url || window.PDFViewerApplication?.baseUrl; } catch (_) {}
        // なければ #json-data から取得
        if (!fileUrl) {
            try {
                const jsonEl = document.getElementById('json-data');
                if (jsonEl) {
                    const config  = JSON.parse(jsonEl.textContent);
                    const textUrl = config.text_url || Object.values(config.text_urls || {})[0];
                    if (textUrl) {
                        const p = new URL(textUrl, location.href).searchParams;
                        const f = p.get('file') || '', c = p.get('contents_url') || '';
                        if (f && c) fileUrl = c + f;
                    }
                }
            } catch (_) {}
        }
        if (!fileUrl) return;

        e.preventDefault();
        e.stopImmediatePropagation();
        try { await wcDownload(fileUrl); }
        catch (_) { pdfBtn.click(); }
    }, true);

    // ── レポート設問の保存（ボタン） ─────────────────────────────────
    // 自分で「開始」を押してレポートの解答画面（dqstn_answer.php）が開いたとき、
    // 右下の「設問を保存」ボタンで設問・解答条件・説明文・添付ファイルをダウンロードする。
    // ファイル名は「{講義フォルダ}_レポート-{課題名}.md」。
    // ※ スクリプトから「開始」を押すことは絶対にしない（押すだけで解答日時が記録されるため）
    if (location.pathname.includes('dqstn_answer.php')) {
        const addSaveButton = () => {
            if (document.getElementById('wc-save-report') || !document.querySelector('[name="question_url"]')) return;
            const b = document.createElement('button');
            b.id = 'wc-save-report';
            b.type = 'button';
            b.textContent = '📝 設問を保存';
            b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;padding:10px 14px;border:none;border-radius:8px;background:#1a73e8;color:#fff;font-size:14px;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.3)';
            b.addEventListener('click', async () => {
                b.disabled = true; b.textContent = '保存中…';
                try { await saveReportQuestion(); b.textContent = '✅ 保存しました'; }
                catch (e) { console.warn('[WC] レポート設問の保存に失敗', e); b.textContent = '⚠ 保存に失敗'; }
                setTimeout(() => { b.disabled = false; b.textContent = '📝 設問を保存'; }, 3000);
            });
            (document.body || document.documentElement).appendChild(b);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addSaveButton);
        else addSaveButton();
    }

    async function saveReportQuestion() {
        // answer_form は table 内にあり、パーサによっては input が form の子孫にならないので name で直接探す
        const field = n => document.querySelector(`[name="${n}"]`)?.value || '';
        const questionUrl = field('question_url');
        if (!questionUrl) throw new Error('question_url が見つからない');

        let contentsId = null;
        try { contentsId = JSON.parse(document.getElementById('json-data').textContent).contents_id; } catch (_) {}

        const btn  = new URLSearchParams(field('button_url').split('?')[1] || '');
        const page    = Number(field('page') || btn.get('page') || 1);
        const endPage = Number(btn.get('end_page') || 1);
        const contentsName = btn.get('contents_name') || contentsId || 'レポート';
        const courseName   = btn.get('course_name') || '';

        const qParams = new URLSearchParams(questionUrl.split('?')[1] || '');
        const b64 = s => { try { return atob(s || ''); } catch (_) { return ''; } };
        const contentsUrl = b64(qParams.get('contents_url'));
        const courseId = contentsUrl.match(/\/course\/[a-f0-9]{2}\/([a-f0-9]{32})\//)?.[1] || null;

        // HTML → テキスト（改行・リンクは残す）
        const toText = root => {
            const clone = root.cloneNode(true);
            clone.querySelectorAll('script, style, textarea, input, select, button').forEach(n => n.remove());
            clone.querySelectorAll('a[href]').forEach(a => {
                const label = a.textContent.trim();
                const href = new URL(a.getAttribute('href'), location.href).href;
                a.replaceWith(label && label !== href ? `[${label}](${href})` : href);
            });
            clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
            clone.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6').forEach(el => el.append('\n'));
            return clone.textContent
                .replace(/ /g, ' ')
                .split('\n').map(l => l.trim()).join('\n')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        };

        // 添付ファイル候補（/webclass/data/course/... への直リンク、または loadit.php?file=...）
        const attachments = new Set();
        const collectAttachments = (doc, baseUrl) => {
            doc.querySelectorAll('a[href], iframe[src], frame[src], embed[src], object[data], img[src]').forEach(el => {
                const raw = el.getAttribute('href') || el.getAttribute('src') || el.getAttribute('data');
                if (!raw) return;
                const u = new URL(raw, baseUrl);
                if (u.pathname.includes('loadit.php') && u.searchParams.get('file')) {
                    attachments.add(new URL(u.searchParams.get('file'), location.origin).href);
                } else if (/\/webclass\/data\/course\//.test(u.pathname) && !/\.(png|jpe?g|gif|svg)$/i.test(u.pathname)) {
                    attachments.add(u.href);
                }
            });
        };

        // 設問ページ（フレームセットなら1階層だけ中も見る）
        const fetchDoc = async url => {
            const r = await fetch(url, { credentials: 'same-origin' });
            return new DOMParser().parseFromString(await r.text(), 'text/html');
        };
        const qUrl = new URL(questionUrl, location.href).href;
        const qDoc = await fetchDoc(qUrl);
        collectAttachments(qDoc, qUrl);
        let questionText = qDoc.body ? toText(qDoc.body) : '';
        for (const fr of qDoc.querySelectorAll('frame[src], iframe[src]')) {
            const src = new URL(fr.getAttribute('src'), qUrl);
            if (src.pathname.includes('loadit.php')) continue;
            const sub = await fetchDoc(src.href);
            collectAttachments(sub, src.href);
            if (sub.body) questionText += '\n' + toText(sub.body);
        }
        questionText = questionText.trim();

        // 字数制限などの解答条件（解答画面側に出ている）
        const conditions = [...document.querySelectorAll('.qstnoptions .blue_moji, .qstnoptions .hint')]
            .map(el => el.textContent.replace(/ /g, ' ').trim()).filter(Boolean);
        if (!conditions.length) {
            const lines = (document.body?.innerText || document.body?.textContent || '').split('\n')
                .map(l => l.replace(/ /g, ' ').trim())
                .filter(l => l.length < 200 && /字数制限|最小\s*\d+\s*文字|最大\s*\d+\s*文字|ファイル形式|拡張子/.test(l));
            conditions.push(...new Set(lines));
        }

        // 「開始」前の説明文と利用可能期間（GET で読むだけ）
        let info = '', period = '';
        if (contentsId) {
            try {
                const infoDoc = await fetchDoc(`/webclass/show_info.php?set_contents_id=${contentsId}&language=JAPANESE`);
                const td = infoDoc.querySelector('#ContentInfo td');
                if (td) {
                    const t = toText(td);
                    const m = t.match(/¤?\s*利用可能時間\s*\[([^\]]*)\]/);
                    period = m ? m[1].trim() : '';
                    info = t.replace(/¤?\s*利用可能時間\s*\[[^\]]*\]/g, '').trim();
                }
            } catch (_) {}
        }

        const pageSuffix = endPage > 1 ? `-p${page}` : '';
        const folder = courseId ? COURSE_FOLDER_MAP[courseId] : null;
        const base = ((folder ? folder + '_' : '') + `レポート-${contentsName}${pageSuffix}`)
            .replace(/[/\\:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
        const now = new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
        const fileParam = b64(qParams.get('file'));
        const md = [
            `# ${contentsName}${endPage > 1 ? `（${page}/${endPage}ページ）` : ''}`,
            '',
            `- 講義: ${courseName}`,
            ...(period ? [`- 利用可能期間: ${period}`] : []),
            ...(attachments.size ? [`- 添付: ${attachments.size}件（同じ名前の .pdf 等で保存）`] : []),
            ...(fileParam && !attachments.size ? [`- 添付: ${fileParam}（自動取得できず。WebClass で確認）`] : []),
            `- 保存: ${now}`,
            '',
            ...(info ? ['## 説明', '', info, ''] : []),
            '## 設問', '', questionText || '（設問の文章なし）', '',
            ...(conditions.length ? ['## 解答条件', '', ...conditions.map(c => `- ${c}`), ''] : []),
        ].join('\n');

        const saveBlob = (blob, name) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = name;
            const container = document.body || document.documentElement;
            container.appendChild(a); a.click(); container.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        };
        saveBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);

        const list = [...attachments];
        for (const [i, url] of list.entries()) {
            const ext = (decodeURIComponent(url.split('?')[0]).match(/\.([a-z0-9]+)$/i)?.[1] || 'pdf').toLowerCase();
            const resp = await fetch(url, { credentials: 'include' });
            if (!resp.ok) continue;
            saveBlob(await resp.blob(), `${base}${list.length > 1 ? `-${i + 1}` : ''}.${ext}`);
        }
        console.log(`[WC] レポート設問を保存: ${base}`);
    }

    // コースページから courseId を保存
    const coursePageMatch = location.pathname.match(/\/course\.php\/([a-f0-9]+)\//);
    if (coursePageMatch) {
        localStorage.setItem('wc-current-course', coursePageMatch[1]);
    }

    // ── PDFパスワード処理 ────────────────────────────────────────────
    ;(function () {
        const PDF_PASS_KEY = 'wc-pdf-passwords';
        const PDF_OVER_KEY = 'wc-pdf-overrides';
        const loadPdfPasswords = () => { try { return JSON.parse(localStorage.getItem(PDF_PASS_KEY) || '{}'); } catch { return {}; } };
        const loadPdfOverrides = () => { try { return JSON.parse(localStorage.getItem(PDF_OVER_KEY) || '{}'); } catch { return {}; } };

        const contentsId = (location.search.match(/[?&](?:set_)?contents_id=([a-f0-9]+)/) || [])[1] || null;
        const courseId   = localStorage.getItem('wc-current-course');

        let isPasswordProtected = false;
        let listenersAttached   = false;
        let autoFilled          = false;
        let lastEnteredPassword = null;

        const getAutoPassword = () => (contentsId && loadPdfOverrides()[contentsId]) || (courseId && loadPdfPasswords()[courseId]) || '';

        const showSavePrompt = password => {
            if (!contentsId) return;
            const banner = document.createElement('div');
            banner.style.cssText = 'position:fixed;bottom:16px;right:16px;background:#333;color:#fff;padding:10px 14px;border-radius:6px;font-size:12px;z-index:99999;display:flex;gap:8px;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.3);';
            const msg = document.createElement('span');
            msg.textContent = 'このPDFのパスワードを保存しますか？';
            const saveBtn = document.createElement('button');
            saveBtn.textContent = '保存';
            saveBtn.style.cssText = 'padding:2px 8px;border:1px solid #fff;background:none;color:#fff;border-radius:3px;cursor:pointer;font-size:11px;';
            const skipBtn = document.createElement('button');
            skipBtn.textContent = 'いいえ';
            skipBtn.style.cssText = 'padding:2px 8px;border:none;background:none;color:#aaa;cursor:pointer;font-size:11px;';
            saveBtn.addEventListener('click', () => {
                const ov = loadPdfOverrides();
                ov[contentsId] = password;
                localStorage.setItem(PDF_OVER_KEY, JSON.stringify(ov));
                banner.remove();
            });
            skipBtn.addEventListener('click', () => banner.remove());
            banner.appendChild(msg);
            banner.appendChild(saveBtn);
            banner.appendChild(skipBtn);
            document.body.appendChild(banner);
            setTimeout(() => banner.remove(), 12000);
        };

        const isVisible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

        const isPdfLoaded = () => {
            try {
                if (window.PDFViewerApplication?.pdfDocument) return true;
            } catch (_) {}
            return !!document.querySelector('#viewer .page[data-loaded="true"], #viewer .page canvas, .pdfViewer .page canvas');
        };

        const revealPasswordDialog = () => {
            const input     = document.getElementById('password');
            const submitBtn = document.getElementById('passwordSubmit');
            if (!input || !submitBtn) return false;

            [
                document.getElementById('passwordOverlay'),
                document.getElementById('overlayContainer'),
                input.closest('dialog'),
                input.closest('[role="dialog"]'),
                input.closest('.dialog'),
            ].filter(Boolean).forEach(el => {
                el.hidden = false;
                el.classList.remove('hidden');
                if (el.style.display === 'none') el.style.display = '';
                if (el.style.visibility === 'hidden') el.style.visibility = '';
                if (el instanceof HTMLDialogElement && !el.open) {
                    try { el.showModal(); } catch (_) { el.setAttribute('open', ''); }
                }
            });

            input.disabled = false;
            submitBtn.disabled = false;
            input.value = '';
            input.placeholder = 'PDFのパスワードを入力';
            setTimeout(() => input.focus(), 0);
            return isVisible(input);
        };

        const checkPasswordDialog = () => {
            const input     = document.getElementById('password');
            const submitBtn = document.getElementById('passwordSubmit');
            const cancelBtn = document.getElementById('passwordCancel');
            if (!input || !submitBtn || !isVisible(input)) return;

            isPasswordProtected = true;

            if (!listenersAttached) {
                listenersAttached = true;
                let cancelled = false;
                cancelBtn?.addEventListener('click', () => { cancelled = true; });
                submitBtn.addEventListener('click', () => { lastEnteredPassword = input.value; cancelled = false; });

                new MutationObserver(() => {
                    if (!isVisible(input) && !cancelled && lastEnteredPassword) {
                        const autoPass = (contentsId && loadPdfOverrides()[contentsId]) || (courseId && loadPdfPasswords()[courseId]);
                        if (lastEnteredPassword !== autoPass) showSavePrompt(lastEnteredPassword);
                        cancelled = false;
                        lastEnteredPassword = null;
                    }
                }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
            }

            if (!autoFilled) {
                autoFilled = true;
                const autoPassword = getAutoPassword();
                if (autoPassword) {
                    input.value = autoPassword;
                    submitBtn.click();
                    setTimeout(() => {
                        if (!isPdfLoaded() && !isVisible(input)) revealPasswordDialog();
                    }, 1200);
                }
            }
        };

        new MutationObserver(checkPasswordDialog).observe(document.documentElement, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'],
        });
        checkPasswordDialog();
    })();

    // ── 未提出課題一覧をサイドバーに表示 ────────────────────────────
    // iframe内では動かない（無限ループ防止）
    if (window.self !== window.top) return;
    if (location.pathname.includes('/login.php')) return;

    (async () => {
        const API = '/webclass/ip_mods.php/plugin/score_summary_table';
        const dashboardUrl = `${API}/dashboard`;
        const OVERRIDE_KEY = 'wc-deadline-overrides';
        const RULES_KEY    = 'wc-deadline-rules';
        const HIDDEN_KEY   = 'wc-hidden-items';

        const fmt = d => {
            const m = d.getMonth() + 1;
            const day = d.getDate();
            const h = String(d.getHours()).padStart(2, '0');
            const min = String(d.getMinutes()).padStart(2, '0');
            return `${m}/${day} ${h}:${min}`;
        };

        const toInputVal = d => {
            const p = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
        };

        const ANNOUNCE_URL  = 'https://gist.githubusercontent.com/SHUNOI7/b5b36b026e7e4bfa7a77c02819bfb237/raw/gistfile1.txt';
        const ANNOUNCE_KEY  = 'wc-announcement';

        const loadOverrides     = () => { try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY)       || '{}'); } catch { return {}; } };
        const loadRules         = () => { try { return JSON.parse(localStorage.getItem(RULES_KEY)          || '{}'); } catch { return {}; } };
        const loadAnnounceState = () => { try { return JSON.parse(localStorage.getItem(ANNOUNCE_KEY)       || '{}'); } catch { return {}; } };
        const loadHidden        = () => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY)         || '[]'); } catch { return []; } };
        const saveHidden        = arr => { localStorage.setItem(HIDDEN_KEY, JSON.stringify(arr)); syncSettingsDebounced(); };
        const loadRestored      = () => { try { return new Set(JSON.parse(localStorage.getItem(RESTORED_KEY) || '[]')); } catch { return new Set(); } };
        const saveRestored      = set => { localStorage.setItem(RESTORED_KEY, JSON.stringify([...set])); syncSettingsDebounced(); };

        const GAS_SETTINGS  = 'https://script.google.com/macros/s/AKfycbyWmwlscAtSUgjNVExXFzgecdKGa6f0VAUFxoPLJAj5hV9Mf27ziPe8n5Qvtd6bglIb/exec';
        const WC_USER_KEY   = 'wc-gas-user-key';
        const getWcUser     = () => document.querySelector('a[title="アカウントメニュー"] > span')?.textContent?.trim() || '';

        const getOrRegister = async user => {
            let key = localStorage.getItem(WC_USER_KEY + '_' + user);
            if (key) return key;
            const res = await fetch(`${GAS_SETTINGS}?action=register&user=${encodeURIComponent(user)}`);
            const data = res.ok ? await res.json() : null;
            if (data?.user_key) {
                localStorage.setItem(WC_USER_KEY + '_' + user, data.user_key);
                return data.user_key;
            }
            return null;
        };

        const pullSettings = async userKey => {
            const res = await fetch(`${GAS_SETTINGS}?action=get_settings&user_key=${encodeURIComponent(userKey)}`);
            if (!res.ok) return;
            const data = await res.json();
            if (!data) return;
            localStorage.setItem(OVERRIDE_KEY,  JSON.stringify(data.overrides ?? {}));
            localStorage.setItem(RULES_KEY,     JSON.stringify(data.rules    ?? {}));
            localStorage.setItem(HIDDEN_KEY,    JSON.stringify(data.hidden   ?? []));
            localStorage.setItem(RESTORED_KEY,  JSON.stringify(data.restored ?? []));
        };

        let syncTimer = null;
        const syncSettingsDebounced = () => {
            clearTimeout(syncTimer);
            syncTimer = setTimeout(async () => {
                const user = getWcUser();
                if (!user) return;
                const userKey = await getOrRegister(user);
                if (!userKey) return;
                const params = new URLSearchParams({
                    action:    'save_settings',
                    user_key:  userKey,
                    overrides: localStorage.getItem(OVERRIDE_KEY)  || '{}',
                    rules:     localStorage.getItem(RULES_KEY)     || '{}',
                    hidden:    localStorage.getItem(HIDDEN_KEY)    || '[]',
                    restored:  localStorage.getItem(RESTORED_KEY)  || '[]',
                });
                fetch(`${GAS_SETTINGS}?${params}`, { mode: 'no-cors' }).catch(() => {});
            }, 1500);
        };

        // ページ読み込み時に登録＆pull（セッション1回）
        if (!sessionStorage.getItem('wc-settings-pulled')) {
            sessionStorage.setItem('wc-settings-pulled', '1');
            const doInitSync = async () => {
                const user = getWcUser();
                if (!user) return false;
                const userKey = await getOrRegister(user);
                if (userKey) await pullSettings(userKey);
                return true;
            };
            const tryInit = async () => { if (!await doInitSync()) {
                const obs = new MutationObserver(async () => { if (await doInitSync()) obs.disconnect(); });
                obs.observe(document.documentElement, { childList: true, subtree: true });
            }};
            tryInit();
        }

        const loadPdfPasswords  = () => { try { return JSON.parse(localStorage.getItem('wc-pdf-passwords') || '{}'); } catch { return {}; } };

        const COURSE_CACHE_PFX  = 'wc-unread-course-';
        const VIEWED_KEY_PFX    = 'wc-viewed-course-';
        const RESTORED_KEY      = 'wc-restored-items';
        const UNREAD_CACHE_TTL  = 5 * 60 * 1000;
        const EXCLUDED_CATS     = new Set();
        const MATERIAL_ACS      = document.querySelector('a[href*="acs_="]')?.href?.match(/acs_=([a-f0-9]+)/);
        const materialAcs       = MATERIAL_ACS ? '?acs_=' + MATERIAL_ACS[1] : '';

        // WebClassは#plugin-links内部をJSON経由でJSレンダリングするようになり、
        // 中の.side-block-outer等が実行タイミングによって消える／差し替わるため、
        // #plugin-links / #View-0 の「外」に自前の固定マウント先を1つ作って使う。
        const getExtRoot = () => {
            let root = document.getElementById('wc-ext-sidebar');
            if (root) return root;
            const anchor = document.querySelector('#plugin-links, #View-0');
            if (!anchor) return null;
            root = document.createElement('div');
            root.id = 'wc-ext-sidebar';
            anchor.insertAdjacentElement('afterend', root);
            return root;
        };

        // ended: true = 前期で終わった科目。未読の資料の確認・表示から外す（課題の取得は index で対応しているので配列からは消さない）
        const COURSES_2Y = [
            { id: '8d5215783015764ce951cc9024a8efa9', name: '分子生物学'       , ended: true },
            { id: 'fdc0989de1e818adafa59ccf8f40c39a', name: '分子遺伝学'       , ended: true },
            { id: '3c58a2eebd8d277e8a23660cba8607f2', name: '医学と研究'       },
            { id: '38a9d09f451ee1cb82f6c6770d88ca9d', name: '医学・医療と社会'  },
            { id: '14f26982e6d4628008ca1272a3a3cfcd', name: '医用化学Ⅱ'       , ended: true },
            { id: '1af3888f3b4f25f3c99c6d09ca8bdbf7', name: '医療倫理学'       },
            { id: '9b3e1287ccdd818baae60be6ec73c9c1', name: '患者との出会い'    },
            { id: '19e2e404088da5a87f17b10be54392ce', name: '早期医学実習Ⅱ'   },
            { id: '49f9ee1ac60effa5895a47682fb6198e', name: '生化学'           },
            { id: '235d2308e5452e1b8e1cbcd801b9d6e2', name: '生理学Ⅱ'        },
            { id: '6d5e784a3c6676d64fae08ec8417ae70', name: '生理学Ⅰ'        , ended: true },
            { id: '06b305e2e2aefec207ec25f0bf93018e', name: '細胞生物学'       , ended: true },
            { id: '28e51271a617bb1de7d40b2472c43118', name: '行動科学'         , ended: true },
            { id: '6b114e2b135f7aac169bc428f00951aa', name: '解剖学Ⅱ'        },
            { id: 'aea2184cf7cd67f5ea205f70e8a9a8ab', name: '解剖学Ⅰ'        },
        ];

        let cachedResults      = null;
        let cachedAnnouncement = null;
        const loadedMaterialCourses = new Set();
        const materialScan = { done: 0, total: 0, current: '', last: '', active: false };

        // ── 未読資料：コースページ訪問時にdocumentを直接パースしてキャッシュ ──
        const parseAndCacheCourse = (doc, courseId, courseName) => {
            const now = new Date();
            const items = [];
            const toISO = s => s.replace(/(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/, '$1-$2-$3T$4:$5');
            const extractDateRange = el => {
                const detailItems = [...el.querySelectorAll('.cm-contentsList_contentDetailListItem, .cl-contentsList_contentDetailListItem')];
                const periodRow = detailItems.find(row => /利用可能期間/.test(row.textContent || ''));
                const sourceText = periodRow?.textContent || el.textContent || '';
                const dates = sourceText.match(/(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2})/g);
                if (!dates || dates.length < 2) return null;
                return {
                    startDate: new Date(toISO(dates[0])),
                    endDate: new Date(toISO(dates[1])),
                };
            };
            doc.querySelectorAll('div.cl-contentsList_content').forEach(el => {
                const category = el.querySelector('.cl-contentsList_categoryLabel')?.textContent?.trim() || '';
                if (EXCLUDED_CATS.has(category)) return;
                if ([...el.querySelectorAll('a')].some(a => /利用回数/.test(a.textContent))) return;
                const range = extractDateRange(el);
                const startDate = range?.startDate || null;
                const endDate = range?.endDate || null;
                if (startDate && endDate && (now < startDate || now > endDate)) return;
                const titleEl = el.querySelector('h4 a[href*="set_contents_id"], h4 a[href*="/contents/"], h4 a');
                if (!titleEl) return;
                items.push({
                    title:      titleEl.textContent.trim(),
                    href:       titleEl.getAttribute('href'),
                    category,
                    startDate:  startDate ? startDate.toISOString() : null,
                    endDate:    endDate ? endDate.toISOString() : null,
                    courseName,
                });
            });
            try { localStorage.setItem(COURSE_CACHE_PFX + courseId, JSON.stringify({ ts: Date.now(), items })); } catch (_) {}
            return items;
        };

        // 現在コースページにいる場合はすぐパース
        const coursePathMatch = location.pathname.match(/\/course\.php\/([a-f0-9]+)\//);
        if (coursePathMatch) {
            const cid = coursePathMatch[1];
            const course = COURSES_2Y.find(c => c.id === cid);
            if (course) parseAndCacheCourse(document, cid, course.name);
        }

        // ダッシュボード表示用：全コースのキャッシュを集計
        const coursePageHref = courseId => `/webclass/course.php/${courseId}/login${materialAcs}`;
        const courseListHref = courseId => document
            .querySelector(`.course-title a[href*="/webclass/course.php/${courseId}/login"]`)
            ?.getAttribute('href') || '';
        const courseFrameHref = courseId => courseListHref(courseId);
        const isCourseListPage = () => COURSES_2Y.some(course => courseListHref(course.id));
        if (!isCourseListPage()) return;

        const displayCategory = category => ({
            Question: '自習',
            Material: '資料',
            Forum: '掲示板',
            Questionnaire: 'アンケート',
        }[category] || category || '');

        const getCachedUnreadMaterials = now => COURSES_2Y.filter(c => !c.ended).flatMap(c => {
            try {
                const cached = JSON.parse(localStorage.getItem(COURSE_CACHE_PFX + c.id) || 'null');
                if (!cached || now - cached.ts > UNREAD_CACHE_TTL) return [];
                return cached.items.map(item => ({
                    ...item,
                    courseId: c.id,
                    href: coursePageHref(c.id),
                }));
            } catch (_) { return []; }
        });

        const getApiUnreadMaterials = now => {
            if (!cachedResults) return [];
            return cachedResults.flatMap((courseItems, i) => {
                if (!Array.isArray(courseItems)) return [];
                const course = COURSES_2Y[i];
                if (!course || course.ended) return [];
                return courseItems.filter(item => {
                    if (!item.start_date || !item.end_date) return false;
                    const startDate = new Date(item.start_date);
                    const endDate = new Date(item.end_date);
                    if (now < startDate.getTime() || now > endDate.getTime()) return false;
                    if (item.hidden_content) return false;
                    if (Array.isArray(item.scores) && item.scores.some(s => s.answer_datetime !== null)) return false;
                    return true;
                }).map(item => ({
                    courseId: course.id,
                    courseName: course.name,
                    title: item.contents_name,
                    href: coursePageHref(course.id),
                    category: displayCategory(item.contents_kind),
                    startDate: new Date(item.start_date).toISOString(),
                }));
            });
        };

        // 未確認資料一覧から除外するカテゴリ（自習・課題系）
        const MATERIAL_EXCLUDED_CATS = new Set(['自習', '課題', 'レポート', 'Report', 'Quiz', 'クイズ']);

        const getUnreadMaterials = () => {
            const now = Date.now();
            const seen = new Set();
            return [...getApiUnreadMaterials(now), ...getCachedUnreadMaterials(now)]
                .filter(item => {
                    const key = `${item.courseId}:${item.title}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    if (MATERIAL_EXCLUDED_CATS.has(item.category)) return false;
                    return true;
                })
                .sort((a, b) => {
                    const at = a.startDate ? new Date(a.startDate).getTime() : Number.POSITIVE_INFINITY;
                    const bt = b.startDate ? new Date(b.startDate).getTime() : Number.POSITIVE_INFINITY;
                    return at - bt;
                });
        };

        const fetchCourseDocument = async course => {
            const href = courseFrameHref(course.id);
            if (!href) return { items: [], loaded: false };
            const fetchWithTimeout = (url, options = {}, timeoutMs = 900) => {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
                return fetch(url, { ...options, signal: controller.signal })
                    .finally(() => clearTimeout(timeoutId));
            };
            try {
                const response = await fetchWithTimeout(href, {
                    credentials: 'same-origin',
                    cache: 'no-store',
                });
                if (new URL(response.url, location.origin).pathname.includes('/login.php')) {
                    return { items: [], loaded: false };
                }
                const html = await response.text();
                const doc = new DOMParser().parseFromString(html, 'text/html');
                if (!doc.querySelector(`a[href*="/webclass/course.php/${course.id}/logout"], a.course-name[href*="/webclass/course.php/${course.id}/"]`)) {
                    return { items: [], loaded: false };
                }
                const items = parseAndCacheCourse(doc, course.id, course.name);
                const exitHref = doc.querySelector(`a[href*="/webclass/course.php/${course.id}/logout"]`)?.getAttribute('href');
                if (exitHref) {
                    await fetchWithTimeout(new URL(exitHref, location.origin).href, {
                        credentials: 'same-origin',
                        cache: 'no-store',
                    }, 700).catch(() => null);
                }
                return { items, loaded: true };
            } catch (_) {
                return { items: [], loaded: false };
            }
        };

        const loadCourseInFrame = (course, timeoutMs = 1000) => new Promise(resolve => {
            const iframe = document.createElement('iframe');
            let done = false;
            let parsedItems = null;
            let phase = 'course';
            let intervalId = null;
            let timeoutId = null;
            const isCourseDocument = doc => !!doc.querySelector(
                `a[href*="/webclass/course.php/${course.id}/logout"], a.course-name[href*="/webclass/course.php/${course.id}/"]`
            );
            const finish = (items, loaded = false) => {
                if (done) return;
                done = true;
                if (intervalId) clearInterval(intervalId);
                if (timeoutId) clearTimeout(timeoutId);
                iframe.onload = null;
                iframe.remove();
                resolve({ items: items || [], loaded });
            };
            iframe.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;border:0;opacity:0;pointer-events:none;';
            const checkFrame = () => {
                try {
                    const path = iframe.contentWindow.location.pathname;
                    if (path.includes('/login.php')) return finish([]);
                    const doc = iframe.contentDocument;
                    if (!doc) return;
                    if (phase === 'exit') return finish(parsedItems, true);
                    if (doc.querySelector('div.cl-contentsList_content') || (doc.readyState !== 'loading' && isCourseDocument(doc))) {
                        parsedItems = parseAndCacheCourse(doc, course.id, course.name);
                        const exitHref = doc.querySelector(`a[href*="/webclass/course.php/${course.id}/logout"]`)?.getAttribute('href');
                        if (exitHref) {
                            phase = 'exit';
                            iframe.src = new URL(exitHref, location.origin).href;
                            setTimeout(() => finish(parsedItems, true), 250);
                            return;
                        }
                        finish(parsedItems, true);
                        return;
                    }
                } catch (_) {
                    finish([]);
                }
            };
            iframe.onload = checkFrame;
            document.body.appendChild(iframe);
            const href = courseFrameHref(course.id);
            if (!href) return finish([]);
            intervalId = setInterval(checkFrame, 50);
            timeoutId = setTimeout(() => finish([]), timeoutMs);
            iframe.src = href;
        });

        const loadCourse = async (course, timeoutMs = 1000) => {
            const fetched = await fetchCourseDocument(course);
            if (fetched.loaded) return fetched;
            return loadCourseInFrame(course, timeoutMs);
        };

        const fetchMissingCourseMaterials = async () => {
            if (!cachedResults || materialScan.active) return;
            const targets = COURSES_2Y.map((course, index) => ({ course, index })).filter(({ course }) => !course.ended);
            materialScan.total = targets.length;
            materialScan.done = 0;
            materialScan.current = '';
            materialScan.last = '';
            materialScan.active = true;
            renderUnreadMaterials(getUnreadMaterials());
            const retryTargets = [];
            for (const { course, index } of targets) {
                materialScan.current = course.name;
                materialScan.last = '';
                renderUnreadMaterials(getUnreadMaterials());
                const { items, loaded } = await loadCourse(course);
                if (loaded) loadedMaterialCourses.add(course.id);
                materialScan.done += 1;
                materialScan.last = loaded ? `${course.name}: ${items.length}件` : `${course.name}: 未確認`;
                renderUnreadMaterials(getUnreadMaterials());
                if (!loaded) retryTargets.push({ course, index });
            }
            materialScan.total += retryTargets.length;
            for (const { course, index } of retryTargets) {
                materialScan.current = `再確認: ${course.name}`;
                materialScan.last = '';
                renderUnreadMaterials(getUnreadMaterials());
                const { items, loaded } = await loadCourse(course, 3000);
                if (loaded) loadedMaterialCourses.add(course.id);
                materialScan.done += 1;
                materialScan.last = loaded ? `再確認 ${course.name}: ${items.length}件` : `再確認 ${course.name}: 未確認`;
                renderUnreadMaterials(getUnreadMaterials());
            }
            materialScan.current = '';
            materialScan.active = false;
            renderUnreadMaterials(getUnreadMaterials());
        };

        const renderUnreadMaterials = items => {
            if (!items) return;
            document.querySelectorAll('.wc-unread-material-section').forEach(section => section.remove());
            const extRoot = getExtRoot();
            if (extRoot) (() => {
                const section = document.createElement('div');
                section.className = 'side-block-outer wc-unread-material-section';
                const sideBlock = document.createElement('div');
                sideBlock.className = 'side-block';

                let collapsed = false;
                const header = document.createElement('h4');
                header.className = 'side-block-title';
                header.style.cssText = 'display:flex;align-items:center;cursor:pointer;user-select:none;';
                const headerLabel = document.createElement('span');
                headerLabel.style.cssText = 'flex:1;';
                headerLabel.textContent = items.length > 0 ? `未読の資料 (${items.length})` : '未読の資料';
                const arrow = document.createElement('span');
                arrow.style.cssText = 'font-size:10px;color:#aaa;';
                arrow.textContent = '▲';
                header.appendChild(headerLabel);
                header.appendChild(arrow);

                const listEl = document.createElement('div');
                listEl.className = 'side-block-content wc-unread-material-content';
                listEl.style.cssText = 'padding:0;';
                header.addEventListener('click', () => {
                    collapsed = !collapsed;
                    listEl.style.display = collapsed ? 'none' : '';
                    arrow.textContent = collapsed ? '▼' : '▲';
                });

                const ul = document.createElement('ul');
                ul.style.cssText = 'list-style:none;margin:0;padding:0;';
                const actionLi = document.createElement('li');
                actionLi.style.cssText = 'padding:6px 8px;border-bottom:1px solid #eee;background:#fafafa;';
                const scanBtn = document.createElement('button');
                scanBtn.type = 'button';
                scanBtn.textContent = materialScan.active ? '確認中...' : '全授業を確認';
                scanBtn.disabled = materialScan.active;
                scanBtn.style.cssText = 'font-size:11px;padding:3px 8px;border:1px solid #999;border-radius:3px;background:#fff;color:#333;cursor:pointer;';
                scanBtn.addEventListener('click', () => {
                    if (materialScan.active) return;
                    fetchMissingCourseMaterials();
                });
                actionLi.appendChild(scanBtn);
                ul.appendChild(actionLi);
                if (materialScan.active || materialScan.done > 0) {
                    const li = document.createElement('li');
                    li.style.cssText = 'padding:6px 8px;font-size:11px;color:#777;background:#fafafa;border-bottom:1px solid #eee;';
                    const status = materialScan.active ? '確認中' : '確認完了';
                    const current = materialScan.current ? ` / 現在: ${materialScan.current}` : '';
                    const last = materialScan.last ? ` / 前回: ${materialScan.last}` : '';
                    li.textContent = `${status}: ${materialScan.done}/${materialScan.total}${current}${last}`;
                    ul.appendChild(li);
                }
                if (items.length === 0) {
                    const li = document.createElement('li');
                    li.style.cssText = 'padding:6px 8px;font-size:11px;color:#aaa;';
                    li.textContent = 'すべて閲覧済みです';
                    ul.appendChild(li);
                }
                const itemsUl = document.createElement('ul');
                itemsUl.style.cssText = 'list-style:none;margin:0;padding:0;max-height:280px;overflow-y:auto;';
                items.forEach(item => {
                    const li = document.createElement('li');
                    li.style.cssText = 'padding:5px 6px;border-bottom:1px solid #f0f0f0;';

                    const courseDiv = document.createElement('div');
                    courseDiv.style.cssText = 'font-size:10px;color:#999;';
                    courseDiv.textContent = item.courseName;

                    const titleDiv = document.createElement('div');
                    titleDiv.style.cssText = 'font-size:12px;font-weight:bold;line-height:1.4;';
                    const link = document.createElement('a');
                    link.href = item.href;
                    link.textContent = item.title;
                    link.style.cssText = 'text-decoration:none;color:#333;';
                    titleDiv.appendChild(link);

                    const metaDiv = document.createElement('div');
                    metaDiv.style.cssText = 'font-size:10px;color:#888;display:flex;gap:4px;flex-wrap:wrap;margin-top:1px;';
                    if (item.category) {
                        const cat = document.createElement('span');
                        cat.textContent = item.category;
                        cat.style.cssText = 'background:#eee;padding:0 3px;border-radius:2px;';
                        metaDiv.appendChild(cat);
                    }
                    if (item.startDate) {
                        const dateEl = document.createElement('span');
                        const d = new Date(item.startDate);
                        dateEl.textContent = `公開 ${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
                        metaDiv.appendChild(dateEl);
                    }

                    li.appendChild(courseDiv);
                    li.appendChild(titleDiv);
                    li.appendChild(metaDiv);
                    itemsUl.appendChild(li);
                });

                listEl.appendChild(ul);
                if (items.length > 0) listEl.appendChild(itemsUl);
                sideBlock.appendChild(header);
                sideBlock.appendChild(listEl);
                section.appendChild(sideBlock);
                extRoot.appendChild(section);
            })();
        };

        const buildPending = (overrides, rules, now) => {
            const hidden   = new Set(loadHidden());
            const restored = loadRestored();
            const items = [];
            cachedResults.forEach((courseItems, i) => {
                if (!Array.isArray(courseItems)) return;
                courseItems.forEach(item => {
                    if (!item.end_date) return;
                    const systemDeadline = new Date(item.end_date);
                    const startDate = item.start_date ? new Date(item.start_date) : null;
                    const itemKey = `${COURSES_2Y[i].id}:${item.contents_name}`;
                    const overrideStr = overrides[itemKey];
                    const ruleDays = rules[COURSES_2Y[i].id];

                    let deadline, isOverridden = false, isRuled = false;
                    if (overrideStr) {
                        deadline = new Date(overrideStr);
                        isOverridden = true;
                    } else if (ruleDays != null && startDate) {
                        deadline = new Date(startDate.getTime() + ruleDays * 86400000);
                        isRuled = true;
                    } else {
                        deadline = systemDeadline;
                    }

                    const submitted  = item.scores && item.scores.some(s => s.answer_datetime !== null);
                    const isRestored = restored.has(itemKey);
                    if (submitted && !isRestored) return;
                    if (hidden.has(itemKey)) return;
                    const isFuture = !!(startDate && now < startDate);
                    const isExpired = deadline < now;
                    items.push({
                        courseId: COURSES_2Y[i].id,
                        courseName: COURSES_2Y[i].name,
                        name: item.contents_name,
                        deadline,
                        startDate,
                        systemDeadline,
                        itemKey,
                        isOverridden,
                        isRuled,
                        isFuture,
                        isExpired,
                        isRestored,
                    });
                });
            });
            return items.sort((a, b) => {
                if (a.isExpired !== b.isExpired) return a.isExpired ? -1 : 1;
                return a.deadline - b.deadline;
            });
        };

        const renderAnnouncement = () => {
            document.querySelectorAll('.wc-announcement').forEach(el => el.remove());
            if (!cachedAnnouncement || !cachedAnnouncement.message) return;

            const msg = cachedAnnouncement.message;
            const state = loadAnnounceState();
            if (state.seenMessage !== msg) {
                state.seenMessage = msg;
                state.minimized = false;
                localStorage.setItem(ANNOUNCE_KEY, JSON.stringify(state));
            }

            const extRoot = getExtRoot();
            if (extRoot) (() => {
                const block = document.createElement('div');
                block.className = 'wc-announcement';

                if (state.minimized) {
                    block.style.cssText = 'background:#f0f0f0;cursor:pointer;border-bottom:1px solid #ddd;margin-bottom:6px;border-radius:4px;';
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex;align-items:center;padding:4px 8px;';
                    const lbl = document.createElement('span');
                    lbl.style.cssText = 'flex:1;font-size:11px;color:#666;';
                    lbl.textContent = '📢 お知らせ';
                    const arrow = document.createElement('span');
                    arrow.style.cssText = 'font-size:10px;color:#aaa;';
                    arrow.textContent = '▼';
                    row.appendChild(lbl);
                    row.appendChild(arrow);
                    block.appendChild(row);
                    block.addEventListener('click', () => {
                        state.minimized = false;
                        localStorage.setItem(ANNOUNCE_KEY, JSON.stringify(state));
                        renderAnnouncement();
                    });
                } else {
                    block.style.cssText = 'background:#333;border-radius:4px;margin-bottom:6px;';
                    const inner = document.createElement('div');
                    inner.style.cssText = 'padding:7px 28px 7px 10px;position:relative;font-size:12px;color:#fff;line-height:1.5;white-space:pre-wrap;word-break:break-all;';
                    inner.textContent = msg;
                    const minBtn = document.createElement('button');
                    minBtn.textContent = '▲';
                    minBtn.title = '最小化';
                    minBtn.style.cssText = 'position:absolute;top:5px;right:7px;background:none;border:none;color:#aaa;cursor:pointer;font-size:10px;padding:0;line-height:1;';
                    minBtn.addEventListener('click', () => {
                        state.minimized = true;
                        localStorage.setItem(ANNOUNCE_KEY, JSON.stringify(state));
                        renderAnnouncement();
                    });
                    inner.appendChild(minBtn);
                    block.appendChild(inner);
                }

                extRoot.insertBefore(block, extRoot.firstChild);
            })();
        };

        const refresh = () => {
            const now = new Date();
            renderSidebar(buildPending(loadOverrides(), loadRules(), now), now);
            renderUnreadMaterials(getUnreadMaterials());
        };

        const getAssignmentSidebarContents = () => {
            const extRoot = getExtRoot();
            if (!extRoot) return [];
            let outer = extRoot.querySelector('.wc-assignment-outer');
            if (!outer) {
                outer = document.createElement('div');
                outer.className = 'side-block-outer wc-assignment-outer';
                const sideBlock = document.createElement('div');
                sideBlock.className = 'side-block';
                const content = document.createElement('div');
                content.className = 'side-block-content';
                sideBlock.appendChild(content);
                outer.appendChild(sideBlock);
                extRoot.appendChild(outer);
            }
            return [outer.querySelector('.side-block-content')];
        };

        const renderSidebar = (pending, now) => {
            getAssignmentSidebarContents().forEach(el => {
                el.classList.add('wc-assignment-sidebar');
                el.innerHTML = '';

                // ── ヘッダー ──
                const header = document.createElement('div');
                header.style.cssText = 'padding:4px 6px;border-bottom:1px solid #eee;display:flex;align-items:center;';
                header.innerHTML = `<a href="${dashboardUrl}" class="showInIframeButton" style="font-size:12px;color:#555;flex:1;">&raquo; ダッシュボード</a>`;

                const settingsBtn = document.createElement('button');
                settingsBtn.textContent = '⚙';
                settingsBtn.title = '期限ルール設定';
                settingsBtn.style.cssText = 'border:none;background:none;cursor:pointer;font-size:13px;padding:0 2px;opacity:0.4;line-height:1;';
                el.appendChild(header);

                // ── 設定パネル ──
                const settingsPanel = document.createElement('div');
                settingsPanel.style.cssText = 'display:none;border-bottom:1px solid #ddd;background:#f8f8f8;';

                const buildSettingsPanel = () => {
                    const rules = loadRules();
                    const passwords = loadPdfPasswords();
                    settingsPanel.innerHTML = '';

                    const hint = document.createElement('div');
                    hint.style.cssText = 'font-size:10px;color:#999;padding:4px 6px 2px;';
                    hint.textContent = '講義ルール: 課題公開日から何日以内（空欄：利用可能期限を表示）／ 🔑 PDFパスワード';
                    settingsPanel.appendChild(hint);

                    COURSES_2Y.forEach(c => {
                        const row = document.createElement('div');
                        row.style.cssText = 'display:flex;align-items:center;gap:4px;padding:2px 6px;';

                        const label = document.createElement('span');
                        label.style.cssText = 'flex:1;font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;';
                        label.textContent = c.name;

                        const input = document.createElement('input');
                        input.type = 'number';
                        input.min = '0';
                        input.max = '30';
                        input.placeholder = '—';
                        input.value = rules[c.id] != null ? rules[c.id] : '';
                        input.style.cssText = 'width:36px;font-size:11px;border:1px solid #ccc;border-radius:2px;padding:1px 3px;text-align:center;';
                        input.addEventListener('change', () => {
                            const r = loadRules();
                            if (input.value === '') delete r[c.id];
                            else r[c.id] = parseInt(input.value, 10);
                            localStorage.setItem(RULES_KEY, JSON.stringify(r));
                            syncSettingsDebounced();
                        });

                        const unit = document.createElement('span');
                        unit.style.cssText = 'font-size:11px;color:#666;';
                        unit.textContent = '日';

                        const pwIcon = document.createElement('span');
                        pwIcon.textContent = '🔑';
                        pwIcon.style.cssText = 'font-size:11px;margin-left:2px;';

                        const pwInput = document.createElement('input');
                        pwInput.type = 'password';
                        pwInput.placeholder = 'なし';
                        pwInput.value = passwords[c.id] || '';
                        pwInput.style.cssText = 'width:68px;font-size:11px;border:1px solid #ccc;border-radius:2px;padding:1px 3px;';
                        pwInput.addEventListener('change', () => {
                            const p = loadPdfPasswords();
                            if (pwInput.value === '') delete p[c.id];
                            else p[c.id] = pwInput.value;
                            localStorage.setItem('wc-pdf-passwords', JSON.stringify(p));
                        });

                        row.appendChild(label);
                        row.appendChild(input);
                        row.appendChild(unit);
                        row.appendChild(pwIcon);
                        row.appendChild(pwInput);
                        settingsPanel.appendChild(row);
                    });

                    const applyRow = document.createElement('div');
                    applyRow.style.cssText = 'padding:4px 6px 6px;';
                    const applyBtn = document.createElement('button');
                    applyBtn.textContent = '適用';
                    applyBtn.style.cssText = 'font-size:11px;padding:2px 10px;border:1px solid #333;border-radius:2px;background:#333;color:#fff;cursor:pointer;';
                    applyBtn.addEventListener('click', () => {
                        settingsPanel.style.display = 'none';
                        settingsBtn.style.opacity = '0.4';
                        const now = new Date();
                        renderSidebar(buildPending(loadOverrides(), loadRules(), now), now);
                    });
                    applyRow.appendChild(applyBtn);
                    settingsPanel.appendChild(applyRow);
                };

                settingsBtn.addEventListener('click', () => {
                    const open = settingsPanel.style.display !== 'none';
                    if (!open) buildSettingsPanel();
                    settingsPanel.style.display = open ? 'none' : 'block';
                    settingsBtn.style.opacity = open ? '0.4' : '1';
                    hiddenPanel.style.display = 'none';
                    hiddenBtn.style.opacity = '0.4';
                });
                el.appendChild(settingsPanel);

                // ── 非表示リストボタン＆パネル ──
                const hiddenBtn = document.createElement('button');
                hiddenBtn.title = '非表示にした課題';
                hiddenBtn.style.cssText = 'border:none;background:none;cursor:pointer;font-size:12px;padding:0 2px;opacity:0.4;line-height:1;';
                const updateHiddenBtn = () => {
                    const n = loadHidden().length;
                    hiddenBtn.textContent = `🗑${n > 0 ? ' ' + n : ''}`;
                    hiddenBtn.style.opacity = n > 0 ? '0.7' : '0.3';
                };
                updateHiddenBtn();
                header.appendChild(settingsBtn);
                header.appendChild(hiddenBtn);

                const hiddenPanel = document.createElement('div');
                hiddenPanel.style.cssText = 'display:none;border-bottom:1px solid #ddd;background:#f8f8f8;';

                const buildHiddenPanel = () => {
                    hiddenPanel.innerHTML = '';
                    const hidden = loadHidden();
                    const restored = loadRestored();
                    const EXCLUDED_FROM_RESTORE = new Set(['Material', 'Forum', 'Questionnaire']);
                    const now2 = Date.now();
                    const hiddenSet2 = new Set(loadHidden());
                    const viewed = cachedResults ? cachedResults.flatMap((courseItems, i) => {
                        if (!Array.isArray(courseItems)) return [];
                        return courseItems
                            .filter(item => {
                                if (EXCLUDED_FROM_RESTORE.has(item.contents_kind)) return false;
                                if (!item.end_date || new Date(item.end_date).getTime() <= now2) return false;
                                if (!item.scores?.some(s => s.answer_datetime !== null)) return false;
                                const itemKey = `${COURSES_2Y[i].id}:${item.contents_name}`;
                                if (hiddenSet2.has(itemKey)) return false;
                                if (restored.has(itemKey)) return false;
                                return true;
                            })
                            .map(item => ({
                                itemKey: `${COURSES_2Y[i].id}:${item.contents_name}`,
                                title: item.contents_name,
                                courseName: COURSES_2Y[i].name,
                            }));
                    }) : [];

                    const makeRow = (labelText, btnText, btnStyle, onClick) => {
                        const row = document.createElement('div');
                        row.style.cssText = 'display:flex;align-items:center;gap:4px;padding:3px 6px;border-bottom:1px solid #eee;';
                        const label = document.createElement('span');
                        label.style.cssText = 'flex:1;font-size:11px;color:#888;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;';
                        label.textContent = labelText;
                        const btn = document.createElement('button');
                        btn.textContent = btnText;
                        btn.style.cssText = `font-size:10px;padding:1px 6px;border:1px solid #888;border-radius:2px;background:none;cursor:pointer;white-space:nowrap;${btnStyle}`;
                        btn.addEventListener('click', onClick);
                        row.appendChild(label);
                        row.appendChild(btn);
                        return row;
                    };

                    if (hidden.length === 0 && viewed.length === 0) {
                        const msg = document.createElement('div');
                        msg.style.cssText = 'font-size:11px;color:#999;padding:6px 8px;';
                        msg.textContent = '非表示の課題はありません';
                        hiddenPanel.appendChild(msg);
                        return;
                    }

                    if (hidden.length > 0) {
                        const sec = document.createElement('div');
                        sec.style.cssText = 'font-size:10px;color:#aaa;padding:4px 6px 2px;';
                        sec.textContent = '🙈 手動非表示';
                        hiddenPanel.appendChild(sec);
                        hidden.forEach(key => {
                            hiddenPanel.appendChild(makeRow(
                                key.split(':').slice(1).join(':'),
                                '↩ 復元', '',
                                () => { saveHidden(loadHidden().filter(k => k !== key)); updateHiddenBtn(); buildHiddenPanel(); refresh(); }
                            ));
                        });
                    }

                    if (viewed.length > 0) {
                        const sec = document.createElement('div');
                        sec.style.cssText = 'font-size:10px;color:#aaa;padding:4px 6px 2px;margin-top:2px;';
                        sec.textContent = '👁 閲覧済み（メール通知から除外中）';
                        hiddenPanel.appendChild(sec);
                        viewed.forEach(item => {
                            hiddenPanel.appendChild(makeRow(
                                `${item.courseName} / ${item.title}`,
                                '↩ 復活', 'color:#2a6;border-color:#2a6;',
                                () => { const r = loadRestored(); r.add(item.itemKey); saveRestored(r); buildHiddenPanel(); refresh(); }
                            ));
                        });
                    }
                };

                hiddenBtn.addEventListener('click', () => {
                    const open = hiddenPanel.style.display !== 'none';
                    if (!open) buildHiddenPanel();
                    hiddenPanel.style.display = open ? 'none' : 'block';
                    hiddenBtn.style.opacity = open ? '0.4' : '1';
                    settingsPanel.style.display = 'none';
                    settingsBtn.style.opacity = '0.4';
                });
                el.appendChild(hiddenPanel);

                // ── 課題リスト ──
                if (pending.length === 0) {
                    const msg = document.createElement('p');
                    msg.style.cssText = 'padding:0.5em;font-size:12px;color:#888;margin:0;';
                    msg.textContent = '未提出の課題はありません';
                    el.appendChild(msg);
                    return;
                }

                const ul = document.createElement('ul');
                ul.style.cssText = 'list-style:none;margin:0;padding:0;';
                pending.forEach(item => {
                    const { courseId, courseName, name, itemKey } = item;
                    const li = document.createElement('li');
                    li.style.cssText = 'padding:5px 6px;border-bottom:1px solid #f0f0f0;';
                    const courseUrl = `/webclass/course.php/${courseId}/login${acs}`;

                    const courseDiv = document.createElement('div');
                    courseDiv.style.cssText = 'font-size:10px;';

                    const nameDiv = document.createElement('div');
                    nameDiv.style.cssText = 'font-size:12px;font-weight:bold;line-height:1.4;';
                    nameDiv.innerHTML = `<a href="${courseUrl}" target="_top" style="text-decoration:none;">${name}</a>`;

                    const deadlineDiv = document.createElement('div');
                    deadlineDiv.style.cssText = 'font-size:10px;display:flex;align-items:center;gap:3px;flex-wrap:wrap;';

                    const renderDeadlineRow = () => {
                        const diff = item.deadline - now;
                        const expired = item.isExpired;
                        const urgent = diff < 86400000;
                        const soon   = diff < 7 * 86400000;
                        const col    = expired ? '#a00000' : item.isFuture ? '#356b9a' : urgent ? '#c00' : soon ? '#d97000' : '#888';
                        const nameCol = expired ? '#8b0000' : item.isFuture ? '#244f75' : urgent ? '#c00' : soon ? '#d97000' : '#333';
                        li.style.background = expired ? '#fff1f1' : item.isFuture ? '#eef6ff' : '';
                        li.style.borderBottomColor = expired ? '#ffd0d0' : item.isFuture ? '#d7ecff' : '#f0f0f0';
                        courseDiv.style.color = expired ? '#a00000' : item.isFuture ? '#356b9a' : urgent ? '#c00' : soon ? '#d97000' : '#999';
                        courseDiv.textContent = courseName;
                        nameDiv.querySelector('a').style.color = nameCol;
                        deadlineDiv.style.color = col;
                        deadlineDiv.innerHTML = '';

                        if (expired) {
                            const expiredBadge = document.createElement('span');
                            expiredBadge.textContent = '期限切れ';
                            expiredBadge.style.cssText = 'font-size:9px;background:#a00000;color:#fff;border-radius:2px;padding:0 3px;cursor:default;';
                            deadlineDiv.appendChild(expiredBadge);
                        } else if (item.isFuture) {
                            const futureBadge = document.createElement('span');
                            futureBadge.textContent = '未公開';
                            futureBadge.style.cssText = 'font-size:9px;background:#d7ecff;color:#245c88;border-radius:2px;padding:0 3px;cursor:default;';
                            deadlineDiv.appendChild(futureBadge);
                        }

                        const txt = document.createElement('span');
                        txt.textContent = item.isFuture
                            ? `${fmt(item.startDate)} - ${fmt(item.deadline)}`
                            : `〆 ${fmt(item.deadline)}`;
                        deadlineDiv.appendChild(txt);

                        if (item.isOverridden) {
                            const badge = document.createElement('span');
                            badge.textContent = '手動';
                            badge.title = `end_date: ${fmt(item.systemDeadline)}`;
                            badge.style.cssText = 'font-size:9px;background:#555;color:#fff;border-radius:2px;padding:0 3px;cursor:default;';
                            deadlineDiv.appendChild(badge);
                        } else if (item.isRuled) {
                            const badge = document.createElement('span');
                            badge.textContent = 'ルール';
                            badge.title = `end_date: ${fmt(item.systemDeadline)}`;
                            badge.style.cssText = 'font-size:9px;background:#888;color:#fff;border-radius:2px;padding:0 3px;cursor:default;';
                            deadlineDiv.appendChild(badge);
                        }

                        const editBtn = document.createElement('button');
                        editBtn.textContent = '✎';
                        editBtn.title = '期限を上書き';
                        editBtn.style.cssText = 'border:none;background:none;cursor:pointer;font-size:10px;padding:0 2px;opacity:0.4;line-height:1;';
                        editBtn.addEventListener('click', e => {
                            e.preventDefault();
                            deadlineDiv.innerHTML = '';

                            const input = document.createElement('input');
                            input.type = 'datetime-local';
                            input.value = toInputVal(item.deadline);
                            input.style.cssText = 'font-size:10px;padding:1px;border:1px solid #ccc;border-radius:2px;';

                            const saveBtn = document.createElement('button');
                            saveBtn.textContent = '保存';
                            saveBtn.style.cssText = 'font-size:10px;padding:1px 5px;border:1px solid #333;border-radius:2px;background:#333;color:#fff;cursor:pointer;';

                            const cancelBtn = document.createElement('button');
                            cancelBtn.textContent = 'キャンセル';
                            cancelBtn.style.cssText = 'font-size:10px;padding:1px 5px;border:1px solid #ccc;border-radius:2px;cursor:pointer;';

                            deadlineDiv.appendChild(input);
                            deadlineDiv.appendChild(saveBtn);
                            deadlineDiv.appendChild(cancelBtn);

                            saveBtn.addEventListener('click', () => {
                                if (!input.value) return;
                                const ov = loadOverrides();
                                ov[itemKey] = new Date(input.value).toISOString();
                                localStorage.setItem(OVERRIDE_KEY, JSON.stringify(ov));
                                syncSettingsDebounced();
                                refresh();
                            });

                            cancelBtn.addEventListener('click', () => renderDeadlineRow());
                        });
                        deadlineDiv.appendChild(editBtn);

                        if (item.isRestored) {
                            const restoredBadge = document.createElement('span');
                            restoredBadge.textContent = '復活中';
                            restoredBadge.style.cssText = 'font-size:9px;background:#e67e00;color:#fff;border-radius:2px;padding:0 3px;cursor:default;';
                            deadlineDiv.appendChild(restoredBadge);
                        }

                        const hideBtn = document.createElement('button');
                        hideBtn.textContent = '×';
                        hideBtn.title = item.isRestored ? '復活を解除' : 'この課題を非表示';
                        hideBtn.style.cssText = 'border:none;background:none;cursor:pointer;font-size:10px;padding:0 2px;opacity:0.4;line-height:1;';
                        hideBtn.addEventListener('click', e => {
                            e.preventDefault();
                            if (item.isRestored) {
                                const r = loadRestored();
                                r.delete(itemKey);
                                saveRestored(r);
                            } else {
                                const h = loadHidden();
                                if (!h.includes(itemKey)) h.push(itemKey);
                                saveHidden(h);
                            }
                            refresh();
                        });
                        deadlineDiv.appendChild(hideBtn);

                        if (item.isOverridden) {
                            const resetBtn = document.createElement('button');
                            resetBtn.textContent = '↩';
                            resetBtn.title = '上書きを解除';
                            resetBtn.style.cssText = 'border:none;background:none;cursor:pointer;font-size:10px;padding:0 2px;opacity:0.4;line-height:1;';
                            resetBtn.addEventListener('click', e => {
                                e.preventDefault();
                                const ov = loadOverrides();
                                delete ov[itemKey];
                                localStorage.setItem(OVERRIDE_KEY, JSON.stringify(ov));
                                syncSettingsDebounced();
                                refresh();
                            });
                            deadlineDiv.appendChild(resetBtn);
                        }
                    };

                    renderDeadlineRow();
                    li.appendChild(courseDiv);
                    li.appendChild(nameDiv);
                    li.appendChild(deadlineDiv);
                    ul.appendChild(li);
                });
                const listScroller = document.createElement('div');
                listScroller.className = 'wc-assignment-list';
                listScroller.appendChild(ul);
                el.appendChild(listScroller);
            });
        };

        getAssignmentSidebarContents().forEach(el => {
            el.classList.add('wc-assignment-sidebar');
            el.innerHTML = '<p style="padding:0.3em;font-size:12px;color:#aaa;">読込中...</p>';
        });

        [cachedResults, cachedAnnouncement] = await Promise.all([
            Promise.all(COURSES_2Y.map(c =>
                fetch(`${API}/contents?group_id=${c.id}`).then(r => r.json()).catch(() => [])
            )),
            fetch(`${ANNOUNCE_URL}?_=${Date.now()}`).then(r => r.json()).catch(() => null),
        ]);

        refresh();
        renderAnnouncement();
        renderUnreadMaterials(getUnreadMaterials());
    })();

    // ── 掲示板 ──────────────────────────────────────────────────────────
    ;(function () {
        const GAS = 'https://script.google.com/macros/s/AKfycbyWmwlscAtSUgjNVExXFzgecdKGa6f0VAUFxoPLJAj5hV9Mf27ziPe8n5Qvtd6bglIb/exec';

        const getExtRoot = () => {
            let root = document.getElementById('wc-ext-sidebar');
            if (root) return root;
            const anchor = document.querySelector('#plugin-links, #View-0');
            if (!anchor) return null;
            root = document.createElement('div');
            root.id = 'wc-ext-sidebar';
            anchor.insertAdjacentElement('afterend', root);
            return root;
        };

        const getUser = () => {
            const el = document.querySelector('a[title="アカウントメニュー"] > span');
            return el ? el.textContent.trim() : '';
        };

        const relTime = iso => {
            const d = Date.now() - new Date(iso).getTime();
            if (d < 60000) return 'たった今';
            if (d < 3600000) return `${Math.floor(d / 60000)}分前`;
            if (d < 86400000) return `${Math.floor(d / 3600000)}時間前`;
            return `${Math.floor(d / 86400000)}日前`;
        };

        const build = (anchor, viewEl) => {
            const wrapper = document.createElement('div');
            wrapper.className = (viewEl ? viewEl.className + ' ' : '') + 'wc-bbs-section';

            const block = document.createElement('div');
            block.className = 'side-block';

            let collapsed = false;
            const header = document.createElement('h4');
            header.className = 'side-block-title';
            header.style.cssText = 'display:flex;align-items:center;cursor:pointer;user-select:none;';
            const titleSpan = document.createElement('span');
            titleSpan.style.cssText = 'flex:1;';
            titleSpan.textContent = '掲示板';
            const arrow = document.createElement('span');
            arrow.style.cssText = 'font-size:10px;color:#aaa;';
            arrow.textContent = '▲';
            header.appendChild(titleSpan);
            header.appendChild(arrow);

            const body = document.createElement('div');
            body.className = 'side-block-content';
            body.style.cssText = 'padding:0;';

            header.addEventListener('click', () => {
                collapsed = !collapsed;
                body.style.display = collapsed ? 'none' : '';
                arrow.textContent = collapsed ? '▼' : '▲';
            });

            // 投稿フォーム
            const formWrap = document.createElement('div');
            formWrap.style.cssText = 'padding:6px 8px;border-bottom:1px solid #eee;background:#fafafa;';
            const ta = document.createElement('textarea');
            ta.placeholder = 'メッセージを入力...';
            ta.rows = 2;
            ta.style.cssText = 'width:100%;box-sizing:border-box;font-size:12px;padding:4px;border:1px solid #ccc;border-radius:3px;resize:vertical;font-family:sans-serif;';
            const btnRow = document.createElement('div');
            btnRow.style.cssText = 'display:flex;justify-content:flex-end;gap:6px;margin-top:4px;';
            const reloadBtn = document.createElement('button');
            reloadBtn.type = 'button';
            reloadBtn.textContent = '更新';
            reloadBtn.style.cssText = 'font-size:11px;padding:3px 8px;border:1px solid #999;border-radius:3px;background:#fff;color:#333;cursor:pointer;';
            const sendBtn = document.createElement('button');
            sendBtn.type = 'button';
            sendBtn.textContent = '送信';
            sendBtn.style.cssText = 'font-size:11px;padding:3px 10px;border:1px solid #5a9;border-radius:3px;background:#5a9;color:#fff;cursor:pointer;';
            btnRow.appendChild(reloadBtn);
            btnRow.appendChild(sendBtn);
            formWrap.appendChild(ta);
            formWrap.appendChild(btnRow);

            // 投稿一覧
            const list = document.createElement('div');
            list.style.cssText = 'max-height:280px;overflow-y:auto;';

            const loadPosts = async () => {
                list.innerHTML = '<p style="padding:6px 8px;font-size:11px;color:#aaa;">読込中...</p>';
                try {
                    const res = await fetch(GAS + '?action=bbs_get');
                    const posts = await res.json();
                    list.innerHTML = '';
                    if (!posts.length) {
                        list.innerHTML = '<p style="padding:6px 8px;font-size:11px;color:#aaa;">まだ投稿はありません</p>';
                        return;
                    }
                    const liked = new Set(JSON.parse(localStorage.getItem('wc-bbs-liked') || '[]'));
                    posts.forEach(({ ts, msg, likes }) => {
                        const item = document.createElement('div');
                        item.style.cssText = 'padding:6px 8px;border-bottom:1px solid #f0f0f0;';

                        const meta = document.createElement('div');
                        meta.style.cssText = 'font-size:10px;color:#999;margin-bottom:2px;';
                        meta.textContent = relTime(ts);

                        const text = document.createElement('div');
                        text.style.cssText = 'font-size:12px;white-space:pre-wrap;word-break:break-word;margin-bottom:4px;';
                        text.textContent = msg;

                        const likeBtn = document.createElement('button');
                        const isLiked = liked.has(ts);
                        let count = likes;
                        likeBtn.type = 'button';
                        likeBtn.textContent = `👍 ${count || ''}`.trim();
                        likeBtn.style.cssText = `font-size:11px;padding:1px 7px;border-radius:10px;cursor:pointer;border:1px solid ${isLiked ? '#5a9' : '#ccc'};background:${isLiked ? '#e8f5ee' : '#fff'};color:#555;`;
                        likeBtn.addEventListener('click', () => {
                            if (liked.has(ts)) return;
                            liked.add(ts);
                            localStorage.setItem('wc-bbs-liked', JSON.stringify([...liked]));
                            count++;
                            likeBtn.textContent = `👍 ${count}`;
                            likeBtn.style.borderColor = '#5a9';
                            likeBtn.style.background = '#e8f5ee';
                            fetch(`${GAS}?action=bbs_like&ts=${encodeURIComponent(ts)}`).catch(() => {});
                        });

                        item.appendChild(meta);
                        item.appendChild(text);
                        item.appendChild(likeBtn);
                        list.appendChild(item);
                    });
                } catch {
                    list.innerHTML = '<p style="padding:6px 8px;font-size:11px;color:#c44;">読込に失敗しました</p>';
                }
            };

            reloadBtn.addEventListener('click', loadPosts);

            sendBtn.addEventListener('click', async () => {
                const msg = ta.value.trim();
                if (!msg) return;
                sendBtn.disabled = true;
                sendBtn.textContent = '送信中...';
                try {
                    await fetch(`${GAS}?action=bbs_post&user=${encodeURIComponent(getUser())}&msg=${encodeURIComponent(msg)}`);
                    ta.value = '';
                    await loadPosts();
                } catch {
                    alert('送信に失敗しました');
                } finally {
                    sendBtn.disabled = false;
                    sendBtn.textContent = '送信';
                }
            });

            body.appendChild(formWrap);
            body.appendChild(list);
            block.appendChild(header);
            block.appendChild(body);
            wrapper.appendChild(block);
            anchor.appendChild(wrapper);
            loadPosts();
        };

        // 自前の固定マウント先（#wc-ext-sidebar）の末尾に1つだけ挿入
        const tryBuild = () => {
            const extRoot = getExtRoot();
            if (!extRoot) return;
            if (document.querySelector('.wc-bbs-section')) return;
            build(extRoot, null);
        };

        tryBuild();
        const obs = new MutationObserver(() => {
            tryBuild();
            if (document.querySelector('.wc-bbs-section')) obs.disconnect();
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
    })();

    // ── グリッド表示 ────────────────────────────────────────────────
    const container = document.getElementById('courses_list_left');
    if (!container) return;

    const acsMatch = document.querySelector('a[href*="acs_="]')?.href?.match(/acs_=([a-f0-9]+)/);
    const acs = acsMatch ? '?acs_=' + acsMatch[1] : '';

    const C = {
        anatomy2: { id: '6b114e2b135f7aac169bc428f00951aa', name: 'Anatomy II',                     cls: 'c-anatomy2' },
        anatomy1: { id: 'aea2184cf7cd67f5ea205f70e8a9a8ab', name: 'Anatomy I',                      cls: 'c-anatomy1' },
        biochem:  { id: '49f9ee1ac60effa5895a47682fb6198e', name: 'Biochemistry',                   cls: 'c-biochem'  },
        physio1:  { id: '6d5e784a3c6676d64fae08ec8417ae70', name: 'Physiology I',                   cls: 'c-physio1'  },
        physio2:  { id: '235d2308e5452e1b8e1cbcd801b9d6e2', name: 'Physiology II',                  cls: 'c-physio2'  },
        molbio:   { id: '8d5215783015764ce951cc9024a8efa9', name: 'Molecular Biology',              cls: 'c-molbio'   },
        molgen:   { id: 'fdc0989de1e818adafa59ccf8f40c39a', name: 'Molecular Genetics',             cls: 'c-molgen'   },
        cell:     { id: '06b305e2e2aefec207ec25f0bf93018e', name: 'Cell Biology',                   cls: 'c-cell'     },
        chemii:   { id: '14f26982e6d4628008ca1272a3a3cfcd', name: 'Medical Chemistry II',           cls: 'c-chemii'   },
        behavior: { id: '28e51271a617bb1de7d40b2472c43118', name: 'Behavioral Science',             cls: 'c-behavior' },
        early:    { id: '19e2e404088da5a87f17b10be54392ce', name: 'Early Medical Practice II',      cls: 'c-early'    },
        ethics:   { id: '1af3888f3b4f25f3c99c6d09ca8bdbf7', name: 'Medical Ethics',                 cls: 'c-ethics'   },
        research: { id: '3c58a2eebd8d277e8a23660cba8607f2', name: 'Medicine and Research',          cls: 'c-research' },
        patient:  { id: '9b3e1287ccdd818baae60be6ec73c9c1', name: 'Encounter with Patients',        cls: 'c-patient'  },
        society:  { id: '38a9d09f451ee1cb82f6c6770d88ca9d', name: 'Medicine, Healthcare and Society', cls: 'c-society'  },
        english:  { id: null,                               name: 'English (General Education)',   cls: 'c-english'  },
    };

    const s = (key, span = 1, note = '') => ({ key, span, note });
    const e = (span = 1) => ({ key: null, span, note: '', empty: true });

    const today = new Date();
    const mm = today.getMonth() + 1;
    const dd = today.getDate();
    const isAfterApr27 = mm > 4 || (mm === 4 && dd >= 27);

    const PERIODS = [
        {
            label: '前期① 4/1〜5/29',
            days: [
                [s('molgen'), s('chemii'), s(isAfterApr27 ? 'physio1' : 'anatomy2', 3, 'Osteology until 4/20 / Physiology I from 4/27')],
                [s('molgen'), s('chemii'), s('anatomy2', 3, 'Osteology / Histology')],
                [s('molbio'), s('molbio'), s('behavior', 2), e()],
                [s('cell'), s('physio1'), s('anatomy2', 3)],
                [s('english'), s('cell'), s('early', 2), e()],
            ],
        },
        {
            label: '前期② 6/1〜7/24',
            days: [
                [s('biochem', 2), s('physio1', 2, 'until 6/29'), e()],
                [s('molgen', 1, 'Makeup'), s('anatomy1', 4)],
                [s('molbio'), s('molbio'), s('behavior', 2), e()],
                [s('molgen', 1, 'Makeup'), s('anatomy2', 4, 'Histology')],
                [s('english'), s('cell', 1, '/ Anatomy I'), s('early', 2), e()],
            ],
        },
        {
            label: '後期① 9/30〜11/20',
            days: [
                [s('physio2', 2), s('biochem', 3)],
                [s('early', 1, 'Makeup / Exam'), s('anatomy2', 4)],
                [s('biochem'), s('anatomy1', 4)],
                [s('research'), s('physio2'), s('early', 3)],
                [s('ethics'), s('english'), s('biochem', 2), e()],
            ],
        },
        {
            label: '後期② 11/24〜2/5',
            days: [
                [s('physio2', 2), s('anatomy1', 2), e()],
                [s('early', 1, 'Makeup / Encounter with Patients'), s('anatomy2', 4, '/ Introduction to General Medicine')],
                [s('biochem'), s('anatomy1', 4)],
                [s('research'), s('physio2', 1, '/ Makeup'), s('early', 3)],
                [s('ethics'), s('english'), s('biochem', 2, '/ Medicine, Healthcare and Society'), e()],
            ],
        },
    ];

    const DAYS         = ['月', '火', '水', '木', '金'];
    const PERIOD_HEADS = ['Ⅰ 8:50〜', 'Ⅱ 10:30〜', 'Ⅲ 13:00〜', 'Ⅳ 14:40〜', 'Ⅴ 16:20〜'];

    function currentPeriodIndex() {
        const now = new Date();
        const m = now.getMonth() + 1;
        const d = now.getDate();
        if (m >= 4 && m <= 5) return 0;
        if (m >= 6 && m <= 7) return 1;
        if ((m === 9 && d >= 30) || m === 10 || (m === 11 && d <= 23)) return 2;
        if ((m === 11 && d >= 24) || m === 12 || m === 1 || (m === 2 && d <= 5)) return 3;
        return 0;
    }

    const style = document.createElement('style');
    style.textContent = `
        .side-block-content.wc-assignment-sidebar { padding:0; }
        .wc-assignment-list {
            max-height:min(52vh, 420px);
            overflow-y:auto;
            overscroll-behavior:contain;
            scrollbar-gutter:stable;
        }
        #wc-grid { margin-bottom: 1em; }
        #wc-grid-tabs { display:flex; gap:6px; margin-bottom:12px; flex-wrap:wrap; }
        .wc-tab { padding:5px 12px; border:1px solid #ccc; border-radius:4px; cursor:pointer;
                  font-size:12px; background:#fff; }
        .wc-tab.active { background:#333; color:#fff; border-color:#333; }
        #wc-grid table { border-collapse:collapse; width:100%; table-layout:fixed; }
        #wc-grid th, #wc-grid td { border:1px solid #e0e0e0; padding:0;
                                    text-align:center; vertical-align:middle; }
        #wc-grid th { background:#f0f0f0; font-size:11px; color:#555;
                      padding:6px 2px; font-weight:normal; }
        #wc-grid td { height:64px; font-size:11px; }
        #wc-grid td.wc-day { width:4%; font-weight:bold; background:#f0f0f0;
                             color:#333; font-size:13px; }
        #wc-grid th:not(:first-child), #wc-grid td:not(.wc-day) { width:19.2%; }
        #wc-grid td.wc-empty { background:#fafafa; }
        .wc-cell { display:flex; flex-direction:column; align-items:center;
                   justify-content:center; height:100%; padding:4px;
                   font-size:11px; font-weight:bold; line-height:1.4; text-decoration:none; }
        a.wc-cell:hover { filter:brightness(.9); }
        .wc-note { font-size:10px; font-weight:normal; margin-top:2px; opacity:.8; }
        .c-anatomy2 { background:#2a2a2a; color:#fff; }
        .c-anatomy1 { background:#444;    color:#fff; }
        .c-biochem  { background:#555;    color:#fff; }
        .c-physio1  { background:#6e6e6e; color:#fff; }
        .c-physio2  { background:#7a7a7a; color:#fff; }
        .c-molbio   { background:#888;    color:#fff; }
        .c-molgen   { background:#949494; color:#fff; }
        .c-cell     { background:#a8a8a8; color:#fff; }
        .c-chemii   { background:#b4b4b4; color:#222; }
        .c-behavior { background:#bdbdbd; color:#222; }
        .c-ethics   { background:#c8c8c8; color:#222; }
        .c-research { background:#d0d0d0; color:#222; }
        .c-patient  { background:#d8d8d8; color:#222; }
        .c-society  { background:#e0e0e0; color:#222; }
        .c-early    { background:#e8e8e8; color:#444; }
        .c-english  { background:#f0f0f0; color:#666; }
        @media (max-width: 767px) {
            .wc-assignment-list { max-height:min(36vh, 280px); }
        }
    `;
    document.head.appendChild(style);

    function buildGrid(periodIdx) {
        const period = PERIODS[periodIdx];
        const table  = document.createElement('table');

        const thead = document.createElement('thead');
        const hrow  = document.createElement('tr');
        thead.appendChild(hrow);
        table.appendChild(thead);
        hrow.appendChild(document.createElement('th'));
        PERIOD_HEADS.forEach(lbl => {
            const th = document.createElement('th');
            th.textContent = lbl;
            hrow.appendChild(th);
        });

        const tbody = document.createElement('tbody');
        table.appendChild(tbody);

        period.days.forEach((row, di) => {
            const tr = document.createElement('tr');
            tbody.appendChild(tr);

            const dayTd = document.createElement('td');
            dayTd.className = 'wc-day';
            dayTd.textContent = DAYS[di];
            tr.appendChild(dayTd);

            row.forEach(cellData => {
                const td = document.createElement('td');
                if (cellData.span > 1) td.colSpan = cellData.span;

                if (cellData.empty || !cellData.key) {
                    td.className = 'wc-empty';
                    tr.appendChild(td);
                    return;
                }

                const course = C[cellData.key];
                const inner  = document.createElement(course.id ? 'a' : 'div');
                inner.className = `wc-cell ${course.cls}`;

                if (course.id) {
                    inner.href   = `/webclass/course.php/${course.id}/login${acs}`;
                    inner.target = '_top';
                }

                const nameSpan = document.createElement('span');
                nameSpan.textContent = course.name;
                inner.appendChild(nameSpan);

                if (cellData.note) {
                    const noteSpan = document.createElement('span');
                    noteSpan.className = 'wc-note';
                    noteSpan.textContent = cellData.note;
                    inner.appendChild(noteSpan);
                }

                td.appendChild(inner);
                tr.appendChild(td);
            });
        });

        return table;
    }

    const saved        = sessionStorage.getItem('wc-period');
    const activePeriod = saved !== null ? parseInt(saved) : currentPeriodIndex();
    const tabsDiv      = document.createElement('div');
    tabsDiv.id = 'wc-grid-tabs';
    const tableWrapper = document.createElement('div');
    tableWrapper.appendChild(buildGrid(activePeriod));

    PERIODS.forEach((p, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'wc-tab' + (i === activePeriod ? ' active' : '');
        tab.textContent = p.label;
        tab.addEventListener('click', () => {
            tabsDiv.querySelectorAll('.wc-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            sessionStorage.setItem('wc-period', i);
            tableWrapper.innerHTML = '';
            tableWrapper.appendChild(buildGrid(i));
        });
        tabsDiv.appendChild(tab);
    });

    const linkBar = document.createElement('div');
    linkBar.style.cssText = 'display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;align-items:center;';
    [
        { label: 'カダサポ',   url: 'https://kyoumusyst.kagawa-u.ac.jp/campusweb/top.do' },
        { label: 'CLEVAS',    url: 'https://cvas.med.kagawa-u.ac.jp/clevas/' },
        { label: 'i-Compass', url: 'https://attendsyst.kagawa-u.ac.jp/mobile/g/' },
    ].forEach(({ label, url }) => {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.textContent = label;
        a.style.cssText = 'padding:4px 10px;border:1px solid #ccc;border-radius:4px;font-size:12px;color:#333;text-decoration:none;background:#fff;';
        linkBar.appendChild(a);
    });

    const syncBtn = document.createElement('button');
    syncBtn.textContent = '↻ 同期';
    syncBtn.title = '設定をGASと同期して再読み込み';
    syncBtn.style.cssText = 'padding:4px 10px;border:1px solid #ccc;border-radius:4px;font-size:12px;color:#333;background:#fff;cursor:pointer;margin-left:auto;';
    syncBtn.onclick = async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = '同期中…';
        try {
            const user = document.querySelector('a[title="アカウントメニュー"] > span')?.textContent?.trim() || '';
            if (!user) throw new Error('ユーザー取得失敗');
            const r = await fetch(`https://script.google.com/macros/s/AKfycbyWmwlscAtSUgjNVExXFzgecdKGa6f0VAUFxoPLJAj5hV9Mf27ziPe8n5Qvtd6bglIb/exec?action=register&user=${encodeURIComponent(user)}`);
            const rd = r.ok ? await r.json() : null;
            let userKey = rd?.user_key || null;
            if (userKey) localStorage.setItem('wc-gas-user-key_' + user, userKey);
            if (!userKey) throw new Error('登録失敗');
            const res  = await fetch(`https://script.google.com/macros/s/AKfycbyWmwlscAtSUgjNVExXFzgecdKGa6f0VAUFxoPLJAj5hV9Mf27ziPe8n5Qvtd6bglIb/exec?action=get_settings&user_key=${encodeURIComponent(userKey)}`);
            const text = await res.text();
            if (text === 'unauthorized') throw new Error(`認証失敗 (user="${user}", key=${userKey.slice(0,8)}…)`);
            const data = JSON.parse(text);
            localStorage.setItem('wc-deadline-overrides', JSON.stringify(data.overrides ?? {}));
            localStorage.setItem('wc-deadline-rules',     JSON.stringify(data.rules    ?? {}));
            localStorage.setItem('wc-hidden-items',       JSON.stringify(data.hidden   ?? []));
            sessionStorage.removeItem('wc-settings-pulled');
            location.reload();
        } catch (e) {
            syncBtn.disabled = false;
            syncBtn.textContent = '↻ 同期';
            alert('同期失敗: ' + e.message);
        }
    };
    linkBar.appendChild(syncBtn);


    const gridDiv = document.createElement('div');
    gridDiv.id = 'wc-grid';
    gridDiv.appendChild(linkBar);
    gridDiv.appendChild(tabsDiv);
    gridDiv.appendChild(tableWrapper);

    // グリッドをページ最上部（お知らせの上）に挿入
    const userTopInfo = document.getElementById('UserTopInfo');
    const insertTarget = userTopInfo || container;
    insertTarget.parentNode.insertBefore(gridDiv, insertTarget);

})();
