import { Component } from 'react';
import { Link } from 'react-router-dom';

/**
 * Prevents federated remote load or runtime failures from unmounting the Host
 * shell into a blank screen, offering a direct reload and home fallback.
 */
export class RemoteErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unable to load this LearnX workspace.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="landing">
          <p className="eyebrow">LearnX</p>
          <h1>Unable to load workspace</h1>
          <p className="muted">{this.state.errorMessage}</p>
          <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
            <button type="button" className="button" onClick={() => window.location.reload()}>
              Reload page
            </button>
            <Link className="button secondary" to="/">
              Return to LearnX Home
            </Link>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
