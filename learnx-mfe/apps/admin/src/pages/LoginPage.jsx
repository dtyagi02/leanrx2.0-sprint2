import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export function LoginPage({ onSuccess }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get('username') || '').trim();
    const password = String(form.get('password') || '');
    setError('');
    if (!username) {
      setError('Enter your username.');
      return;
    }
    if (username.length < 3 || username.length > 30) {
      setError('Username must be between 3 and 30 characters.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      await onSuccess(username, password);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div>
          <div className="auth-blob b1"></div>
          <div className="auth-blob b2"></div>
          <div className="auth-hero-brand">
            <span>🎓</span>
            <span>LearnX</span>
          </div>
          <div className="auth-hero-body">
            <p className="eyebrow">Admin Dashboard</p>
            <h1>Manage your learning platform</h1>
            <p>Track student progress, manage resources, and oversee your institution's learning ecosystem in one powerful dashboard.</p>
            <ul className="auth-hero-features">
              <li><span>📊</span> Real-time analytics and insights</li>
              <li><span>👥</span> Student and course management</li>
              <li><span>📚</span> Resource library control</li>
              <li><span>🎯</span> Performance tracking</li>
            </ul>
          </div>
        </div>
        <div className="auth-hero-footer">
          <p>© 2026 LearnX. All rights reserved.</p>
        </div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-card">
          <div className="auth-segmented" style={{ marginBottom: 16 }}>
            <button type="button" className="active">Admin</button>
            <button type="button" className="" onClick={() => navigate('/student')}>Student</button>
          </div>
          <h1>Sign in</h1>
          <p className="muted">Enter your credentials to access the admin dashboard</p>
          {error && (
            <div className="auth-alert danger">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}
          <form onSubmit={handleSubmit}>
            <div className="input-group">
              <label>Username</label>
              <div className="input-wrap">
                <svg className="leading-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
                </svg>
                <input type="text" name="username" placeholder="Enter username" autoComplete="username" minLength="3" maxLength="30" required />
              </div>
            </div>
            <div className="input-group">
              <label>Password</label>
              <div className="input-wrap">
                <svg className="leading-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
                <input type="password" name="password" placeholder="••••••••" autoComplete="current-password" required />
              </div>
            </div>
            <button type="submit" className="button auth-submit" disabled={loading}>
              {loading ? <span className="spinner"></span> : 'Sign in'}
            </button>
          </form>
          <p className="auth-hint">Demo: admin / Admin@123</p>
        </div>
      </div>
    </div>
  );
}
