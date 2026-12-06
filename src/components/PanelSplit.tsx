import type { HTMLAttributes, ReactNode } from "react";

/**
 * Side-panel body with actions pinned to the bottom: the content scrolls on its own (fading out just above the
 * actions) and the actions sit on the panel's glass – no band or layer behind them.
 */
export function PanelSplit({
  actions,
  children,
  className = "",
  ...rest
}: { actions: ReactNode; children: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLElement>, "className">) {
  return (
    <section {...rest} className="-mx-5 -mb-5 flex min-h-0 flex-1 flex-col text-[13px]">
      <div className={`panel-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6 ${className}`}>{children}</div>
      <div className="px-5 pt-1 pb-5">{actions}</div>
    </section>
  );
}
