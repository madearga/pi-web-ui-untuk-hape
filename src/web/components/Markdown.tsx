/**
 * Safe GFM Markdown renderer.
 *
 * - NO raw HTML (react-markdown does not render raw HTML without rehype-raw).
 * - Explicit URL policy: only http/https/mailto; other schemes rejected.
 * - Remote images disabled by default (only data: URIs render).
 * - External links get rel="noopener noreferrer".
 * - Code and tables scroll in their own containers.
 */
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function safeUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url, "http://localhost");
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function safeImageSrc(src: string): string | undefined {
  if (src.startsWith("data:")) return src;
  return undefined; // remote images disabled by default
}

const components: Components = {
  a: ({ href, children, ...props }) => {
    const safe = safeUrl(href ?? "");
    if (!safe) return <span className="md-bad-link">{children}</span>;
    const external = /^https?:/.test(safe);
    return (
      <a href={safe} {...props} rel={external ? "noopener noreferrer" : undefined} target={external ? "_blank" : undefined}>
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    const safe = safeImageSrc(src ?? "");
    if (!safe) return null;
    return <img src={safe} alt={alt ?? ""} />;
  },
  pre: ({ children }) => <pre className="md-pre">{children}</pre>,
  table: ({ children }) => (
    <div className="md-table-wrap">
      <table>{children}</table>
    </div>
  ),
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={safeUrl}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
