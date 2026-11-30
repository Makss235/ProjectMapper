// FR-D2 / NFR-07 — Markdown of notes: markdown-it with raw HTML disabled (javascript:/vbscript:/data
// links are rejected by its link validator), then sanitized with DOMPurify before rendering.
import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

/** Markdown → HTML without sanitizing (unit-tested; never inserted into the DOM directly). */
export function markdownToHtml(text: string): string {
  return md.render(text);
}

/** Safe HTML for `dangerouslySetInnerHTML`. */
export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(markdownToHtml(text), { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] });
}
