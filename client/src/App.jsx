import { useEffect, useState } from 'react';
import { getCurrentAuth, clearAuth, api } from './api.js';
import { LoginForm } from './components/LoginForm.jsx';
import { SignupForm } from './components/SignupForm.jsx';
import { Dashboard } from './components/Dashboard.jsx';

export function App() {
  const initialAuth = getCurrentAuth();
  const [user, setUser] = useState(initialAuth?.user ?? null);
  const [view, setView] = useState('login');
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);

  useEffect(() => {
    function handleSessionExpired() {
      setUser(null);
      setView('login');
      setSessionExpiredNotice(true);
    }
    window.addEventListener('trackella:session-expired', handleSessionExpired);
    return () => window.removeEventListener('trackella:session-expired', handleSessionExpired);
  }, []);

  function handleLoggedIn(loggedInUser) {
    setSessionExpiredNotice(false);
    setUser(loggedInUser);
  }

  async function handleLoggedOut() {
    const auth = getCurrentAuth();
    // Best-effort: revoke the refresh token server-side so it can't be
    // replayed after logout. If this call fails (e.g. network drop), we
    // still clear local state — a user clicking "log out" must always end
    // up logged out from this device's point of view, even if the server
    // round-trip didn't complete.
    if (auth?.refreshToken) {
      try {
        await api.logout(auth.refreshToken);
      } catch {
        // intentionally ignored — see comment above
      }
    }
    clearAuth();
    setUser(null);
    setView('login');
  }

  if (user) {
    return <Dashboard user={user} onLoggedOut={handleLoggedOut} />;
  }

  const sessionNotice = sessionExpiredNotice && (
    <p className="session-notice" role="status">Your session expired. Please log in again.</p>
  );

  if (view === 'signup') {
    return (
      <>
        {sessionNotice}
        <SignupForm onLoggedIn={handleLoggedIn} onSwitchToLogin={() => setView('login')} />
      </>
    );
  }

  return (
    <>
      {sessionNotice}
      <LoginForm onLoggedIn={handleLoggedIn} onSwitchToSignup={() => setView('signup')} />
    </>
  );
}
