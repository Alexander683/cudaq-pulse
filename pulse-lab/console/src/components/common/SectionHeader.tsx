interface SectionHeaderProps {
  label: string;
  title: string;
  description?: string;
}

const SectionHeader = ({ label, title, description }: SectionHeaderProps) => {
  return (
    <div className="mb-2">
      <div className="text-xs uppercase tracking-wide text-[var(--muted)]">{label}</div>
      <div className="text-sm font-semibold">{title}</div>
      {description && (
        <div className="mt-1 text-xs text-[var(--muted)]">{description}</div>
      )}
    </div>
  );
};

export default SectionHeader;
