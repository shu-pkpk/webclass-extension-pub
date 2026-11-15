/**
 * WebClass 構造調査スクリプト（読み取り専用）
 *
 * お知らせ・テキスト連絡がどこにどう載っているかを調べるため、
 * トップページ・各コースページ・各コンテンツの中身のHTMLを保存する。
 * ファイル（PDF等）のダウンロードはしない。
 * テスト・レポート・アンケート系は開くと受験開始などの副作用がありうるので開かない。
 *
 * 出力: investigate-out/（gitignore 済み。個人情報を含むので公開しないこと）
 *
 *   node investigate.mjs            全コース
 *   node investigate.mjs 生化学      名前に一致するコースだけ
 */

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
try {
    readFileSync(path.join(SCRIPT_DIR, '.env'), 'utf8').split('\n').forEach(line => {
        const [k, ...v] = line.split('=');
        if (k && v.length) process.env[k.trim()] ??= v.join('=').trim();
    });
} catch { /* .env なし */ }

const WEBCLASS = 'https://gymnast15.med.kagawa-u.ac.jp/webclass';
const OUT = path.join(SCRIPT_DIR, 'investigate-out');

const COURSES = [
    { id: '3c58a2eebd8d277e8a23660cba8607f2', name: '医学と研究' },
    { id: '38a9d09f451ee1cb82f6c6770d88ca9d', name: '医学・医療と社会' },
    { id: '1af3888f3b4f25f3c99c6d09ca8bdbf7', name: '医療倫理学' },
    { id: '9b3e1287ccdd818baae60be6ec73c9c1', name: '患者との出会い' },
    { id: '19e2e404088da5a87f17b10be54392ce', name: '早期医学実習Ⅱ' },
    { id: '49f9ee1ac60effa5895a47682fb6198e', name: '生化学' },
    { id: '235d2308e5452e1b8e1cbcd801b9d6e2', name: '生理学Ⅱ' },
    { id: '6b114e2b135f7aac169bc428f00951aa', name: '解剖学Ⅱ' },
    { id: 'aea2184cf7cd67f5ea205f70e8a9a8ab', name: '解剖学Ⅰ' },
    { id: '8d5215783015764ce951cc9024a8efa9', name: '分子生物学' },
    // 学年・学部全体のお知らせ用コース
    { id: '31c65e4de58c14975ea9e8acdb140a06', name: '医学科2年生' },
    { id: '9b4243129880f6321a4644f4b7584c74', name: '医学科1-6年生へのお知らせ' },
    { id: '3b02938866a2bddf18177290d549f047', name: '医学部教職員及び学生へのお知らせ' },
];

// 開くと副作用がありうるカテゴリ（受験開始・回答記録など）
const UNSAFE_CATEGORY = /テスト|試験|レポート|アンケート|課題|ドリル|自習|一問一答|quiz|report|exam|survey/i;

// ── cookie / login / fetchPage（sync-materials.mjs と同じ） ─────────────
function parseCookies(res, jar) {
    (res.headers.getSetCookie?.() ?? []).forEach(c => {
        const [nv] = c.split(';');
        const eq = nv.indexOf('=');
        if (eq > 0) jar.set(nv.slice(0, eq).trim(), nv.slice(eq + 1).trim());
    });
    return jar;
}
const cookieStr = jar => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

async function login(id, password) {
    const jar = new Map();
    const r1 = await fetch(`${WEBCLASS}/login.php`);
    parseCookies(r1, jar);
    const html = await r1.text();
    const token = html.match(/name=["']token["']\s+value=["']([^"']+)["']/)?.[1] ?? '';
    const r2 = await fetch(`${WEBCLASS}/login.php`, {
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

async function fetchPage(url, jar, depth = 0) {
    if (depth > 8) throw new Error('too many redirects');
    const r = await fetch(url, { headers: { Cookie: cookieStr(jar) }, redirect: 'follow' });
    parseCookies(r, jar);
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.includes('text/html') && !ct.includes('json')) return { html: null, finalUrl: r.url, ct };
    const html = await r.text();
    const m = html.match(/window(?:\.top)?\.location(?:\.href)?\s*=\s*["']([^"']+)["']/);
    if (m) {
        const next = m[1].replace(/&amp;/g, '&');
        if (!next.includes('logout')) return fetchPage(new URL(next, r.url).href, jar, depth + 1);
    }
    return { html, finalUrl: r.url, ct };
}

// ── ユーティリティ ─────────────────────────────────────────────────
const safe = s => s.replace(/[\/\\:*?"<>|\s]+/g, '_').slice(0, 60);
const save = (rel, content) => {
    const p = path.join(OUT, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content ?? '');
    return p;
};
const strip = html => html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

// コースページの全コンテンツ（カテゴリ問わず）
function parseAllContents(html) {
    const out = [];
    const blocks = html.split(/(?=<div[^>]+class=['"][^'"]*cl-contentsList_content['"\s])/);
    for (const block of blocks) {
        if (!block.includes('cl-contentsList_content')) continue;
        const category = block.match(/cl-contentsList_categoryLabel[^>]*>([^<]+)</)?.[1]?.trim() ?? '(なし)';
        const link = block.match(/cm-contentsList_contentName[\s\S]*?href="([^"]*)"[^>]*>([^<]+)<\/a>/);
        const contentsId = block.match(/set_contents_id=([a-f0-9]+)/)?.[1] ?? null;
        out.push({
            category,
            name: link?.[2]?.trim() ?? '(名前なし)',
            href: link?.[1]?.replace(/&amp;/g, '&') ?? null,
            contentsId,
            blockText: strip(block).slice(0, 400),
        });
    }
    return out;
}

// HTML中のリンク一覧（お知らせ・メッセージ系の入口探し用）
function listLinks(html) {
    const links = new Map();
    for (const m of html.matchAll(/<a[^>]+href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = m[1].replace(/&amp;/g, '&');
        if (href.startsWith('javascript')) continue;
        links.set(href, strip(m[2]).slice(0, 50));
    }
    return [...links.entries()].map(([h, t]) => `${t}\t${h}`).join('\n');
}

// ── main ──────────────────────────────────────────────────────────
async function main() {
    const { WEBCLASS_ID, WEBCLASS_PASSWORD } = process.env;
    if (!WEBCLASS_ID || !WEBCLASS_PASSWORD) { console.error('.env に WEBCLASS_ID / WEBCLASS_PASSWORD がありません'); process.exit(1); }

    const filter = process.argv.slice(2).find(a => !a.startsWith('--'));

    // --probe-report: レポートの開始前ページ（GETのみ）を保存して構造を見る
    if (process.argv.includes('--probe-report')) {
        const jar = await login(WEBCLASS_ID, WEBCLASS_PASSWORD);
        for (const course of (filter ? COURSES.filter(c => c.name.includes(filter)) : COURSES)) {
            const page = await fetchPage(`${WEBCLASS}/course.php/${course.id}/login`, jar);
            const reports = parseAllContents(page.html ?? '').filter(c => c.category.startsWith('レポート') && c.contentsId);
            for (const c of reports.slice(0, 4)) {
                const r = await fetch(`${WEBCLASS}/show_info.php?set_contents_id=${c.contentsId}&language=JAPANESE`,
                    { headers: { Cookie: cookieStr(jar) } });
                parseCookies(r, jar);
                const html = await r.text();
                const base = `report/${safe(course.name)}_${safe(c.name)}`;
                save(`${base}__info.html`, html);
                save(`${base}__info.txt`, strip(html));
                console.log(`[${course.name}] ${c.category} ${c.name}`);
            }
        }
        return;
    }

    // --scan-info: 全「資料」の開始前説明文（#ContentInfo）を一覧化するだけ
    if (process.argv.includes('--scan-info')) {
        const jar = await login(WEBCLASS_ID, WEBCLASS_PASSWORD);
        const rows = [];
        for (const course of (filter ? COURSES.filter(c => c.name.includes(filter)) : COURSES)) {
            const page = await fetchPage(`${WEBCLASS}/course.php/${course.id}/login`, jar);
            for (const c of parseAllContents(page.html ?? '')) {
                if (c.category !== '資料' || !c.contentsId) continue;
                const info = await fetchPage(`${WEBCLASS}/show_info.php?set_contents_id=${c.contentsId}&language=JAPANESE`, jar);
                const td = info.html?.match(/id=['"]ContentInfo['"][\s\S]*?<TD>([\s\S]*?)<\/td>\s*<\/tr>\s*<\/table>/i)?.[1] ?? '';
                const text = strip(td);
                rows.push({ course: course.name, name: c.name, contentsId: c.contentsId, text });
                if (text) console.log(`[${course.name}] ${c.name}\n   ${text.slice(0, 150).replace(/\n/g, ' / ')}`);
            }
        }
        save('scan-info.json', JSON.stringify(rows, null, 2));
        console.log(`\n資料 ${rows.length}件中 説明文あり ${rows.filter(r => r.text).length}件`);
        return;
    }
    const courses = filter ? COURSES.filter(c => c.name.includes(filter)) : COURSES;

    console.log('ログイン中...');
    const jar = await login(WEBCLASS_ID, WEBCLASS_PASSWORD);

    // トップ（ダッシュボード）
    const top = await fetchPage(`${WEBCLASS}/`, jar);
    save('00_top.html', top.html);
    save('00_top_links.tsv', listLinks(top.html ?? ''));
    save('00_top.txt', strip(top.html ?? ''));
    console.log(`トップ: ${top.finalUrl}`);

    // お知らせ一覧・メッセージ受信箱（コース絞り込み時は省略）
    if (!filter) {
        for (const [name, url] of [['01_information', `${WEBCLASS}/information.php/`], ['02_messages', `${WEBCLASS}/messages.php/inbox`]]) {
            try {
                const p = await fetchPage(url, jar);
                save(`${name}.html`, p.html); save(`${name}.txt`, strip(p.html ?? '')); save(`${name}_links.tsv`, listLinks(p.html ?? ''));
                const posts = [...new Set([...(p.html ?? '').matchAll(/information\.php\/post\/(\d+)/g)].map(m => m[1]))].slice(0, 3);
                for (const id of posts) {
                    const q = await fetchPage(`${WEBCLASS}/information.php/post/${id}/`, jar);
                    save(`${name}_post${id}.html`, q.html); save(`${name}_post${id}.txt`, strip(q.html ?? ''));
                }
                console.log(`${name}: ${p.finalUrl}`);
            } catch (e) { console.warn(`${name} 失敗: ${e.message}`); }
        }
    }

    const summary = { top: top.finalUrl, categories: {}, courses: [] };

    for (const course of courses) {
        const dir = safe(course.name);
        let page;
        try { page = await fetchPage(`${WEBCLASS}/course.php/${course.id}/login`, jar); }
        catch (e) { console.warn(`[${course.name}] 取得失敗: ${e.message}`); continue; }

        save(`${dir}/course.html`, page.html);
        save(`${dir}/course.txt`, strip(page.html ?? ''));
        save(`${dir}/course_links.tsv`, listLinks(page.html ?? ''));

        const contents = parseAllContents(page.html ?? '');
        save(`${dir}/contents.json`, JSON.stringify(contents, null, 2));
        console.log(`[${course.name}] コンテンツ ${contents.length}件`);

        // カテゴリごとに最大2件ずつ中身を見る（安全なものだけ）
        const seenPerCat = {};
        for (const c of contents) {
            summary.categories[c.category] = (summary.categories[c.category] ?? 0) + 1;
            if (!c.contentsId || UNSAFE_CATEGORY.test(c.category)) continue;
            seenPerCat[c.category] = (seenPerCat[c.category] ?? 0) + 1;
            if (seenPerCat[c.category] > 2) continue;

            const base = `${dir}/${safe(c.category)}_${safe(c.name)}`;
            try {
                // 「開始」ボタン前の説明ページ（教員が書いた本文が載る）
                const info = await fetchPage(`${WEBCLASS}/show_info.php?set_contents_id=${c.contentsId}&language=JAPANESE`, jar);
                save(`${base}__info.html`, info.html ?? `(non-html: ${info.ct}) ${info.finalUrl}`);
                if (info.html) save(`${base}__info.txt`, strip(info.html));
                if (c.href) {
                    const h = await fetchPage(new URL(c.href, `${WEBCLASS}/`).href, jar);
                    save(`${base}__href.html`, h.html ?? `(non-html: ${h.ct}) ${h.finalUrl}`);
                }
                const d = await fetchPage(`${WEBCLASS}/do_contents.php?reset_status=1&set_contents_id=${c.contentsId}`, jar);
                save(`${base}__do_contents.html`, d.html ?? `(non-html: ${d.ct}) ${d.finalUrl}`);
                const t = await fetchPage(`${WEBCLASS}/txtbk_show_chapter.php?set_contents_id=${c.contentsId}&language=JAPANESE`, jar);
                save(`${base}__chapter.html`, t.html ?? `(non-html: ${t.ct}) ${t.finalUrl}`);
                const json = t.html?.match(/<script[^>]*id="json-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
                if (json) {
                    save(`${base}__chapter.json`, json);
                    // 各ページ本体（テキスト連絡の本文やPDF埋め込みページ）
                    const urls = Object.values(JSON.parse(json).text_urls ?? {}).slice(0, 3);
                    for (const [i, u] of urls.entries()) {
                        const p = await fetchPage(new URL(u, WEBCLASS).href, jar);
                        save(`${base}__text${i + 1}.html`, p.html ?? `(non-html: ${p.ct}) ${p.finalUrl}`);
                        if (p.html) save(`${base}__text${i + 1}.txt`, strip(p.html));
                    }
                }
                console.log(`   ・[${c.category}] ${c.name}`);
            } catch (e) {
                console.warn(`   ・[${c.category}] ${c.name} 失敗: ${e.message}`);
            }
        }
        summary.courses.push({ name: course.name, url: page.finalUrl, count: contents.length });
    }

    save('summary.json', JSON.stringify(summary, null, 2));
    console.log('\nカテゴリ集計:', summary.categories);
    console.log(`保存先: ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
