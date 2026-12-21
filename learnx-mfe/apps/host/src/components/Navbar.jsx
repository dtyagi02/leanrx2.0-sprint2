import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, ArrowRight, ShieldCheck, Menu, X } from 'lucide-react';

export function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setIsScrolled(window.scrollY > 20);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  function handleNavLinkClick(e, targetId) {
    if (targetId.startsWith('#')) {
      e.preventDefault();
      setMobileMenuOpen(false);
      const element = document.getElementById(targetId.replace('#', ''));
      if (element) {
        element.scrollIntoView({ behavior: 'smooth' });
      } else if (targetId === '#top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }

  return (
    <header className={`lx-navbar-wrap ${isScrolled ? 'scrolled' : ''}`}>
      <div className="lx-container">
        <nav className="lx-navbar" aria-label="Main navigation">
          <Link to="/" className="lx-brand">
            <div className="lx-brand-icon">
              <GraduationCap size={22} />
            </div>
            <div className="lx-brand-text">
              <span>LearnX</span>
              <span className="lx-brand-badge">Platform</span>
            </div>
          </Link>

          <ul className="lx-nav-links">
            <li>
              <a href="#top" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#top')}>
                Home
              </a>
            </li>
            <li>
              <a href="#how-it-works" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#how-it-works')}>
                How It Works
              </a>
            </li>
            <li>
              <a href="#subjects" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#subjects')}>
                Subjects
              </a>
            </li>
            <li>
              <a href="#experience" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#experience')}>
                Experience
              </a>
            </li>
          </ul>

          <div className="lx-nav-actions">
            <Link to="/admin" className="lx-btn-admin-ghost" title="Instructor and Admin Control Panel">
              <ShieldCheck size={16} />
              <span>Admin Portal</span>
            </Link>
            <Link to="/student" className="lx-btn-primary">
              <span>Start Learning</span>
              <ArrowRight size={16} />
            </Link>
            <button
              className="lx-mobile-toggle"
              type="button"
              aria-label="Toggle Navigation Menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </nav>
      </div>

      {mobileMenuOpen && (
        <div className="lx-mobile-menu">
          <a href="#top" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#top')}>
            Home
          </a>
          <a href="#how-it-works" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#how-it-works')}>
            How It Works
          </a>
          <a href="#subjects" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#subjects')}>
            Subjects
          </a>
          <a href="#experience" className="lx-nav-link" onClick={(e) => handleNavLinkClick(e, '#experience')}>
            Experience Preview
          </a>
          <div className="lx-mobile-menu-actions">
            <Link to="/student" className="lx-btn-primary" onClick={() => setMobileMenuOpen(false)}>
              <span>Start Learning</span>
              <ArrowRight size={16} />
            </Link>
            <Link to="/admin" className="lx-btn-secondary" onClick={() => setMobileMenuOpen(false)}>
              <ShieldCheck size={16} />
              <span>Admin Dashboard</span>
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
