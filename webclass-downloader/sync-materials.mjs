/**
 * WebClass 講義資料一括ダウンロードスクリプト
 *
 * 使い方:
 *   node sync-materials.mjs
 *
 * 環境変数:
 *   WEBCLASS_ID       WebClass ログインID
 *   WEBCLASS_PASSWORD WebClass パスワード
 *   CLASSES_DIR       保存先ルート（デフォルト: ~/study/classes）
 */

import { createWriteStream, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { pipeline } from 'stream/promises';
import { homedir } from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// .env を読み込む（存在しなければ無視）
const SCRIPT_DIR_EARLY = path.dirname(fileURLToPath(import.meta.url));
try {
    readFileSync(path.join(SCRIPT_DIR_EARLY, '.env'), 'utf8')
        .split('\n')
        .forEach(line => {
            const [k, ...v] = line.split('=');
            if (k && v.length) process.env[k.trim()] ??= v.join('=').trim();
        });
} catch { /* .env なし */ }

const WEBCLASS = 'https://gymnast15.med.kagawa-u.ac.jp/webclass';

const WEBCLASS_ID       = process.env.WEBCLASS_ID;
const WEBCLASS_PASSWORD = process.env.WEBCLASS_PASSWORD;
const CLASSES_DIR       = process.env.CLASSES_DIR   ?? path.join(homedir(), 'study', 'classes');
const DOWNLOADS_DIR     = process.env.DOWNLOADS_DIR ?? '/mnt/c/Users/delta/Downloads';

const DOWNLOADED_LOG  = path.join(SCRIPT_DIR_EARLY, 'downloaded.json');

function loadDownloaded() {
    try { return new Set(JSON.parse(readFileSync(DOWNLOADED_LOG, 'utf8'))); } catch { return new Set(); }
}
function saveDownloaded(set) {
    writeFileSync(DOWNLOADED_LOG, JSON.stringify([...set], null, 2));
}

const COURSES = [
    { id: '8d5215783015764ce951cc9024a8efa9', name: '分子生物学',      folder: 'molecular-biology'    },
    { id: 'fdc0989de1e818adafa59ccf8f40c39a', name: '分子遺伝学',      folder: 'molecular-genetics'   },
    { id: '3c58a2eebd8d277e8a23660cba8607f2', name: '医学と研究',      folder: 'medicine-and-research'      },
    { id: '38a9d09f451ee1cb82f6c6770d88ca9d', name: '医学・医療と社会', folder: 'medicine-and-society'       },
    { id: '14f26982e6d4628008ca1272a3a3cfcd', name: '医用化学Ⅱ',      folder: 'medical-chemistry-2'        },
    { id: '1af3888f3b4f25f3c99c6d09ca8bdbf7', name: '医療倫理学',      folder: 'medical-ethics'             },
    { id: '9b3e1287ccdd818baae60be6ec73c9c1', name: '患者との出会い',   folder: 'patient-encounter'          },
    { id: '19e2e404088da5a87f17b10be54392ce', name: '早期医学実習Ⅱ',  folder: 'early-clinical-training-2'  },
    { id: '49f9ee1ac60effa5895a47682fb6198e', name: '生化学',          folder: 'biochemistry'         },
    { id: '235d2308e5452e1b8e1cbcd801b9d6e2', name: '生理学Ⅱ',       folder: 'physiology-2'         },
    { id: '6d5e784a3c6676d64fae08ec8417ae70', name: '生理学Ⅰ',       folder: 'physiology-1'         },
    { id: '06b305e2e2aefec207ec25f0bf93018e', name: '細胞生物学',      folder: 'cell-biology'         },
    { id: '28e51271a617bb1de7d40b2472c43118', name: '行動科学',        folder: 'behavioral-science'   },
    { id: '6b114e2b135f7aac169bc428f00951aa', name: '解剖学Ⅱ',       folder: 'anatomy-2'            },
    { id: 'aea2184cf7cd67f5ea205f70e8a9a8ab', name: '解剖学Ⅰ',       folder: 'anatomy-1'            },
];

// ── cookie ユーティリティ ─────────────────────────────────────────────
function parseCookies(res, jar = new Map()) {
    (res.headers.getSetCookie?.() ?? []).forEach(c => {
        const [nv] = c.split(';');
        const eq = nv.indexOf('=');
        if (eq > 0) jar.set(nv.slice(0, eq).trim(), nv.slice(eq + 1).trim());
    });
    return jar;
}
const cookieStr = jar => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

// ── WebClass ログイン ─────────────────────────────────────────────────
async function login(id, password) {
    const jar = new Map();
    const r1 = await fetch(`${WEBCLASS}/login.php`);
    parseCookies(r1, jar);
    const html  = await r1.text();
    const token = html.match(/name=["']token["']\s+value=["']([^"']+)["']/)?.[1] ?? '';
    const postUrl = html.match(/action=["']([^"']*login\.php[^"']*)["']/)?.[1]
        ? new URL(html.match(/action=["']([^"']*login\.php[^"']*)["']/)[1], WEBCLASS).href
        : `${WEBCLASS}/login.php`;
    const r2 = await fetch(postUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieStr(jar) },
        body: new URLSearchParams({ username: id, val: password, login: 'ログイン', useragent: '', language: 'JAPANESE', token }),
        redirect: 'manual',
    });
    parseCookies(r2, jar);
    let loc = r2.headers.get('location');
    while (loc) {
        const r = await fetch(new URL(loc, WEBCLASS).href, { headers: { Cookie: cookieStr(jar) }, redirect: 'manual' });
        parseCookies(r, jar);
        loc = r.headers.get('location');
    }
    return jar;
}

// ── JS リダイレクト追跡付きページ取得 ───────────────────────────────
async function fetchPage(url, jar, depth = 0) {
    if (depth > 8) throw new Error('too many redirects');
    const r = await fetch(url, { headers: { Cookie: cookieStr(jar) }, redirect: 'follow' });
    parseCookies(r, jar);
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.includes('text/html')) return { html: null, finalUrl: r.url };
    const html = await r.text();
    const m = html.match(/window(?:\.top)?\.location(?:\.href)?\s*=\s*["']([^"']+)["']/);
    if (m) {
        const next = m[1].replace(/&amp;/g, '&');
        if (!next.includes('logout'))
            return fetchPage(new URL(next, r.url).href, jar, depth + 1);
    }
    return { html, finalUrl: r.url };
}

// ── コースHTMLから「資料」「課題」カテゴリの contentsId を抽出 ────────
function parseMaterialLinks(html) {
    const now = Date.now();
    const toJST = s => new Date(s.replace(/(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/, '$1-$2-$3T$4:$5+09:00'));
    const results = [];
    const blocks = html.split(/(?=<div[^>]+class=['"][^'"]*cl-contentsList_content['"\s])/);
    for (const block of blocks) {
        if (!block.includes('cl-contentsList_content')) continue;
        const catMatch = block.match(/cl-contentsList_categoryLabel[^>]*>([^<]+)</);
        if (!catMatch) continue;
        const category = catMatch[1].trim();

        // h4 の anchor テキストから名前とIDを取る（data-contents-name は次フォルダのヘッダーが滲み込むため不正確）
        const linkMatch = block.match(/cm-contentsList_contentName[\s\S]*?href="[^"]*set_contents_id=([a-f0-9]+)[^"]*">([^<]+)<\/a>/);
        if (!linkMatch) continue;
        const contentsId = linkMatch[1];
        const name       = linkMatch[2].trim();

        // 利用可能期間チェック
        const periodMatch = block.match(/利用可能期間[\s\S]*?(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2})[\s\S]*?(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2})/);
        if (periodMatch) {
            const start = toJST(periodMatch[1]).getTime();
            const end   = toJST(periodMatch[2]).getTime();
            if (now < start || now > end) continue;
        }

        results.push({ name, contentsId, category });
    }
    return results;
}

// ── txtbk_show_chapter.php から全ページのPDFパスを取得 ───────────────
async function getTextbookFiles(contentsId, courseId, jar) {
    const r = await fetch(
        `${WEBCLASS}/txtbk_show_chapter.php?set_contents_id=${contentsId}&language=JAPANESE`,
        { headers: { Cookie: cookieStr(jar) }, redirect: 'follow' }
    );
    parseCookies(r, jar);
    const html = await r.text();
    const m = html.match(/<script[^>]*id="json-data"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return [];
    let cfg;
    try { cfg = JSON.parse(m[1]); } catch { return []; }
    if (!cfg.text_urls) return [];

    const ch2 = courseId.slice(0, 2);
    const files = [];
    for (const [, pageUrl] of Object.entries(cfg.text_urls)) {
        const fileParam = new URL(`https://x${pageUrl}`).searchParams.get('file');
        if (!fileParam) continue;
        const filePath = decodeURIComponent(fileParam);
        if (!filePath.match(/\.(pdf|pptx?|docx?)$/i)) continue;
        const url = `${WEBCLASS}/data/course/${ch2}/${courseId}/${filePath}`;
        files.push(url);
    }
    return files;
}

// ── ファイル名推定（命名規則に従ってリネーム） ───────────────────────
function inferFilename(itemName, ext, pageIndex, totalPages, prefix = '') {
    const toHalf = s => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48));
    const pageSuffix = totalPages > 1 ? `-${pageIndex}` : '';
    const safe = s => s.replace(/[/\\:*?"<>|]/g, '_').replace(/\s+/g, '').trim();

    // 第N回 パターン（全角数字対応）
    const kaiMatch = itemName.match(/第\s*([０-９0-9]+)\s*回/);
    if (kaiMatch) {
        const num = parseInt(toHalf(kaiMatch[1]));
        const numStr = String(num).padStart(2, '0');
        let rest = itemName.replace(kaiMatch[0], '');
        // 一緒に含まれる日付表記も除去（例: "2026.4.13　第1回" の "2026.4.13"）
        rest = rest.replace(/\d{4}[./]\d{1,2}[./]\d{1,2}/, '');
        const title = safe(rest.replace(/^[\s　\-－―]+/, '').replace(/[\s　\-－―]+$/, ''));
        const base = title ? `第${numStr}回-${title}` : `第${numStr}回`;
        return `${prefix}${base}${pageSuffix}.${ext}`;
    }

    // YYYY.M.D / YYYY/M/D パターン
    const fullDate = itemName.match(/(\d{4})[./](\d{1,2})[./](\d{1,2})/);
    if (fullDate) {
        const [, y, m, d] = fullDate;
        const dateStr = `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
        const title = safe(itemName.replace(fullDate[0], '').replace(/^[\s　\-－―]+/, '').replace(/[\s　\-－―]+$/, ''));
        const base = title ? `${dateStr}-${title}` : dateStr;
        return `${prefix}${base}${pageSuffix}.${ext}`;
    }

    // M/D または M月D日 パターン（当年を補完）
    const shortDate = itemName.match(/(\d{1,2})[/月](\d{1,2})日?/);
    if (shortDate) {
        const year = new Date().getFullYear();
        const [matched, m, d] = shortDate;
        const dateStr = `${year}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
        const title = safe(itemName.replace(matched, '').replace(/^[\s　\-－―]+/, '').replace(/[\s　\-－―]+$/, ''));
        const base = title ? `${dateStr}-${title}` : dateStr;
        return `${prefix}${base}${pageSuffix}.${ext}`;
    }

    // パターンなし → そのまま
    return `${prefix}${safe(itemName)}${pageSuffix}.${ext}`;
}

// ── ファイルダウンロード ─────────────────────────────────────────────
async function downloadFile(url, destPath, jar) {
    const r = await fetch(url, { headers: { Cookie: cookieStr(jar) }, redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ct = r.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) throw new Error('got HTML (not a file)');
    await pipeline(r.body, createWriteStream(destPath));
}

// ── Downloads フォルダから classes/ へ格納 ──────────────────────────
function sortDownloads() {
    if (!existsSync(DOWNLOADS_DIR)) {
        console.error(`Downloadsフォルダが見つかりません: ${DOWNLOADS_DIR}`);
        console.error('DOWNLOADS_DIR 環境変数で指定してください');
        process.exit(1);
    }

    const files = readdirSync(DOWNLOADS_DIR);
    const moved = [];
    const skipped = [];

    for (const filename of files) {
        const m = filename.match(/^([a-z][a-z0-9-]+)_(.+)$/);
        if (!m) continue;

        const [, folder, rest] = m;
        const course = COURSES.find(c => c.folder === folder);
        if (!course) continue;

        const extMatch = rest.match(/\.([^.]+)$/);
        if (!extMatch) continue;
        const ext = extMatch[1];
        const baseName = rest.slice(0, -(ext.length + 1));

        const destDir = path.join(CLASSES_DIR, folder);
        if (!existsSync(destDir)) {
            console.log(`[${course.name}] 保存先なし → スキップ: ${filename}`);
            continue;
        }

        const newName = inferFilename(baseName, ext, 1, 1);
        const destPath = path.join(destDir, newName);

        if (existsSync(destPath)) {
            skipped.push({ course: course.name, filename, newName });
            continue;
        }

        renameSync(path.join(DOWNLOADS_DIR, filename), destPath);
        moved.push({ course: course.name, from: filename, to: newName });
    }

    if (moved.length === 0 && skipped.length === 0) {
        console.log('対象ファイルはありませんでした');
    }
    if (moved.length > 0) {
        console.log(`\n── 格納 ${moved.length}件 ──`);
        for (const { course, from, to } of moved) {
            console.log(`  [${course}] ${from} → ${to}`);
        }
    }
    if (skipped.length > 0) {
        console.log(`\n── スキップ（既存） ${skipped.length}件 ──`);
        for (const { course, filename, newName } of skipped) {
            console.log(`  [${course}] ${filename} → ${newName} が既に存在`);
        }
    }
}

// ── メイン処理 ───────────────────────────────────────────────────────
async function main() {
    if (process.argv.includes('--sort')) {
        sortDownloads();
        return;
    }

    if (!WEBCLASS_ID || !WEBCLASS_PASSWORD) {
        console.error('WEBCLASS_ID と WEBCLASS_PASSWORD を設定してください');
        process.exit(1);
    }

    const listMode = process.argv.includes('--list');

    console.log('ログイン中...');
    const jar        = await login(WEBCLASS_ID, WEBCLASS_PASSWORD);
    const downloaded = loadDownloaded();
    console.log('ログイン完了');

    const newFiles = [];
    const noPdf = [];
    const allPending = [];

    for (const course of COURSES) {
        if (!course.folder) continue;

        const destDir = path.join(CLASSES_DIR, course.folder);
        if (!existsSync(destDir)) {
            console.log(`[${course.name}] 保存先なし → スキップ`);
            continue;
        }

        let courseHtml;
        try {
            ({ html: courseHtml } = await fetchPage(`${WEBCLASS}/course.php/${course.id}/login`, jar));
        } catch (e) {
            console.warn(`[${course.name}] コース取得失敗: ${e.message}`);
            continue;
        }

        const materials = parseMaterialLinks(courseHtml);

        if (listMode) {
            if (materials.length === 0) continue;
            console.log(`\n[${course.name}]`);
            for (const mat of materials) {
                const mark = downloaded.has(mat.contentsId) ? '済' : '未';
                console.log(`  [${mark}][${mat.category}] ${mat.name}  (${mat.contentsId})`);
                if (!downloaded.has(mat.contentsId)) allPending.push({ course: course.name, mat });
            }
            continue;
        }

        for (const mat of materials) {
            if (!downloaded.has(mat.contentsId)) allPending.push({ course: course.name, mat });
            if (downloaded.has(mat.contentsId)) continue;

            // do_contents を叩いてセッション状態を確立（リダイレクトは無視）
            await fetch(`${WEBCLASS}/do_contents.php?reset_status=1&set_contents_id=${mat.contentsId}`, {
                headers: { Cookie: cookieStr(jar) }, redirect: 'follow',
            }).then(r => { parseCookies(r, jar); return r.text(); }).catch(() => {});

            let files;
            try {
                files = await getTextbookFiles(mat.contentsId, course.id, jar);
            } catch (e) {
                console.warn(`  [${mat.name}] file取得失敗: ${e.message}`);
                continue;
            }

            if (!files.length) {
                noPdf.push({ course: course.name, name: mat.name });
                downloaded.add(mat.contentsId);
                saveDownloaded(downloaded);
                continue;
            }

            let allOk = true;
            for (const fileUrl of files) {
                const ext      = decodeURIComponent(fileUrl.split('/').pop()).split('.').pop();
                const prefix   = mat.category === '資料' ? '' : `${mat.category}-`;
                const destName = inferFilename(mat.name, ext, files.indexOf(fileUrl) + 1, files.length, prefix);
                const destPath = path.join(destDir, destName);

                try {
                    await downloadFile(fileUrl, destPath, jar);
                    newFiles.push({ course: course.name, file: path.basename(destPath) });
                } catch (e) {
                    console.warn(`  [${mat.name}] ダウンロード失敗: ${e.message}`);
                    allOk = false;
                }
            }

            if (allOk) {
                downloaded.add(mat.contentsId);
                saveDownloaded(downloaded);
            }
        }
    }

    if (!listMode) {
        if (newFiles.length === 0 && noPdf.length === 0) {
            console.log('\n新しいファイルはありませんでした');
        } else {
            if (newFiles.length > 0) {
                console.log(`\n── 新規ダウンロード ${newFiles.length}件 ──`);
                for (const { course, file } of newFiles) {
                    console.log(`  [${course}] ${file}`);
                }
            }
            if (noPdf.length > 0) {
                console.log(`\n── PDFなし ${noPdf.length}件 ──`);
                for (const { course, name } of noPdf) {
                    console.log(`  [${course}] ${name}`);
                }
            }
        }
    }

    const remaining = allPending.filter(({ mat }) => !downloaded.has(mat.contentsId));
    if (remaining.length > 0) {
        console.log(`\n── 未ダウンロード ${remaining.length}件 ──`);
        for (const { course, mat } of remaining) {
            console.log(`  [${course}][${mat.category}] ${mat.name}`);
        }
    }
}

main().catch(e => { console.error(e); process.exit(1); });
