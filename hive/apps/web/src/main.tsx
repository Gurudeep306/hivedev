import { BeeDefs } from './ui/Bees';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createHashRouter, Navigate, Outlet, redirect, useLoaderData, useLocation, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import '@hivedev/tokens/tokens.css';
import './styles/hive.css';
import './styles/app.css';
import './styles/chat.css';
import { ApiError, get, type Me } from './api';
import { DEMO } from './demo/flag';
import { setTheme } from './theme';
let themeSynced = false;
import { Toasts } from './ui/kit';
import { Shell } from './ui/Shell';
import { Mark } from './ui/icons';
const Welcome = lazy(() => import('./pages/Welcome').then((m) => ({ default: m.Welcome })));
import { Chat } from './pages/Chat';
import { NotFound } from './pages/NotFound';

const setupState = () => get<{ needsSetup: boolean; signedIn?: boolean }>('/api/setup');
const needsSetup = async () => (await setupState()).needsSetup;

/** Signed-in area: send to setup on a fresh Hive, to sign-in when there is no session. */
async function appLoader({ request }: LoaderFunctionArgs) {
  const st = await setupState();
  if (st.needsSetup) throw redirect('/setup');
  const path = new URL(request.url).pathname;
  // The Models page is public: signed out, it opens in a light public frame.
  const open = path === '/models' || path.startsWith('/models/');
  if (st.signedIn === false) {
    if (path === '/' || open) return null;
    throw redirect(`/sign-in?next=${encodeURIComponent(path + new URL(request.url).search)}`);
  }
  try {
    const me = await get<Me>('/api/auth/me');
    // The theme saved on your account is applied once per page load. This loader runs again on every page change,
    // and applying it then would undo a switch made a moment ago.
    if (!themeSynced && (me.user.theme === 'dark' || me.user.theme === 'light' || me.user.theme === 'system')) setTheme(me.user.theme);
    themeSynced = true;
    return me;
  } catch (e) {
    // Signed out on the front page: the public homepage. Anywhere else: sign in first.
    if (e instanceof ApiError && e.status === 401 && (new URL(request.url).pathname === '/' || open)) return null;
    if (e instanceof ApiError && e.status === 401) throw redirect(`/sign-in${new URL(request.url).pathname !== '/' ? `?next=${encodeURIComponent(new URL(request.url).pathname)}` : ''}`);
    throw e;
  }
}
/** Old admin addresses (/settings/members, /control/github…) now open that section of the one-page Admin panel. */
const ADMIN_AT: Record<string, string> = { admin: 'overview', members: 'people', signin: 'signin', github: 'github', backups: 'backups', audit: 'audit', terms: 'terms', instance: 'server' };
const adminAt = (tab: string | undefined, request: Request) => `/admin${new URL(request.url).search}#${ADMIN_AT[tab ?? ''] ?? 'overview'}`;
const adminLoader = async () => {
  const me = await get<Me>('/api/auth/me');
  if (me.user.role !== 'owner' && me.user.role !== 'admin') throw redirect('/');
  return null;
};
async function publicLoader({ request }: { request: Request }) {
  const st = await setupState();
  if (st.needsSetup) throw redirect('/setup');
  if (st.signedIn) {
    // Already signed in: a team link goes to that team, a join code to the Teams page to join.
    const q = new URL(request.url).searchParams, team = q.get('team'), join = q.get('join');
    if (team && /^[a-z0-9-]{2,40}$/.test(team)) throw redirect(`/teams/${team}`);
    if (join) throw redirect(`/teams?join=${encodeURIComponent(join.slice(0, 20))}`);
    throw redirect('/');
  }
  return null;
}
const setupLoader = async () => ((await needsSetup()) ? null : redirect('/'));

const PublicModels = lazy(() => import('./pages/Models').then((m) => ({ default: m.PublicModels })));
function AppRoot() {
  const me = useLoaderData() as Me | null;
  const loc = useLocation();
  if (me) return <Shell me={me} />;
  return <Suspense fallback={null}>{/^\/models(\/|$)/.test(loc.pathname) ? <PublicModels><Outlet /></PublicModels> : <Welcome />}</Suspense>;
}
function Failure() {
  const e = useRouteError();
  return (
    <main className="center-page"><div className="form"><Mark size={40} /><h1>Something went wrong</h1>
      <p className="sub">{e instanceof ApiError || e instanceof Error ? e.message : 'The page couldn’t load.'} Your work is safe: nothing was lost.</p>
      <div className="row gap8"><button className="btn primary lg" onClick={() => location.reload()}>Try again</button><a className="btn ghost lg" href="/">Go home</a></div></div></main>
  );
}

// The static demo lives under a sub-path on GitHub Pages with no server to send every address to index.html.
const router = (DEMO ? createHashRouter : createBrowserRouter)([
  { path: '/setup', loader: setupLoader, lazy: () => import('./pages/Setup').then((m) => ({ Component: m.Setup })), errorElement: <Failure /> },
  { path: '/sign-in', loader: publicLoader, lazy: () => import('./pages/SignIn').then((m) => ({ Component: m.SignIn })), errorElement: <Failure /> },
  { path: '/recover', loader: publicLoader, lazy: () => import('./pages/Recover').then((m) => ({ Component: m.Recover })), errorElement: <Failure /> },
  { path: '/sign-up', loader: publicLoader, lazy: () => import('./pages/SignUp').then((m) => ({ Component: m.SignUp })), errorElement: <Failure /> },
  { path: '/privacy', lazy: () => import('./pages/Legal').then((m) => ({ Component: m.Privacy })), errorElement: <Failure /> },
  { path: '/terms', lazy: () => import('./pages/Legal').then((m) => ({ Component: m.Terms })), errorElement: <Failure /> },
  { path: '/s/:token', lazy: () => import('./pages/Shared').then((m) => ({ Component: m.Shared })), errorElement: <Failure /> },
  { path: '/invite/:token', lazy: () => import('./pages/Invite').then((m) => ({ Component: m.Invite })), errorElement: <Failure /> },
  {
    id: 'app', path: '/', loader: appLoader, element: <AppRoot />, errorElement: <Failure />, shouldRevalidate: () => true,
    children: [
      { index: true, element: <Chat /> },
      { path: 'c/:id', element: <Chat /> },
      { path: 'radar', lazy: () => import('./pages/Radar').then((m) => ({ Component: m.Radar })) },
      { path: 'make', lazy: () => import('./pages/Builder').then((m) => ({ Component: m.Builder })) },
      { path: 'make/:id', lazy: () => import('./build/Workspace').then((m) => ({ Component: m.BuildPage })) },
      { path: 'team-ups', lazy: () => import('./pages/TeamUps').then((m) => ({ Component: m.TeamUps })) },
      { path: 'models', lazy: () => import('./pages/Models').then((m) => ({ Component: m.Models })) },
      { path: 'models/compare', lazy: () => import('./pages/Models').then((m) => ({ Component: m.Compare })) },
      { path: 'models/:key', lazy: () => import('./pages/Models').then((m) => ({ Component: m.ModelPage })) },
      { path: 'library', lazy: () => import('./pages/Library').then((m) => ({ Component: m.Library })) },
      { path: 'extensions', lazy: () => import('./pages/Extensions').then((m) => ({ Component: m.Extensions })) },
      { path: 'study', lazy: () => import('./pages/Study').then((m) => ({ Component: m.Study })) },
      { path: 'build', lazy: () => import('./pages/Home').then((m) => ({ Component: m.Home })) },
      { path: 'settings', lazy: () => import('./pages/Settings').then((m) => ({ Component: m.SettingsLayout })), children: [
        // Links back from Google, GitHub and recovery land on Security.
        { index: true, loader: ({ request }: { request: Request }) => { const u = new URL(request.url); return /[?&](google|github=linked|github=(?!connected)|recovered)/.test(u.search) ? redirect(`/settings/security${u.search}`) : null; }, lazy: () => import('./pages/Settings').then((m) => ({ Component: m.Account })) },
        { path: 'security', lazy: () => import('./pages/Settings').then((m) => ({ Component: m.Security })) },
        { path: 'chat', lazy: () => import('./pages/Settings').then((m) => ({ Component: m.ChatAI })) },
        { path: 'appearance', lazy: () => import('./pages/Settings').then((m) => ({ Component: m.Appearance })) },
        ...Object.keys(ADMIN_AT).map((tab) => ({ path: tab, loader: ({ request }: { request: Request }) => redirect(adminAt(tab, request)) })),
        { path: 'keys', element: <Navigate to="/keyring" replace /> },
        { path: 'memory', lazy: () => import('./pages/Memory').then((m) => ({ Component: m.Memory })) },
        { path: 'activity', lazy: () => import('./pages/Settings').then((m) => ({ Component: m.Activity })) },
        { path: 'notifications', lazy: () => import('./pages/Notifications').then((m) => ({ Component: m.Notifications })) },
        { path: 'scout', lazy: () => import('./pages/ScoutSettings').then((m) => ({ Component: m.ScoutSettings })) },
        { path: 'advanced', lazy: () => import('./pages/ScoutSettings').then((m) => ({ Component: m.Advanced })) },
      ] },
      { path: 'teams', lazy: () => import('./pages/Teams').then((m) => ({ Component: m.Teams })) },
      { path: 'teams/:slug', lazy: () => import('./pages/Teams').then((m) => ({ Component: m.TeamPage })) },
      { path: 'keyring', lazy: () => import('./pages/Keyring').then((m) => ({ Component: m.Keyring })) },
      { path: 'keyring/openrouter', lazy: () => import('./pages/OpenRouterDone').then((m) => ({ Component: m.OpenRouterDone })) },
      { path: 'fuel', lazy: () => import('./pages/Fuel').then((m) => ({ Component: m.Fuel })) },
      { path: 'agents', lazy: () => import('./pages/Agents').then((m) => ({ Component: m.Agents })) },
      { path: 'bridges', lazy: () => import('./pages/Bridges').then((m) => ({ Component: m.Bridges })) },
      { path: 'projects', lazy: () => import('./pages/Projects').then((m) => ({ Component: m.Projects })) },
      { path: 'projects/:id', lazy: () => import('./pages/Projects').then((m) => ({ Component: m.ProjectPage })) },
      { path: 'work', lazy: () => import('./pages/WorkOrders').then((m) => ({ Component: m.WorkOrderList })) },
      { path: 'work/new', lazy: () => import('./pages/WorkOrders').then((m) => ({ Component: m.NewWorkOrder })) },
      { path: 'work/:id', lazy: () => import('./pages/WorkOrders').then((m) => ({ Component: m.WorkOrderPage })) },
      { path: 'runs', lazy: () => import('./pages/Runs').then((m) => ({ Component: m.Runs })) },
      { path: 'runs/:id', lazy: () => import('./pages/Runs').then((m) => ({ Component: m.RunPage })) },
      { path: 'inbox', lazy: () => import('./pages/Inbox').then((m) => ({ Component: m.Inbox })) },
      { path: 'review/:id', lazy: () => import('./pages/Review').then((m) => ({ Component: m.ReviewDeck })) },
      { path: 'playbooks', lazy: () => import('./pages/Playbooks').then((m) => ({ Component: m.Playbooks })) },
      { path: 'playbooks/new', lazy: () => import('./pages/Playbooks').then((m) => ({ Component: m.NewPlaybook })) },
      { path: 'playbooks/:id', lazy: () => import('./pages/Playbooks').then((m) => ({ Component: m.PlaybookPage })) },
      // Old addresses of the admin pages, now tabs in Settings.
      { path: 'admin', loader: adminLoader, lazy: () => import('./pages/Admin').then((m) => ({ Component: m.Admin })) },
      { path: 'control', loader: () => redirect('/admin') },
      { path: 'control/:tab', loader: ({ params, request }) => redirect(adminAt(params.tab, request)) },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BeeDefs />
    <Toasts><RouterProvider router={router} /></Toasts>
  </StrictMode>,
);

// A soft light that follows the pointer across cards. Mouse only, and never with reduced motion.
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let lit: HTMLElement | null = null;
  document.addEventListener('pointermove', (e) => {
    const c = (e.target as Element | null)?.closest?.<HTMLElement>('.card');
    if (lit && lit !== c) { lit.style.removeProperty('--mx'); lit.style.removeProperty('--my'); }
    lit = c ?? null;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
    c.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
  }, { passive: true });
}

// The app shell and push notifications. Only in a real build: the dev server changes files all the time.
if (import.meta.env.PROD && !DEMO && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); });
}
