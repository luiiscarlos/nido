import React from 'react';
import { FocusedPerspectiveStore, Utils } from 'mailspring-exports';

// Nido: plain words of the current search, without operators (in:, from:…), quotes, parens
// or boolean keywords, so they can be marked in the list rows (mockup <mark>).
export function searchTerms(query?: string): string[] {
  if (!query) return [];
  return query
    .replace(/["'()]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !w.includes(':') && !/^(AND|OR|NOT)$/.test(w));
}

export function highlight(text: string) {
  const terms = searchTerms(
    (FocusedPerspectiveStore.current() as { searchQuery?: string }).searchQuery
  );
  if (!text || terms.length === 0) return text;
  const re = new RegExp(`(${terms.map(Utils.escapeRegExp).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}
