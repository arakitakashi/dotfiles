import type { Course, Lesson } from '../types';
import { icon } from '../engine/icons';
import { escapeHtml, rich, termsIn } from './richtext';
import type { Strings } from './i18n';
import type { Progress } from './progress';
import { LEVELS, lessonStatus, levelCounts, reviewList, type GoalStatus, type Level, type Mastery } from './mastery';

/** チートシート: 各レッスンの recap（要点と表）を自動で集める。書き足す必要はない。 */
export function renderCheatsheet(course: Course, t: Strings): string {
  const mods = course.modules.map((m, mi) => {
    const cards = m.lessons.map((l) => {
      const recaps = l.steps.filter((s) => s.takeaways?.length || (s.chapter === 'recap' && s.table));
      if (!recaps.length) return '';
      const body = recaps.map((s) =>
        (s.takeaways ? `<ul class="takeaways">${s.takeaways.map((x) => `<li>${rich(x)}</li>`).join('')}</ul>` : '')
        + (s.table ? `<div class="tablewrap"><table class="compare"><thead><tr>${s.table[0].map((c) => `<th>${rich(c)}</th>`).join('')}</tr></thead><tbody>${s.table.slice(1).map((r) => `<tr>${r.map((c, k) => (k ? `<td>${rich(c)}</td>` : `<th scope="row">${rich(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>` : '')).join('');
      return `<article class="sheetcard"><h3>${escapeHtml(l.title)}</h3><p class="muted">${escapeHtml(l.summary)}</p>${body}`
        + `<a class="sheetcard__link" href="#/${l.id}/1">${t.seeLesson}${icon('arrow-right', 13)}</a></article>`;
    }).join('');
    return cards ? `<section class="pagesec" data-hue="${m.hue}"><h2><span class="mod__dot"></span>${String(mi + 1).padStart(2, '0')}. ${escapeHtml(m.title)}</h2><div class="sheetgrid">${cards}</div></section>` : '';
  }).join('');
  return `<header class="pagehead"><h1 class="title">${t.cheatsheet}</h1><p class="subtitle">${t.cheatsheetLead}</p></header>${mods}`;
}

/** 用語集: Course.glossary の定義と、その用語が登場するステップへのリンク。 */
export function renderGlossary(course: Course, t: Strings): string {
  const uses = new Map<string, { href: string; label: string }[]>();
  for (const m of course.modules) for (const l of m.lessons) l.steps.forEach((s, i) => {
    const text = [...s.body, s.callout?.text ?? '', ...(s.takeaways ?? [])].join(' ');
    for (const term of termsIn(text)) {
      const list = uses.get(term) ?? uses.set(term, []).get(term)!;
      if (list.length < 4) list.push({ href: `#/${l.id}/${i + 1}`, label: `${l.title} · ${i + 1}` });
    }
  });
  const items = Object.entries(course.glossary)
    .sort(([a], [b]) => a.localeCompare(b, course.lang))
    .map(([term, def]) => `<div class="gloss" data-term="${escapeHtml(term)}"><dt><span class="term">${escapeHtml(term)}</span></dt><dd><p>${rich(def)}</p>`
      + (uses.get(term)?.length ? `<p class="gloss__uses"><span class="muted">${t.appearsIn}</span>${uses.get(term)!.map((u) => `<a class="xref" href="${u.href}">${escapeHtml(u.label)}</a>`).join('')}</p>` : '')
      + '</dd></div>').join('');
  return `<header class="pagehead"><h1 class="title">${t.glossary}</h1><p class="subtitle">${t.glossaryLead}</p></header><dl class="glosslist">${items}</dl>`;
}

export function levelLabel(t: Strings, level: Level): string {
  return { none: t.lvNone, read: t.lvRead, understood: t.lvUnderstood, retained: t.lvRetained }[level];
}

/** 段階の印。要復習は段階とは別に、赤い印を並べて出す。 */
export function levelPill(t: Strings, s: GoalStatus): string {
  return `<span class="lvl" data-level="${s.level}">${levelLabel(t, s.level)}</span>${s.weak ? `<span class="lvl" data-level="weak">${t.lvWeak}</span>` : ''}`;
}

/** 理解度: 学習目標ごとの段階、いま復習するとよいレッスン、確認問題の結果。 */
export function renderMastery(course: Course, t: Strings, p: Progress, m: Mastery, now: number, practiced?: (lesson: Lesson, goal: number) => boolean): string {
  const day = (ms: number): string => new Date(ms).toLocaleDateString(course.lang, { month: 'numeric', day: 'numeric' });
  const counts = levelCounts(m, p, course);
  const total = Math.max(1, LEVELS.reduce((n, k) => n + counts[k], 0));
  const bar = `<div class="lvbar" role="img" aria-label="${LEVELS.map((k) => `${levelLabel(t, k)} ${counts[k]}`).join(' / ')}">${LEVELS.map((k) => (counts[k] ? `<i data-level="${k}" style="flex:${counts[k]}"></i>` : '')).join('')}</div>
    <ul class="lvlegend">${LEVELS.map((k) => `<li><span class="lvl" data-level="${k}">${levelLabel(t, k)}</span><b>${counts[k]}</b><span class="muted">/ ${total}</span></li>`).join('')}</ul>`;

  const due = reviewList(m, p, course, now);
  const review = `<section class="pagesec"><h2>${icon('repeat', 15)}${t.reviewNow}</h2>${due.length
    ? `<ul class="reviewlist">${due.map(({ lesson, status }) => `<li><a class="reviewitem" href="#/${lesson.id}/${lesson.steps.length}"><b>${escapeHtml(lesson.title)}</b><span class="muted">${status.weak ? t.reviewWeak : t.reviewDue}</span><span class="reviewitem__go">${t.reviewGo}${icon('arrow-right', 13)}</span></a></li>`).join('')}</ul>`
    : `<p class="muted">${t.reviewNone}</p>`}</section>`;

  const mods = course.modules.map((mod, mi) => {
    const cards = mod.lessons.map((l) => {
      const st = lessonStatus(m, p, l, now);
      const checks = l.checks ?? [];
      const results = checks.map((_, k) => m.checks[`${l.id}:${k}`]);
      const answered = results.filter(Boolean).length;
      const right = results.filter((r) => r?.right).length;
      const goals = l.goals.map((g, gi) => {
        const ai = m.ai[`${l.id}:${gi}`];
        return `<li><a class="xref" href="#/${l.id}/${g.step}">${escapeHtml(g.text)}</a><span class="mgoal__lv">${levelPill(t, st.goals[gi])}${practiced?.(l, gi) ? `<span class="lvl" data-level="practiced">${t.labPracticed}</span>` : ''}</span>${ai ? `<p class="mgoal__ai"><span class="muted">${t.aiNote}（${day(ai.at)}）</span> ${escapeHtml(ai.note)}</p>` : ''}</li>`;
      }).join('');
      return `<article class="sheetcard mcard" data-lesson="${l.id}"><div class="mcard__head"><h3>${escapeHtml(l.title)}</h3><span>${levelPill(t, st)}</span></div>
        <ul class="mgoals" aria-label="${t.goals}">${goals}</ul>
        <dl class="mfacts"><div><dt>${t.checksScore}</dt><dd>${answered ? `${right} / ${checks.length}` : t.notYet}</dd></div>${st.review && st.review.streak >= 1 ? `<div><dt>${t.nextReview}</dt><dd>${day(st.review.due)}</dd></div>` : ''}</dl>
        <a class="sheetcard__link" href="#/${l.id}/${l.steps.length}">${t.reviewGo}${icon('arrow-right', 13)}</a></article>`;
    }).join('');
    return `<section class="pagesec" data-hue="${mod.hue}"><h2><span class="mod__dot"></span>${String(mi + 1).padStart(2, '0')}. ${escapeHtml(mod.title)}</h2><div class="sheetgrid">${cards}</div></section>`;
  }).join('');
  return `<header class="pagehead"><h1 class="title">${t.mastery}</h1><p class="subtitle">${t.masteryLead}</p>${bar}</header>${review}${mods}`;
}
