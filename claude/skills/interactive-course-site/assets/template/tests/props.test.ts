import { describe, expect, it } from 'vitest';
import { course } from './fixtures/course';
import { renderEntity, shapeOf } from '../src/engine/entities';
import { PROP_MODELS, particleSvg } from '../src/engine/props';
import type { Course, Entity, FigureEntity, PropEntity } from '../src/types';

const flat: Course = { ...course, projection: 'flat' };
const finite = (b: number[]): boolean => b.every(Number.isFinite);

describe('prop（建物・機器の絵）', () => {
  it('組み込みの絵が最低限そろっている', () => {
    for (const m of ['tower', 'bank', 'rack', 'database', 'phone', 'laptop', 'house', 'building', 'satellite', 'router', 'cloud']) {
      expect(PROP_MODELS).toContain(m);
    }
  });

  it.each(PROP_MODELS)('%s は iso でも flat でも描け、大きさが有限', (model) => {
    const e = { id: 'p', kind: 'prop', model, at: [0, 0], role: 'main', label: '名前' } as PropEntity;
    for (const c of [course, flat]) {
      const svg = renderEntity(e, c);
      expect(svg).toContain('class="outline');
      expect(svg).toContain('名前');
      // 直接の色コードはダークテーマで破綻するので、色は CSS 変数だけで塗る
      expect(svg).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/);
      const sh = shapeOf(e, c);
      expect(finite(sh.bounds)).toBe(true);
      expect(sh.bounds[0]).toBeLessThan(0);
      expect(sh.bounds[1]).toBeLessThan(-20); // 地面より上に絵がある
      expect(sh.bounds[3]).toBeGreaterThan(20); // 下にラベルが入る
      expect(sh.rx).toBeGreaterThan(10);
      expect(sh.ry).toBeGreaterThan(5);
    }
  });

  it('役割の色を CSS 変数で使う', () => {
    const svg = renderEntity({ id: 'b', kind: 'prop', model: 'bank', at: [0, 0], role: 'main' } as PropEntity, course);
    expect(svg).toContain('var(--h-blue-top)');
    expect(svg).toContain('var(--h-blue-side)');
  });

  it('基地局は電波の弧を描く', () => {
    const svg = renderEntity({ id: 't', kind: 'prop', model: 'tower', at: [0, 0] } as PropEntity, course);
    expect(svg.match(/class="prop-wave/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('ラックは台数ぶん描かれ、台数が増えると横に広がる', () => {
    const one = { id: 'r', kind: 'prop', model: 'rack', at: [0, 0], units: 1 } as PropEntity;
    const three = { ...one, units: 3 };
    const count = (e: PropEntity): number => renderEntity(e, course).match(/data-unit=/g)?.length ?? 0;
    expect(count(one)).toBe(1);
    expect(count(three)).toBe(3);
    expect(shapeOf(three, course).bounds[2]).toBeGreaterThan(shapeOf(one, course).bounds[2]);
  });

  it('長いラベルはカメラの枠に含まれる', () => {
    const e = { id: 'p', kind: 'prop', model: 'phone', at: [0, 0], label: 'とても長い名前のスマートフォン' } as PropEntity;
    // 全角 15 字 × 11px + 余白 18px のピルの半幅（約 92px）より広い
    expect(shapeOf(e, course).bounds[2]).toBeGreaterThan((15 * 11 + 18) / 2);
  });

  it('pill・tag・gauge の分だけ枠が広がる', () => {
    const e = { id: 'p', kind: 'prop', model: 'house', at: [0, 0], label: '家' } as PropEntity;
    const more = { ...e, pill: '注記', gauge: 0.5 };
    const a = shapeOf(e, course).bounds, b = shapeOf(more, course).bounds;
    expect(b[1]).toBeLessThan(a[1]);
    expect(b[3]).toBeGreaterThan(a[3]);
  });

  it('細い絵でも、gauge と tag の横幅が枠に入る', () => {
    const base = { id: 'p', kind: 'prop', model: 'phone', at: [0, 0] } as PropEntity;
    const withGauge = { ...base, gauge: 0.2, gaugeLabel: 'バッテリー 20%' };
    // メーター: 棒 54 + 文字幅 + 余白 22。その半分より広い
    const gw = 54 + Math.ceil(5 * 10 + 4 * 6) + 8 + 14;
    expect(shapeOf(withGauge, course).bounds[2]).toBeGreaterThanOrEqual(gw / 2);
    expect(shapeOf(withGauge, course).bounds[0]).toBeLessThanOrEqual(-gw / 2);
    const withTag = { ...base, tag: 'MAINTENANCE' };
    const svg = renderEntity(withTag, course);
    const m = svg.match(/class="tag-badge" transform="translate\(([-\d.]+) [-\d.]+\)"><rect width="([\d.]+)"/)!;
    expect(shapeOf(withTag, course).bounds[2]).toBeGreaterThanOrEqual(Number(m[1]) + Number(m[2]));
  });

  it('block でも gauge と tag の横幅が枠に入る', () => {
    const b = { id: 'b', kind: 'block', at: [0, 0], label: 'x', gauge: 0.5, gaugeLabel: 'とても長いメーターの説明', tag: 'MAINTENANCE' } as Entity;
    const svg = renderEntity(b, course);
    const m = svg.match(/class="tag-badge" transform="translate\(([-\d.]+) [-\d.]+\)"><rect width="([\d.]+)"/)!;
    const gw = 54 + Math.ceil(12 * 10) + 8 + 14;
    const sh = shapeOf(b, course);
    expect(sh.bounds[2]).toBeGreaterThanOrEqual(Math.max(gw / 2, Number(m[1]) + Number(m[2])));
    expect(sh.bounds[0]).toBeLessThanOrEqual(-gw / 2);
    expect(shapeOf(b, flat).bounds[2]).toBeGreaterThanOrEqual(gw / 2);
  });

  it('文字は無害化される', () => {
    const svg = renderEntity({ id: 'p', kind: 'prop', model: 'cloud', at: [0, 0], label: '<script>' } as PropEntity, course);
    expect(svg).not.toContain('<script>');
  });

  it('未知の model でも例外を投げない（検証スクリプトがエラーにする）', () => {
    const e = { id: 'p', kind: 'prop', model: 'ufo', at: [0, 0] } as unknown as Entity;
    expect(() => renderEntity(e, course)).not.toThrow();
    expect(finite(shapeOf(e, course).bounds)).toBe(true);
  });
});

describe('figure（人物）', () => {
  const alice: FigureEntity = { id: 'a', kind: 'figure', at: [0, 0], role: 'user', label: 'Alice' };

  it('台座つきの人形を描き、名前をラベルに出す', () => {
    const svg = renderEntity(alice, course);
    expect(svg).toContain('figure__head');
    expect(svg).toContain('figure__base');
    expect(svg).toContain('Alice');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(|hsl\(/);
  });

  it('服の色は look.outfit、なければ役割の色', () => {
    expect(renderEntity(alice, course)).toContain('var(--h-sand-top)');
    expect(renderEntity({ ...alice, look: { outfit: 'teal' } }, course)).toContain('var(--h-teal-top)');
  });

  it('count で人数ぶん描き、枠が広がる', () => {
    const crowd = { ...alice, count: 3 };
    expect(renderEntity(crowd, course).match(/class="figure__head/g)?.length).toBe(3);
    expect(shapeOf(crowd, course).bounds[2]).toBeGreaterThan(shapeOf(alice, course).bounds[2]);
  });

  it('say は頭の上の吹き出しになり、枠が上に広がる', () => {
    const talk = { ...alice, say: '残高？' };
    expect(renderEntity(talk, course)).toContain('残高？');
    expect(shapeOf(talk, course).bounds[1]).toBeLessThan(shapeOf(alice, course).bounds[1]);
  });

  it('持ち物を描く', () => {
    expect(renderEntity({ ...alice, look: { holds: 'phone' } }, course)).toContain('figure__item');
  });

  it('flat でも描ける', () => {
    expect(finite(shapeOf(alice, flat).bounds)).toBe(true);
    expect(renderEntity(alice, flat)).toContain('figure__head');
  });
});

describe('粒子の絵', () => {
  it.each(['letter', 'sealed', 'coin', 'key', 'dot', 'square', 'diamond', 'ring'] as const)('%s を描ける', (shape) => {
    expect(particleSvg(shape)).toMatch(/^<(rect|path|circle|g)/);
  });
  it('封筒と鍵つき封筒は形で区別できる', () => {
    expect(particleSvg('sealed')).not.toBe(particleSvg('letter'));
    expect(particleSvg('sealed')).toContain('pkt__lock');
  });
});
