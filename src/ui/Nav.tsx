import Link from 'next/link';

const LINKS = [['/order', 'Order'], ['/orders', 'Your orders'], ['/profile', 'Profile']] as const;

export function Nav({ on }: { on: string }) {
  return (
    <nav className="nav">
      <span className="d">
        Twiggy <span style={{ color: 'var(--gold)' }}>Genie</span>
      </span>
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={href === on ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
