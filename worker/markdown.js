/**
 * Markdown dla agentow (10.12.2026, Cloudflare Agent Readiness): zapytanie z naglowkiem Accept: text/markdown
 * dostaje tresc lustra jako Markdown zamiast HTML. Cloudflare robi to sam tylko w planach platnych.
 * Zamiana przepisana z Mojej Gminy (src/markdown.js), z dodanymi encjami, ktore wystepuja w naszych lustrach.
 */
export const chceMarkdown = (request) => /\btext\/markdown\b/i.test(request.headers.get('accept') ?? '');

const ENCJE = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', oacute: 'ó', eacute: 'é', auml: 'ä', mdash: '—', ndash: '–', rarr: '→', rsaquo: '›', deg: '°', asymp: '≈', rdquo: '”', bdquo: '„', copy: '©', middot: '·' };
const odkoduj = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, k) => {
  if (k[0] === '#') { const n = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : Number(k.slice(1)); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENCJE[k] ?? ENCJE[k.toLowerCase()] ?? m;
});
const bezZnacznikow = (s) => odkoduj(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const atrybut = (tag, nazwa) => odkoduj(tag.match(new RegExp(`\\s${nazwa}="([^"]*)"`, 'i'))?.[1] ?? '');

/** HTML całej strony na Markdown z nagłówkiem (tytuł, opis, adres). adres: pełny adres strony, do linków względnych. */
export function htmlNaMarkdown(html, adres) {
  const tytul = bezZnacznikow(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const opis = atrybut(html.match(/<meta\s+name="description"[^>]*>/i)?.[0] ?? '', 'content');
  let t = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  t = t.replace(/<(script|style|svg|form|dialog|template|noscript|button|select|nav)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    // Ozdobniki („›”, ikony) są dla oczu, nie dla czytnika; ukryta kartka z datą („gru 13”) zostaje, bo agent potrzebuje dnia.
    .replace(/<(i|span|b)\b[^>]*aria-hidden="true"[^>]*>([\s\S]*?)<\/\1>/gi, (m, z, w) => (/[\p{L}\p{N}]/u.test(bezZnacznikow(w)) ? ` ${w.replace(/<\/(i|b)>/gi, ' ')} ` : ''));
  const pelny = (h) => { try { return new URL(h, adres).href; } catch { return h; } };
  t = t.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (m, at, w) => {
    const h = atrybut(` ${at}`, 'href');
    const tekst = bezZnacznikow(w.replace(/<\/(b|strong|span|small|em|time|div|p|h\d)>/gi, ' '));
    return h && tekst && !h.startsWith('#') && !h.startsWith('javascript:') ? `[${tekst.replace(/[[\]]/g, '')}](${pelny(h)})` : tekst;
  });
  t = t.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (m, n, w) => `\n\n${'#'.repeat(Number(n))} ${bezZnacznikow(w)}\n\n`)
    .replace(/<summary\b[^>]*>([\s\S]*?)<\/summary>/gi, (m, w) => `\n\n**${bezZnacznikow(w.replace(/<\/(strong|span)>/gi, ' '))}**\n\n`)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<tr\b[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, z, w) => (bezZnacznikow(w) ? `**${bezZnacznikow(w)}**` : ''))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|ul|ol|table|details|figure|aside|header|footer|blockquote)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');
  // Karty obok siebie (kilka linków bez odstępu) każda w osobnym wierszu.
  t = t.replace(/\)\s*\[/g, ')\n[');
  t = odkoduj(t).split('\n').map((w) => w.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const naglowek = ['---', `title: ${JSON.stringify(tytul)}`, ...(opis ? [`description: ${JSON.stringify(opis)}`] : []), `url: ${adres}`, '---'].join('\n');
  return `${naglowek}\n\n${t}\n`;
}

/** Odpowiedź z lustrem zamieniona na Markdown (ten sam kod odpowiedzi i nagłówki, Vary: Accept). */
export async function odpowiedzMarkdown(odp, adres) {
  const md = htmlNaMarkdown(await odp.text(), adres);
  const naglowki = new Headers(odp.headers);
  naglowki.set('content-type', 'text/markdown; charset=utf-8');
  naglowki.set('vary', 'Accept');
  // Przybliżona liczba tokenów (ok. 4 znaki na token), jak w nagłówku x-markdown-tokens Cloudflare.
  naglowki.set('x-markdown-tokens', String(Math.ceil(md.length / 4)));
  naglowki.delete('content-length');
  naglowki.delete('etag');
  return new Response(md, { status: odp.status, headers: naglowki });
}
