// PROTOTYPE - does a quote exist in the source, ignoring formatting?
export const norm = s => s.normalize('NFKC').replace(/&(nbsp|amp|lt|gt|quot|#39);/g, ' ').replace(/(\w)-\s*\n\s*(\w)/g, '$1$2')
  .toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}+#.%$]+/gu, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
const squash = s => norm(s).replace(/[ .]/g, '');
export function verify(quote, source) {
  if (!quote || !norm(quote)) return 'empty';
  const parts = quote.split(/\.\.\.|…|\[[^\]]*\]/).filter(p => norm(p));
  if (parts.length && parts.every(p => (' ' + norm(source) + ' ').includes(' ' + norm(p) + ' '))) return source.includes(quote) ? 'exact' : 'formatting';
  if (parts.length && parts.every(p => squash(p).length >= 12 && squash(source).includes(squash(p)))) return 'formatting';
  return 'not_found'; // keep the listing: retry once, then mark the row unverified
}
