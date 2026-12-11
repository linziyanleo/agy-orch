import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "@/components/liquid-glass/glass-toast";

function CopyCodeButton({ code, copyLabel, copiedLabel }: { code: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? copiedLabel : copyLabel}
      title={copied ? copiedLabel : copyLabel}
      onClick={() => {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard
            .writeText(code)
            .then(() => {
              setCopied(true);
              toast.success(copiedLabel);
              window.setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => {});
        }
      }}
      className={`grid size-6 cursor-pointer place-items-center rounded-md transition-colors hover:bg-[var(--lg-hover)] ${
        copied ? "text-[var(--lg-kind-new)]" : "text-[var(--lg-muted-fg)] hover:text-[var(--lg-fg)]"
      }`}
    >
      <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} className="size-3.5" />
    </button>
  );
}

type LinkRenderer = (label: string, target: string) => ReactNode;

function renderInline(text: string, renderLink?: LinkRenderer): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(<Fragment key={`t-${idx++}`}>{text.slice(last, match.index)}</Fragment>);
    }
    const token = match[0];
    if (match[2]) {
      parts.push(<Fragment key={idx++}>{renderLink?.(match[2], match[3]) ?? token}</Fragment>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={`c-${idx++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={`b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={`i-${idx++}`}>{token.slice(1, -1)}</em>);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) {
    parts.push(<Fragment key={`e-${idx++}`}>{text.slice(last)}</Fragment>);
  }
  return parts;
}

export function MarkdownView({
  source,
  copyLabel,
  copiedLabel,
  renderLink,
}: {
  source?: string | null;
  copyLabel: string;
  copiedLabel: string;
  renderLink?: LinkRenderer;
}) {
  const src = String(source || "");
  if (!src) return null;

  const codeBlocks: Array<{ lang: string; code: string }> = [];
  const withPlaceholders = src.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang, code });
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  const lines = withPlaceholders.split("\n");
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  let keySeq = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const items = listItems;
    listItems = [];
    blocks.push(
      <ul key={`ul-${keySeq++}`}>
        {items.map((item, i) => (
          <li key={i}>{renderInline(item, renderLink)}</li>
        ))}
      </ul>,
    );
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const cbMatch = /^\u0000CODEBLOCK_(\d+)\u0000$/.exec(line.trim());
    if (cbMatch) {
      flushList();
      const { lang, code } = codeBlocks[Number(cbMatch[1])];
      blocks.push(
        <div
          key={`cb-${keySeq++}`}
          className="my-2 overflow-hidden rounded-xl border border-[var(--lg-border)] bg-[var(--lg-code)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--lg-border)] px-3 py-1 font-mono text-[11px] text-[var(--lg-muted-fg)]">
            <span>{lang || "code"}</span>
            <CopyCodeButton code={code} copyLabel={copyLabel} copiedLabel={copiedLabel} />
          </div>
          <pre className="m-0 overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed">
            <code>{code}</code>
          </pre>
        </div>,
      );
      continue;
    }

    if (!line.trim()) {
      flushList();
      continue;
    }

    const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (hMatch) {
      flushList();
      const lvl = hMatch[1].length;
      const content = renderInline(hMatch[2], renderLink);
      if (lvl === 1) blocks.push(<h1 key={`h-${keySeq++}`}>{content}</h1>);
      else if (lvl === 2) blocks.push(<h2 key={`h-${keySeq++}`}>{content}</h2>);
      else blocks.push(<h3 key={`h-${keySeq++}`}>{content}</h3>);
      continue;
    }

    const liMatch = /^[-*]\s+(.*)$/.exec(line);
    if (liMatch) {
      listItems.push(liMatch[1]);
      continue;
    }

    flushList();
    blocks.push(<p key={`p-${keySeq++}`}>{renderInline(line, renderLink)}</p>);
  }

  flushList();

  return <div className="md-body">{blocks}</div>;
}

export function DiffView({ unifiedDiff, emptyText }: { unifiedDiff?: string | null; emptyText: string }) {
  if (!unifiedDiff || !unifiedDiff.trim()) {
    return (
      <div className="diff-box">
        <div className="diff-line meta py-2">{emptyText}</div>
      </div>
    );
  }
  const lines = unifiedDiff.split("\n");
  return (
    <div className="diff-box">
      {lines.map((line, i) => {
        let cls = "";
        if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) {
          cls = "meta";
        } else if (line.startsWith("@@")) {
          cls = "hunk";
        } else if (line.startsWith("+")) {
          cls = "add";
        } else if (line.startsWith("-")) {
          cls = "del";
        }
        return (
          <div key={i} className={`diff-line ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}
