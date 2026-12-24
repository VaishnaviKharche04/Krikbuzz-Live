import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Trophy,
  User,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Radio,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { isAuthenticated, isAdmin, user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/');
  };

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      isActive
        ? 'bg-turf-500/15 text-turf-400 border border-turf-500/30'
        : 'text-slate-300 hover:text-white hover:bg-pitch-800 border border-transparent'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-pitch-800 bg-pitch-950/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-2.5 group shrink-0"
          aria-label="Krikbuzz Live home"
        >
          <span className="w-9 h-9 rounded-lg bg-turf-500/15 border border-turf-500/40 flex items-center justify-center text-turf-400 group-hover:bg-turf-500/25 transition-colors">
            <Radio className="w-5 h-5" />
          </span>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-base font-extrabold tracking-tight text-white">
                Krikbuzz
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-turf-500 text-pitch-950">
                Live
              </span>
            </div>
            <p className="text-[10px] text-slate-400 hidden sm:block">
              Real-Time Match Centre
            </p>
          </div>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1.5" aria-label="Primary navigation">
          <NavLink to="/" end className={navLinkClass}>
            <Activity className="w-4 h-4" />
            Matches
          </NavLink>
          <NavLink to="/matches/demo" className={navLinkClass}>
            <span className="w-2 h-2 rounded-full bg-turf-400 animate-live-pulse" />
            Live Centre
          </NavLink>
          <NavLink to="/leaderboard" className={navLinkClass}>
            <Trophy className="w-4 h-4" />
            Leaderboard
          </NavLink>
          {isAuthenticated && (
            <NavLink to="/profile" className={navLinkClass}>
              <User className="w-4 h-4" />
              Profile
            </NavLink>
          )}
          {isAdmin && (
            <NavLink to="/admin" className={navLinkClass}>
              <ShieldCheck className="w-4 h-4" />
              Admin
            </NavLink>
          )}
        </nav>

        {/* Desktop auth actions */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <>
              <span className="text-xs text-slate-400 max-w-[140px] truncate">
                {user.name}
                {isAdmin && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold uppercase">
                    Admin
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="btn-secondary !px-3 !py-1.5 text-xs"
                aria-label="Log out"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn-secondary !px-3.5 !py-1.5 text-xs">
                Login
              </Link>
              <Link to="/signup" className="btn-primary !px-3.5 !py-1.5 text-xs">
                Sign up
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          className="md:hidden p-2 rounded-lg text-slate-300 hover:bg-pitch-800 hover:text-white"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-label="Toggle navigation menu"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="md:hidden border-t border-pitch-800 bg-pitch-950 px-4 py-3 space-y-2">
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            <NavLink to="/" end className={navLinkClass} onClick={() => setMenuOpen(false)}>
              <Activity className="w-4 h-4" />
              Matches
            </NavLink>
            <NavLink
              to="/matches/demo"
              className={navLinkClass}
              onClick={() => setMenuOpen(false)}
            >
              <span className="w-2 h-2 rounded-full bg-turf-400 animate-live-pulse" />
              Live Centre
            </NavLink>
            <NavLink
              to="/leaderboard"
              className={navLinkClass}
              onClick={() => setMenuOpen(false)}
            >
              <Trophy className="w-4 h-4" />
              Leaderboard
            </NavLink>
            {isAuthenticated && (
              <NavLink to="/profile" className={navLinkClass} onClick={() => setMenuOpen(false)}>
                <User className="w-4 h-4" />
                Profile
              </NavLink>
            )}
            {isAdmin && (
              <NavLink to="/admin" className={navLinkClass} onClick={() => setMenuOpen(false)}>
                <ShieldCheck className="w-4 h-4" />
                Admin
              </NavLink>
            )}
          </nav>

          <div className="pt-2 border-t border-pitch-800 flex items-center gap-2">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={handleLogout}
                className="btn-secondary w-full !py-2 text-xs"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout ({user.name})
              </button>
            ) : (
              <>
                <Link
                  to="/login"
                  className="btn-secondary flex-1 !py-2 text-xs"
                  onClick={() => setMenuOpen(false)}
                >
                  Login
                </Link>
                <Link
                  to="/signup"
                  className="btn-primary flex-1 !py-2 text-xs"
                  onClick={() => setMenuOpen(false)}
                >
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
