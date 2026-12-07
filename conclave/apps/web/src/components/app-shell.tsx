'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signOut } from '@/lib/api';

type AppShellProps = {
  active: 'rooms' | 'agents' | 'memory' | 'settings';
  title?: string;
  children: React.ReactNode;
};

const navigation = [
  { href: '/', label: 'Chats', key: 'rooms' },
  { href: '/agents', label: 'Agents', key: 'agents' },
  { href: '/memory', label: 'Memory', key: 'memory' },
  { href: '/settings/providers', label: 'Settings', key: 'settings' },
] as const;

export function AppShell({ active, title, children }: AppShellProps) {
  const router = useRouter();

  async function handleSignOut() {
    await signOut();
    router.replace('/login');
  }

  return (
    <div className="app-frame">
      <aside className="app-sidebar">
        <Link href="/" className="brand-mark" aria-label="Conclave home">
          <span className="brand-symbol">c</span>
          <span>conclave</span>
        </Link>
        <div className="sidebar-caption">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={`sidebar-link ${active === item.key ? 'sidebar-link-active' : ''}`}
              aria-current={active === item.key ? 'page' : undefined}
            >
              <span className={`nav-glyph nav-glyph-${item.key}`} aria-hidden="true">
                {item.key === 'rooms' ? '◫' : item.key === 'agents' ? '✳' : item.key === 'memory' ? '◉' : '⚙'}
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">A room for ideas, together.</div>
          <button type="button" onClick={() => void handleSignOut()} className="signout-link">Sign out</button>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-topbar">
          <div className="mobile-brand"><span className="brand-symbol">c</span> conclave</div>
          <div className="topbar-title">{title || 'Workspace'}</div>
          <div className="topbar-status"><span className="status-dot" /> Private workspace</div>
        </header>
        <main className="app-content">{children}</main>
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {navigation.map((item) => (
            <Link key={item.key} href={item.href} className={active === item.key ? 'mobile-nav-active' : ''}>
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
