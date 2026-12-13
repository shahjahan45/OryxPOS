"use client";
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Dialog root. Many dialogs render their content as `{open && <DialogContent …/>}`; when `open` turns false that
 * content would vanish at once. The last open content is kept for the short closing animation, then removed.
 */
export function Dialog({ open, children, ...rest }: React.ComponentProps<typeof D.Root>) {
  const last = React.useRef<React.ReactNode>(null);
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [closing, setClosing] = React.useState(false);
  const empty = children === false || children === null || children === undefined || children === "";
  // derived during render (not in an effect) so the very first closed frame still shows the content
  if (prevOpen !== open) { setPrevOpen(open); setClosing(!!prevOpen && open === false); }
  React.useLayoutEffect(() => { if (open && !empty) last.current = children; });
  React.useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => { setClosing(false); last.current = null; }, 220);
    return () => clearTimeout(t);
  }, [closing]);
  // eslint-disable-next-line react-hooks/refs -- the kept content is only shown during the closing animation
  const content = open === false && empty && closing ? last.current : children;
  return <D.Root open={open} {...rest}>{content}</D.Root>;
}
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({ title, description, children, className, size = "md", footer }: {
  title: React.ReactNode; description?: React.ReactNode; children: React.ReactNode; className?: string;
  size?: "sm" | "md" | "lg" | "xl"; footer?: React.ReactNode;
}) {
  const w = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" }[size];
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
      <D.Content
        className={cn(
          "fixed z-50 flex max-h-[100dvh] w-full flex-col border border-line bg-surface shadow-pop focus:outline-none data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out sm:data-[state=open]:animate-pop-in sm:data-[state=closed]:animate-pop-out",
          "inset-x-0 bottom-0 rounded-t-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90vh] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-card)]",
          w,
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <D.Title className="text-base font-semibold text-ink">{title}</D.Title>
            {description ? <D.Description className="mt-0.5 text-[13px] text-muted">{description}</D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
          </div>
          <D.Close className="-mr-1 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </D.Close>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </D.Content>
    </D.Portal>
  );
}
