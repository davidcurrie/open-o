const SPECIAL: Record<string, string> = {
  ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', ø: 'o', Ø: 'O', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ß: 'ss', þ: 'th', Þ: 'Th', ð: 'd', Ð: 'D',
  '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '£': 'GBP',
};

const simplify = (ch: string) => SPECIAL[ch] ?? ch.normalize('NFD').replace(/\p{M}/gu, '');

/** For printers, which can't agree on how to send accents: "Zoë" becomes "Zoe". */
export const toAscii = (s: string): string => [...s].map((ch) => (ch < '\x7f' ? ch : simplify(ch).replace(/[^\x20-\x7e]/g, '?'))).join('');

/** For the fonts built into PDF, which have western European letters only: "Zoë" stays, "Łukasz" becomes "Lukasz". */
export const toLatin1 = (s: string): string => [...s.normalize('NFC')].map((ch) => (ch <= '\xff' ? ch : simplify(ch).replace(/[^\x20-\xff]/g, '?'))).join('');
