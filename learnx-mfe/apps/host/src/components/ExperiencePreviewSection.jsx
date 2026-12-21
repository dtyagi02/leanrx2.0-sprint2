import { CheckCircle2, TrendingUp, Target, Clock, Sparkles, BookOpen } from 'lucide-react';

export function ExperiencePreviewSection() {
  return (
    <section className="lx-preview-section" id="experience">
      <div className="lx-container">
        <div className="lx-section-header">
          <span className="lx-section-eyebrow">Interactive Product Experience</span>
          <h2 className="lx-section-title">Built for Active Recall & Progress Mastery</h2>
          <p className="lx-section-subtitle">
            LearnX doesn&apos;t just provide content; it tracks how well you are learning with diagnostic quizzes and personalized mastery levels.
          </p>
        </div>

        <div className="lx-preview-grid">
          {/* Card 1: Mastery Dashboard Progress View */}
          <div className="lx-preview-card">
            <div className="lx-preview-card-header">
              <h3 className="lx-preview-card-title">Your Learning Progress</h3>
              <span className="lx-preview-chip">Live Student View</span>
            </div>

            {/* Subject Overview Bar */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: '0.94rem', fontWeight: 700 }}>
                <span>Java Programming</span>
                <span style={{ color: 'var(--color-primary-dark)' }}>78%</span>
              </div>
              <div className="lx-progress-bar-wrap" style={{ margin: 0 }}>
                <div className="lx-progress-bar-fill" style={{ width: '78%' }} />
              </div>
            </div>

            {/* Topic Mastery States Breakdown */}
            <div className="lx-mastery-list">
              <div className="lx-mastery-row">
                <div className="lx-mastery-left">
                  <span className="lx-mastery-name">Java Fundamentals</span>
                  <span className="lx-mastery-sub">Syntax, variables & basic I/O</span>
                </div>
                <span className="lx-pill mastered">
                  <CheckCircle2 size={12} />
                  <span>Mastered</span>
                </span>
              </div>

              <div className="lx-mastery-row">
                <div className="lx-mastery-left">
                  <span className="lx-mastery-name">Object-Oriented Programming</span>
                  <span className="lx-mastery-sub">Inheritance, polymorphism, encapsulation</span>
                </div>
                <span className="lx-pill developing">
                  <TrendingUp size={12} />
                  <span>Developing</span>
                </span>
              </div>

              <div className="lx-mastery-row">
                <div className="lx-mastery-left">
                  <span className="lx-mastery-name">Collections Framework</span>
                  <span className="lx-mastery-sub">Lists, Sets, Maps & Hash algorithms</span>
                </div>
                <span className="lx-pill needs-practice">
                  <Target size={12} />
                  <span>Needs Practice</span>
                </span>
              </div>

              <div className="lx-mastery-row">
                <div className="lx-mastery-left">
                  <span className="lx-mastery-name">Exception Handling</span>
                  <span className="lx-mastery-sub">Try-catch-finally & custom exceptions</span>
                </div>
                <span className="lx-pill up-next">
                  <Clock size={12} />
                  <span>Up Next</span>
                </span>
              </div>
            </div>

            <div className="lx-recommend-banner">
              <Sparkles size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>Personalized Learning Path Recommendation:</strong>
                <p style={{ margin: '3px 0 0' }}>
                  Review Collections before attempting the Advanced Multithreading module to reinforce iteration patterns.
                </p>
              </div>
            </div>
          </div>

          {/* Card 2: Targeted Quiz Simulation & Active Recall Preview */}
          <div className="lx-preview-card">
            <div className="lx-preview-card-header">
              <h3 className="lx-preview-card-title">Diagnostic Quiz Assessment</h3>
              <span className="lx-preview-chip" style={{ background: '#fef3c7', color: '#b45309', borderColor: '#fde68a' }}>
                Active Recall
              </span>
            </div>

            <div className="lx-quiz-preview-box">
              <div className="lx-quiz-badge-row">
                <span>Java OOP Quiz • Question 2 of 5</span>
                <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>Difficulty: Medium</span>
              </div>

              <h4 className="lx-quiz-question">
                Which object-oriented principle bundles data and behavior together into a single unit?
              </h4>

              <div className="lx-quiz-options">
                <div className="lx-preview-option correct">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="lx-radio-indicator">
                      <div className="lx-radio-dot" />
                    </div>
                    <span>Encapsulation</span>
                  </div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 750, color: '#059669' }}>✓ Correct</span>
                </div>

                <div className="lx-preview-option">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="lx-radio-indicator" />
                    <span>Inheritance</span>
                  </div>
                </div>

                <div className="lx-preview-option">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="lx-radio-indicator" />
                    <span>Polymorphism</span>
                  </div>
                </div>

                <div className="lx-preview-option">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="lx-radio-indicator" />
                    <span>Abstraction</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Instant Feedback Callout */}
            <div className="lx-quiz-feedback">
              <strong>Instant Mastery Feedback:</strong>
              <p style={{ margin: '4px 0 0' }}>
                Correct! Encapsulation wraps fields and methods inside a class and protects internal state via access modifiers. Your mastery score for this topic increased to 75%.
              </p>
            </div>

            <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem', color: 'var(--color-muted)' }}>
              <BookOpen size={16} color="var(--color-primary)" />
              <span>Recommended Resource: Official Oracle Java Tutorial — Classes & Encapsulation (20 min)</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
