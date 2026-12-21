import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authService } from '@shared/services/authService.js';

export function AuthPage({ onSuccess }) {
  const navigate = useNavigate();
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = form.get('name');
    const username = String(form.get('username') || '').trim();
    const password = String(form.get('password') || '');
    setError('');
    setMessage('');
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
      if (registering) {
        await authService.register(name, username, password);
        setMessage('Account created. Sign in to continue.');
        setRegistering(false);
        setLoading(false);
      } else {
        await onSuccess(username, password);
      }
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <div className="auth-page accent-student">
      <div className="auth-hero accent-student">
        <div>
          <div className="auth-blob b1"></div>
          <div className="auth-blob b2"></div>
          <div className="auth-hero-brand">
            <span>🎓</span>
            <span>LearnX</span>
          </div>
          <div className="auth-hero-body">
            <p className="eyebrow">Student Learning Platform</p>
            <h1>Your personalized learning journey</h1>
            <p>Learn at your own pace with adaptive quizzes, structured learning paths, and real-time progress tracking.</p>
            <ul className="auth-hero-features">
              <li><span>🚀</span> Personalized learning paths</li>
              <li><span>📈</span> Track your progress</li>
              <li><span>🎯</span> Adaptive quizzes</li>
              <li><span>🏆</span> Earn achievements</li>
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
            <button type="button" className="" onClick={() => navigate('/admin')}>Admin</button>
            <button type="button" className="active">Student</button>
          </div>
          <h1>{registering ? 'Create account' : 'Welcome back'}</h1>
          <p className="muted">{registering ? 'Start your learning journey today' : 'Sign in to continue learning'}</p>
          <div className="auth-segmented">
            <button type="button" className={!registering ? 'active' : ''} onClick={() => { setRegistering(false); setError(''); setMessage(''); }}>
              Sign in
            </button>
            <button type="button" className={registering ? 'active' : ''} onClick={() => { setRegistering(true); setError(''); setMessage(''); }}>
              Create account
            </button>
          </div>
          {message && (
            <div className="auth-alert success">
              <span>✓</span>
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div className="auth-alert danger">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}
          <form onSubmit={handleSubmit}>
            {registering && (
              <div className="input-group">
                <label>Full name</label>
                <div className="input-wrap">
                  <svg className="leading-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                  <input type="text" name="name" placeholder="John Doe" autoComplete="name" required />
                </div>
              </div>
            )}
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
                <input type="password" name="password" placeholder="••••••••" minLength="8" autoComplete={registering ? 'new-password' : 'current-password'} required />
              </div>
            </div>
            <button type="submit" className="button auth-submit" disabled={loading}>
              {loading ? <span className="spinner"></span> : (registering ? 'Create account' : 'Sign in')}
            </button>
          </form>
          <p className="auth-hint">{registering ? 'Already have an account? Click "Sign in" above' : 'Demo: student / Student@123'}</p>
        </div>
      </div>
    </div>
  );
}