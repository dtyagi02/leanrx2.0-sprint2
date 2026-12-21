import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';

export function CtaSection() {
  return (
    <section className="lx-cta-section">
      <div className="lx-container">
        <div className="lx-cta-card">
          <div className="lx-cta-content">
            <h2 className="lx-cta-title">Ready to start learning?</h2>
            <p className="lx-cta-desc">
              Choose a topic, practice with focused quizzes, and see what you actually know.
              Join thousands of developers advancing their skills through active recall.
            </p>

            <div className="lx-cta-actions">
              <Link to="/student" className="lx-btn-cta-white">
                <span>Start Learning Free</span>
                <ArrowRight size={18} />
              </Link>
              <Link to="/admin" className="lx-btn-cta-outline">
                <ShieldCheck size={18} />
                <span>Admin & Instructor Portal</span>
              </Link>
            </div>

            <p className="lx-cta-trust">
              <Sparkles size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />
              Instant access • No credit card required • Self-paced technical mastery
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
