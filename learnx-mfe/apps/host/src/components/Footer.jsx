import { Link } from 'react-router-dom';
import { GraduationCap, Layers, ShieldCheck, UserCheck } from 'lucide-react';

export function Footer() {
  function handleScrollTop(e) {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <footer className="lx-footer">
      <div className="lx-container">
        <div className="lx-footer-grid">
          {/* Col 1: Brand */}
          <div className="lx-footer-brand">
            <Link to="/" onClick={handleScrollTop} className="lx-brand">
              <div className="lx-brand-icon">
                <GraduationCap size={22} />
              </div>
              <div className="lx-brand-text">
                <span>LearnX</span>
                <span className="lx-brand-badge">EdTech</span>
              </div>
            </Link>
            <p className="lx-footer-desc">
              Personalized technical education platform built on structured topics, curated high-signal resources, and active recall assessments.
            </p>
          </div>

          {/* Col 2: Navigation */}
          <div>
            <h4 className="lx-footer-col-title">Navigation</h4>
            <ul className="lx-footer-links">
              <li>
                <a href="#top" className="lx-footer-link" onClick={handleScrollTop}>
                  Home
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="lx-footer-link">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#subjects" className="lx-footer-link">
                  Explore Subjects
                </a>
              </li>
              <li>
                <a href="#experience" className="lx-footer-link">
                  Product Experience
                </a>
              </li>
            </ul>
          </div>

          {/* Col 3: Workspaces */}
          <div>
            <h4 className="lx-footer-col-title">Workspaces</h4>
            <ul className="lx-footer-links">
              <li>
                <Link to="/student" className="lx-footer-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <UserCheck size={14} />
                  <span>Student Workspace</span>
                </Link>
              </li>
              <li>
                <Link to="/student/subjects" className="lx-footer-link">
                  Student Courses
                </Link>
              </li>
              <li>
                <Link to="/admin" className="lx-footer-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={14} />
                  <span>Admin Dashboard</span>
                </Link>
              </li>
              <li>
                <Link to="/admin/subjects" className="lx-footer-link">
                  Curriculum Management
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 4: Featured Topics */}
          <div>
            <h4 className="lx-footer-col-title">Learning Tracks</h4>
            <ul className="lx-footer-links">
              <li>
                <Link to="/student" className="lx-footer-link">
                  Java Programming
                </Link>
              </li>
              <li>
                <Link to="/student" className="lx-footer-link">
                  Modern JavaScript
                </Link>
              </li>
              <li>
                <Link to="/student" className="lx-footer-link">
                  Python Programming
                </Link>
              </li>
              <li>
                <Link to="/student" className="lx-footer-link">
                  SQL & Databases
                </Link>
              </li>
              <li>
                <Link to="/student" className="lx-footer-link">
                  React & Front-End UI
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="lx-footer-bottom">
          <p style={{ margin: 0 }}>
            &copy; {new Date().getFullYear()} LearnX Platform. All rights reserved.
          </p>
          <div className="lx-footer-arch-tag">
            <Layers size={13} />
            <span>Federated Microfrontends &bull; Spring Boot REST API &bull; React 19</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
