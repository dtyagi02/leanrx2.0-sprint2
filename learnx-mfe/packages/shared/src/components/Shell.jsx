// The layout every page sits inside: a sidebar with navigation, a top
// header, and a main content area. Used by both the admin and student apps
// with a different `role` and `navItems`.

import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { BookOpen, LogOut, Menu, X } from 'lucide-react';
import { useApiStatus } from '../useApiStatus.js';
import '../styles.css';

export function Shell({ role, user, onLogout, navItems, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const apiOnline = useApiStatus();

  return (
    <div className="app-shell">
      <a className="skip" href="#main">Skip to content</a>

      <aside className={sidebarOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <BookOpen aria-hidden="true" />
          Learn<span>X</span>
        </div>
        <p className="role">{role} workspace</p>

        <nav aria-label={`${role} navigation`}>
          {navItems.map(({ label, to, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => (isActive ? 'nav active' : 'nav')}
              onClick={() => setSidebarOpen(false)}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="side-footer">
          <span className={`api-status ${apiOnline ? 'online' : 'offline'}`}>
            <span className="api-status-dot" aria-hidden="true" />
            {apiOnline === null ? 'Checking API\u2026' : apiOnline ? 'Connected to API' : 'API offline'}
          </span>
          <br />
          <small>Designed for WCAG AA</small>
          <button className="button secondary" style={{ marginTop: 14, width: '100%' }} onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </aside>

      <div className="page-wrap">
        <header>
          <button
            className="menu"
            aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <X /> : <Menu />}
          </button>
          <div>
            <strong>{role}</strong>
            {user?.username && <span className="header-note"> &middot; {user.username}</span>}
            <span className="header-note"> &middot; Accessible learning, thoughtfully paced</span>
          </div>
        </header>

        <main id="main" tabIndex="-1">
          {children}
        </main>
      </div>
    </div>
  );
}
