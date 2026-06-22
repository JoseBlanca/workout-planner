// Minimal SAFE markdown -> HTML renderer (spec §3, §10 [Q1a]).
//
// Supported subset ONLY: **bold**, *italics*, `inline code`, [text](url) links,
// bullet lists (`- `), numbered lists (`1. `), line breaks (single newline ->
// <br />), and blank-line-separated paragraphs. Deliberately NO headings and NO
// images.
//
// SECURITY CONTRACT (why `dangerouslySetInnerHTML` is acceptable downstream):
//   1. EVERY character of user/author text is HTML-escaped FIRST (`escapeHtml`),
//      before any markup is produced. No code path inserts raw, unescaped input
//      into the output. Therefore no input string can inject elements/attributes.
//   2. The ONLY HTML this module emits is the fixed tag set above, with no
//      user-controlled attributes EXCEPT a link's `href`, which is:
//        - scheme-checked against an allowlist (http, https, mailto, or a
//          relative URL); anything else (javascript:, data:, vbscript:, ...) is
//          rejected and the link degrades to escaped plain text, and
//        - HTML-attribute-escaped (so quotes can't break out of the attribute).
//   3. External anchors carry rel="noopener noreferrer".
//
// The function returns a string of *safe* HTML. Components MAY render it via
// `dangerouslySetInnerHTML` precisely because of the guarantees above.

/** Escape the five HTML-significant characters so text can never become markup. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Schemes permitted for link hrefs. Everything else is rejected. */
const SAFE_SCHEMES: readonly string[] = ["http:", "https:", "mailto:"];

/**
 * Decide whether a raw href is safe to emit, returning the href to use or `null`
 * to reject the link. A URL with no scheme (relative path, fragment, query) is
 * allowed; a URL with a scheme must match the allowlist. Matching is
 * case-insensitive and tolerant of leading control/space characters that
 * browsers strip (e.g. "  JaVaScRiPt:").
 */
function safeHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (trimmed === "") {
    return null;
  }
  // Drop every whitespace/control byte (code point <= 0x20) the way browsers do
  // when resolving a scheme — defeats obfuscations like "  java\tscript:" — then
  // look for a scheme (letters/digits/+/-/. before ':') ahead of any path/query.
  let cleaned = "";
  for (const ch of trimmed) {
    if (ch.charCodeAt(0) > 0x20) {
      cleaned += ch;
    }
  }
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(cleaned);
  if (schemeMatch === null) {
    return trimmed; // no scheme => relative/fragment/query: allowed
  }
  const scheme = schemeMatch[1]?.toLowerCase();
  if (scheme !== undefined && SAFE_SCHEMES.includes(scheme)) {
    return trimmed;
  }
  return null; // disallowed scheme (javascript:, data:, vbscript:, ...)
}

// Inline patterns, applied to ALREADY-ESCAPED text. Because the input is escaped,
// the literal markers (`*`, `` ` ``, `[`) are plain characters here; the regexes
// only ever wrap escaped content in fixed tags.
//
// Order matters: links and inline code are handled before emphasis so their
// contents are not re-processed for `*`.

/** Render inline constructs on an already-HTML-escaped line. */
function renderInline(escaped: string): string {
  let out = escaped;

  // Inline code: `code` -> <code>code</code>. Contents already escaped.
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);

  // Links: [text](url). `text` is already escaped; `url` is unescaped at the
  // markdown level but came from escaped text — we decode the escapes we made for
  // URL validation, then attribute-escape it for output.
  out = out.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (match, text: string, href: string) => {
    const decodedHref = unescapeForUrl(href);
    const safe = safeHref(decodedHref);
    if (safe === null) {
      return match; // leave the (escaped) literal text; no anchor emitted
    }
    const attr = escapeHtml(safe);
    return `<a href="${attr}" rel="noopener noreferrer">${text}</a>`;
  });

  // Bold: **text** -> <strong>. Run before single-* italics.
  out = out.replace(/\*\*([^*]+)\*\*/g, (_m, inner: string) => `<strong>${inner}</strong>`);

  // Italics: *text* -> <em>.
  out = out.replace(/\*([^*]+)\*/g, (_m, inner: string) => `<em>${inner}</em>`);

  return out;
}

/** Reverse the entity-escaping we apply to text, so a URL can be scheme-checked. */
function unescapeForUrl(escaped: string): string {
  return escaped
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

type BlockKind = "ul" | "ol" | "p";

interface Block {
  readonly kind: BlockKind;
  readonly lines: string[];
}

/** Classify a single raw (unescaped) line for block grouping. */
function lineKind(line: string): BlockKind {
  if (/^\s*[-*]\s+/.test(line)) {
    return "ul";
  }
  if (/^\s*\d+\.\s+/.test(line)) {
    return "ol";
  }
  return "p";
}

/** Strip a bullet/number marker from a list line, returning the item text. */
function stripMarker(line: string, kind: "ul" | "ol"): string {
  return kind === "ul" ? line.replace(/^\s*[-*]\s+/, "") : line.replace(/^\s*\d+\.\s+/, "");
}

/** Group consecutive lines into paragraph / list blocks, split on blank lines. */
function groupBlocks(input: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;

  for (const rawLine of input.split("\n")) {
    if (rawLine.trim() === "") {
      current = null; // blank line ends the current block
      continue;
    }
    const kind = lineKind(rawLine);
    if (current === null || current.kind !== kind) {
      current = { kind, lines: [] };
      blocks.push(current);
    }
    current.lines.push(rawLine);
  }
  return blocks;
}

/** Render one grouped block to HTML. */
function renderBlock(block: Block): string {
  if (block.kind === "p") {
    const html = block.lines.map((line) => renderInline(escapeHtml(line))).join("<br />");
    return `<p>${html}</p>`;
  }
  const tag = block.kind; // "ul" | "ol"
  const items = block.lines
    .map((line) => stripMarker(line, tag))
    .map((item) => `<li>${renderInline(escapeHtml(item))}</li>`)
    .join("");
  return `<${tag}>${items}</${tag}>`;
}

/**
 * Render a markdown string to a SAFE HTML string (see SECURITY CONTRACT above).
 * Empty input yields an empty string. Never throws on malformed input.
 */
export function renderMarkdown(markdown: string): string {
  if (markdown === "") {
    return "";
  }
  const normalized = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return groupBlocks(normalized).map(renderBlock).join("");
}
