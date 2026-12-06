#!/usr/bin/env node
/**
 * ハンズオンのラボを、手元で確かめるための道具。ラボの本体は各レッスンの `lab`（src/content/lessons/*.ts）にある。
 *
 *   node scripts/lab.mjs                    ラボの一覧
 *   node scripts/lab.mjs <lesson-id>        ラボのファイルを labs/<lesson-id>/ に書き出す
 *   node scripts/lab.mjs <lesson-id> --run  書き出したうえで、手順のコマンドを上から順に実行し、
 *                                           出力が照合の条件（expect.checks）を満たすかを確かめる。最後に後片付けを実行する
 *   --keep      後片付けを実行しない（起動したものを残して、自分で調べたいとき）
 *   --timeout N 1 手順あたりの上限（秒。既定 180）
 *
 * --run は、ラボに書かれたコマンドをこのマシンでそのまま実行する。書き手が、載せる前に必ず通す。
 * 実際の出力を表示するので、expect.sample にはそれを貼る（頭で組み立てた出力を載せない）。
 */
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--timeout');
const run = args.includes('--run');
const keep = args.includes('--keep');
const timeout = (Number(args[args.indexOf('--timeout') + 1]) || 180) * 1000;

const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
let course, matchOutput;
try {
  ({ course } = await server.ssrLoadModule('/src/content/course.ts'));
  ({ matchOutput } = await server.ssrLoadModule('/src/ui/lab.ts'));
} finally {
  await server.close();
}

const lessons = course.modules.flatMap((m) => m.lessons).filter((l) => l.lab);
if (!id) {
  if (!lessons.length) console.log('ラボのあるレッスンはありません。');
  for (const l of lessons) console.log(`${l.id.padEnd(28)} ${l.lab.title}（${l.lab.tasks.length} 手順 / ${l.lab.minutes} 分）`);
  process.exit(0);
}
const lesson = lessons.find((l) => l.id === id);
if (!lesson) { console.error(`ラボのあるレッスン "${id}" がありません。引数なしで実行すると一覧が出ます。`); process.exit(1); }

// id はディレクトリ名になる。作業用のディレクトリの外を指せない形だけを受け付ける
if (!/^[\w-]+$/.test(lesson.id)) { console.error(`レッスン id "${lesson.id}" は、英数字・ハイフン・下線だけにしてください。`); process.exit(1); }
const lab = lesson.lab;
const dir = path.join(root, 'labs', lesson.id);
await mkdir(dir, { recursive: true });
for (const f of lab.files ?? []) {
  const to = path.resolve(dir, f.path);
  // 作業用のディレクトリの外へは書かない
  if (!to.startsWith(dir + path.sep)) { console.error(`パス "${f.path}" が作業用のディレクトリの外を指しています。`); process.exit(1); }
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, f.content);
}
console.log(`${lab.files?.length ?? 0} 個のファイルを ${path.relative(process.cwd(), dir) || '.'} に書き出しました。`);
if (!run) process.exit(0);

const sh = (cmd) => {
  const r = spawnSync('bash', ['-c', `${cmd}\n`], { cwd: dir, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
  return { out: `${r.stdout ?? ''}${r.stderr ?? ''}`, timedOut: r.error?.code === 'ETIMEDOUT', status: r.status };
};
const indent = (s) => s.replace(/\n+$/, '').split('\n').map((x) => `    ${x}`).join('\n');

let failed = 0;
try {
  lab.tasks.forEach((t, k) => {
    console.log(`\n── ${k + 1} / ${lab.tasks.length}（${t.kind}）${t.title}`);
    if (!t.run) { console.log('    （コマンドなし。読者が組み立てる手順なので、手で確かめる）'); return; }
    console.log(indent(t.run.split('\n').map((x) => `$ ${x}`).join('\n')));
    const r = sh(t.run);
    console.log(indent(r.out || '（出力なし）'));
    if (r.timedOut) { failed++; console.log(`  ✗ ${timeout / 1000} 秒で終わらなかった（サーバーは "nohup … > log 2>&1 &" のように、出力を切り離して起動する）`); return; }
    if (!t.expect) { console.log('  ・照合なし（自己申告の手順）'); return; }
    const m = matchOutput(t.expect, r.out);
    for (const c of m.results) console.log(`  ${c.ok ? '✓' : '✗'} ${c.label}`);
    if (!m.ok) failed++;
  });
} finally {
  if (keep) console.log('\n後片付けは実行していません（--keep）。');
  else { console.log('\n── 後片付け'); console.log(indent(lab.cleanup.run.split('\n').map((x) => `$ ${x}`).join('\n'))); console.log(indent(sh(lab.cleanup.run).out || '（出力なし）')); }
}
console.log(failed ? `\n${failed} 個の手順が、条件を満たしませんでした。` : '\nすべての手順が、条件を満たしました。');
process.exitCode = failed ? 1 : 0;
