// 제약바이오의 정석 채용달력 보조 점검 (LLM 없음, 토큰 0). 추가만 하며 기존 공고는 수정·삭제·마감하지 않는다.
// Usage: node tools/biojungsuk_check.js [--apply]   (needs playwright-core and Chrome, same as official_check.js)
// 신입/인턴 표기 공고 중 companies.json에 있는 기업만 postings.json에 추가한다. 그 외 기업은 UNKNOWN_CO로 출력만 한다.
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');
const APPLY = process.argv.includes('--apply');
const DATA = path.join(__dirname, '..', 'data', 'postings.json');
const COS = path.join(__dirname, '..', 'data', 'companies.json');
const URL_CAL = 'https://gmpai.co.kr/%EC%A0%9C%EC%95%BD%EB%B0%94%EC%9D%B4%EC%98%A4-%EC%B1%84%EC%9A%A9/';
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

// 페이지(iframe 문서) 안에서 실행. 날짜 제목(예: "12월 9일 (수)")을 만나면 이후 행에 그 날짜를 붙인다.
function extractRows() {
  const all = [...document.querySelectorAll('.jc-row, *')].filter((e) => e.classList.contains('jc-row') || (e.children.length === 0 && /^\d{1,2}월 \d{1,2}일/.test(e.textContent.trim())));
  let date = null; const out = [];
  for (const e of all) {
    if (!e.classList.contains('jc-row')) { const m = e.textContent.trim().match(/^(\d{1,2})월 (\d{1,2})일/); date = m ? [+m[1], +m[2]] : date; continue; }
    const a = e.querySelector('.jc-ti');
    if (!a) continue;
    out.push({ co: (e.querySelector('.jc-co') || {}).textContent?.trim() || '', title: a.textContent.trim(), url: a.href, tags: [...e.querySelectorAll('.jc-tag')].map((x) => x.textContent.trim()).join('/'), date });
  }
  const total = (document.body.innerText.match(/공고\s*([\d,]+)건/) || [])[1];
  return { rows: out, total: total ? +total.replace(/,/g, '') : 0 };
}

async function main() {
  const { chromium } = require('playwright-core');
  const db = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  let cos = []; try { const c = JSON.parse(fs.readFileSync(COS, 'utf8')); cos = Array.isArray(c) ? c.map((x) => x.company) : Object.keys(c); } catch (e) {}
  const norm = (x) => String(x || '').replace(/[\s\[\]()㈜(주)]/g, '');
  const known = (co) => cos.some((k) => norm(co).includes(norm(k)) || norm(k).includes(norm(co)));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  let alerts = 0; const rows = new Map();
  try {
    await page.goto(URL_CAL, { waitUntil: 'networkidle', timeout: 60000 });
    const fh = await page.waitForSelector('#bjsJobs', { timeout: 30000 });
    const frame = await fh.contentFrame();
    await frame.waitForSelector('.jc-row', { state: 'attached', timeout: 30000 });
    const grab = async () => { const r = await frame.evaluate(extractRows); r.rows.forEach((x) => { const o = rows.get(x.url); if (!o || (!o.date && x.date)) rows.set(x.url, x); }); return r.total; };
    const total = await grab();
    const btn = await frame.$('button:has-text("다가오는 마감")');
    if (btn) { await btn.click(); await page.waitForTimeout(1500); await grab(); }
    console.log(`채용달력: 표시 총 ${total}건, 읽은 행 ${rows.size}건`);
    if (!total || rows.size < 20) { alerts++; console.log('ALERT 채용달력: 읽은 행이 너무 적음 - 레이아웃 변경 가능성, 수동 확인 필요'); }
  } catch (e) { alerts++; console.log('ALERT 채용달력: ' + e.message.split('\n')[0]); }
  await browser.close();

  const bigrams = (x) => { const g = new Set(); for (let i = 0; i < x.length - 1; i++) g.add(x.slice(i, i + 2)); return g; };
  const similar = (a, b) => { if (!a || !b) return false; if (a === b || a.includes(b) || b.includes(a)) return true; const A = bigrams(a), B = bigrams(b); let n = 0; A.forEach((x) => B.has(x) && n++); return n / (A.size + B.size - n) >= 0.7; };
  const y = +today.slice(0, 4), mo = +today.slice(5, 7);
  const iso = (d) => { if (!d) return null; const yy = d[0] < mo - 1 ? y + 1 : y; return `${yy}-${String(d[0]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`; };
  const added = []; const unknown = new Set();
  for (const r of rows.values()) {
    if (!/신입|인턴/.test(r.title + r.tags)) continue;
    if (/고졸|보훈|장애인|파트타임|아르바이트|전문학사|초대졸/.test(r.title + r.tags)) continue; // 대졸 이상만. 계약직은 허용 (2026-12-08 사용자 기준)
    if (!known(r.co)) { unknown.add(r.co); continue; }
    const dl = iso(r.date);
    const exists = db.postings.some((p) => norm(p.company).includes(norm(r.co)) || norm(r.co).includes(norm(p.company)) ? (p.url === r.url || (similar(norm(p.title), norm(r.title)) && (!dl || !p.deadline || p.deadline.slice(0, 10) === dl))) : false);
    if (exists) continue;
    console.log(`NEW ${r.co} | ${r.title} | ${dl || '상시/미표기'} | ${r.url}`);
    added.push({
      id: 'biojungsuk-' + createHash('sha256').update(JSON.stringify([r.co, r.url, r.title])).digest('hex').slice(0, 24),
      company: r.co, title: r.title, url: r.url, jobFunction: r.tags.split('/')[0] || null, employmentType: r.tags, location: null,
      requiredQualifications: null, preferredQualifications: null, jobDescription: null, postedDate: null, deadline: dl, processSchedule: null,
      source: 'secondary', sourceLabel: '제약바이오의 정석 채용달력', status: 'confirmed',
      note: `${today} biojungsuk_check.js가 채용달력에서 자동 추가. 직무·학력·마감일은 원문 확인 필요.`, firstSeen: today, isNew: true, addedBy: 'biojungsuk_check',
    });
  }
  if (unknown.size) console.log('UNKNOWN_CO(신입/인턴 표기, 기업정보 없어 추가 안 함): ' + [...unknown].join(', '));
  if (APPLY && added.length) { db.postings.push(...added); db.lastUpdated = today; fs.writeFileSync(DATA, JSON.stringify(db, null, 2) + '\n'); }
  console.log(`done: added=${added.length} alerts=${alerts}`);
  process.exit(alerts ? 2 : 0);
}
if (require.main === module) main();
