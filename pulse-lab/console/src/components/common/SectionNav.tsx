import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

interface SectionNavItem {
  id: string;
  label: string;
}

interface SectionNavProps {
  sections: SectionNavItem[];
}

export function scrollToSection(id: string) {
  const element = document.getElementById(id);
  if (!element) return false;
  let details = element.closest("details");
  while (details) {
    details.open = true;
    details = details.parentElement?.closest("details") ?? null;
  }
  element.scrollIntoView({ behavior: "instant", block: "start" });
  return true;
}

/** Track which section is under the sticky header so the chip row reflects scroll position. */
function useSectionInView(ids: string[]) {
  const [current, setCurrent] = useState<string>();
  const key = ids.join("|");
  useEffect(() => {
    const elements = ids.map(id => document.getElementById(id)).filter((element): element is HTMLElement => Boolean(element));
    if (!elements.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
        else visible.delete(entry.target.id);
      }
      const first = ids.find(id => visible.has(id));
      if (first) setCurrent(first);
    }, { rootMargin: "-25% 0px -60% 0px" });
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return current;
}

/**
 * Contextual sub-navigation for in-page sections: a single scrollable chip row at every width,
 * with the chip for the section in view highlighted.
 *
 * @param props - Section navigation configuration.
 * @returns Sub-navigation list.
 */
const SectionNav = ({ sections }: SectionNavProps) => {
  const { pathname, search, hash } = useLocation();
  const inView = useSectionInView(sections.map(section => section.id));
  if (sections.length === 0) {
    return null;
  }
  const current = hash ? hash.slice(1) : inView;

  return (
    <nav aria-label="Section navigation" className="pl-sections">
      {sections.map((section) => (
        <Link
          key={section.id}
          to={{ pathname, search, hash: section.id }}
          aria-current={hash === `#${section.id}` ? "location" : undefined}
          data-in-view={current === section.id || undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            if (hash === `#${section.id}`) scrollToSection(section.id);
          }}
          className="pl-sections__chip"
        >
          {section.label}
        </Link>
      ))}
    </nav>
  );
};

export default SectionNav;
