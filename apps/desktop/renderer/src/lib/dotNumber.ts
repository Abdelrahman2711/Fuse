/** Rows from top to bottom. A 1 is a lit dot. */
const GLYPHS: Record<string, string> = {
  '0': '01110 10001 10001 10001 10001 10001 01110',
  '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00010 00100 01000 11111',
  '3': '11111 00010 00100 00010 00001 10001 01110',
  '4': '00010 00110 01010 10010 11111 00010 00010',
  '5': '11111 10000 11110 00001 00001 10001 01110',
  '6': '00110 01000 10000 11110 10001 10001 01110',
  '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110',
  '9': '01110 10001 10001 01111 00001 00010 01100',
  ',': '00 00 00 00 01 01 10',
};

export const DOT_ROWS = 7;

export interface DotLayout {
  /** The width in dots. */
  columns: number;
  /** Column and row of every lit dot, from the top left. */
  dots: [number, number][];
}

/** Sets a number in 5 x 7 dots, with one empty column between its characters. */
export function layoutDots(text: string): DotLayout {
  const dots: [number, number][] = [];
  let left = 0;
  for (const character of text) {
    const rows = GLYPHS[character]?.split(' ');
    if (!rows) throw new Error(`No dots for "${character}".`);
    rows.forEach((row, y) => [...row].forEach((dot, x) => dot === '1' && dots.push([left + x, y])));
    left += (rows[0]?.length ?? 0) + 1;
  }
  return { columns: Math.max(0, left - 1), dots };
}
