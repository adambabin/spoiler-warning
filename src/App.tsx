import { useEffect } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { configured } from './lib/supabase';
import { SessionProvider, useSession, useUserId } from './lib/session';
import { useAlerts, useLiveUpdates } from './lib/api';
import SignIn from './pages/SignIn';
import NameYourself from './pages/NameYourself';
import Games from './pages/Games';
import TeamPage from './pages/TeamPage';
import EventPage from './pages/EventPage';
import Friends from './pages/Friends';
import Following from './pages/Following';
import Alerts from './pages/Alerts';
import Invite from './pages/Invite';
import You from './pages/You';
import { BellIcon, CalendarIcon, PeopleIcon, PersonIcon, StarIcon } from './components/Icons';

const PENDING_INVITE = 'pendingInvite';

export default function App() {
  if (!configured) return <NotConfigured />;
  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  );
}

function Gate() {
  const { loading, session } = useSession();
  const location = useLocation();

  // Remember an invite link opened while signed out, so it survives the sign-in round trip.
  const inviteMatch = /^\/invite\/([^/]+)/.exec(location.pathname);
  useEffect(() => {
    if (inviteMatch && !session && !loading) localStorage.setItem(PENDING_INVITE, inviteMatch[1]);
  }, [inviteMatch, session, loading]);

  if (loading) return <div className="center muted">Loading…</div>;
  if (!session) return <SignIn invited={Boolean(inviteMatch) || Boolean(localStorage.getItem(PENDING_INVITE))} />;
  // Google and email give us a name to start from; a phone number doesn't, so ask once.
  if (!session.user.email && !session.user.user_metadata?.named) return <NameYourself />;
  return <Shell />;
}

function Shell() {
  const userId = useUserId();
  const navigate = useNavigate();
  const location = useLocation();
  useLiveUpdates(userId);
  const alerts = useAlerts();
  const unread = alerts.data?.filter((a) => !a.read_at).length ?? 0;

  useEffect(() => {
    const code = localStorage.getItem(PENDING_INVITE);
    if (code) {
      localStorage.removeItem(PENDING_INVITE);
      if (!location.pathname.startsWith('/invite/')) navigate(`/invite/${code}`, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="26" height="26" />
          Spoiler Warning
        </NavLink>
        <NavLink to="/alerts" className="icon-btn" aria-label={unread ? `Alerts, ${unread} new` : 'Alerts'}>
          <BellIcon />
          {unread > 0 && <span className="badge">{unread}</span>}
        </NavLink>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<Games />} />
          <Route path="/team/:id" element={<TeamPage />} />
          <Route path="/event/:id" element={<EventPage />} />
          <Route path="/friends" element={<Friends />} />
          <Route path="/following" element={<Following />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/invite/:code" element={<Invite />} />
          <Route path="/you" element={<You />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="tabbar" aria-label="Main">
        <NavLink to="/" end><CalendarIcon /><span>Games</span></NavLink>
        <NavLink to="/friends"><PeopleIcon /><span>Friends</span></NavLink>
        <NavLink to="/following"><StarIcon /><span>Following</span></NavLink>
        <NavLink to="/you"><PersonIcon /><span>You</span></NavLink>
      </nav>
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="center">
      <div className="card pad narrow">
        <h1>Spoiler Warning</h1>
        <p>
          The site is built, but it isn't connected to a backend yet. Set <code>VITE_SUPABASE_URL</code> and{' '}
          <code>VITE_SUPABASE_ANON_KEY</code> and rebuild. The README has the steps.
        </p>
      </div>
    </div>
  );
}
