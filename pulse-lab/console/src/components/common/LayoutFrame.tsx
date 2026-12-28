import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import TabNav from "./TabNav";
import SectionNav, { scrollToSection } from "./SectionNav";
import { SECTION_NAV } from "../../config/navigation";
import { browserRuntime } from "../../pulse/runtimeMode";

interface LayoutFrameProps {
  children: ReactNode;
  toolbarAction?: ReactNode;
  inspector?: ReactNode;
  detectorExamples?: boolean;
  detectorSimulation?: boolean;
}

const LayoutFrame = ({ children, toolbarAction, inspector, detectorExamples, detectorSimulation }: LayoutFrameProps) => {
  const { pathname, search, hash } = useLocation();
  const sections = (SECTION_NAV[pathname] ?? []).filter(section =>
    (section.id !== "detector-examples" || detectorExamples) &&
    (section.id !== "detector-simulation" || detectorSimulation) &&
    (!browserRuntime || section.id !== "adapters"));

  useEffect(() => {
    if (!hash) return;
    const main = document.getElementById("main-content");
    if (!main) return;
    const section = hash.slice(1);
    const align = () => scrollToSection(section);
    const layout = new ResizeObserver(align);
    const content = new MutationObserver(() => {
      if (align()) content.disconnect();
    });
    const interaction = new AbortController();
    function stop() {
      layout.disconnect();
      content.disconnect();
      interaction.abort();
    }
    if (!align()) content.observe(main, { childList: true, subtree: true });
    // Sections can move as the recipe, profile, and recorded data arrive.
    layout.observe(main);
    for (const event of ["pointerdown", "wheel", "touchstart", "keydown"]) {
      window.addEventListener(event, stop, { passive: true, signal: interaction.signal });
    }
    return stop;
  }, [pathname, search, hash]);

  return (
    <>
      <TabNav action={toolbarAction}>
        {sections.length > 0 && <>
          <div className="hidden border-b border-[var(--border)] lg:block"><SectionNav sections={sections} /></div>
          <details key={pathname} className="border-b border-[var(--border)] lg:hidden">
            <summary className="min-h-9 cursor-pointer px-4 py-2 text-xs font-medium text-[var(--text)] sm:px-6">Sections</summary>
            <SectionNav sections={sections} />
          </details>
        </>}
      </TabNav>
      <div className="mx-auto flex w-full min-w-0 max-w-screen-2xl gap-4 px-4 py-4 sm:px-6 lg:px-8 2xl:px-12">
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1">{children}</main>
        {inspector}
      </div>
    </>
  );
};

export default LayoutFrame;
