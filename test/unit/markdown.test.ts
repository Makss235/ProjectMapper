// NFR-07 — XSS in notes: raw HTML is not rendered, dangerous links are dropped (markdown-it layer;
// DOMPurify sanitizes the result again in the webview).
import { describe, expect, it } from 'vitest';
import { markdownToHtml } from '../../src/webview/inspector/markdown';

describe('note markdown', () => {
  it('renders markdown', () => {
    expect(markdownToHtml('**bold** and `code`')).toBe('<p><strong>bold</strong> and <code>code</code></p>\n');
  });

  it('does not pass raw HTML or script URLs through', () => {
    const html = markdownToHtml([
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '[click](javascript:alert(1))',
      '[data](data:text/html;base64,PHNjcmlwdD4=)',
      '<a href="javascript:alert(1)">x</a>',
    ].join('\n\n'));
    expect(html).not.toMatch(/<(script|img|a)\b/i);
    expect(html).not.toMatch(/\shref="(javascript|data):/i);
    expect(html).toContain('&lt;script&gt;');
  });
});
