import type { ReactNode } from "react";
import clsx from "clsx";

interface PanelProps {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  synthetic?: boolean;
}

const Panel = ({ title, children, actions, className, synthetic }: PanelProps) => {
  return (
    <section
      className={clsx(
        "rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm",
        className
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words text-sm font-semibold">{title}</h2>
          {synthetic && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full border border-amber-500/40 text-amber-500/70 uppercase tracking-wider whitespace-nowrap">
              Simulated
            </span>
          )}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
};

export default Panel;

