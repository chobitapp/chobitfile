/**
 * サンプル PDF の本文素材とフォント幅。
 * 文章はレイアウト確認用のダミーで、意味を持たせていない。
 */

/** 32bit 整数をかき混ぜる（murmur3 の fmix32） */
function mix32(n: number): number {
  let h = n >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * 再現性のある擬似乱数（mulberry32）。同じ seed からは同じ PDF ができる。
 * mulberry32 は小さい seed だと序盤の値が偏るため、seed をかき混ぜてから使う
 */
export function createRandom(seed: number): () => number {
  let a = mix32(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(list: readonly T[], random: () => number): T {
  const i = Math.min(list.length - 1, Math.floor(random() * list.length));
  return list[i] as T;
}

export function randomInt(min: number, max: number, random: () => number) {
  return min + Math.floor(random() * (max - min + 1));
}

/**
 * Helvetica の文字幅（1000 分率、ASCII 0x20〜0x7E）。
 * 標準 14 フォントの AFM の値。
 */
const HELVETICA_WIDTHS: readonly number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];

/**
 * Helvetica-Bold の文字幅（1000 分率、ASCII 0x20〜0x7E）。
 */
const HELVETICA_BOLD_WIDTHS: readonly number[] = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584,
  584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333,
  278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278,
  556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556,
  500, 389, 280, 389, 584,
];

export type LatinFont = "regular" | "bold";

/** ASCII 文字列の描画幅（pt）。ASCII 以外は空白幅で数える */
export function latinTextWidth(
  text: string,
  fontSize: number,
  font: LatinFont = "regular",
): number {
  const table = font === "bold" ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    units += table[code - 0x20] ?? table[0] ?? 278;
  }
  return (units * fontSize) / 1000;
}

export const LOREM_WORDS: readonly string[] = [
  "lorem",
  "ipsum",
  "dolor",
  "sit",
  "amet",
  "consectetur",
  "adipiscing",
  "elit",
  "sed",
  "do",
  "eiusmod",
  "tempor",
  "incididunt",
  "ut",
  "labore",
  "et",
  "dolore",
  "magna",
  "aliqua",
  "enim",
  "ad",
  "minim",
  "veniam",
  "quis",
  "nostrud",
  "exercitation",
  "ullamco",
  "laboris",
  "nisi",
  "aliquip",
  "ex",
  "ea",
  "commodo",
  "consequat",
  "duis",
  "aute",
  "irure",
  "in",
  "reprehenderit",
  "voluptate",
  "velit",
  "esse",
  "cillum",
  "fugiat",
  "nulla",
  "pariatur",
  "excepteur",
  "sint",
  "occaecat",
  "cupidatat",
  "non",
  "proident",
  "sunt",
  "culpa",
  "qui",
  "officia",
  "deserunt",
  "mollit",
  "anim",
  "id",
  "est",
  "laborum",
  "integer",
  "vitae",
  "justo",
  "eget",
  "porta",
  "mauris",
  "nunc",
  "felis",
  "massa",
  "turpis",
  "lectus",
  "risus",
];

/** 英文ページの見出しに使う語 */
export const EN_HEADING_WORDS: readonly string[] = [
  "Overview",
  "Background",
  "Introduction",
  "Methods",
  "Results",
  "Discussion",
  "Summary",
  "Details",
  "Notes",
  "Appendix",
  "Planning",
  "Review",
];

/** 日本語ページの見出し */
export const JA_HEADINGS: readonly string[] = [
  "はじめに",
  "背景と目的",
  "全体の構成",
  "作業の進め方",
  "確認した内容",
  "結果のまとめ",
  "今後の予定",
  "補足事項",
  "用語の整理",
  "参考情報",
];

/**
 * 日本語の本文に使う文。ダミーであることが読めば分かる内容にしている。
 * 1 文ずつ無作為に選んで段落を作る。
 */
export const JA_SENTENCES: readonly string[] = [
  "この文章はレイアウトを確認するためのダミーテキストです。",
  "内容に意味はありませんので、読み進める必要はありません。",
  "文字の大きさや行間、余白のとり方を見るために使います。",
  "段落の区切りや改行の位置が正しく表示されるか確かめてください。",
  "ここに本文が入る想定で、実際の原稿とは関係がありません。",
  "長い文章が続いた場合にも、表示が崩れないことを確認します。",
  "印刷したときの見え方も、画面と同じかどうか比べてみてください。",
  "句読点や括弧（かっこ）が行頭に来ないかも見ておくと安心です。",
  "数字や記号が混ざった文、たとえば「第３版」なども含めています。",
  "サンプルとして用意した文を、順番を変えながら並べています。",
  "春の朝は空気が澄んでいて、遠くの山まではっきりと見えます。",
  "駅前の通りには小さな店が並び、昼どきには人でにぎわいます。",
  "雨の日には、窓の外を眺めながら温かいお茶を飲むのが好きです。",
  "新しい道具を使い始めるときは、まず説明書を一通り読みます。",
  "公園の木々が色づき始め、季節の移り変わりを感じます。",
  "検索やコピーができるかどうかも、このページで試せます。",
  "ページをめくる操作や、拡大縮小の動きもあわせて確認します。",
  "ファイルの読み込みにかかる時間を測る用途にも使えます。",
];

/** 表スタイルの品名（形容 + 名詞） */
export const TABLE_ITEM_ADJECTIVES: readonly string[] = [
  "Compact",
  "Classic",
  "Deluxe",
  "Basic",
  "Smart",
  "Portable",
  "Wireless",
  "Large",
  "Mini",
  "Eco",
  "Premium",
  "Standard",
];

export const TABLE_ITEM_NOUNS: readonly string[] = [
  "Lamp",
  "Notebook",
  "Chair",
  "Desk",
  "Mug",
  "Backpack",
  "Speaker",
  "Keyboard",
  "Bottle",
  "Clock",
  "Umbrella",
  "Pen Set",
  "Cable",
  "Shelf",
];

export const TABLE_CATEGORIES: readonly string[] = [
  "Office",
  "Home",
  "Outdoor",
  "Electronics",
  "Kitchen",
  "Stationery",
];

/** 図形スタイルの塗り色（RGB 0〜1） */
export const SHAPE_COLORS: readonly (readonly [number, number, number])[] = [
  [1, 0.4, 0.6],
  [0.2, 0.6, 0.86],
  [0.18, 0.8, 0.44],
  [0.95, 0.77, 0.06],
  [0.61, 0.35, 0.71],
  [0.9, 0.49, 0.13],
  [0.1, 0.74, 0.61],
  [0.2, 0.29, 0.37],
];
