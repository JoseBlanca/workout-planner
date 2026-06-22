// Tests for the minimal SAFE markdown renderer (spec §3, §10 [Q1a]).
//
// The renderer is the highest-risk unit: it produces an HTML string consumed via
// `dangerouslySetInnerHTML`, so XSS-escaping is covered exhaustively. Node env is
// fine — `renderMarkdown` is a pure string->string function.

import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../src/lib/markdown.ts";

describe("renderMarkdown — formatting constructs", () => {
  it("renders bold (**text**)", () => {
    expect(renderMarkdown("a **bold** b")).toContain("<strong>bold</strong>");
  });

  it("renders italics (*text*)", () => {
    expect(renderMarkdown("a *em* b")).toContain("<em>em</em>");
  });

  it("renders inline code (`code`)", () => {
    expect(renderMarkdown("use `npm run` now")).toContain("<code>npm run</code>");
  });

  it("renders a link [text](url) as a safe anchor", () => {
    const html = renderMarkdown("see [docs](https://example.com)");
    expect(html).toContain('<a href="https://example.com"');
    expect(html).toContain(">docs</a>");
    // external links open safely
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("renders a bullet list", () => {
    const html = renderMarkdown("- one\n- two");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<li>two</li>");
    expect(html).toContain("</ul>");
  });

  it("renders a numbered list", () => {
    const html = renderMarkdown("1. one\n2. two");
    expect(html).toContain("<ol>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<li>two</li>");
    expect(html).toContain("</ol>");
  });

  it("turns single line breaks within a paragraph into <br>", () => {
    const html = renderMarkdown("line one\nline two");
    expect(html).toContain("line one<br />line two");
  });

  it("separates blank-line-delimited paragraphs", () => {
    const html = renderMarkdown("para one\n\npara two");
    expect(html).toContain("<p>para one</p>");
    expect(html).toContain("<p>para two</p>");
  });

  it("applies inline formatting inside list items", () => {
    const html = renderMarkdown("- a **b** c");
    expect(html).toContain("<li>a <strong>b</strong> c</li>");
  });
});

describe("renderMarkdown — XSS escaping (security-critical)", () => {
  it("escapes a raw <script> tag in plain text", () => {
    const html = renderMarkdown("<script>alert(1)</script>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapes <, >, & in plain text", () => {
    const html = renderMarkdown("a < b & c > d");
    expect(html).toContain("&lt;");
    expect(html).toContain("&gt;");
    expect(html).toContain("&amp;");
  });

  it("escapes double and single quotes", () => {
    const html = renderMarkdown(`he said "hi" and 'yo'`);
    expect(html).toContain("&quot;");
    expect(html).toContain("&#39;");
  });

  it("escapes HTML inside bold", () => {
    const html = renderMarkdown("**<img src=x onerror=alert(1)>**");
    expect(html).toContain("<strong>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("escapes HTML inside inline code", () => {
    const html = renderMarkdown("`<b>not bold</b>`");
    expect(html).toContain("<code>&lt;b&gt;not bold&lt;/b&gt;</code>");
  });

  it("escapes HTML in link text", () => {
    const html = renderMarkdown("[<script>x</script>](https://ok.com)");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("neutralizes a javascript: href (renders as plain text, no anchor)", () => {
    const html = renderMarkdown("[click](javascript:alert(1))");
    // No anchor and no href attribute is emitted; the markdown degrades to its
    // (escaped) literal text, which is inert.
    expect(html).not.toContain("<a ");
    expect(html).not.toContain('href="javascript:');
  });

  it("neutralizes a data: href", () => {
    const html = renderMarkdown("[x](data:text/html,<script>alert(1)</script>)");
    expect(html).not.toContain("<a ");
  });

  it("neutralizes a vbscript: href", () => {
    const html = renderMarkdown("[x](vbscript:msgbox(1))");
    expect(html).not.toContain("<a ");
  });

  it("allows mailto: links", () => {
    const html = renderMarkdown("[mail](mailto:a@b.com)");
    expect(html).toContain('href="mailto:a@b.com"');
  });

  it("allows relative links", () => {
    const html = renderMarkdown("[home](/exercises)");
    expect(html).toContain('href="/exercises"');
  });

  it("escapes quotes inside an href so the attribute can't be broken out of", () => {
    const html = renderMarkdown('[x](https://e.com/"onmouseover="alert(1))');
    // the literal attribute-breaking sequence must not appear unescaped
    expect(html).not.toContain('"onmouseover="');
  });

  it("ignores a javascript: scheme regardless of leading/internal whitespace or case", () => {
    const html = renderMarkdown("[x](  JaVaScRiPt:alert(1))");
    expect(html).not.toContain("<a ");
  });
});

describe("renderMarkdown — malformed / edge input does not throw", () => {
  it("handles empty input", () => {
    expect(renderMarkdown("")).toBe("");
  });

  it("handles whitespace-only input", () => {
    expect(() => renderMarkdown("   \n  ")).not.toThrow();
  });

  it("handles an unclosed bold marker gracefully", () => {
    const html = renderMarkdown("a **bold and no close");
    expect(() => html).not.toThrow();
    // the stray ** stays as escaped literal text, not a dangling tag
    expect(html).not.toContain("<strong>");
  });

  it("handles an empty list item", () => {
    const html = renderMarkdown("- \n- two");
    expect(() => html).not.toThrow();
    expect(html).toContain("<li>two</li>");
  });

  it("handles a malformed link [x](", () => {
    const html = renderMarkdown("[x](");
    expect(() => html).not.toThrow();
    expect(html).not.toContain("<a ");
  });

  it("handles a link with empty href [x]()", () => {
    const html = renderMarkdown("[x]()");
    expect(() => html).not.toThrow();
  });

  it("handles combined/nested constructs without throwing", () => {
    const html = renderMarkdown("- **bold** and `code` and [l](https://e.com)\n- *next*");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<a ");
    expect(html).toContain("<em>next</em>");
  });
});
