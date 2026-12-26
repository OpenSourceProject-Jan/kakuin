"use client";

import OfficeCommandCenter from "@/components/workbench/OfficeCommandCenter";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import { OFFICE_COPY } from "@/lib/content/subpages";

export default function OfficePage() {
  const { locale } = useSite();
  const c = OFFICE_COPY[locale];

  return (
    <main className="subpage-main">
      <SubpageHeader
        kanji={c.kanji}
        eyebrow={c.eyebrow}
        title={c.title}
        brush={c.brush}
        subtitle={c.sub}
      />

      <OfficeCommandCenter />

      <SubpageFooter />
    </main>
  );
}
