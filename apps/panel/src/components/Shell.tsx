import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { api } from '../api';
import { useAuth } from '../auth';
import { notify } from './Toast';

// ---------- panel address (footer) ----------

let cachedAddress: string | null = null;
const addressListeners = new Set<(url: string) => void>();

/** Lets the settings page update the footer right after saving. */
export function setPanelAddress(url: string): void {
  cachedAddress = url;
  for (const listener of addressListeners) listener(url);
}

function usePanelAddress(): string | null {
  const [address, setAddress] = useState(cachedAddress);
  useEffect(() => {
    addressListeners.add(setAddress);
    if (cachedAddress === null) {
      api.getSettings().then((s) => setPanelAddress(s.publicUrl)).catch(() => {});
    }
    return () => {
      addressListeners.delete(setAddress);
    };
  }, []);
  return address;
}

// ---------- nav ----------

/**
 * Figma's own icons, drawn as masks so they take the text colour (grey, white when active).
 * `x` is where each item starts on the 1480px nav bar in Figma and `gap` its icon-to-label space: Roboto is narrower than Figma's
 * SF Pro Rounded, so placing them by position keeps the bar matching instead of drifting left.
 */
const NAV = [
  { to: '/', label: 'Dashboard', icon: 'nav-home.svg', w: 19, h: 19, x: 596, gap: 10 },
  { to: '/access', label: 'Manage Access', icon: 'nav-user.svg', w: 16, h: 19, x: 771, gap: 11 },
  { to: '/launcher', label: 'Launcher', icon: 'nav-rocket.svg', w: 19, h: 19, x: 987, gap: 10 },
  { to: '/reports', label: 'Bug Reports', icon: 'nav-bug.svg', w: 19, h: 17, x: 1138, gap: 8 },
  { to: '/settings', label: 'Settings', icon: 'nav-gear.svg', w: 19, h: 19, x: 1313, gap: 7 },
];

/** The dashboard covers the pack screens, so it stays lit for /packs/... too. */
const isDashboard = (path: string) => path === '/' || path.startsWith('/packs');

function NavIcon({ src, w, h }: { src: string; w: number; h: number }) {
  const mask = `url(/ui/${src}) center / contain no-repeat`;
  return <span aria-hidden className="shrink-0 bg-current" style={{ width: w, height: h, mask, WebkitMask: mask }} />;
}

function NavBar() {
  const { pathname } = useLocation();
  return (
    <nav className="absolute left-[41px] top-[24px] h-[76px] w-[1480px] rounded-[100px] bg-mm-surface">
      <img src="/ui/mmpanel-logo.png" alt="" width={50} height={50} className="absolute left-[15px] top-[13px] size-[50px] rounded-full object-cover" />
      <p className="absolute left-[73px] top-1/2 -translate-y-1/2 whitespace-nowrap text-[30px] font-semibold leading-none">Modpack Management Panel</p>
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          style={{ left: item.x, gap: item.gap }}
          className={({ isActive }) => {
            const active = item.to === '/' ? isDashboard(pathname) : isActive;
            return `absolute top-[18px] flex h-[40px] items-center whitespace-nowrap rounded-[8px] pl-[11px] pr-[10px] text-[20px] font-semibold leading-none transition ${
              active ? 'bg-mm-accent text-white' : 'text-[#878787] hover:text-white'
            }`;
          }}
        >
          <NavIcon src={item.icon} w={item.w} h={item.h} />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (!user) return null;

  return (
    <div ref={ref} className="absolute right-[41px] top-[42px] z-[100]">
      <button type="button" className="flex items-center gap-[11px]" onClick={() => setOpen((v) => !v)}>
        <span className="flex size-[40px] items-center justify-center rounded-full border-2 border-white/30 bg-black/60 text-[18px] font-bold">
          {user.username.charAt(0).toUpperCase()}
        </span>
        <span className="text-[20px] font-semibold leading-none">{user.username}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-[52px] w-[240px] overflow-hidden rounded-[15px] border-2 border-mm-frame bg-mm-surface shadow-[0_0_30px_rgba(0,0,0,0.6)]">
          <div className="border-b border-mm-line px-[16px] py-[12px]">
            <p className="truncate text-[18px] font-semibold">{user.username}</p>
            <p className="mt-[2px] text-[15px] capitalize text-mm-muted">{user.role}</p>
          </div>
          <button
            type="button"
            className="w-full px-[16px] py-[12px] text-left text-[18px] hover:bg-mm-chip"
            onClick={() => {
              setOpen(false);
              navigate('/settings');
            }}
          >
            Settings
          </button>
          <button
            type="button"
            className="w-full px-[16px] py-[12px] text-left text-[18px] text-[#ff8a8a] hover:bg-mm-chip"
            onClick={async () => {
              setOpen(false);
              await signOut();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function PanelAddress() {
  const address = usePanelAddress();
  const navigate = useNavigate();
  const [shown, setShown] = useState(false);

  const copy = async () => {
    if (!address) {
      navigate('/settings');
      return;
    }
    try {
      await navigator.clipboard.writeText(address);
      notify('Panel address copied', 'success');
    } catch {
      setShown(true);
    }
  };

  return (
    <div className="absolute left-1/2 top-[991px] flex -translate-x-1/2 flex-col items-center">
      <p className="text-[20px] font-medium leading-[1.15]">MM Panel Address</p>
      <div className="mt-[6px] flex h-[37px] w-[369px] items-center rounded-[2px] border border-mm-line">
        <button
          type="button"
          className="ml-[8px] flex h-full w-[28px] items-center justify-center"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? 'Hide address' : 'Show address'}
          title={shown ? 'Hide address' : 'Show address'}
        >
          <img src="/ui/eye.svg" alt="" width={27} height={21} />
        </button>
        <button
          type="button"
          className="ml-[9px] min-w-0 flex-1 truncate pr-[10px] text-left text-[20px] font-medium leading-[1.15]"
          onClick={copy}
          title={address ? 'Click to copy. Players enter this in the launcher.' : 'Set the public URL in Settings'}
        >
          {!address ? (
            <span className="text-mm-muted">Not set (open Settings)</span>
          ) : shown ? (
            address
          ) : (
            '*'.repeat(Math.min(23, Math.max(12, address.length)))
          )}
        </button>
      </div>
    </div>
  );
}

/**
 * Every signed-in screen: nav bar, user menu, a 368px sidebar column, the 1431×805 main panel and
 * the panel address at the bottom.
 */
export default function Shell({
  sidebar,
  children,
  mainClassName = '',
  background,
}: {
  sidebar: ReactNode;
  children: ReactNode;
  mainClassName?: string;
  /** Image drawn faintly behind the main panel, e.g. the pack background while editing it. */
  background?: string | null;
}) {
  return (
    <>
      <NavBar />
      <UserMenu />
      <aside className="absolute left-[41px] top-[123px] flex h-[805px] w-[368px] flex-col gap-[14px] overflow-y-auto overflow-x-hidden pb-[2px] [scrollbar-width:none]">
        {sidebar}
      </aside>
      <main className={`absolute left-[448px] top-[123px] h-[805px] w-[1431px] overflow-hidden rounded-[25px] bg-mm-surface ${mainClassName}`}>
        {background && (
          <img src={background} alt="" className="pointer-events-none absolute inset-0 size-full object-cover opacity-25" />
        )}
        <div className="relative size-full">{children}</div>
      </main>
      <PanelAddress />
    </>
  );
}
