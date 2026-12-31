import { type Brief, FIELD_NAMES, type Field } from "../modules/briefs/brief.ts";

export interface Piece {
  text: string;
  field?: Field;
}

/** Cuts the client's text into pieces, so that the words behind each fact can be marked. */
export function highlight(text: string, brief: Brief): Piece[] {
  const lower = text.toLowerCase();
  const marks: { from: number; to: number; field: Field }[] = [];
  for (const field of FIELD_NAMES) {
    for (const quote of brief[field]?.quote?.split(" … ") ?? []) {
      const from = quote ? lower.indexOf(quote.toLowerCase()) : -1;
      if (from >= 0) marks.push({ from, to: from + quote.length, field });
    }
  }
  marks.sort((a, b) => a.from - b.from || b.to - a.to);
  const pieces: Piece[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.from < at) continue; // two facts from the same words; the first keeps them
    if (mark.from > at) pieces.push({ text: text.slice(at, mark.from) });
    pieces.push({ text: text.slice(mark.from, mark.to), field: mark.field });
    at = mark.to;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}
