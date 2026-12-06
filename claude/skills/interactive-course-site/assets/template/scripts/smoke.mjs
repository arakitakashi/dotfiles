#!/usr/bin/env node
/**
 * 実際のブラウザで、読者の操作を一通りなぞる。
 *   - キーボードだけで全レッスンを最後まで進められる（予測問題は答えるまで先へ進めない）
 *   - 最後まで進むとレッスンが完了になり、進捗が保存される
 *   - 検索パレット、チートシート、用語集が開く
 *   - AI との対話: キーがなければ質問文を作り、キーがあれば応答を流して表示する（API は模擬する）。
 *     応答の HTML は無害化され、予測に答える前の本文は AI に渡らない
 *   - 理解度の管理が on のコースでは: 確認問題に答えると段階の印が付き、理解度のページに載り、AI の採点が記録される
 *   - ハンズオンが on のコースでは: ラボが開き、予測に答えるまで貼り付け欄が出ず、違う出力では完了にならず、
 *     出力の例を貼ると完了になり、貼った出力は保存されず、API キーらしい文字列は AI に渡る前に伏せられる
 *   - 動きを減らす設定では、落ち着いたあとに動き続けるアニメーションがない
 *   - コンソールにエラーが出ない
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
// 理解度の管理が on かどうかは、画面ではなくコース定義から読む（機能の出力で機能の有無を決めない）
const { course } = await server.ssrLoadModule('/src/content/course.ts');
const masteryOn = course.mastery === true;
const masteryKey = `course:${course.id}:mastery`;
const labOn = course.handsOn === true;
const labKey = `course:${course.id}:lab`;
const labLessons = course.modules.flatMap((m) => m.lessons).filter((l) => l.lab);
let browser;
try { browser = await chromium.launch({ channel: 'chrome' }); } catch { browser = await chromium.launch(); }

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

try {
  /* ── 1. キーボードだけで完走 ── */
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => failures.push(`例外: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`console.error: ${m.text()}`); });
  await page.goto(base);
  await page.waitForSelector('.tdot');
  const lessons = await page.$$eval('.sidebar .lesson-link', (as) => as.map((a) => a.getAttribute('href').split('/')[1]));

  for (const lesson of lessons) {
    await page.goto(`${base}#/${lesson}/1`);
    await page.waitForTimeout(150);
    const count = await page.$$eval('.tdot', (n) => n.length);
    for (let step = 1; step < count; step++) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(60);
      // 解説の部品が潰れていない（表が高さ数 px になる、といった崩れを拾う）
      const squashed = await page.$$eval('.guide__rest:not([hidden]) > *, .predict', (els) => els.filter((n) => n.getBoundingClientRect().height < 16).map((n) => n.className));
      check(squashed.length === 0, `${lesson}#${step + 1}: 解説の部品が潰れている（${squashed.join(', ')}）`);
      if (await page.$('.opt:not([disabled])')) {
        // 未回答のまま → を押しても進まないこと
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(60);
        check(page.url().endsWith(`#/${lesson}/${step + 1}`), `${lesson}#${step + 1}: 予測に答える前に先へ進めてしまう`);
        check(await page.$eval('.guide__rest', (n) => n.hidden), `${lesson}#${step + 1}: 予測に答える前に本文が見えている`);
        await page.focus('.opt:not([disabled])');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(60);
        check(await page.$('.predict__result'), `${lesson}#${step + 1}: 答え合わせが表示されない`);
      }
      check(page.url().endsWith(`#/${lesson}/${step + 1}`), `${lesson}: → キーでステップ ${step + 1} に進めない（現在 ${page.url()}）`);
      const label = await page.getAttribute('.stage-svg', 'aria-label');
      check(label && label.length > 8, `${lesson}#${step + 1}: 図の代替テキストがない`);
    }
    check(await page.$(`.lesson-link.is-done[href="#/${lesson}/1"]`), `${lesson}: 最後まで進んでも完了にならない`);
    // 理解度の管理が on なら、最後のステップに確認問題が出る。全問に答えると結果が出て、目次に段階の印が付く
    if (masteryOn) {
      const n = await page.$$eval('.check', (els) => els.length);
      check(n >= 1, `${lesson}: 最後のステップに確認問題が出ていない（${n} 問）`);
      for (let k = 0; k < n; k++) {
        await page.focus(`.check[data-k="${k}"] .copt:not([disabled])`);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(40);
        check(await page.$(`.check[data-k="${k}"] .check__result`), `${lesson}: 確認問題 ${k + 1} の答え合わせが出ない`);
      }
      check(await page.$('.checks__sum'), `${lesson}: 確認問題を解き終えても結果が出ない`);
      // 到達しただけでは「読んだ」。答えた結果が記録されていれば、「理解した」か「要復習」になる
      check(await page.$(`.lesson-link[href="#/${lesson}/1"] .lvl:is([data-level="understood"], [data-level="weak"])`), `${lesson}: 確認問題を解いても、目次の理解度の印が変わらない`);
      const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), masteryKey);
      check(Object.keys(saved.checks ?? {}).filter((k) => k.startsWith(`${lesson}:`)).length === n, `${lesson}: 確認問題の結果が保存されていない`);
      check(page.url().endsWith(`#/${lesson}/${count}`), `${lesson}: 確認問題に答えるとステップが動く`);
    }
    check((await page.$$eval('.goals li:not(.is-on)', (n) => n.length)) === 0, `${lesson}: 最後まで進んでもチェックの付かない学習目標がある`);
  }

  // 「次へ」をキーボードで押しても、フォーカスが同じボタンに残る（毎回先頭から辿り直させない）
  await page.goto(`${base}#/${lessons[0]}/1`);
  await page.waitForTimeout(150);
  await page.focus('.guide__nav [data-act="next"]');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
  check(await page.evaluate(() => !!document.activeElement?.closest('.guide')), '「次へ」を押すとフォーカスが解説カードの外へ落ちる');

  // 「本文へ移動」は URL を変えず、ステップも動かさない
  const before = page.url();
  await page.focus('.skip');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
  check(page.url() === before, `スキップリンクで URL が変わる（${page.url()}）`);
  check(await page.evaluate(() => document.activeElement?.id === 'guide'), 'スキップリンクで解説カードにフォーカスが移らない');

  // 壊れた URL でも落ちずに表示される
  await page.goto(`${base}#/%E0%A4%A`);
  await page.waitForTimeout(150);
  check(await page.$('.guide__title'), '壊れた URL を開くと何も表示されない');

  // 小さい画面で文字が隠れても、ボタンとナビに名前がある
  const unnamed = await page.$$eval('.tool, .nav a, .iconbtn, .searchbtn', (els) => els.filter((n) => !n.getAttribute('aria-label')).length);
  check(unnamed === 0, `名前（aria-label）のないボタン・リンクが ${unnamed} 個ある`);

  await page.goto(`${base}#/${lessons[lessons.length - 1]}/${await page.$$eval('.tdot', (n) => n.length)}`);
  await page.waitForTimeout(150);

  // 現在地が支援技術に伝わる
  check(await page.$('.tdot[aria-current="step"]'), 'タイムラインの現在地に aria-current がない');
  check(await page.$('.lesson-link[aria-current]'), '目次の現在地に aria-current がない');
  check((await page.textContent('#live'))?.length > 4, 'ステップの変更が live region で告知されない');

  // 動きを減らす設定: 落ち着いたあとに動き続けるものがない
  await page.waitForTimeout(400);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  check(running === 0, `動きを減らす設定なのに、動き続けるアニメーションが ${running} 個ある`);

  // 再読み込みしても進捗が残り、続きから始まる
  await page.goto(base);
  await page.waitForSelector('.tdot');
  check(await page.$('.lesson-link.is-done'), '再読み込みで進捗が消える');

  /* ── 2. 検索・チートシート・用語集 ── */
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.palette[open]');
  check((await page.$$eval('.hit', (n) => n.length)) >= lessons.length, '空の検索でレッスン一覧が出ない');
  const firstTerm = await page.evaluate(() => document.querySelector('.guide .term')?.textContent ?? '');
  await page.keyboard.type('zzqqxx');
  await page.waitForTimeout(60);
  check(await page.$('.palette__empty .chipbtn'), '検索 0 件のときに候補の語が出ない');
  await page.keyboard.press('Escape');
  check(!(await page.$('.palette[open]')), 'Esc で検索が閉じない');

  await page.goto(`${base}#/~cheatsheet`);
  await page.waitForTimeout(100);
  check((await page.$$eval('.sheetcard', (n) => n.length)) === lessons.length, 'チートシートに載っていないレッスンがある（recap の takeaways を確認）');
  await page.goto(`${base}#/~glossary`);
  await page.waitForTimeout(100);
  check((await page.$$eval('.gloss', (n) => n.length)) > 0, '用語集が空');
  void firstTerm;
  if (masteryOn) {
    await page.goto(`${base}#/~mastery`);
    await page.waitForTimeout(100);
    check((await page.$$eval('.mcard', (n) => n.length)) === lessons.length, '理解度のページに載っていないレッスンがある');
    check(await page.$('.lvbar i'), '理解度のページに、段階の内訳が出ていない');
    check((await page.$$eval('.mcard__head .lvl:is([data-level="understood"], [data-level="weak"])', (n) => n.length)) === lessons.length, '確認問題を解いたのに、理解度のページの段階が変わらないレッスンがある');
  } else {
    await page.goto(`${base}#/~mastery`);
    await page.waitForTimeout(100);
    check(!(await page.$('.mcard')) && !(await page.$('.checks')), '理解度の管理が off なのに、理解度のページや確認問題が出ている');
    check(!(await page.$('.nav a[data-view="mastery"], .lesson-link__lv, [data-tutor="grade"]')), '理解度の管理が off なのに、ナビ・目次の印・採点ボタンのどれかが出ている');
    check((await page.evaluate((k) => localStorage.getItem(k), masteryKey)) === null, '理解度の管理が off なのに、理解度の記録が保存されている');
  }

  /* ── 2b. ハンズオン（ラボ） ── */
  if (labOn) {
    await page.goto(`${base}#/~labs`);
    await page.waitForTimeout(100);
    check((await page.$$eval('.sheetcard[data-lab]', (n) => n.length)) === labLessons.length, 'ハンズオンの一覧に載っていないラボがある');
    for (const L of labLessons) {
      await page.goto(`${base}#/${L.id}/lab`);
      await page.waitForTimeout(120);
      check((await page.$$eval('.ltask', (n) => n.length)) === L.lab.tasks.length, `${L.id}: ラボの手順が全部は出ていない`);
      check((await page.evaluate(() => { const p = document.querySelector('.page'); return p.scrollWidth - p.clientWidth; })) <= 1, `${L.id}: ラボが横にはみ出している`);
      check((await page.$$eval('.cmd [data-act="lab-copy"]', (n) => n.length)) >= L.lab.tasks.filter((t) => t.run).length + 1, `${L.id}: コピーのボタンがないコマンドがある`);
      for (let k = 0; k < L.lab.tasks.length; k++) {
        const task = L.lab.tasks[k], card = `.ltask[data-k="${k}"]`;
        if (task.predict) {
          check(!(await page.$(`${card} .lverify, ${card} [data-act="lab-self"], ${card} .lmore pre`)), `${L.id} 手順 ${k + 1}: 予測に答える前に、貼り付け欄か出力の例が出ている`);
          await page.focus(`${card} .copt:not([disabled])`);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(40);
          check(!(await page.$(`${card} .predict__result`)), `${L.id} 手順 ${k + 1}: 実行する前に、予測の答え合わせが出ている`);
        }
        if (task.expect) {
          if (task.expect.checks.some((c) => !c.absent)) {
            await page.fill(`${card} .lverify textarea`, 'zz-smoke-wrong-output');
            await page.click(`${card} .lverify [type="submit"]`);
            await page.waitForTimeout(40);
            check(!(await page.$(`${card}.is-done`)) && (await page.$(`${card} .lres .is-ng`)), `${L.id} 手順 ${k + 1}: 違う出力でも完了になる（または、外れた条件が示されない）`);
          }
          await page.fill(`${card} .lverify textarea`, task.expect.sample);
          await page.press(`${card} .lverify textarea`, 'Control+Enter');
        } else await page.click(`${card} [data-act="lab-self"]`);
        await page.waitForTimeout(40);
        check(await page.$(`${card}.is-done .ltask__explain`), `${L.id} 手順 ${k + 1}: 出力の例を貼っても完了にならない（または説明が出ない）`);
        if (task.predict) check(await page.$(`${card} .predict__result`), `${L.id} 手順 ${k + 1}: 手順を終えても、予測の答え合わせが出ない`);
      }
      check(await page.isVisible('.lab__alldone'), `${L.id}: 全部の手順を終えても、その旨が出ない`);
      check(await page.$(`.lesson-link[href="#/${L.id}/1"] .lesson-link__lab`), `${L.id}: ラボを終えても、目次に印が付かない`);
      await page.click('[data-act="lab-clean"]');
      check((await page.getAttribute('[data-act="lab-clean"]', 'aria-pressed')) === 'true', `${L.id}: 後片付けの印が付かない`);
    }
    const store = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    check(!store.includes('zz-smoke-wrong-output'), '貼り付けた出力が保存されている');
    const savedLab = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), labKey);
    check(Object.keys(savedLab.tasks ?? {}).length === labLessons.reduce((n, l) => n + l.lab.tasks.length, 0), 'ラボの進み具合が保存されていない');
    await page.reload();
    await page.waitForSelector('.ltask');
    check((await page.$$eval('.ltask:not(.is-done)', (n) => n.length)) === 0, '再読み込みでラボの進み具合が消える');
    // レッスンからラボへの入口
    const L0 = labLessons[0];
    await page.goto(`${base}#/${L0.id}/${L0.steps.length}`);
    await page.waitForTimeout(120);
    check(await page.$('.lhead__lab .modebtn'), 'レッスンの見出しに、ラボへの入口がない');
    check(await page.$('.guide .labcard'), '最後のステップに、ラボへの入口がない');
    if (masteryOn && L0.lab.tasks.some((t) => t.goal != null)) {
      await page.goto(`${base}#/~mastery`);
      await page.waitForTimeout(100);
      check(await page.$(`.mcard[data-lesson="${L0.id}"] .lvl[data-level="practiced"]`), 'ラボを終えても、理解度のページに「手を動かした」の印が付かない');
    }
  } else {
    await page.goto(`${base}#/~labs`);
    await page.waitForTimeout(100);
    check(!(await page.$('.sheetcard[data-lab]')), 'ハンズオンが off なのに、ラボの一覧が出ている');
    await page.goto(`${base}#/${lessons[0]}/lab`);
    await page.waitForTimeout(100);
    check(!(await page.$('.ltask')) && (await page.isVisible('.guide__title')), 'ハンズオンが off なのに、ラボが開く');
    check(!(await page.$('.nav a[data-view="labs"], .modebtn, .labcard, .lesson-link__lab')), 'ハンズオンが off なのに、ナビかラボへの入口が出ている');
    check((await page.evaluate((k) => localStorage.getItem(k), labKey)) === null, 'ハンズオンが off なのに、ラボの記録が保存されている');
  }
  await page.close();

  /* ── 3. AI との対話（API は模擬する。実際の通信はしない） ── */
  const chat = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  chat.on('pageerror', (e) => failures.push(`例外(対話): ${e.message}`));
  chat.on('console', (m) => { if (m.type() === 'error') failures.push(`console.error(対話): ${m.text()}`); });
  const sent = [];
  const sseOf = (parts) => [
    ['message_start', { type: 'message_start', message: { id: 'msg_smoke', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ...parts.map((text) => ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }]),
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 12 } }],
    ['message_stop', { type: 'message_stop' }],
  ].map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');
  const sse = sseOf(['模擬の**応答**です。', '<img src=x onerror="window.__xss=1">']);
  const sseGrade = sseOf([JSON.stringify({ verdict: 'ok', feedback: '模擬の講評です。' })]);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
  await chat.route('https://api.anthropic.com/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = req.postDataJSON();
    sent.push({ body, key: req.headers()['authorization'] });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: body.output_config?.format ? sseGrade : sse });
  });
  await chat.goto(`${base}#/${lessons[0]}/1`);
  await chat.waitForSelector('.tutor__bar');
  check((await chat.getAttribute('.tutor__bar', 'aria-expanded')) === 'false', '対話の窓が最初から開いている');
  await chat.click('.tutor__bar');
  check(await chat.isVisible('.tutor__form textarea'), '対話の窓が開かない');
  check(!(await chat.isVisible('.goals')), '対話を開いても学習目標が畳まれない（解説と対話が窮屈になる）');

  // 入力欄では、矢印キーでステップが動かない
  await chat.focus('.tutor__form textarea');
  await chat.keyboard.type('なぜですか');
  await chat.keyboard.press('ArrowRight');
  check(chat.url().endsWith(`#/${lessons[0]}/1`), '対話の入力中に矢印キーでステップが動く');

  // キーがなければ、文脈を入れた質問文を作る
  const title1 = await chat.textContent('.guide__title');
  await chat.keyboard.press('Enter');
  const handoff = await chat.inputValue('.handoff textarea').catch(() => '');
  check(handoff.includes('なぜですか') && handoff.includes(title1), 'キーがないとき、質問とステップの内容を入れた質問文が作られない');
  check(sent.length === 0, 'キーがないのに API を呼んでいる');

  // キーがあれば、応答を流して表示する
  await chat.click('[data-tutor="settings"]');
  await chat.fill('.tutor__settings [name="key"]', 'sk-ant-smoke');
  await chat.keyboard.press('Tab');
  await chat.fill('.tutor__form textarea', 'もう一度聞きます');
  await chat.press('.tutor__form textarea', 'Enter');
  await chat.waitForSelector('.tmsg--assistant:not(.is-live)', { timeout: 15000 }).catch(() => {});
  check((await chat.innerHTML('.tutor__log')).includes('<b>応答</b>'), '対話の応答が表示されない（または太字が変換されない）');
  check((await chat.$$eval('.tutor__log img', (n) => n.length)) === 0 && !(await chat.evaluate(() => window.__xss)), '対話の応答に含まれる HTML が無害化されていない');
  check(sent[0]?.key === 'Bearer sk-ant-smoke', 'API キーが要求に付いていない');
  check(sent[0]?.body.messages[0].content.includes(title1), 'API への要求に、いまのステップの内容が入っていない');
  check(!(await chat.evaluate(() => JSON.stringify({ ...localStorage }))).includes('sk-ant-smoke'), '保存を選んでいないのに、API キーが保存されている');

  // 予測に答える前は、本文を AI に渡さない
  const steps0 = await chat.$$eval('.tdot', (n) => n.length);
  let held = 0;
  for (let n = 2; n <= steps0 && !held; n++) {
    await chat.goto(`${base}#/${lessons[0]}/${n}`);
    await chat.waitForTimeout(80);
    if (await chat.$('.opt:not([disabled])')) held = n;
  }
  if (held) {
    check(await chat.isVisible('.tutor__held'), '予測に未回答なのに、その旨が対話の窓に出ていない');
    await chat.fill('.tutor__form textarea', '答えは?');
    await chat.press('.tutor__form textarea', 'Enter');
    await chat.waitForFunction((n) => document.querySelectorAll('.tmsg--assistant:not(.is-live)').length >= n, 2, { timeout: 15000 }).catch(() => {});
    const asked = sent[sent.length - 1]?.body.messages.map((m) => m.content).join('\n') ?? '';
    await chat.click('.opt:not([disabled])');
    await chat.waitForTimeout(80);
    const body = (await chat.textContent('.guide__body p')) ?? '';
    const explain = ((await chat.textContent('.predict__result')) ?? '').replace(/^\S+\s/, '');
    check(asked.includes('答えは?') && !asked.includes(body.slice(0, 24)) && !asked.includes(explain.slice(0, 24)), '予測に答える前の質問に、本文か解説が入っている');
    check(!(await chat.isVisible('.tutor__held')), '予測に答えたあとも、未回答の表示が残っている');
  }
  // 理解度の管理が on なら、自分の説明を AI に採点してもらえて、判定が記録される
  if (masteryOn) {
    await chat.goto(`${base}#/${lessons[0]}/${steps0}`);
    await chat.waitForTimeout(100);
    const before = await chat.$$eval('.tmsg--assistant:not(.is-live)', (n) => n.length);
    await chat.click('[data-tutor="grade"]');
    check(await chat.isVisible('.tutor__grade select'), '採点する学習目標を選べない');
    await chat.fill('.tutor__form textarea', '自分の言葉での説明です');
    await chat.press('.tutor__form textarea', 'Enter');
    await chat.waitForFunction((n) => document.querySelectorAll('.tmsg--assistant:not(.is-live)').length > n, before, { timeout: 15000 }).catch(() => {});
    check((await chat.textContent('.tutor__log'))?.includes('模擬の講評です。'), '採点の講評が表示されない');
    const graded = sent[sent.length - 1]?.body;
    check(graded?.output_config?.format?.type === 'json_schema' && graded.messages[0].content.includes('自分の言葉での説明です'), '採点の要求の形が違う');
    await chat.goto(`${base}#/~mastery`);
    await chat.waitForTimeout(100);
    check((await chat.textContent('.mgoal__ai').catch(() => ''))?.includes('模擬の講評です。'), 'AI の判定が理解度のページに記録されていない');
    check(await chat.$('.mcard .lvl[data-level="understood"]'), 'AI に「説明できている」と判定されても、段階が上がらない');
  }
  // ラボでは、いまの手順と貼った出力が AI に渡る。API キーらしい文字列は伏せる
  if (labOn) {
    const L = labLessons[0], k = L.lab.tasks.findIndex((t) => t.expect && t.expect.checks.some((c) => !c.absent));
    if (k >= 0) {
      const card = `.ltask[data-k="${k}"]`;
      await chat.goto(`${base}#/${L.id}/lab`);
      await chat.waitForSelector('.ltask');
      check(await chat.isVisible('.tutor__bar'), 'ラボの画面に、対話の窓が出ていない');
      // 予測に答える前に聞いても、その手順の予測の解説と説明は AI に渡らない
      const kp = L.lab.tasks.findIndex((t) => t.predict);
      if (kp >= 0) {
        const m0 = sent.length, tp = L.lab.tasks[kp];
        await chat.focus(`.ltask[data-k="${kp}"] .copt:not([disabled])`);
        await chat.fill('.tutor__form textarea', 'zz-smoke-before-predict');
        await chat.press('.tutor__form textarea', 'Enter');
        await chat.waitForFunction(() => !document.querySelector('.tutor__log .is-live'), null, { timeout: 15000 }).catch(() => {});
        const pre = sent.slice(m0).map((x) => x.body.messages.map((m) => m.content).join('\n')).join('\n');
        check(pre.includes('zz-smoke-before-predict') && pre.includes(tp.title), 'ラボでの質問に、いまの手順が入っていない');
        check(!pre.includes(tp.predict.explain.slice(0, 20)) && !pre.includes(tp.explain.slice(0, 20)), 'ラボの予測に答える前の質問に、予測の解説か手順の説明が入っている');
        // 答えたあとも、手順を終えるまでは、正解と説明を渡さない
        await chat.click(`.ltask[data-k="${kp}"] .copt:not([disabled])`);
        const m1 = sent.length;
        await chat.fill('.tutor__form textarea', 'zz-smoke-after-predict');
        await chat.press('.tutor__form textarea', 'Enter');
        await chat.waitForFunction((n) => document.querySelectorAll('.tutor__log .tmsg--user').length >= n && !document.querySelector('.tutor__log .is-live'), 2, { timeout: 15000 }).catch(() => {});
        const post = sent.slice(m1).map((x) => x.body.messages.map((m) => m.content).join('\n')).join('\n');
        check(post.includes('zz-smoke-after-predict') && !post.includes(tp.predict.explain.slice(0, 20)) && !post.includes(tp.explain.slice(0, 20)), 'ラボの手順を終える前の質問に、予測の解説か手順の説明が入っている');
      }
      if (await chat.$(`${card} .copt:not([disabled])`)) await chat.click(`${card} .copt:not([disabled])`);
      await chat.fill(`${card} .lverify textarea`, 'zz-smoke-boom key=sk-ant-api03-SMOKESMOKESMOKESMOKESMOKE');
      await chat.click(`${card} .lverify [type="submit"]`);
      await chat.waitForTimeout(60);
      check(await chat.isVisible(`${card} .lverify__secret`), 'API キーらしい文字列を貼っても、注意が出ない');
      const n0 = sent.length;
      await chat.click(`${card} [data-act="lab-ask"]`);
      check((await chat.inputValue('.tutor__form textarea')).length > 4, '「AI に聞く」で、質問の下書きが入らない');
      await chat.press('.tutor__form textarea', 'Enter');
      await chat.waitForFunction((n) => window.__n !== n && !document.querySelector('.tutor__log .is-live') && document.querySelector('.tutor__form textarea').value === '', null, { timeout: 15000 }).catch(() => {});
      await chat.waitForTimeout(300);
      const asked = sent.slice(n0).map((x) => x.body.messages.map((m) => m.content).join('\n')).join('\n');
      check(asked.includes(L.lab.title) && asked.includes(L.lab.tasks[k].title) && asked.includes('zz-smoke-boom'), 'ラボでの質問に、手順と貼った出力が入っていない');
      check(!asked.includes('sk-ant-api03-SMOKE'), 'API キーらしい文字列が、伏せられずに AI へ渡っている');
      // 貼った出力は、対話の履歴と一緒にも保存しない
      const kept = await chat.evaluate(() => JSON.stringify({ ...localStorage }));
      check(kept.includes('course:') && !kept.includes('zz-smoke-boom'), '貼り付けた出力が、対話の履歴と一緒に保存されている');
      // 貼り付けを書き換えたら、前の照合の結果は消える
      await chat.fill(`${card} .lverify textarea`, 'zz-smoke-edited');
      check(!(await chat.$(`${card} .lres, ${card} .lverify__msg`)), '貼り付けを書き換えても、前の照合の結果が残っている');
    }
  }
  await chat.close();

  /* ── 4. 小さい画面: 横にはみ出さず、図が見えたまま読める ── */
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  phone.on('pageerror', (e) => failures.push(`例外(モバイル): ${e.message}`));
  await phone.goto(`${base}#/${lessons[0]}/2`);
  await phone.waitForTimeout(1800);
  check((await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, 'モバイルで横にはみ出している');
  await phone.evaluate(() => scrollTo(0, 600));
  await phone.waitForTimeout(200);
  const top = await phone.$eval('.stage', (n) => n.getBoundingClientRect().top);
  check(top >= 0 && top < 120, `モバイルで本文を読み進めると図が画面外に出る（top=${Math.round(top)}）`);
  const scale = await phone.evaluate(() => {
    const svg = document.querySelector('.stage-svg');
    return svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
  });
  check(scale >= 0.6, `モバイルで図が小さすぎる（倍率 ${scale.toFixed(2)}）`);
  await phone.click('.tutor__bar');
  await phone.waitForTimeout(150);
  check(await phone.isVisible('.tutor__form textarea'), 'モバイルで対話の窓が開かない');
  check((await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, 'モバイルで対話を開くと横にはみ出す');
  if (labOn) {
    await phone.goto(`${base}#/${labLessons[0].id}/lab`);
    await phone.waitForSelector('.ltask');
    check((await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1, 'モバイルでラボが横にはみ出している');
    check(await phone.isVisible('.tutor__bar'), 'モバイルのラボで、対話の窓が出ていない');
  }
  await phone.close();
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.log('スモークテスト失敗:');
  for (const f of [...new Set(failures)]) console.log(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log(`スモークテスト OK（キーボード完走 / 予測のゲート / 進捗の保存 / 検索 / AI との対話 / ${labOn ? 'ハンズオン / ' : ''}動きを減らす設定 / モバイル）`);
}
