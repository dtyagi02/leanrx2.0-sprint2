import { Compass, Zap, Trophy } from 'lucide-react';

export function HowItWorksSection() {
  const steps = [
    {
      num: '01',
      title: 'EXPLORE',
      headline: 'Choose a subject and discover structured topics.',
      desc: 'Select from foundational programming languages to modern distributed stacks. Every subject is broken down into progressive topics with clear prerequisites.',
      icon: Compass,
    },
    {
      num: '02',
      title: 'PRACTICE',
      headline: 'Use learning resources and topic-specific quizzes.',
      desc: 'Consume focused tutorials and curated documentation, then validate your understanding immediately through diagnostic, bite-sized quizzes.',
      icon: Zap,
    },
    {
      num: '03',
      title: 'MASTER',
      headline: 'Track your performance and identify topics that need more practice.',
      desc: 'Your mastery dashboard highlights strengths and flags concepts needing review, giving you actionable recommendations for what to study next.',
      icon: Trophy,
    },
  ];

  return (
    <section className="lx-how-section" id="how-it-works">
      <div className="lx-container">
        <div className="lx-section-header">
          <span className="lx-section-eyebrow">The LearnX Methodology</span>
          <h2 className="lx-section-title">How LearnX Works</h2>
          <p className="lx-section-subtitle">
            A clear, evidence-based learning cycle engineered to help you internalize concepts faster and retain them longer.
          </p>
        </div>

        <div className="lx-how-grid">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div key={idx} className="lx-how-step-card">
                <div className="lx-step-badge-row">
                  <span className="lx-step-num">Step {step.num}</span>
                  <div className="lx-step-icon">
                    <Icon size={24} />
                  </div>
                </div>
                <span className="lx-step-name">{step.title}</span>
                <h3 className="lx-step-headline">{step.headline}</h3>
                <p className="lx-step-desc">{step.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
