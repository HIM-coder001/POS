import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function TopNav({ title, subtitle, actions = [] }) {
  const { user }         = useAuth();
  const { mode, toggleMode } = useTheme();
  const navigate         = useNavigate();
  const [showNotifs, setShowNotifs] = useState(false);

  return (
    <header
      className="sticky top-0 z-40 w-full backdrop-blur-md"
      style={{
        background: 'rgba(var(--color-surface-rgb) / 0.92)',
        borderBottom: '1px solid rgba(var(--color-line-rgb) / 0.7)',
      }}
    >
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 xl:px-10 min-h-[56px] sm:min-h-[64px]">

        {/* Title */}
        <div className="min-w-0">
          <h2 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight text-on-surface leading-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[11px] text-on-surface-variant/60 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">

          {/* Online indicator */}
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold mr-1"
            style={{ background: 'rgba(16,185,129,0.1)', color: '#059669' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Online
          </div>

          {/* Notifications */}
          <div className="relative hidden sm:block">
            <button
              onClick={() => setShowNotifs(v => !v)}
              className="btn-icon relative"
              aria-label="Notifications"
            >
              <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>notifications</span>
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-error rounded-full border-2 border-surface" />
            </button>

            {showNotifs && (
              <div
                className="absolute right-0 top-full mt-2 w-72 rounded-2xl overflow-hidden animate-scale-in z-50"
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-line)',
                  boxShadow: '0 16px 48px rgba(0,0,0,0.16)',
                }}
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-line/60">
                  <span className="text-[13px] font-bold text-on-surface">Notifications</span>
                  <button
                    className="text-[11px] font-semibold text-primary hover:underline"
                    onClick={() => setShowNotifs(false)}
                  >
                    Mark all read
                  </button>
                </div>
                <div className="py-1">
                  {[
                    { icon: 'warning',    color: '#d97706', bg: '#fef3c7', text: 'Low stock on 3 items',     time: '2m ago'  },
                    { icon: 'payments',   color: '#059669', bg: '#d1fae5', text: 'Sale #POS-00421 completed', time: '8m ago'  },
                    { icon: 'person_add', color: '#2563eb', bg: '#dbeafe', text: 'New customer registered',   time: '1h ago'  },
                  ].map((n, i) => (
                    <div key={i} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-container-low cursor-pointer transition-colors">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: n.bg }}>
                        <span className="material-symbols-outlined icon-fill" style={{ fontSize: '15px', color: n.color }}>{n.icon}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12.5px] font-medium text-on-surface leading-snug">{n.text}</p>
                        <p className="text-[11px] text-on-surface-variant/50 mt-0.5">{n.time}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-4 py-2.5 border-t border-line/60">
                  <button className="text-[12px] text-primary font-semibold w-full text-center hover:underline">
                    View all
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Dark mode toggle */}
          <button
            onClick={toggleMode}
            className="btn-icon"
            title={mode === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={mode === 'dark' ? 'Use light theme' : 'Use dark theme'}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>
              {mode === 'dark' ? 'light_mode' : 'dark_mode'}
            </span>
          </button>

          {/* Settings shortcut */}
          <button
            onClick={() => navigate('/settings')}
            className="btn-icon hidden sm:inline-flex"
            aria-label="Settings"
            title="Settings"
          >
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>settings</span>
          </button>

          {/* Extra actions */}
          {actions.length > 0 && (
            <div className="hidden md:flex items-center gap-2 ml-1">{actions}</div>
          )}

          {/* Avatar */}
          <button
            onClick={() => navigate('/profile')}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-bold text-[13px] ml-1 shadow-sm hover:shadow-md hover:scale-[1.04] transition-all ring-2 ring-primary/10"
            style={{ background: 'var(--color-primary)' }}
          >
            {user?.name?.[0]?.toUpperCase() || 'U'}
          </button>
        </div>
      </div>
    </header>
  );
}
