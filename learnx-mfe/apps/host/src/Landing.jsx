import './landing.css';
import { Navbar } from './components/Navbar.jsx';
import { AnnouncementBanner } from './components/AnnouncementBanner.jsx';
import { HeroSection } from './components/HeroSection.jsx';
import { StatsSection } from './components/StatsSection.jsx';
import { HowItWorksSection } from './components/HowItWorksSection.jsx';
import { SubjectExplorerSection } from './components/SubjectExplorerSection.jsx';
import { ExperiencePreviewSection } from './components/ExperiencePreviewSection.jsx';
import { CtaSection } from './components/CtaSection.jsx';
import { Footer } from './components/Footer.jsx';

export function Landing() {
  return (
    <div className="lx-landing">
      <Navbar />
      <AnnouncementBanner />
      <main>
        <HeroSection />
        <StatsSection />
        <HowItWorksSection />
        <SubjectExplorerSection />
        <ExperiencePreviewSection />
        <CtaSection />
      </main>
      <Footer />
    </div>
  );
}
