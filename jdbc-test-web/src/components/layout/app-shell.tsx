import { Suspense } from "react";
import { GlassSurface } from "./GlassSurface";
import { LanguageSelector } from "./language-selector";
import { ThemeToggle } from "./theme-toggle";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Cable, Database, LayoutDashboard, Play, Terminal, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Loading } from "@/components/common";
const links = [
  { to: "/", key: "ui.dashboard", icon: LayoutDashboard },
  { to: "/drivers", key: "ui.drivers", icon: Database },
  { to: "/connections", key: "ui.connections", icon: Cable },
  { to: "/runs", key: "ui.runHistory", icon: Terminal },
  { to: "/runs/new", key: "ui.newRun", icon: Play },
];
export function AppShell() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const active = links.find(link => link.to === pathname) ?? links.find(link => link.to !== "/" && pathname.startsWith(link.to)) ?? links[0];
  return <TooltipProvider><div className="jdbc-app min-h-screen"><div className="jdbc-frame">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg">{t("ui.skipToContent")}</a>
    <header className="jdbc-header">
      <Link to="/" className="jdbc-brand"><span className="jdbc-brand-icon"><Database className="size-5" /></span>jdbc-test</Link>
      <div className="flex items-center gap-5"><LanguageSelector /><ThemeToggle /></div>
    </header>
    <div className="jdbc-shell-body">
      <nav aria-label={t("ui.mainNavigation")} className="jdbc-navigation">
        <GlassSurface />
        <div className="jdbc-nav-desktop">
          {links.map(({to,key,icon: Icon}) => <NavLink key={to} to={to} end={to === "/" || (to === "/runs" && pathname.startsWith("/runs/new"))} className="jdbc-nav-link"><Icon className="size-4" />{t(key)}</NavLink>)}
        </div>
        <div className="jdbc-nav-mobile">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild><Button variant="ghost" aria-label={t("ui.openNavigation")}><active.icon className="size-4" />{t(active.key)}<ChevronDown /></Button></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content align="start" sideOffset={8} collisionPadding={8} className="jdbc-menu min-w-56">
              {links.map(({to,key,icon: Icon}) => <DropdownMenu.Item key={to} asChild><NavLink to={to} end={to === "/" || (to === "/runs" && pathname.startsWith("/runs/new"))} className="jdbc-menu-item"><span className="flex items-center gap-3"><Icon className="size-4" />{t(key)}</span></NavLink></DropdownMenu.Item>)}
            </DropdownMenu.Content></DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </nav>
      <main id="main-content" tabIndex={-1} className="page-enter min-w-0">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  </div></div></TooltipProvider>;
}
