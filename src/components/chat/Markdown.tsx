import { Children, isValidElement, memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy, Download, WrapText } from "lucide-react";

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-[10px] font-medium text-mist-500 transition-colors hover:bg-white/[0.06] hover:text-mist-200"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          // Clipboard API can be blocked (non-HTTPS, permissions). Fall back.
          try {
            const area = document.createElement("textarea");
            area.value = text;
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.appendChild(area);
            area.select();
            document.execCommand("copy");
            area.remove();
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          } catch {
            setCopied(false);
          }
        }
      }}
      aria-label={copied ? "Copied" : label}
    >
      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      {copied ? "Copied" : label}
    </button>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [wrapped, setWrapped] = useState(false);
  const child = Children.toArray(children)[0];
  const className =
    isValidElement<{ className?: string }>(child) && child.props.className
      ? child.props.className
      : "";
  const match = /language-([\w-]+)/.exec(className);
  const language = match?.[1] ?? "code";
  const text = extractText(children).replace(/\n$/, "");
  const lineCount = text ? text.split("\n").length : 0;

  const download = () => {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `akto-snippet.${extensionFor(language)}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-lg border border-white/[0.1] bg-[#080b11]">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-white/[0.02] px-3 py-1.5">
        <span className="flex min-w-0 items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mist-500">
          <span className="truncate">{language}</span>
          {lineCount > 0 ? (
            <span className="shrink-0 text-mist-600 normal-case tracking-normal">
              {lineCount} lines
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className={
              wrapped
                ? "inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-azure-300 transition-colors hover:bg-white/[0.06]"
                : "inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-mist-500 transition-colors hover:bg-white/[0.06] hover:text-mist-200"
            }
            onClick={() => setWrapped((current) => !current)}
            aria-pressed={wrapped}
            aria-label={wrapped ? "Disable line wrap" : "Enable line wrap"}
            title={wrapped ? "Matikan wrap" : "Aktifkan wrap"}
          >
            <WrapText size={12} />
            <span className="hidden sm:inline">Wrap</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-mist-500 transition-colors hover:bg-white/[0.06] hover:text-mist-200"
            onClick={download}
            aria-label="Download code"
            title="Download snippet"
          >
            <Download size={12} />
            <span className="hidden sm:inline">Save</span>
          </button>
          <CopyButton text={text} label="Copy code" />
        </span>
      </div>
      <pre
        className={
          wrapped ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere]" : ""
        }
      >
        {children}
      </pre>
    </div>
  );
}

const EXTENSIONS: Record<string, string> = {
  bash: "sh",
  shell: "sh",
  c: "c",
  cpp: "cpp",
  csharp: "cs",
  css: "css",
  diff: "diff",
  go: "go",
  html: "html",
  java: "java",
  javascript: "js",
  js: "js",
  json: "json",
  jsx: "jsx",
  kotlin: "kt",
  markdown: "md",
  md: "md",
  php: "php",
  plaintext: "txt",
  python: "py",
  py: "py",
  ruby: "rb",
  rust: "rs",
  scss: "scss",
  sql: "sql",
  swift: "swift",
  ts: "ts",
  tsx: "tsx",
  typescript: "ts",
  xml: "xml",
  yaml: "yml",
  yml: "yml",
};

function extensionFor(language: string): string {
  return EXTENSIONS[language.toLowerCase()] ?? "txt";
}

const components = {
  pre: CodeBlock,
  a: ({ href, children: linkChildren }: { href?: string; children?: ReactNode }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {linkChildren}
    </a>
  ),
};

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="akto-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={components}
        skipHtml
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
