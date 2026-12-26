"use client";

import FieldGuideSection from "@/components/landing/FieldGuideSection";
import FooterSection from "@/components/landing/FooterSection";
import HeroSection from "@/components/landing/HeroSection";
import NightBandSection from "@/components/landing/NightBandSection";
import PillarsSection from "@/components/landing/PillarsSection";
import PlatformSection from "@/components/landing/PlatformSection";
import SolverSection from "@/components/landing/SolverSection";
import TargetsStrip from "@/components/landing/TargetsStrip";
import { useSite } from "@/components/layout/SiteProvider";

export default function LandingPage() {
  const { t, textures, openInstall } = useSite();

  return (
    <main>
      <HeroSection t={t} onOpenInstall={openInstall} />

      <TargetsStrip t={t} tornLightUri={textures.tornLight} />

      <PlatformSection
        t={t}
        tornLightUri={textures.tornLight}
        tornDarkUri={textures.tornDark}
        ensoUri={textures.enso}
        bambooUri={textures.bamboo}
        onOpenInstall={openInstall}
      />

      <PillarsSection
        t={t}
        tornLightUri={textures.tornLight}
        tornDarkUri={textures.tornDark}
        splatterUri={textures.splatter}
        cloudUri={textures.cloud}
      />

      <FieldGuideSection
        t={t}
        ensoUri={textures.enso}
        tornDarkUri={textures.tornDark}
        onOpenInstall={openInstall}
      />

      <NightBandSection t={t} tornDarkUri={textures.tornDark} />

      <SolverSection
        t={t}
        tornLightUri={textures.tornLight}
        tornDarkUri={textures.tornDark}
      />

      <FooterSection t={t} onOpenInstall={openInstall} />
    </main>
  );
}
