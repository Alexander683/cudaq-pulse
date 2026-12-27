import { useLayoutEffect, useRef, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import clsx from "clsx";
import { NAV_TABS } from "../../config/navigation";
import { useExperimentStore } from "../../stores/experimentStore";

/**
 * Primary tab navigation for the main sections.
 *
 * @returns The tab navigation bar.
 */
const TabNav = ({ children, action }: { children?: ReactNode; action?: ReactNode }) => {
  const nav = useRef<HTMLDivElement>(null);
  const recipe = useExperimentStore(state => state.workspaceRecipe);
  useLayoutEffect(() => {
    const element = nav.current;
    if (!element) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--pulse-tabs-height", `${element.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--pulse-tabs-height");
    };
  }, []);

  return <div ref={nav} className="sticky top-0 z-30 bg-[var(--panel)]">
    <nav aria-label="Main navigation" className="border-b border-[var(--border)]">
      <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap gap-1 px-4 py-2 text-sm sm:gap-2 sm:px-6 lg:px-8 2xl:px-12">
        {NAV_TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={recipe && tab.to !== "/qec" ? { pathname: tab.to, search: new URLSearchParams({ recipe }).toString() } : tab.to}
            className={({ isActive }) =>
              clsx(
                "inline-flex min-h-9 items-center whitespace-nowrap rounded-md px-2 py-1.5 font-medium transition sm:px-3",
                isActive
                  ? "bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "text-[var(--muted)] hover:text-[var(--text)]"
              )
            }
            end={tab.to === "/"}
          >
            {tab.label}
          </NavLink>
        ))}
        {action && <div className="ml-auto flex items-center">{action}</div>}
      </div>
    </nav>
    {children}
  </div>;
};

export default TabNav;

