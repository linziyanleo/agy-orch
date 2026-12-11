import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  ComputerIcon,
  File01Icon,
  Folder01Icon,
  Image01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GlassButton } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { apiJson } from "@/lib/api";
import type { AttachmentItem } from "@/types";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function formatByteSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export async function uploadFilesToAttachments(files: FileList | File[]): Promise<AttachmentItem[]> {
  const arr = Array.from(files || []);
  const uploaded: AttachmentItem[] = [];
  for (const file of arr) {
    if (file.size <= 0) continue;
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(`${file.name}: exceeds 20 MiB limit`);
      continue;
    }
    const dataBase64 = await readFileAsBase64(file);
    const out = await apiJson<{ attachment: AttachmentItem }>("/api/attachments/upload", {
      method: "POST",
      body: JSON.stringify({
        name: file.name || "pasted-image.png",
        mimeType: file.type || "",
        dataBase64,
      }),
    });
    if (out.attachment) uploaded.push(out.attachment);
  }
  return uploaded;
}

export async function attachLocalPath(filePath: string, cwd?: string): Promise<AttachmentItem> {
  const out = await apiJson<{ attachment: AttachmentItem }>("/api/attachments/upload", {
    method: "POST",
    body: JSON.stringify({ path: filePath.trim(), cwd: cwd || "" }),
  });
  return out.attachment;
}

export function AttachmentStrip({
  attachments,
  onRemove,
  readonly = false,
  removeLabel,
}: {
  attachments: AttachmentItem[];
  onRemove?: (index: number) => void;
  readonly?: boolean;
  removeLabel?: string;
}) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {attachments.map((att, idx) => {
        const isImage = att.kind === "image";
        return (
          <div
            key={`${att.id || att.path}-${idx}`}
            title={att.path}
            className="group/att relative inline-flex max-w-[220px] items-center gap-2 rounded-xl border border-[var(--lg-border-strong)] bg-[var(--lg-muted)]/75 px-2 py-1.5 text-[11.5px] text-[var(--lg-fg)]"
          >
            {isImage && att.url ? (
              <img
                src={att.url}
                alt={att.name}
                className="size-8 shrink-0 rounded-lg border border-black/10 object-cover dark:border-white/10"
              />
            ) : (
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-current/[0.06] text-[var(--lg-primary)]">
                <HugeiconsIcon icon={isImage ? Image01Icon : File01Icon} className="size-3.5" />
              </span>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium leading-tight">{att.name}</span>
              {att.size ? (
                <span className="font-mono text-[10px] leading-tight text-[var(--lg-muted-fg)]">
                  {formatByteSize(att.size)}
                </span>
              ) : null}
            </div>
            {!readonly && onRemove && (
              <button
                type="button"
                aria-label={removeLabel || "Remove"}
                title={removeLabel || "Remove"}
                onClick={() => onRemove(idx)}
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full bg-current/[0.08] text-[var(--lg-muted-fg)] transition-colors hover:bg-rose-500/20 hover:text-rose-500"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function AttachPlusMenu({
  cwd,
  disabled = false,
  showComputerUse = false,
  computerUse = false,
  attachmentsCount = 0,
  onAddAttachments,
  onToggleComputerUse,
  tr,
}: {
  cwd?: string;
  disabled?: boolean;
  showComputerUse?: boolean;
  computerUse?: boolean;
  attachmentsCount?: number;
  onAddAttachments: (items: AttachmentItem[]) => void;
  onToggleComputerUse?: (enabled: boolean) => void;
  tr: (key: string, vars?: Record<string, unknown>) => string;
}) {
  const [open, setOpen] = useState(false);
  const [pathMode, setPathMode] = useState(false);
  const [localPathText, setLocalPathText] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuPos, setMenuPos] = useState<{ bottom: number; right: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    const updatePosition = () => {
      const trigger = rootRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = 264;
      const right = Math.min(Math.max(12, vw - rect.right), Math.max(12, vw - menuW - 12));
      const bottom = Math.max(12, vh - rect.top + 10);
      setMenuPos({ bottom, right });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, pathMode]);

  useLayoutEffect(() => {
    const el = menuRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!open || !menuPos || !el) return;
    try {
      if (!el.matches(":popover-open")) el.showPopover?.();
    } catch {
      // ignore if popover API unavailable
    }
    return () => {
      try {
        if (el.matches(":popover-open")) el.hidePopover?.();
      } catch {
        // ignore
      }
    };
  }, [open, menuPos]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setPathMode(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setPathMode(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const items = await uploadFilesToAttachments(files);
      if (items.length > 0) {
        onAddAttachments(items);
        setOpen(false);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLocalPath = async () => {
    const trimmed = localPathText.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const att = await attachLocalPath(trimmed, cwd);
      onAddAttachments([att]);
      setLocalPathText("");
      setPathMode(false);
      setOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasActiveIndicator = Boolean((showComputerUse && computerUse) || attachmentsCount > 0);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />

      <GlassButton
        size="sm"
        material="tinted"
        disabled={disabled || busy}
        aria-label={tr("attachMenuAria")}
        aria-expanded={open}
        title={tr("attachMenuAria")}
        data-testid="composer-plus-btn"
        className={`relative w-8 !px-0 transition-colors ${
          hasActiveIndicator
            ? "bg-[#007AFF]/16 text-[#007AFF] dark:bg-[#0A84FF]/22 dark:text-[#64D2FF]"
            : "bg-[#eceef2] text-neutral-900 dark:bg-[#23272e] dark:text-neutral-100"
        }`}
        onClick={() => {
          setOpen((v) => !v);
          setPathMode(false);
        }}
      >
        <HugeiconsIcon
          icon={Add01Icon}
          className={`transition-transform duration-200 ${open ? "rotate-45" : ""}`}
        />
      </GlassButton>

      {open &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            popover="manual"
            data-testid="attach-plus-menu"
            style={{ top: "auto", left: "auto", bottom: menuPos.bottom, right: menuPos.right, margin: 0 }}
            className="fixed z-[1200] flex w-[264px] flex-col gap-1 overflow-visible rounded-2xl border border-[var(--lg-border-strong)] bg-[var(--lg-surface)]/96 p-1.5 text-[var(--lg-fg)] shadow-xl backdrop-blur-2xl"
          >
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => imageInputRef.current?.click()}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--lg-fg)] transition-colors hover:bg-[var(--lg-hover)] disabled:opacity-50"
            >
              <HugeiconsIcon icon={Image01Icon} className="size-4 shrink-0 text-[var(--lg-primary)]" />
              <span>{tr("attachImage")}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--lg-fg)] transition-colors hover:bg-[var(--lg-hover)] disabled:opacity-50"
            >
              <HugeiconsIcon icon={File01Icon} className="size-4 shrink-0 text-[var(--lg-primary)]" />
              <span>{tr("attachFile")}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => setPathMode((v) => !v)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--lg-fg)] transition-colors hover:bg-[var(--lg-hover)] disabled:opacity-50 ${
                pathMode ? "bg-[var(--lg-primary)]/10 text-[var(--lg-primary)]" : ""
              }`}
            >
              <HugeiconsIcon icon={Folder01Icon} className="size-4 shrink-0 text-[var(--lg-primary)]" />
              <span>{tr("attachLocalPath")}</span>
            </button>

            {pathMode && (
              <div className="flex items-center gap-1.5 px-1.5 pt-1 pb-1.5">
                <GlassInput
                  size="sm"
                  autoFocus
                  placeholder={tr("attachLocalPathPlaceholder")}
                  value={localPathText}
                  onValueChange={setLocalPathText}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleConfirmLocalPath();
                    }
                  }}
                  className="!w-full min-w-0 flex-1 font-mono text-[11.5px]"
                />
                <button
                  type="button"
                  disabled={!localPathText.trim() || busy}
                  onClick={() => void handleConfirmLocalPath()}
                  className="shrink-0 cursor-pointer rounded-full bg-[#007AFF] px-2.5 py-1 text-[11.5px] font-semibold text-white transition-opacity disabled:opacity-40 dark:bg-[#0A84FF]"
                >
                  {tr("attachAdd")}
                </button>
              </div>
            )}

            {showComputerUse && onToggleComputerUse && (
              <>
                <div className="my-0.5 h-px bg-[var(--lg-border)]" />
                <div
                  data-testid="computer-use-menu-row"
                  className="flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-[var(--lg-hover)]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <HugeiconsIcon
                      icon={ComputerIcon}
                      className={`size-4 shrink-0 ${
                        computerUse ? "text-[var(--lg-primary)]" : "text-[var(--lg-muted-fg)]"
                      }`}
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[12.5px] font-medium text-[var(--lg-fg)]">
                        {tr("computerUseToggle")}
                      </span>
                      <span className="truncate text-[10.5px] text-[var(--lg-muted-fg)]">
                        {tr("computerUseCodexHint")}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <Switch
                      size="sm"
                      label=""
                      checked={computerUse}
                      onChange={(checked) => onToggleComputerUse(checked)}
                    />
                  </div>
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
