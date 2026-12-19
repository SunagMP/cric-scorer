import { useEffect, useState } from 'react';
import { getTeam } from './cricket.js';

/* ---------- toasts ---------- */
const listeners = new Set();
export function toast(msg) {
  listeners.forEach((f) => f(msg));
}
export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const f = (msg) => {
      const id = Math.random();
      setItems((x) => [...x, { id, msg }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 2600);
    };
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className="toast">{i.msg}</div>
      ))}
    </div>
  );
}

/* ---------- bottom sheet ---------- */
export function Sheet({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const f = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', f);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', f);
      document.body.classList.remove('no-scroll');
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        {title && (
          <div className="sheet-head">
            <h3>{title}</h3>
            <button className="icon-btn dark" onClick={onClose} aria-label="Close">✕</button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- layout ---------- */
export function Header({ title, subtitle, onBack, right }) {
  return (
    <header className="header">
      {onBack && (
        <button className="icon-btn" onClick={onBack} aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
      )}
      <div className="header-titles">
        <h1>{title}</h1>
        {subtitle && <div className="header-sub">{subtitle}</div>}
      </div>
      <div className="header-right">{right}</div>
    </header>
  );
}

export function Empty({ icon = '🏏', title, text, action }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
          disabled={o.disabled}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TeamBadge({ t, id, team, size = 36 }) {
  const tm = team ?? getTeam(t, id);
  return (
    <span
      className="team-badge"
      style={{ background: tm?.color ?? '#64748b', width: size, height: size, fontSize: size * 0.32 }}
    >
      {(tm?.tag ?? '?').slice(0, 4)}
    </span>
  );
}

export function MenuButton({ onClick }) {
  return (
    <button className="icon-btn" onClick={onClick} aria-label="Menu">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
    </button>
  );
}

const ICONS = {
  matches: <><circle cx="12" cy="12" r="9" /><path d="M6.5 6.5c3 2.5 3 8.5 0 11M17.5 6.5c-3 2.5-3 8.5 0 11" /></>,
  teams: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17" cy="9" r="2.8" /><path d="M16.5 14.2c2.9.2 5 2.3 5 5.3" /></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M3 14h18M9 9v11" /></>,
  stats: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
};

export function BottomNav({ base, active }) {
  const tabs = [
    ['matches', 'Matches'],
    ['teams', 'Teams'],
    ['table', 'Table'],
    ['stats', 'Stats'],
  ];
  return (
    <nav className="bottom-nav">
      {tabs.map(([k, label]) => (
        <a key={k} href={`#${base}/${k}`} className={active === k ? 'active' : ''}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[k]}</svg>
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Copy failed – note it down'));
  } else {
    toast('Copy not supported – note it down');
  }
}
