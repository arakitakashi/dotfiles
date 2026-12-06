/**
 * ハンズオン（ラボ）の画面。HTML を組み立てるだけで、状態は持たない（状態と操作は app.ts が持つ）。
 * コマンドは読者が自分の端末で実行する。このサイトは何も実行しない。
 */
import type { Course, LabTask, Lesson, Module } from '../types';
import { icon } from '../engine/icons';
import { escapeHtml, rich } from './richtext';
import type { Strings } from './i18n';
import { has, labProgress, type LabState } from './lab';

/** 貼り付け欄の、いまの中身と照合の結果。保存はしない（画面を描き直しても消えないように持つだけ）。 */
export interface PasteState { text: string; results: { label: string; ok: boolean }[]; secret: boolean; tried: boolean }

/** コマンドやファイルの中身。コピーのボタンは、隣の pre の文字列をそのまま写す。 */
function codeBlock(code: string, t: Strings, extra = ''): string {
  return `<div class="cmd"><pre tabindex="0"><code>${escapeHtml(code.replace(/\n+$/, ''))}</code></pre><div class="cmd__acts">${extra}<button class="cmd__btn" data-act="lab-copy">${t.labCopy}</button></div></div>`;
}

const kindLabel = (t: Strings, k: LabTask['kind']): string => ({ do: t.labKindDo, break: t.labKindBreak, explore: t.labKindExplore })[k];

export function progressPill(_t: Strings, s: LabState, lesson: Lesson): string {
  const p = labProgress(s, lesson);
  return `<span class="labpos${p.complete ? ' is-done' : ''}">${p.complete ? icon('check', 11) : ''}${p.done} / ${p.total}</span>`;
}

/** 手順 1 つ分。操作のたびに、このカードだけを描き直す。 */
export function taskHtml(lesson: Lesson, k: number, t: Strings, s: LabState, paste: PasteState | undefined, canAsk: boolean): string {
  const task = lesson.lab!.tasks[k];
  const id = `${lesson.id}:${k}`;
  const rec = s.tasks[id];
  const done = !!rec;
  const chosen = s.predicts[id];
  const held = !!task.predict && chosen == null;

  let predict = '';
  if (task.predict) {
    const p = task.predict, answered = chosen != null;
    predict = `<section class="predict ltask__predict${answered ? ' is-done' : ''}">
      <h4 class="eyebrow">${icon('target', 12)}${t.labPredict}</h4>
      <p class="predict__q">${rich(p.question)}</p>
      <div class="predict__opts" role="group">${p.options.map((o, j) => {
        // 正誤は、手順を終えてから出す（実行する前に答えを見せない）。それまでは、選んだものだけを残す
        const cls = !answered ? '' : !done ? (j === chosen ? ' is-picked' : ' is-off') : j === p.answer ? ' is-right' : j === chosen ? ' is-wrong' : ' is-off';
        return `<button class="copt${cls}" data-act="lab-predict" data-k="${k}" data-c="${j}"${answered ? ' disabled' : ''}><span class="opt__k">${String.fromCharCode(65 + j)}</span><span>${rich(o)}</span>${answered && j === chosen ? `<span class="sr-only">(${t.yourAnswer})</span>` : ''}</button>`;
      }).join('')}</div>
      ${answered
        ? (done ? `<p class="predict__result ${chosen === p.answer ? 'is-right' : 'is-wrong'}"><b>${chosen === p.answer ? t.correct : t.incorrect}</b> ${rich(p.explain)}</p>` : `<p class="predict__hint">${t.labPredictWait}</p>`)
        : `<p class="predict__hint">${t.labPredictHint}</p>`}
    </section>`;
  }

  const results = paste?.results.length
    ? `<ul class="lres">${paste.results.map((r) => `<li class="${r.ok ? 'is-ok' : 'is-ng'}"><i aria-hidden="true">${icon(r.ok ? 'check' : 'x', 11)}</i><span>${escapeHtml(r.label)}</span></li>`).join('')}</ul>`
    : '';
  const ask = canAsk ? `<button class="chipbtn" data-act="lab-ask" data-k="${k}">${icon('message', 12)}${t.labAsk}</button>` : '';

  let verify = '';
  if (!held && !done) {
    if (task.expect) {
      const failed = !!paste?.tried && !paste.results.every((r) => r.ok);
      verify = `<form class="lverify" data-k="${k}">
        <textarea rows="4" spellcheck="false" autocomplete="off" aria-label="${t.labPasteLabel}" placeholder="${t.labPaste}">${escapeHtml(paste?.text ?? '')}</textarea>
        <div class="lverify__row"><button class="btn btn--ink" type="submit">${t.labMatch}</button><span class="lverify__note">${t.labMatchNote}</span></div>
        ${paste?.tried ? `<p class="lverify__msg is-ng" role="status" tabindex="-1">${failed && paste.results.length ? t.labFail : t.labEmptyPaste}</p>` : ''}
        ${results}
        ${paste?.secret ? `<p class="lverify__secret">${icon('alert', 12)}${t.labSecret}</p>` : ''}
        ${failed ? `<div class="lverify__alt">${ask}<button class="chipbtn" data-act="lab-self" data-k="${k}">${t.labSelfAfter}</button></div>` : ''}
      </form>`;
    } else {
      verify = `<div class="lverify__alt"><button class="btn btn--ink" data-act="lab-self" data-k="${k}">${icon('check', 14)}${t.labSelf}</button>${ask}</div>`;
    }
  }

  const sample = task.expect && !held ? `<details class="lmore"><summary>${t.labSample}</summary><pre tabindex="0"><code>${escapeHtml(task.expect.sample)}</code></pre></details>` : '';
  const hint = task.hint ? `<details class="lmore"><summary>${t.labHint}</summary><p>${rich(task.hint)}</p></details>` : '';
  const trouble = task.trouble?.length ? `<details class="lmore"><summary>${t.labTrouble}</summary><dl class="ltrouble">${task.trouble.map((x) => `<div><dt>${rich(x.symptom)}</dt><dd>${rich(x.fix)}</dd></div>`).join('')}</dl></details>` : '';
  const after = done ? `<div class="ltask__after"><p class="lverify__msg is-ok" role="status" tabindex="-1">${icon('check', 13)}<b>${t.labPass}</b>${rec.via === 'self' ? `<span class="muted">（${t.labSelfMark}）</span>` : ''}</p>${results}<p class="ltask__explain">${rich(task.explain)}</p><button class="tutor__link" data-act="lab-redo" data-k="${k}">${t.labRedo}</button></div>` : '';

  return `<article class="ltask${done ? ' is-done' : ''}" data-k="${k}" data-kind="${task.kind}" id="task-${k + 1}">
    <header class="ltask__head"><span class="ltask__n">${done ? icon('check', 12) : k + 1}</span><span class="ltask__kind">${kindLabel(t, task.kind)}</span><h3>${escapeHtml(task.title)}</h3></header>
    <p class="ltask__why">${rich(task.why)}${task.step ? ` <a class="xref" href="#/${lesson.id}/${task.step}">${t.labInFigure} ${task.step}</a>` : ''}</p>
    ${task.run ? codeBlock(task.run, t) : `<p class="ltask__norun">${icon('bulb', 13)}${t.labNoRun}</p>`}
    ${hint}${predict}${verify}${sample}${trouble}${after}
  </article>`;
}

export function cleanupHtml(lesson: Lesson, t: Strings, s: LabState): string {
  const lab = lesson.lab!, cleaned = has(s.cleaned, lesson.id);
  return `<section class="pagesec lclean" id="lab-cleanup"><h2>${icon('repeat', 15)}${t.labCleanup}</h2><p class="muted">${t.labCleanupLead}${lab.cleanup.note ? ` ${escapeHtml(lab.cleanup.note)}` : ''}</p>
    ${codeBlock(lab.cleanup.run, t)}
    <button class="chipbtn${cleaned ? ' is-on' : ''}" data-act="lab-clean" aria-pressed="${cleaned}">${cleaned ? icon('check', 12) : ''}${cleaned ? t.labCleanedDone : t.labCleaned}</button></section>`;
}

/** レッスン 1 本のラボ。 */
export function renderLab(lesson: Lesson, mod: Module, mi: number, t: Strings, s: LabState, pastes: Map<string, PasteState>, canAsk: boolean): string {
  const lab = lesson.lab!;
  const requires = `<section class="pagesec"><h2>${icon('list', 15)}${t.labRequires}</h2><p class="muted">${t.labRequiresLead}</p><ul class="lreq">${lab.requires.map((r) =>
    `<li><div class="lreq__name"><b>${escapeHtml(r.name)}</b>${r.note ? `<span class="muted">${escapeHtml(r.note)}</span>` : ''}</div>${codeBlock(r.check, t)}</li>`).join('')}</ul></section>`;
  const files = lab.files?.length ? `<section class="pagesec"><h2>${icon('file', 15)}${t.labFiles}</h2><p class="muted">${t.labFilesLead}</p>${lab.files.map((f, i) =>
    `<details class="lfile"${i === 0 ? ' open' : ''}><summary><code>${escapeHtml(f.path)}</code>${f.note ? `<span class="muted">${escapeHtml(f.note)}</span>` : ''}</summary>${codeBlock(f.content, t, `<button class="cmd__btn" data-act="lab-save" data-f="${i}">${t.labSave}</button>`)}</details>`).join('')}</section>` : '';
  const tasks = `<section class="pagesec"><h2>${icon('terminal', 15)}${t.labTasks}<span class="lab__pos">${progressPill(t, s, lesson)}</span></h2><div class="ltasks">${lab.tasks.map((_, k) =>
    taskHtml(lesson, k, t, s, pastes.get(`${lesson.id}:${k}`), canAsk)).join('')}</div><p class="lab__alldone" role="status"${labProgress(s, lesson).complete ? '' : ' hidden'}>${icon('check', 13)}${t.labAllDone}</p></section>`;
  return `<header class="pagehead lab__head">
      <p class="crumb"><span>${String(mi + 1).padStart(2, '0')}. ${escapeHtml(mod.title)}</span><i>/</i><a class="xref" href="#/${lesson.id}/1">${escapeHtml(lesson.title)}</a><i>/</i><span>${t.handsOn}</span></p>
      <div class="lhead__row"><h1 class="title">${escapeHtml(lab.title)}</h1>
        <ul class="tags"><li class="tag" data-hue="sand">${icon('clock', 13)}${lab.minutes} ${t.min}</li><li class="tag" data-hue="green">${t.labCost}: ${escapeHtml(lab.cost)}</li><li class="tag" data-hue="violet">${icon('terminal', 13)}${lab.tasks.length} ${t.labTasksUnit}</li></ul></div>
      <p class="subtitle">${rich(lab.summary)}</p>
      <p><a class="modebtn" href="#/${lesson.id}/1">${icon('book', 13)}${t.labRead}</a></p>
    </header>${requires}${files}${tasks}${cleanupHtml(lesson, t, s)}`;
}

/** ラボの一覧。 */
export function renderLabs(course: Course, t: Strings, s: LabState): string {
  const mods = course.modules.map((m, mi) => {
    const cards = m.lessons.filter((l) => l.lab).map((l) => {
      const lab = l.lab!;
      return `<article class="sheetcard" data-lab="${l.id}"><div class="mcard__head"><h3>${escapeHtml(lab.title)}</h3>${progressPill(t, s, l)}</div>
        <p class="muted">${escapeHtml(l.title)}</p><p>${rich(lab.summary)}</p>
        <ul class="tags"><li class="tag" data-hue="sand">${icon('clock', 13)}${lab.minutes} ${t.min}</li><li class="tag" data-hue="green">${t.labCost}: ${escapeHtml(lab.cost)}</li></ul>
        <p class="muted lab__req">${lab.requires.map((r) => escapeHtml(r.name)).join(' · ')}</p>
        <a class="sheetcard__link" href="#/${l.id}/lab">${t.labOpen}${icon('arrow-right', 13)}</a></article>`;
    }).join('');
    return cards ? `<section class="pagesec" data-hue="${m.hue}"><h2><span class="mod__dot"></span>${String(mi + 1).padStart(2, '0')}. ${escapeHtml(m.title)}</h2><div class="sheetgrid">${cards}</div></section>` : '';
  }).join('');
  return `<header class="pagehead"><h1 class="title">${t.handsOn}</h1><p class="subtitle">${t.labsLead}</p></header>${mods}`;
}

/** 解説カードの最後（recap）に出す、ラボへの入口。 */
export function labCard(lesson: Lesson, t: Strings, s: LabState): string {
  return `<a class="labcard" href="#/${lesson.id}/lab"><span class="labcard__ico">${icon('terminal', 16)}</span><span class="labcard__text"><b>${t.labCard}</b><span>${escapeHtml(lesson.lab!.title)}</span></span>${progressPill(t, s, lesson)}${icon('arrow-right', 15)}</a>`;
}
