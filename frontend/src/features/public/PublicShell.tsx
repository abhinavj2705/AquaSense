import { useState, type ReactNode } from 'react';
import { ThemeToggle } from '../../app/ThemeToggle.tsx';

export function Logo() {
  return (
    <a className="logo" href="#/" aria-label="AquaSense home">
      <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2.5S5 10.2 5 14.8a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5Z" fill="currentColor" />
        <path d="M8 15c1.3 1.2 2.7 1.2 4 0s2.7-1.2 4 0" fill="none" stroke="#fff" strokeWidth="1.5" />
      </svg>
      <span>
        <strong>AquaSense</strong>
        <small>Water network management</small>
      </span>
    </a>
  );
}

/** Scrolls within the page: the address hash is used for routing. */
export const scrollToId = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

export function PublicShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const section = (id: string) => () => {
    setOpen(false);
    if (location.hash && location.hash !== '#/') location.hash = '#/';
    setTimeout(() => scrollToId(id));
  };
  return (
    <div className="public">
      <header className="site-header">
        <Logo />
        <ThemeToggle />
        <button className="menu" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen(!open)}>
          Menu
        </button>
        <nav id="site-nav" aria-label="Site" className={open ? 'open' : ''}>
          <button className="plain" onClick={section('capabilities')}>Capabilities</button>
          <button className="plain" onClick={section('how')}>How it works</button>
          <a href="#/signin">Sign In</a>
          <a className="cta" href="#/register">Create Account</a>
        </nav>
      </header>
      {children}
      <footer className="site-footer">
        <div>
          <strong>AquaSense</strong>
          <p>A prototype for urban water monitoring. Not affiliated with or endorsed by any government body.</p>
        </div>
        <div>
          <strong>Legal</strong>
          <p><a href="#/terms">Terms of Service</a></p>
          <p><a href="#/privacy">Privacy Policy</a></p>
        </div>
        <div>
          <strong>Contact</strong>
          <p>Email: [contact email to be added]</p>
          <p>Office: [address to be added]</p>
        </div>
      </footer>
    </div>
  );
}
