'use client';
import { installApiAuthFetch } from '@/lib/apiAuthFetch';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';
import { signInPath } from '@/lib/signInReturn';
import { contentEditorMayOpen } from '@/lib/contentEditorPolicy';
import { useConsoleRole } from '@/lib/useConsoleRole';
import { useCrumbNameMap } from '@/lib/consoleCrumbs';
import { ArrowLeftRight, MessageCircle,
  Calendar,
  Receipt,
  ClipboardList,
  Search,
  Sparkles,
  Settings,
  LogOut,
  BarChart3,
  Hotel,
  EyeOff,
  DollarSign, Plane, PlaneTakeoff,
  Globe,
  FolderOpen,
  SlidersHorizontal,
  Link2,
  Tag,
  LayoutList, TrendingDown, Activity, MapPin, FlaskConical, Heart, CircleGauge, ScanSearch, CalendarDays, Scale, MessageSquareQuote, ShieldCheck, TrendingUp, ReceiptText, ImagePlus, Smartphone, Menu, X , BookOpen } from 'lucide-react';
import { certifierMayOpen } from '@/lib/certifierPolicy';
import { airfareMayOpen } from '@/lib/airfarePolicy';
import { BellDot, Bot, Inbox } from 'lucide-react';
import { TaskCountBadge } from './_needsAttention';

/**
 * Console shell — sidebar nav + topbar + content slot.
 *
 * Auth: leans on the same firebase auth that /admin uses so console
 * pages don't need to re-auth. We surface the signed-in user's email
 * in the topbar; if there's no session, the sidebar still renders
 * (each page is responsible for its own access check, same pattern
 * as legacy admin).
 */
// Items prefixed with `/admin/` are not yet ported to the console
// shell — clicking them leaves the console layout for the legacy
// admin layout. They're surfaced here so consultants don't have to
// remember the two-URL split. Will be migrated into /console/* over
// time and then the hrefs swap without consumers noticing.
// adminOnly items are hidden from consultants (and the routes are guarded below).
// Consultants keep: Bookings + B2B Search (their job — search, book, notes).
export const NAV: Array<{ section: string; items: Array<{ href: string; label: string; icon: any; adminOnly?: boolean }> }> = [
  {
    section: 'Today',
    items: [
      { href: '/console/enquiries',        label: 'Enquiries',       icon: Inbox, adminOnly: true },
      { href: '/console/bookings',         label: 'Bookings',        icon: ClipboardList },
      { href: '/console/approvals',        label: 'Approvals',       icon: ShieldCheck },
      { href: '/console/rebook',           label: 'Rebook watch',    icon: TrendingDown },
      { href: '/console/supplier-payments', label: 'Supplier payments', icon: Receipt, adminOnly: true },
    ],
  },
  {
    section: 'AI',
    items: [
      { href: '/console/agents',           label: 'Agents',            icon: Bot, adminOnly: true },
      { href: '/console/memory',           label: 'FirstClass Memory', icon: BookOpen, adminOnly: true },
      { href: '/console/assistant',        label: 'FirstClass Tools',  icon: MessageCircle, adminOnly: true },
    ],
  },
  {
    section: 'Hotels',
    items: [
      { href: '/console/hotels/search',            label: 'B2B Search',        icon: Search },
      { href: '/console/hotels/season-calendar',   label: 'Season calendar',   icon: CalendarDays },
      { href: '/console/hotels/offers',            label: 'Offers',            icon: Tag, adminOnly: true },
      { href: '/console/hotels/rules',             label: 'Pricing rules',     icon: DollarSign, adminOnly: true },
      { href: '/console/hotels/price-compare',     label: 'Price compare',     icon: ArrowLeftRight, adminOnly: true },
      { href: '/console/hotels/collections',       label: 'Collections',       icon: FolderOpen, adminOnly: true },
      { href: '/console/suppliers',                label: 'Suppliers',         icon: Globe, adminOnly: true },
      { href: '/console/hotels/pages',             label: 'Pages',             icon: LayoutList, adminOnly: true },
      { href: '/console/hotels/interests',         label: 'Hotel Interests',   icon: Heart, adminOnly: true },
      { href: '/console/hotels/profiles',          label: 'Profiles',          icon: SlidersHorizontal, adminOnly: true },
      { href: '/console/hotels/editorial',         label: 'Editorial Content', icon: Sparkles, adminOnly: true },
      { href: '/console/hotels/reviews',           label: 'Reviews',           icon: MessageSquareQuote, adminOnly: true },
      { href: '/console/hotels/photos-to-improve', label: 'Photos to improve', icon: ImagePlus, adminOnly: true },
      { href: '/console/hotels/room-mappings',     label: 'Room Mappings',     icon: Link2, adminOnly: true },
      { href: '/console/hotels/visibility',        label: 'Hotel Visibility',  icon: EyeOff, adminOnly: true },
      { href: '/console/hotels/card-checks',       label: 'Card vs page',      icon: Activity },
      { href: '/console/hotels/rate-checks',       label: 'Rate checks',       icon: Scale, adminOnly: true },
    ],
  },
  {
    // Not admin-only: Alex (airfares) is staff, not a console admin.
    section: 'Flights',
    items: [
      { href: '/console/flights/search',   label: 'Flight search',     icon: PlaneTakeoff },
      { href: '/console/flights',          label: 'Flight rules',      icon: Plane },
      { href: '/console/flights/insights', label: 'Fare insights',     icon: TrendingUp },
      { href: '/console/flights/fares',    label: 'All fares',         icon: ReceiptText },
      { href: '/console/flights/amadeus',  label: 'Amadeus prices',    icon: Activity, adminOnly: true },
    ],
  },
  {
    section: 'Honeymoon app',
    items: [
      { href: '/console/honeymoon',        label: 'Honeymoon app',     icon: Smartphone, adminOnly: true },
    ],
  },
  {
    section: 'Reports',
    items: [
      { href: '/console/search-insights',  label: 'Search insights', icon: ScanSearch, adminOnly: true },
      // AI Agent search disabled — driven via MCP now (2026-06-28)
      { href: '/console/search-activity',  label: 'Search Activity', icon: BarChart3, adminOnly: true },
      { href: '/console/supplier-calls',   label: 'Supplier calls',  icon: CircleGauge, adminOnly: true },
    ],
  },
  {
    section: 'Setup',
    items: [
      { href: '/console/settings',         label: 'Settings',  icon: Settings, adminOnly: true },
      // Hotelbeds certification: every call goes to the Hotelbeds TEST
      // environment and every booking is a test row, so nobody should mistake
      // it for live inventory. A certifier login sees this item and nothing else.
      { href: '/console/hotelbeds',        label: 'Hotelbeds (TEST)', icon: FlaskConical, adminOnly: true },
      { href: '/console/near',             label: 'Near a place (test)', icon: MapPin, adminOnly: true },
    ],
  },
];

// A consultant may only reach the overview, bookings, and B2B search (+ its
// sub-routes). Everything else under /console is admin-only. Kept as a function
// (not a prefix list) so "/console/hotels/search" is allowed but a sibling like
// "/console/hotels/search-x" is NOT, despite the shared prefix.
function consultantMayAccess(pathname: string): boolean {
  if (pathname === '/console' || pathname === '/console/') return true;
  if (pathname === '/console/bookings' || pathname.startsWith('/console/bookings/')) return true;
  if (pathname === '/console/hotels/search' || pathname.startsWith('/console/hotels/search/')) return true;
  return false;
}

/** Whether a menu item is shown to this login (the menu and the home page shortcuts use it). */
export function mayOpen(it: { href: string; adminOnly?: boolean }, isAdmin: boolean, isRoomMapper: boolean, isContentEditor = false) {
  return isAdmin || !it.adminOnly
    || (isRoomMapper && it.href === '/console/hotels/room-mappings')
    || (isContentEditor && contentEditorMayOpen(it.href));
}

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const crumbNames = useCrumbNameMap();
  const router = useRouter();
  const [user, loading] = useAuthState(auth);
  const { isAdmin, isCertifier, isRoomMapper, isContentEditor, isAirfare, loading: roleLoading } = useConsoleRole();
  // Logins that see one area only, and where that area is.
  const scopedOpen = isCertifier ? certifierMayOpen : isAirfare ? airfareMayOpen : null;
  const scopedHome = isCertifier ? '/console/hotelbeds' : '/console/flights';

  // Prove who is calling, on every console request to our own API.
  //
  // Those routes attach the engine's privileged key on the way out, so until
  // the server could identify the caller the only thing in front of them was
  // the role check below — which stops a consultant clicking the wrong button
  // and stops nobody else. Patching fetch once here means the token rides on
  // every existing call site without any of them changing, and it only ever
  // goes to our own /api paths, never to a third party.
  useEffect(() => { installApiAuthFetch(); }, []);

  // Same auth gate /admin uses — push the visitor to /auth/login the
  // moment we know they're not signed in. Without this, /console/*
  // pages were rendering shell + (possibly empty) content for anon
  // visitors. Signing in brings them back to this page; signing out does not.
  const signingOut = useRef(false);
  useEffect(() => {
    if (!loading && !user && !signingOut.current) {
      router.replace(signInPath());
    }
  }, [loading, user, router]);

  // Role gate: a consultant who deep-links (or is redirected) to an admin-only
  // route is bounced to B2B Search. UI-level guard — Tina's concern is
  // consultants ACCIDENTALLY changing settings, not a determined attacker.
  useEffect(() => {
    if (loading || !user || roleLoading) return;
    // A Hotelbeds certifier may open the Hotelbeds screens and nothing else.
    if (scopedOpen) {
      if (!scopedOpen(pathname)) router.replace(scopedHome);
      return;
    }
    const mapperPage = isRoomMapper && pathname.startsWith('/console/hotels/room-mappings');
    const editorPage = isContentEditor && contentEditorMayOpen(pathname);
    if (!isAdmin && !mapperPage && !editorPage && !consultantMayAccess(pathname)) {
      router.replace('/console/hotels/search');
    }
  }, [loading, user, roleLoading, isAdmin, isCertifier, isRoomMapper, isContentEditor, isAirfare, pathname, router]);

  // Phones: the menu is closed until the burger button opens it over the page
  // (see .c-sidebar in _console.css). Wider screens always show it.
  const [menuOpen, setMenuOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMenuOpen(false); }, [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const burger = burgerRef.current;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); burger?.focus({ preventScroll: true }); };
  }, [menuOpen]);

  // The nav is its own scroll area (see .c-nav in _console.css). Bring the
  // current page's link into view inside it, without moving the page itself.
  const navRef = useRef<HTMLElement>(null);
  const shellReady = !loading && !!user && !roleLoading;
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector<HTMLElement>('.c-nav-link.active');
    if (!nav || !link) return;
    const top = link.offsetTop - nav.offsetTop;
    if (top < nav.scrollTop || top + link.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = Math.max(0, top - nav.clientHeight / 3);
    }
  }, [pathname, shellReady, menuOpen]);

  // Block render until firebase has answered. Otherwise the shell
  // flashes briefly before the redirect on slow connections — that
  // 'just enough to see' window is exactly what raised the question
  // about why pages render without login.
  // Also wait for the role: until we know whether this is a certifier, the
  // full nav must not render. A certifier off their page renders nothing
  // while the redirect above runs.
  if (loading || !user || roleLoading || (scopedOpen && !scopedOpen(pathname))) {
    return (
      <div className="console-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="c-loading">Checking sign-in…</div>
      </div>
    );
  }

  const crumbs = buildCrumbs(pathname, crumbNames);
  // Most specific nav match wins, so /console/flights/search lights Flight
  // search and not Flight rules too.
  const activeHref = NAV.flatMap((sec) => sec.items.map((it) => it.href))
    .filter((h) => pathname === h || pathname.startsWith(h + '/'))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <div className={`console-shell ${menuOpen ? 'c-menu-open' : ''}`}>
      <aside className="c-sidebar" id="console-menu">
        <div className="c-brand">
          <span>First<span className="accent">Class</span> · Console</span>
          <button type="button" ref={closeRef} className="c-menu-btn" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={22} />
          </button>
        </div>
        {/* A link to the page already open does not change the path, so close here too. */}
        <nav className="c-nav" ref={navRef} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setMenuOpen(false); }}>
          {!scopedOpen && (
            <Link
              href="/console"
              className={`c-nav-link ${pathname === '/console' ? 'active' : ''}`}
            >
              <Calendar size={15} /> Overview
            </Link>
          )}
          {!scopedOpen && (isAdmin || isRoomMapper) && (
            <Link href="/console#needs-attention" className="c-nav-link">
              <BellDot size={15} /> Needs attention <TaskCountBadge />
            </Link>
          )}
          {NAV.map((section) => {
            // Hide admin-only items (and any section left empty) from
            // consultants. A certifier sees the Hotelbeds item only.
            const items = section.items.filter((it) =>
              scopedOpen ? scopedOpen(it.href) : mayOpen(it, isAdmin, isRoomMapper, isContentEditor));
            if (items.length === 0) return null;
            return (
            <div key={section.section}>
              <div className="c-nav-section">{section.section}</div>
              {items.map((it) => {
                const Icon = it.icon;
                const active = it.href === activeHref;
                return (
                  <Link
                    key={it.href}
                    href={it.href}
                    className={`c-nav-link ${active ? 'active' : ''}`}
                  >
                    <Icon size={15} /> {it.label}
                  </Link>
                );
              })}
            </div>
            );
          })}
          <div style={{ marginTop: 'auto', paddingTop: 18 }}>
            {/* Legacy admin has no index route (no /admin/page.tsx) — only
                sub-pages like /admin/dashboard exist, so linking to /admin 404s.
                Point at the real landing page. Admin-only. */}
            {isAdmin && (
              <Link href="/admin/dashboard" className="c-nav-link">
                <Settings size={15} /> Legacy admin
              </Link>
            )}
            <button
              type="button"
              // A full load, not router.push: the router can reuse the login address
              // it remembers, ?next= included, and send the next person to this page.
              onClick={() => { signingOut.current = true; auth.signOut().then(() => window.location.assign('/auth/login')); }}
              className="c-nav-link"
              style={{ background: 'transparent', border: 0, width: '100%', textAlign: 'left' }}
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </nav>
      </aside>

      <div className="c-main">
        <header className="c-topbar">
          <button type="button" ref={burgerRef} className="c-menu-btn" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="console-menu" onClick={() => setMenuOpen(true)}>
            <Menu size={22} />
          </button>
          <nav className="c-crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i}>
                {i > 0 && <span className="sep">/</span>}
                {c.href && i < crumbs.length - 1 ? (
                  <Link href={c.href}>{c.label}</Link>
                ) : (
                  <span className="current">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
          <div className="c-userbox">
            <span className="dot" />
            <span>{user.email}</span>
          </div>
        </header>
        <main className="c-content">{children}</main>
      </div>
    </div>
  );
}

function buildCrumbs(pathname: string, names: Record<string, string | null> = {}): Array<{ label: string; href?: string }> {
  if (pathname === '/console') return [{ label: 'Console' }];
  const parts = pathname.replace(/^\/console\/?/, '').split('/').filter(Boolean);
  const crumbs: Array<{ label: string; href?: string }> = [{ label: 'Console', href: '/console' }];
  let cursor = '/console';
  parts.forEach((p, idx) => {
    cursor += '/' + p;
    // A page can rename a crumb (an id becomes a name) or drop it (null).
    const named = names[cursor];
    if (named === null) return;
    crumbs.push({
      label: named || p.charAt(0).toUpperCase() + p.slice(1).replace(/-/g, ' '),
      href: idx < parts.length - 1 ? cursor : undefined,
    });
  });
  return crumbs;
}
