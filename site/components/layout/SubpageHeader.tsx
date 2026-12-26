"use client";

interface SubpageHeaderProps {
  kanji: string;
  eyebrow: string;
  title: string;
  brush: string;
  subtitle: string;
}

export default function SubpageHeader({
  kanji,
  eyebrow,
  title,
  brush,
  subtitle,
}: SubpageHeaderProps) {
  const renderTitle = () => {
    const idx = title.toLowerCase().indexOf(brush.toLowerCase());
    if (idx < 0) return title;
    return (
      <>
        {title.slice(0, idx)}
        <span className="brushed">{title.slice(idx, idx + brush.length)}</span>
        {title.slice(idx + brush.length)}
      </>
    );
  };

  return (
    <section className="subpage-hero">
      <div className="wrap">
        <div className="pillar-eyebrow" style={{ marginBottom: 12 }}>
          <span className="hanko" aria-hidden="true">{kanji}</span>
          <span className="eyebrow">{eyebrow}</span>
        </div>

        <h1 className="h2" style={{ maxWidth: 760 }}>
          {renderTitle()}
        </h1>
        <p className="pillar-lead" style={{ maxWidth: 680, marginBottom: 0 }}>
          {subtitle}
        </p>
      </div>
    </section>
  );
}
