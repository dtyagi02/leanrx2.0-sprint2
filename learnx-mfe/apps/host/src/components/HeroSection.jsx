import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Sparkles,
  Brain,
  BarChart3,
} from 'lucide-react';

export function HeroSection() {
  function handleExploreClick(e) {
    e.preventDefault();
    const section = document.getElementById('subjects');
    if (section) {
      section.scrollIntoView({ behavior: 'smooth' });
    }
  }

  return (
    <section className="lx-hero-section" id="top">
      <div className="lx-container">
        <div className="lx-hero-grid">
          {/* Left Column: Hero Copy & Actions */}
          <div className="lx-hero-content">
            <div className="lx-hero-eyebrow">
              <span className="lx-pulse-dot" />
              <Sparkles size={14} />
              <span>Personalized Learning Platform</span>
            </div>

            <h1 className="lx-hero-headline">
              Learn smarter.
              <br />
              <span className="lx-headline-gradient">Master what matters.</span>
            </h1>

            <p className="lx-hero-subtext">
              LearnX helps you learn through structured topics, focused resources, quizzes, and progress tracking.
            </p>

            <div className="lx-hero-cta-group">
              <Link to="/student" className="lx-btn-primary">
                <span>Start Learning</span>
                <ArrowRight size={18} />
              </Link>
              <a href="#subjects" onClick={handleExploreClick} className="lx-btn-secondary">
                <BookOpen size={18} />
                <span>Explore Subjects</span>
              </a>
            </div>

            <div className="lx-hero-highlights">
              <div className="lx-highlight-item">
                <CheckCircle2 size={16} />
                <span>Structured Topics</span>
              </div>
              <div className="lx-highlight-item">
                <CheckCircle2 size={16} />
                <span>Active Recall Quizzes</span>
              </div>
              <div className="lx-highlight-item">
                <CheckCircle2 size={16} />
                <span>Adaptive Mastery Tracking</span>
              </div>
            </div>
          </div>

          {/* Right Column: Neutral learning-cycle animation */}
          <div className="lx-hero-visual">
            <div className="lx-learning-orbit" aria-hidden="true">
              <div className="lx-orbit-ring ring-one" />
              <div className="lx-orbit-ring ring-two" />
              <div className="lx-orbit-core">
                <Sparkles size={28} />
                <span>Keep going</span>
              </div>
              <div className="lx-orbit-node node-learn">
                <BookOpen size={20} />
                <span>Learn</span>
              </div>
              <div className="lx-orbit-node node-practice">
                <Brain size={20} />
                <span>Practice</span>
              </div>
              <div className="lx-orbit-node node-progress">
                <BarChart3 size={20} />
                <span>Progress</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
