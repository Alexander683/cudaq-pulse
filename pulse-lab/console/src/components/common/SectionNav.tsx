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

/**
 * Contextual sub-navigation for in-page sections.
 *
 * @param props - Section navigation configuration.
 * @returns Sub-navigation list.
 */
const SectionNav = ({ sections }: SectionNavProps) => {
  const { pathname, search, hash } = useLocation();
  if (sections.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Section navigation" className="mx-auto flex w-full max-w-screen-2xl flex-wrap gap-1 px-4 py-1 sm:px-6 lg:px-8 2xl:px-12">
      {sections.map((section) => (
        <Link
          key={section.id}
          to={{ pathname, search, hash: section.id }}
          aria-current={hash === `#${section.id}` ? "location" : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const disclosure = e.currentTarget.closest("details");
            if (disclosure) disclosure.open = false;
            if (hash === `#${section.id}`) scrollToSection(section.id);
          }}
          className="flex min-h-8 items-center rounded-md px-2 text-left text-xs text-[var(--muted)] hover:bg-[var(--border)]/30 hover:text-[var(--text)] aria-[current=location]:bg-[var(--accent)]/10 aria-[current=location]:text-[var(--accent)]"
        >
          {section.label}
        </Link>
      ))}
    </nav>
  );
};

export default SectionNav;

