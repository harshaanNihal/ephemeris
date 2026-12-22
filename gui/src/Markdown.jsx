import { Marked } from "marked";

// Agent reports quote news and filings, so their markdown is untrusted: raw
// HTML is shown as text, only web links survive, and images become their
// alt text. Their headings sit three levels down, under the part's own head.
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const marked = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text),
    heading({ tokens, depth }) {
      const level = Math.min(6, depth + 3);
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      return /^https?:\/\//i.test(href) ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text;
    },
  },
});

export function Markdown({ text, className = "prose" }) {
  // Saved runs from before the renderer fix keep literal \n paragraph breaks.
  const html = marked.parse((text ?? "").replace(/\\n/g, "\n")).replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, "</table></div>");
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
