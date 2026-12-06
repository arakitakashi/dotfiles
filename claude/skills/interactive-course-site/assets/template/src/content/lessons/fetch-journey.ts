import type { Entity, Flow, Lesson, Link, Scene } from '../../types';

/**
 * 実在の人・モノを figure / prop で描くレッスンの手本。
 * 人（Alice・Eve）は figure、基地局・事業者・インターネット・銀行は prop、メッセージは封筒の粒子（letter / sealed）。
 * キューやスタックのような抽象的な仕組みは、event-loop.ts のように block / queue で描く。
 */
interface Opts {
  say?: string;
  /** 手紙がどの中継まで進んでいるか。net まで来ると銀行に届き、返事が戻る */
  upTo: 'none' | 'tower' | 'carrier' | 'net';
  eve?: 'peek' | 'forge' | 'blind';
  sealed?: boolean;
}

const ORDER = ['tower', 'carrier', 'net'] as const;

function scene(o: Opts): Scene {
  // 配置の方針: 送り手（左上）から受け手（右）へ、通る順に斜めに並べる。盗み見る人は網の下に置く
  const n = o.upTo === 'none' ? 0 : ORDER.indexOf(o.upTo) + 1;
  const has = (id: typeof ORDER[number]): boolean => ORDER.indexOf(id) < n;
  const e: Entity[] = [
    { id: 'alice', kind: 'figure', at: [0, 0], role: 'person', label: 'Alice', look: { hair: 'long', holds: 'phone' }, say: o.say },
    { id: 'bank', kind: 'prop', model: 'bank', at: [7.2, 1], role: 'bank', label: 'Alice の銀行' },
  ];
  const l: Link[] = [];
  if (has('tower')) { e.push({ id: 'tower', kind: 'prop', model: 'tower', at: [1.8, 1.8], role: 'radio', label: '基地局' }); l.push({ from: 'alice', to: 'tower', label: '電波' }); }
  if (has('carrier')) { e.push({ id: 'carrier', kind: 'prop', model: 'building', units: 3, at: [3.6, 3.6], role: 'carrier', label: 'キャリア' }); l.push({ from: 'tower', to: 'carrier' }); }
  if (has('net')) {
    e.push({ id: 'net', kind: 'prop', model: 'cloud', at: [5.6, 2.6], role: 'net', label: 'インターネット' });
    l.push({ from: 'carrier', to: 'net' }, { from: 'net', to: 'bank' });
  }
  if (o.eve) {
    e.push({
      id: 'eve', kind: 'figure', at: [6.8, 5.2], role: 'attacker', label: 'Eve', look: { hair: 'cap', holds: 'laptop' },
      say: o.eve === 'blind' ? '読めない' : o.eve === 'forge' ? '書き換えよう' : '中身が読める',
      state: o.eve === 'blind' ? 'dim' : o.eve === 'forge' ? 'hot' : 'ok',
    });
    l.push({ from: 'eve', to: 'carrier', label: 'のぞく', style: o.eve === 'blind' ? 'off' : 'dashed', plain: true });
    if (o.eve !== 'peek') l.push({ from: 'eve', to: 'net', style: o.eve === 'blind' ? 'cut' : 'dashed' });
  }
  const reaches = has('net');
  const kind = o.sealed ? 'sealed' : 'letter';
  const route = ['alice', ...ORDER.slice(0, n), ...(reaches ? ['bank'] : [])];
  const flows: Flow[] = n ? [{ id: 'msg', route, kind, rate: 0.9, ...(reaches ? { bounce: kind } : { end: 'pop' as const }) }] : [];
  if (o.eve === 'peek') flows.push({ id: 'copy', route: ['carrier', 'eve'], kind: 'letter', rate: 0.5, speed: 2 });
  if (o.eve === 'forge') flows.push({ id: 'forged', route: ['eve', 'net', 'bank'], kind: 'forged', rate: 0.6, end: 'burst' });
  return { entities: e, links: l, flows };
}

export const fetchJourney: Lesson = {
  id: 'fetch-journey',
  title: 'fetch() の旅',
  summary: 'fetch() の 1 行で、残高は画面に届く。その手紙は、銀行に着くまでに何人の手を通っているのか。',
  minutes: 8,
  level: 'beginner',
  metrics: ['hops', 'rtt', 'readable'],
  legend: ['letter', 'forged', 'sealed'],
  goals: [
    { text: '1 回の通信が通る中継（基地局・キャリア・インターネット）', step: 4 },
    { text: '封をしない通信は、中継の誰でも読めること', step: 5 },
    { text: 'TLS が中継を「運ぶだけ」の存在にすること', step: 7 },
  ],
  steps: [
    {
      short: '残高を見る',
      chapter: 'setup',
      title: 'Alice がスマホで残高を確かめる',
      body: [
        'Alice は銀行のアプリを開きました。画面の裏では `fetch()` が 1 回呼ばれ、「残高を教えて」という手紙が銀行へ出ていきます。',
        'Alice のスマホと銀行は、直接つながってはいません。手紙はいくつもの中継を渡って届きます。その道を 1 つずつ見ていきます。',
      ],
      callout: { kind: 'insight', text: 'Web API に預けた通信は、メインスレッドの外どころか、スマホの外まで旅をしています。' },
      metrics: { hops: 0, rtt: null, readable: null },
      alt: '左に、スマホを持った Alice が「残高？」と考えている。右の遠くに Alice の銀行がある。両者はまだつながっていない。',
      scene: scene({ say: '残高？', upTo: 'none' }),
    },
    {
      short: '基地局へ',
      chapter: 'technique',
      title: '手紙は、まず電波で基地局へ飛ぶ',
      body: [
        'スマホは手紙を電波に乗せ、いちばん近い ==基地局== に送ります。基地局は街のあちこちに立つ鉄塔で、周りの数百台のスマホとやりとりしています。',
        '電波は空気中を広がるので、届く範囲にいれば誰でも受け取れます。ここが 1 つめの中継です。',
      ],
      callout: { kind: 'tip', text: '屋内では、天井の小さな基地局（スモールセル）や Wi-Fi のルーターが同じ役割をします。' },
      changes: ['+ 基地局', '+ Alice → 基地局（電波）'],
      metrics: { hops: 1, rtt: null, readable: null },
      alt: 'Alice のスマホから基地局の鉄塔へ、封筒の形の手紙が電波で飛んでいる。基地局は電波の弧を出している。',
      scene: scene({ upTo: 'tower' }),
    },
    {
      short: 'キャリア',
      chapter: 'technique',
      title: '基地局は、キャリアの網に手紙を渡す',
      body: [
        '基地局は手紙を有線で ==キャリア== の設備に送ります。キャリアは、携帯電話の回線を提供している通信事業者です。',
        'キャリアは手紙の宛先を見て、外の世界へ出す出口を選びます。宛先を読む以上、封のない手紙なら中身も見える位置にいます。',
      ],
      callout: { kind: 'insight', text: '中継は「宛先を読まないと運べない」。中身まで読めるかどうかは、封の有無で決まります。' },
      changes: ['+ キャリア', '+ 基地局 → キャリア'],
      metrics: { hops: 2, rtt: null, readable: null },
      alt: '手紙が Alice から基地局を経て、キャリアのビルまで流れている。銀行はまだつながっていない。',
      scene: scene({ upTo: 'carrier' }),
    },
    {
      short: '銀行に届く',
      chapter: 'technique',
      title: 'インターネットを渡って、銀行に届く',
      body: [
        'キャリアの出口から先はインターネットです。いくつもの事業者の網を乗り継ぎ、手紙は銀行のサーバーに着きます。',
        '銀行は残高を書いた返事を、同じ道を逆にたどって送り返します。往復で **120 ms** ほど。Alice が気づかないほどの一瞬です。',
      ],
      callout: { kind: 'insight', text: '1 回の `fetch()` は、少なくとも 3 つの中継を往復しています。' },
      changes: ['+ インターネット', '+ キャリア → インターネット → 銀行', '~ 往復 120 ms'],
      metrics: { hops: 3, rtt: 120, readable: null },
      alt: '手紙が Alice から基地局、キャリア、インターネットの雲を経て銀行に届き、返事が同じ道を戻っている。',
      scene: scene({ upTo: 'net' }),
    },
    {
      short: '誰が読める',
      chapter: 'problem',
      title: '封のない手紙は、途中で読める',
      predict: {
        question: '封をしていない手紙の中身を、途中で読めるのは誰でしょう？',
        options: ['宛先の銀行だけ', '基地局・キャリア・インターネットの誰でも', '誰も読めない'],
        answer: 1,
        explain: '中継は手紙を受け取って次へ渡すので、封がなければ中身も見えます。網に入り込んだ Eve も同じです。',
      },
      body: [
        'Eve は、キャリアの網に入り込んで、流れる手紙を写し取っています。封のない手紙なら、口座番号も残高もそのまま読めます。',
        '電波は届く範囲の誰でも受け取れ、中継の設備は宛先を読むために手紙を手に取ります。読める場所は 1 か所ではありません。',
      ],
      callout: { kind: 'warn', text: '「途中の人は善意だから大丈夫」は前提にできません。中継の数だけ、のぞける場所があります。' },
      changes: ['+ Eve（キャリアの網をのぞく）', '~ 中身を読める中継 0 → 3'],
      metrics: { hops: 3, rtt: 120, readable: 3 },
      alt: 'キャリアの下に Eve が立ち、流れる手紙の写しを受け取っている。Eve は「中身が読める」と言っている。',
      scene: scene({ upTo: 'net', eve: 'peek' }),
    },
    {
      short: '書き換え',
      chapter: 'problem',
      title: '読めるなら、書き換えもできる',
      body: [
        'Eve は読むだけでなく、偽の手紙を作って銀行へ送り始めました。「送金先を変えて」と書かれた手紙が、Alice の名前で届きます。',
        '封のない手紙では、銀行は差し替えられたことに気づけません。銀行が受け付けを止めた手紙は、赤く弾けています。',
      ],
      callout: { kind: 'warn', text: 'のぞき見と改ざんは同じ穴から起きます。読める経路は、書き換えられる経路でもあります。' },
      changes: ['~ Eve が偽の手紙を送り始める', '+ Eve → インターネット（差し替え）'],
      metrics: { hops: 3, rtt: 120, readable: 3 },
      alt: 'Eve の輪郭が赤く点滅し、赤い偽の手紙をインターネット経由で銀行へ送っている。',
      scene: scene({ upTo: 'net', eve: 'forge' }),
    },
    {
      short: '封をする',
      chapter: 'solution',
      title: '封をして送る',
      body: [
        'アプリの通信を ==TLS== で守ると、手紙は Alice のスマホで封をされ、銀行でしか開けられなくなります。鍵は通信の最初に 2 者だけで決めます。',
        '中継は宛先だけを見て運び続けます。Eve の手元に届くのは開けられない封筒で、書き換えれば封が壊れて銀行が気づきます。',
      ],
      callout: { kind: 'insight', text: 'TLS は中継を減らしません。中継を「運ぶだけ」の存在に変えます。' },
      changes: ['~ 手紙 → 封をした手紙', '~ Eve は読めず、差し替えも止まる', '~ 往復 120 ms → 150 ms（最初の鍵の取り決め）'],
      metrics: { hops: 3, rtt: 150, readable: 0 },
      alt: '鍵の付いた封筒が Alice から銀行まで往復している。Eve は薄く表示され、のぞく線は使われず、差し替えの線は切れている。',
      scene: scene({ upTo: 'net', eve: 'blind', sealed: true }),
    },
    {
      short: 'まとめ',
      chapter: 'recap',
      title: '道は変えず、封をする',
      body: [
        '`fetch()` の手紙は、基地局、キャリア、インターネットを渡って銀行に届きます。封がなければ、そのどこでも読め、書き換えられます。',
        'TLS は道を変えずに封をします。中継は運ぶだけになり、のぞいても書き換えても、得るものがなくなります。',
      ],
      callout: { kind: 'next', text: '返事はスマホに届きました。では、受け取った JavaScript は、それをいつ画面に描くのでしょう？' },
      metrics: { hops: 3, rtt: 150, readable: 0 },
      alt: 'Alice は「残高 OK」と納得している。封をした手紙が 3 つの中継を通って銀行と往復し、Eve は何も読めずに薄く表示されている。',
      scene: scene({ say: '残高 OK', upTo: 'net', eve: 'blind', sealed: true }),
      takeaways: [
        '1 回の通信は、基地局・キャリア・インターネットという複数の中継を往復する',
        '中継は宛先を読むために手紙を手に取る。封がなければ中身も見える',
        '読める経路は、書き換えられる経路でもある',
        'TLS は道を変えずに封をし、中継を「運ぶだけ」にする',
      ],
    },
  ],
  checks: [
    {
      question: '基地局とインターネットのあいだで、手紙を受け持つのは誰でしょう？',
      options: ['銀行', 'キャリア', 'Alice のスマホ'],
      answer: 1,
      explain: '基地局は有線でキャリアの設備に手紙を渡し、キャリアがインターネットへの出口を選びます。',
      goal: 0,
    },
    {
      question: '封をしていない手紙を途中で読めるのは、どこでしょう？',
      options: ['どこでも読めない', '宛先の銀行だけ', '手紙が通る中継のどこでも'],
      answer: 2,
      explain: '中継は手紙を受け取って次へ渡します。封がなければ、宛先と同じように中身も見えます。',
      goal: 1,
    },
    {
      question: 'TLS を使うと、中継の数はどうなるでしょう？',
      options: ['変わらない。中継が中身を読めなくなるだけ', '0 になり、銀行と直接つながる', '暗号化のために中継が増える'],
      answer: 0,
      explain: 'TLS は道を変えません。封をすることで、中継を「宛先だけを見て運ぶ」存在にします。',
      goal: 2,
    },
  ],
};
