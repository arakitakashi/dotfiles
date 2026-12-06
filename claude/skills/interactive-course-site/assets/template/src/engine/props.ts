/**
 * 実在の人・モノの絵（figure / prop）と、粒子の絵。
 *
 * どの絵も「エンティティ原点 (0,0) = 地面の中心」を基準に、等角（iso）の立体として描く。
 * 色はすべて CSS 変数（役割の --h-<hue>-top / side / side2 / line、--ink、--raised、--skin-* など）で塗り、
 * 直接の色コードは使わない（ダークテーマで破綻するため）。ラベル・メーター・札は entities.ts が重ねる。
 */
import type { FigureLook, FlowShape, Hue, PropModel } from '../types';

type P = [number, number];

/** 絵の寸法。カメラ合わせとリンクの接続に使う（原点からの px） */
export interface Art {
  svg: string;
  /** 絵のいちばん上（負の値） */
  top: number;
  /** 絵の左右の半幅 */
  half: number;
  /** 絵のいちばん下（地面の手前の縁や影） */
  bottom: number;
  /** リンクが接続する楕円 */
  rx: number;
  ry: number;
}

export const PROP_MODELS: readonly PropModel[] = ['tower', 'bank', 'rack', 'database', 'phone', 'laptop', 'house', 'building', 'satellite', 'router', 'cloud'];
/** 台数・階数（units）を持てる絵と、その範囲 */
export const PROP_UNITS: Partial<Record<PropModel, [number, number, number]>> = { rack: [1, 4, 3], building: [2, 8, 5] };
export const FIGURE_HAIR: readonly NonNullable<FigureLook['hair']>[] = ['short', 'long', 'bun', 'cap', 'none'];
export const FIGURE_HOLDS: readonly NonNullable<FigureLook['holds']>[] = ['phone', 'laptop', 'card'];
export const FLOW_SHAPES: readonly FlowShape[] = ['dot', 'square', 'ring', 'diamond', 'letter', 'sealed', 'coin', 'key'];
export const FIGURE_MAX = 5;

/* ───────── 等角の部品 ───────── */

const f = (n: number): string => (Math.round(n * 10) / 10).toString();
/** 床の座標 (u: 右下方向, v: 左下方向) と高さ z → 画面座標。1 単位 = 横 1 px・縦 0.5 px */
const pt = (u: number, v: number, z = 0): P => [u - v, (u + v) / 2 - z];
const d = (pts: P[], close = true): string => pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('') + (close ? 'Z' : '');
const hv = (hue: Hue, part: 'top' | 'side' | 'side2' | 'line' | 'tile' | 'pk'): string => `var(--h-${hue}-${part})`;
const face = (pts: P[], fill: string, cls = 'face'): string => `<path class="${cls}" style="fill:${fill}" d="${d(pts)}"/>`;
const shadow = (cx: number, cy: number, rx: number, ry: number): string =>
  `<ellipse class="ent-shadow" cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}"/>`;

interface Fill { top: string; left: string; right: string }
const fills = (hue: Hue): Fill => ({ top: hv(hue, 'top'), left: hv(hue, 'side'), right: hv(hue, 'side2') });

/**
 * 直方体。中心 (u, v)、半分の長さ p（u 方向）と q（v 方向）、底の高さ z、高さ h。
 * 見える面は 3 つ: 左手前（+v 側）、右手前（+u 側）、上。
 */
function prism(o: { u?: number; v?: number; z?: number; p: number; q: number; h: number; fill: Fill; lines?: boolean }): string {
  const { u = 0, v = 0, z = 0, p, q, h, fill } = o;
  const Nb = pt(u - p, v - q, z), Eb = pt(u + p, v - q, z), Sb = pt(u + p, v + q, z), Wb = pt(u - p, v + q, z);
  const Nt = pt(u - p, v - q, z + h), Et = pt(u + p, v - q, z + h), St = pt(u + p, v + q, z + h), Wt = pt(u - p, v + q, z + h);
  void Nb;
  return face([Wb, Sb, St, Wt], fill.left)
    + face([Sb, Eb, Et, St], fill.right)
    + face([Nt, Et, St, Wt], fill.top)
    + (o.lines === false ? '' : `<path class="face-line" d="${d([Wt, St, Et], false)}M${f(St[0])} ${f(St[1])}V${f(Sb[1])}"/>`)
    + `<path class="outline" d="${d([Nt, Et, Eb, Sb, Wb, Wt])}"/>`;
}

/** 縦の円柱。中心 (cx, cy) は底の円の中心（画面座標）、半径 r、高さ h。 */
function cylinder(cx: number, cy: number, r: number, h: number, fill: Fill, ry = r / 2): string {
  const top = cy - h;
  return `<path class="face" style="fill:${fill.left}" d="M${f(cx - r)} ${f(top)}V${f(cy)}A${f(r)} ${f(ry)} 0 0 0 ${f(cx + r)} ${f(cy)}V${f(top)}Z"/>`
    + `<path class="face" style="fill:${fill.right}" d="M${f(cx + r * 0.35)} ${f(top + ry * 0.94)}V${f(cy + ry * 0.94)}A${f(r)} ${f(ry)} 0 0 0 ${f(cx + r)} ${f(cy)}V${f(top)}Z"/>`
    + `<ellipse class="face" style="fill:${fill.top}" cx="${f(cx)}" cy="${f(top)}" rx="${f(r)}" ry="${f(ry)}"/>`
    + `<path class="outline" d="M${f(cx - r)} ${f(top)}V${f(cy)}A${f(r)} ${f(ry)} 0 0 0 ${f(cx + r)} ${f(cy)}V${f(top)}A${f(r)} ${f(ry)} 0 0 0 ${f(cx - r)} ${f(top)}Z"/>`;
}

/** 左手前の面（+v 側、u が u0〜u1、高さ z0〜z1）に貼る四角。窓・画面・扉に使う */
const onLeft = (v: number, u0: number, u1: number, z0: number, z1: number): P[] => [pt(u0, v, z0), pt(u1, v, z0), pt(u1, v, z1), pt(u0, v, z1)];
/** 右手前の面（+u 側、v が v0〜v1）に貼る四角 */
const onRight = (u: number, v0: number, v1: number, z0: number, z1: number): P[] => [pt(u, v0, z0), pt(u, v1, z0), pt(u, v1, z1), pt(u, v0, z1)];
const inset = (pts: P[], fill: string, cls = 'prop-inset'): string => `<path class="${cls}" style="fill:${fill}" d="${d(pts)}"/>`;

/** 電波の弧。中心から外へ 3 重。左右（または上）に出し、順に明滅する */
function waves(cx: number, cy: number, hue: Hue, opts: { radii?: number[]; up?: boolean } = {}): string {
  const radii = opts.radii ?? [11, 18, 25];
  const arc = (r: number, a0: number, a1: number): string => {
    const s = (a: number): string => `${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`;
    return `M${s(a0)}A${f(r)} ${f(r)} 0 0 1 ${s(a1)}`;
  };
  const deg = Math.PI / 180;
  return radii.map((r, i) => {
    const ds = opts.up ? [arc(r, -135 * deg, -45 * deg)] : [arc(r, -38 * deg, 38 * deg), arc(r, 142 * deg, 218 * deg)];
    return ds.map((x) => `<path class="prop-wave prop-wave--${i + 1}" style="stroke:${hv(hue, 'line')}" d="${x}"/>`).join('');
  }).join('');
}

/* ───────── prop の絵 ───────── */

function tower(hue: Hue): Art {
  const base = prism({ p: 20, q: 20, h: 7, fill: fills(hue) });
  const y0 = -7, y1 = -112;
  const w = (y: number): number => 17 + (4 - 17) * ((y0 - y) / (y0 - y1));
  const levels = [y0, -33, -56, -76, -94, y1];
  let truss = `<path class="prop-truss prop-truss--back" d="M0 ${y0 - 4}L0 ${y1}"/>`;
  for (let i = 0; i < levels.length - 1; i++) {
    const a = levels[i], b = levels[i + 1];
    truss += `<path class="prop-truss prop-truss--brace" d="M${f(-w(a))} ${a}L${f(w(b))} ${b}M${f(w(a))} ${a}L${f(-w(b))} ${b}M${f(-w(b))} ${b}H${f(w(b))}"/>`;
  }
  truss += `<path class="prop-truss" d="M${-17} ${y0}L${-4} ${y1}M17 ${y0}L4 ${y1}M0 ${y1}V-138"/>`;
  const panels = [-1, 1].map((s) => `<rect class="prop-part" style="fill:${hv(hue, 'top')}" x="${s < 0 ? -11 : 6}" y="-131" width="5" height="15" rx="1.5"/>`).join('');
  return {
    svg: shadow(0, 6, 40, 17) + base + truss + panels + waves(0, -123, hue) + '<circle class="prop-beacon" cx="0" cy="-140" r="2.8"/>',
    top: -146, half: 40, bottom: 20, rx: 40, ry: 22,
  };
}

function bank(hue: Hue): Art {
  const F = fills(hue);
  const p = 28, q = 20, z0 = 10, H = 44;
  let s = shadow(0, 8, 64, 28)
    + prism({ p: 34, q: 26, h: 6, fill: F })
    + prism({ p: 31, q: 23, z: 6, h: 4, fill: F })
    + prism({ p, q, z: z0, h: H - z0, fill: F });
  // 柱: 左手前の面（正面）に 5 本
  const n = 5, cw = 5;
  for (let i = 0; i < n; i++) {
    const u = -p + 4 + (i * (2 * p - 8 - cw)) / (n - 1);
    s += inset(onLeft(q + 0.6, u, u + cw, z0, H - 5), F.top, 'prop-col');
  }
  s += `<path class="face-line" d="${d([pt(-p, q, H - 5), pt(p, q, H - 5)], false)}"/>`;
  // 屋根: 棟は v 方向、三角の破風は正面（+v 側）
  const o = 3, R = 16;
  const Wt = pt(-p - o, q + o, H), St = pt(p + o, q + o, H), Nt = pt(-p - o, -q - o, H), Et = pt(p + o, -q - o, H);
  const Af = pt(0, q + o, H + R), Ab = pt(0, -q - o, H + R);
  s += face([Wt, Af, Ab, Nt], F.right)
    + face([St, Et, Ab, Af], F.top)
    + face([Wt, St, Af], F.top)
    + `<path class="outline" d="${d([Wt, St, Et, Ab, Nt])}"/><path class="outline" d="${d([Wt, Af, St], false)}M${f(Af[0])} ${f(Af[1])}L${f(Ab[0])} ${f(Ab[1])}"/>`
    + `<path class="face-line" d="${d([pt(-p + 6, q + o, H + 3), pt(p - 6, q + o, H + 3), pt(0, q + o, H + R - 4)])}"/>`;
  const em = pt(0, q + o, H + 6.5);
  s += `<circle class="prop-emblem" cx="${f(em[0])}" cy="${f(em[1])}" r="3.6"/>`;
  return { svg: s, top: Ab[1] - 2, half: 62, bottom: 31, rx: 58, ry: 30 };
}

function rack(hue: Hue, units: number): Art {
  const n = units, p = 10, q = 16, h = 70, gap = 24;
  const F = fills(hue);
  let s = shadow(0, 6, 30 + 12 * (n - 1), 16 + 6 * (n - 1));
  for (let i = 0; i < n; i++) {
    const u = (i - (n - 1) / 2) * gap;
    let g = prism({ u, p, q, h, fill: F });
    for (let k = 0; k < 6; k++) {
      const z = 7 + k * 10;
      g += inset(onLeft(q + 0.5, u - p + 2.5, u + p - 2.5, z, z + 7), hv(hue, 'side2'), 'prop-slot');
      const led = pt(u - p + 5, q + 0.5, z + 3.5);
      g += `<circle class="prop-led${(i + k) % 3 === 0 ? ' prop-led--warn' : ''}" cx="${f(led[0])}" cy="${f(led[1])}" r="1.3"/>`;
    }
    s += `<g data-unit="${i}">${g}</g>`;
  }
  const off = (n - 1) / 2 * gap;
  return { svg: s, top: pt(-off - p, -q, h)[1] - 2, half: off + p + q + 2, bottom: pt(off + p, q)[1] + 2, rx: off + 30, ry: 18 + 6 * (n - 1) };
}

function database(hue: Hue): Art {
  const F = fills(hue);
  let s = shadow(0, 6, 38, 18);
  for (let i = 0; i < 3; i++) s += cylinder(0, -i * 18, 30, 14, F);
  return { svg: s, top: -2 * 18 - 14 - 17, half: 32, bottom: 16, rx: 36, ry: 20 };
}

function phone(hue: Hue): Art {
  const F = fills(hue);
  const p = 12, q = 3, z = 5, h = 48;
  let s = shadow(0, 6, 28, 13) + cylinder(0, 0, 24, z, F) + prism({ z, p, q, h, fill: F });
  s += inset(onLeft(q + 0.5, -p + 2.4, p - 2.4, z + 5, z + h - 4), 'var(--raised)', 'prop-screen');
  for (let k = 0; k < 3; k++) s += inset(onLeft(q + 0.6, -p + 5, p - 5 - k * 3, z + 33 - k * 7, z + 36 - k * 7), F.top, 'prop-ui');
  s += inset(onLeft(q + 0.6, -3, 3, z + h - 3.2, z + h - 1.6), 'var(--ink)', 'prop-ui');
  return { svg: s, top: pt(-p, -q, z + h)[1] - 2, half: 26, bottom: 14, rx: 30, ry: 16 };
}

function laptop(hue: Hue): Art {
  const F = fills(hue);
  const p = 26, q = 18, h = 4, H = 40, tilt = 6;
  const a = pt(-p, -q, h), b = pt(p, -q, h), c = pt(p, -q - tilt, h + H), e = pt(-p, -q - tilt, h + H);
  const scr = (k: number): P[] => {
    const lerp = (x: P, y: P, t: number): P => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t];
    const l0 = lerp(a, e, k), l1 = lerp(a, e, 1 - k * 0.8), r0 = lerp(b, c, k), r1 = lerp(b, c, 1 - k * 0.8);
    const sx = (x: P, y: P): P => lerp(x, y, 0.07);
    return [sx(l0, r0), sx(r0, l0), sx(r1, l1), sx(l1, r1)];
  };
  let s = shadow(0, 6, 50, 22)
    + face([a, b, c, e], F.right) + inset(scr(0.1), 'var(--raised)', 'prop-screen')
    + `<path class="outline" d="${d([a, b, c, e])}"/>`;
  for (let k = 0; k < 3; k++) {
    const t = 0.3 + k * 0.18, l = scr(0.1);
    const y = (P0: P, P1: P): P => [P0[0] + (P1[0] - P0[0]) * t, P0[1] + (P1[1] - P0[1]) * t];
    const L = y(l[3], l[0]), Rr = y(l[2], l[1]);
    s += `<path class="prop-ui-line" style="stroke:${F.top}" d="M${f(L[0] + 6)} ${f(L[1] + 3)}L${f(Rr[0] - 10 - k * 6)} ${f(Rr[1] - 5 + k * 3)}"/>`;
  }
  s += prism({ p, q, h, fill: F })
    + inset([pt(-p + 5, -q + 4, h), pt(p - 5, -q + 4, h), pt(p - 5, q - 9, h), pt(-p + 5, q - 9, h)], F.left, 'prop-keys')
    + inset([pt(-6, q - 7, h), pt(6, q - 7, h), pt(6, q - 2.5, h), pt(-6, q - 2.5, h)], F.left, 'prop-keys');
  return { svg: s, top: e[1] - 2, half: p + q + 2, bottom: pt(p, q)[1] + 2, rx: 46, ry: 24 };
}

function house(hue: Hue): Art {
  const F = fills(hue);
  const p = 24, q = 17, h = 28, o = 3, R = 20;
  let s = shadow(0, 6, 46, 21) + prism({ p, q, h, fill: F, lines: true });
  s += inset(onLeft(q + 0.5, -4, 6, 0, 16), F.right, 'prop-door')
    + inset(onLeft(q + 0.5, -18, -10, 9, 19), 'var(--raised)', 'prop-window')
    + inset(onLeft(q + 0.5, 12, 20, 9, 19), 'var(--raised)', 'prop-window');
  const roof = hv(hue, 'line');
  const fe0 = pt(-p - o, q + o, h), fe1 = pt(p + o, q + o, h), be0 = pt(-p - o, -q - o, h), be1 = pt(p + o, -q - o, h);
  const r0 = pt(-p - o, 0, h + R), r1 = pt(p + o, 0, h + R);
  const g0 = pt(p, q, h), g1 = pt(p, -q, h), g2 = pt(p, 0, h + R - 2);
  s += face([be0, be1, r1, r0], roof, 'face prop-roof')
    + face([g0, g1, g2], F.right)
    + `<path class="outline" d="${d([g0, g1, g2])}"/>`
    + face([fe0, fe1, r1, r0], roof, 'face prop-roof')
    + `<path class="outline" d="${d([fe0, fe1, r1, be1, be1, r1, r0])}"/><path class="outline" d="${d([be1, r1], false)}"/>`;
  return { svg: s, top: r0[1] - 2, half: p + q + 2 * o + 2, bottom: pt(p, q)[1] + 2, rx: 44, ry: 24 };
}

function building(hue: Hue, floors: number): Art {
  const F = fills(hue);
  const p = 20, q = 20, fh = 13, h = 12 + floors * fh;
  let s = shadow(0, 6, 44, 21) + prism({ p, q, h, fill: F });
  for (let k = 0; k < floors; k++) {
    const z = 10 + k * fh;
    for (let i = 0; i < 3; i++) {
      s += inset(onLeft(q + 0.5, -p + 4 + i * 12.5, -p + 12 + i * 12.5, z, z + 7), F.top, 'prop-window')
        + inset(onRight(p + 0.5, q - 4 - i * 12.5, q - 12 - i * 12.5, z, z + 7), F.top, 'prop-window');
    }
  }
  s += inset(onLeft(q + 0.5, -4, 4, 0, 8), 'var(--ink)', 'prop-door')
    + prism({ u: -4, v: -4, z: h, p: 7, q: 6, h: 6, fill: F });
  return { svg: s, top: pt(-p, -q, h)[1] - 2, half: p + q + 2, bottom: pt(p, q)[1] + 2, rx: 42, ry: 24 };
}

function satellite(hue: Hue): Art {
  // 宙に浮く物は、原点を本体の中心にする（リンクが本体に刺さる）。影は下に落とす
  const F = fills(hue);
  const panel: Fill = { top: hv('blue', 'top'), left: hv('blue', 'side'), right: hv('blue', 'side2') };
  let s = shadow(0, 40, 34, 8);
  const wing = (u0: number, u1: number): string => {
    const pts = [pt(u0, -8, 0), pt(u1, -8, 0), pt(u1, 8, 0), pt(u0, 8, 0)];
    let g = face(pts, panel.top) + `<path class="face-line" d="`;
    for (let i = 1; i < 4; i++) { const u = u0 + ((u1 - u0) * i) / 4; const a = pt(u, -8, 0), b = pt(u, 8, 0); g += `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`; }
    const m0 = pt(u0, 0, 0), m1 = pt(u1, 0, 0);
    g += `M${f(m0[0])} ${f(m0[1])}L${f(m1[0])} ${f(m1[1])}"/>` + `<path class="outline" d="${d(pts)}"/>`;
    return g;
  };
  const arm = (u: number): string => { const a = pt(u, 0, 0), b = pt(Math.sign(u) * 9, 0, 0); return `<path class="prop-truss" d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}"/>`; };
  s += wing(-46, -16) + arm(-16) + prism({ z: -8, p: 9, q: 9, h: 16, fill: F }) + arm(16) + wing(16, 46);
  const dc = pt(0, 0, 8);
  s += `<path class="prop-truss" d="M${f(dc[0])} ${f(dc[1])}V${f(dc[1] - 9)}"/>`
    + `<ellipse class="face" style="fill:${F.top}" cx="${f(dc[0])}" cy="${f(dc[1] - 11)}" rx="9" ry="4"/>`
    + `<ellipse class="outline" cx="${f(dc[0])}" cy="${f(dc[1] - 11)}" rx="9" ry="4"/>`
    + `<circle class="prop-beacon" cx="${f(dc[0])}" cy="${f(dc[1] - 17)}" r="2"/>`;
  return { svg: s, top: dc[1] - 22, half: 56, bottom: 48, rx: 30, ry: 18 };
}

function router(hue: Hue): Art {
  const F = fills(hue);
  const p = 22, q = 14, h = 9;
  let s = shadow(0, 6, 40, 18);
  const ant = (u: number): string => {
    const a = pt(u, -q + 2, h), b = pt(u, -q + 2, h + 26);
    return `<path class="prop-truss prop-truss--rod" d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}"/><circle class="prop-part" style="fill:${F.top}" cx="${f(b[0])}" cy="${f(b[1])}" r="2.6"/>`;
  };
  s += ant(-15) + ant(15) + prism({ p, q, h, fill: F });
  for (let i = 0; i < 4; i++) {
    const c = pt(-p + 7 + i * 6, q + 0.5, h / 2);
    s += `<circle class="prop-led" cx="${f(c[0])}" cy="${f(c[1])}" r="1.4"/>`;
  }
  const top = pt(0, 0, h);
  s += waves(top[0], top[1] - 12, hue, { radii: [8, 14], up: true });
  return { svg: s, top: pt(15, -q + 2, h + 26)[1] - 5, half: p + q + 2, bottom: pt(p, q)[1] + 2, rx: 38, ry: 20 };
}

function cloud(hue: Hue): Art {
  // 宙に浮く物。原点は雲の中心。輪郭は「太い線で塗った形の上に、線なしで同じ形を重ねる」で外周だけ残す
  const F = fills(hue);
  const blobs: [number, number, number][] = [[-26, 4, 15], [-9, -7, 19], [13, -5, 17], [29, 6, 12]];
  const shape = (cls: string, fill: string, dy: number): string => blobs.map(([x, y, r]) => `<circle class="${cls}" style="fill:${fill}" cx="${x}" cy="${y + dy}" r="${r}"/>`).join('')
    + `<rect class="${cls}" style="fill:${fill}" x="-38" y="${4 + dy}" width="78" height="15" rx="7.5"/>`;
  const s = shadow(0, 40, 40, 9)
    + shape('outline prop-cloud-edge', F.left, 7) + shape('face', F.left, 7)
    + shape('outline prop-cloud-edge', F.top, 0) + shape('face', F.top, 0)
    + `<path class="face-line" d="M-20 -6a11 11 0 0 1 9-9M8 -15a9 9 0 0 1 9 2"/>`;
  return { svg: s, top: -28, half: 44, bottom: 49, rx: 44, ry: 26 };
}

/** prop の絵。未知の model は四角い箱で代用する（検証スクリプトがエラーにする） */
export function propArt(model: string, hue: Hue, units?: number): Art {
  const lim = PROP_UNITS[model as PropModel];
  const n = lim ? Math.min(lim[1], Math.max(lim[0], Math.round(units ?? lim[2]))) : 1;
  switch (model as PropModel) {
    case 'tower': return tower(hue);
    case 'bank': return bank(hue);
    case 'rack': return rack(hue, n);
    case 'database': return database(hue);
    case 'phone': return phone(hue);
    case 'laptop': return laptop(hue);
    case 'house': return house(hue);
    case 'building': return building(hue, n);
    case 'satellite': return satellite(hue);
    case 'router': return router(hue);
    case 'cloud': return cloud(hue);
    default: return { svg: shadow(0, 6, 34, 15) + prism({ p: 20, q: 20, h: 30, fill: fills(hue) }), top: -52, half: 42, bottom: 22, rx: 40, ry: 22 };
  }
}

/* ───────── figure（人物） ───────── */

/** 1 人ぶんの人形。原点は足元。高さはおよそ 66 px（髪型で変わる） */
function person(outfit: Hue, look: FigureLook): string {
  const skin = `var(--skin-${look.skin ?? 1})`;
  const hair = look.hair ?? 'short';
  const top = hv(outfit, 'top'), side = hv(outfit, 'side');
  let s = '';
  // 後ろ髪（長髪）は頭より先に描く
  if (hair === 'long') s += '<path class="figure__hair" d="M-11.5 -53a11.5 11.5 0 0 1 23 0V-37.5q-5.5 2.5-11.5 2.5t-11.5-2.5z"/>';
  // 脚と靴
  s += '<rect class="figure__legs" x="-6.4" y="-23" width="5.6" height="19" rx="2.6"/><rect class="figure__legs" x="0.8" y="-23" width="5.6" height="19" rx="2.6"/>'
    + '<ellipse class="figure__shoe" cx="-3.8" cy="-3.6" rx="4.2" ry="2.4"/><ellipse class="figure__shoe" cx="3.8" cy="-3.6" rx="4.2" ry="2.4"/>';
  // 腕（線で描く。太い ink の線の上に袖の色を重ねて輪郭にする）
  const arm = 'M-11.5 -41.5Q-14 -33 -13.4 -25.5M11.5 -41.5Q14 -33 13.4 -25.5';
  s += `<path class="figure__arm-edge" d="${arm}"/><path class="figure__arm" style="stroke:${side}" d="${arm}"/>`
    + `<circle class="figure__hand" style="fill:${skin}" cx="-13.4" cy="-24" r="2.9"/><circle class="figure__hand" style="fill:${skin}" cx="13.4" cy="-24" r="2.9"/>`;
  // 胴（右半分を影の色にして立体に見せる）
  const torso = 'M-11.5 -42Q-12 -45.5 -8 -46H8Q12 -45.5 11.5 -42L9 -21Q9 -19 7 -19H-7Q-9 -19 -9 -21Z';
  s += `<path class="face" style="fill:${top}" d="${torso}"/>`
    + `<path class="face" style="fill:${side}" d="M3 -46H8Q12 -45.5 11.5 -42L9 -21Q9 -19 7 -19H3Z"/>`
    + `<path class="outline figure__outline" d="${torso}"/>`
    + `<path class="face-line" d="M-3.5 -46L0 -41.5L3.5 -46"/>`;
  // 首と頭
  s += `<rect class="figure__skin" style="fill:${skin}" x="-2.6" y="-49.5" width="5.2" height="5" rx="1.5"/>`
    + `<circle class="figure__head" style="fill:${skin}" cx="0" cy="-56" r="10"/>`
    + '<circle class="figure__eye" cx="-3.6" cy="-55" r="1.25"/><circle class="figure__eye" cx="3.6" cy="-55" r="1.25"/>';
  // 前髪・帽子
  if (hair === 'short' || hair === 'long' || hair === 'bun') s += '<path class="figure__hair" d="M-10.6 -56.5A10.6 10.6 0 0 1 10.6 -56.5Q10.6 -58.5 9 -59.8Q3 -57.4 -3.5 -60.4Q-7.6 -58 -10.6 -56.5Z"/>';
  if (hair === 'bun') s += '<circle class="figure__hair" cx="0" cy="-68.5" r="4.8"/>';
  if (hair === 'cap') s += `<path class="face" style="fill:${top}" d="M-10.8 -57.5A10.8 10.8 0 0 1 10.8 -57.5Z"/><path class="outline figure__outline" d="M-10.8 -57.5A10.8 10.8 0 0 1 10.8 -57.5ZM-12.5 -57.5H16.5"/>`;
  // 持ち物（右手）
  if (look.holds === 'phone') s += '<g class="figure__item"><rect class="figure__device" x="12.6" y="-33" width="7.6" height="12.4" rx="1.8"/><rect class="figure__screen" x="14" y="-31.4" width="4.8" height="8.4" rx=".8"/></g>';
  if (look.holds === 'laptop') s += `<g class="figure__item"><path class="face" style="fill:${hv('slate', 'side2')}" d="M-12 -31H12L14 -25H-14Z"/><path class="outline figure__outline" d="M-12 -31H12L14 -25H-14Z"/></g>`;
  if (look.holds === 'card') s += `<g class="figure__item"><rect class="face" style="fill:${hv('amber', 'top')}" x="12" y="-30" width="11" height="7.4" rx="1.4"/><rect class="outline figure__outline" x="12" y="-30" width="11" height="7.4" rx="1.4"/></g>`;
  return s;
}

/** 群衆の並び（奥から手前の順）。[x, y] は台座の上の位置 */
const CROWD: P[][] = [
  [[0, 0]],
  [[-12, -3], [12, 3]],
  [[-16, -5], [16, -5], [0, 6]],
  [[-6, -9], [-20, -3], [20, -2], [5, 7]],
  [[0, -10], [-22, -5], [22, -5], [-11, 6], [11, 6]],
];

/** 人物（1〜5 人）と台座。head は吹き出しを置く高さ */
export function figureArt(base: Hue, outfit: Hue, look: FigureLook, count = 1): Art & { head: number } {
  const n = Math.min(FIGURE_MAX, Math.max(1, Math.round(count)));
  const k = n === 1 ? 1 : 0.86;
  const R = n === 1 ? 20 : 26 + 11 * (n - 1), ry = Math.min(R / 2, 16), h = 6;
  const F = fills(base);
  let s = shadow(0, 6, R + 6, ry + 6)
    + `<g class="figure__base">${cylinder(0, 0, R, h, F, ry)}</g>`;
  const hairs = FIGURE_HAIR.filter((x) => x !== 'cap' && x !== 'none');
  CROWD[n - 1].forEach(([x, y], i) => {
    const l: FigureLook = i === 0 ? look : {
      ...look,
      hair: hairs[(hairs.indexOf((look.hair as typeof hairs[number]) ?? 'short') + i) % hairs.length],
      skin: ((((look.skin ?? 1) - 1 + i) % 3) + 1) as 1 | 2 | 3,
      holds: undefined,
    };
    s += `<g class="figure__one" transform="translate(${x} ${y - h - ry * 0.15}) scale(${k})">${person(outfit, l)}</g>`;
  });
  const head = Math.min(...CROWD[n - 1].map(([, y]) => y)) - h - 72 * k;
  return { svg: s, top: head - 2, half: R + 6 + (look.holds === 'card' ? 8 : 0), bottom: ry + 4, rx: R + 6, ry: ry + 7, head };
}

/* ───────── 粒子 ───────── */

/** 粒子 1 つの絵（原点が中心）。.pkt の CSS で --pk（種類の色）と ink に塗られる */
export function particleSvg(shape: FlowShape): string {
  const envelope = '<rect x="-8" y="-5.6" width="16" height="11.2" rx="1.8"/><path class="pkt__flap" d="M-7.2 -4.6L0 .9L7.2 -4.6"/>';
  switch (shape) {
    case 'square': return '<rect x="-4.6" y="-4.6" width="9.2" height="9.2" rx="2.2"/>';
    case 'diamond': return '<path d="M0-6 6 0 0 6-6 0z"/>';
    case 'ring': return '<circle r="4.6"/>';
    case 'letter': return envelope;
    case 'sealed': return envelope + '<g class="pkt__lock" transform="translate(6.4 3.4)"><path d="M-2.2 -1.4V-3a2.2 2.2 0 0 1 4.4 0V-1.4"/><rect x="-3.6" y="-1.6" width="7.2" height="5.8" rx="1.3"/></g>';
    case 'coin': return '<circle r="6.4"/><circle class="pkt__line" r="3.7"/><path class="pkt__line" d="M0 -1.8V1.8"/>';
    case 'key': return '<path d="M-1 -1.5H8.4V1.5H6.8V4H4.4V1.5H-1Z"/><circle cx="-4" r="4.2"/><circle class="pkt__hole" cx="-4.6" r="1.5"/>';
    default: return '<circle r="5"/>';
  }
}
