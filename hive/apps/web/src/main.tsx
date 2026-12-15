import { BeeDefs } from './ui/Bees';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createHashRouter, Navigate, redirect, useLoaderData, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import '@hivedev/tokens/tokens.css';
import './styles/hive.css';
import './styles/app.css';
import { ApiError, get, type Me } from './api';
import { DEMO } from './demo/flag';
import { setTheme } from './theme';
import { Toasts } from './ui/kit';
import { Shell } from './ui/Shell';
import { Mark } from './ui/icons';
import { SignIn } from './pages/SignIn';
import { Recover } from './pages/Recover';
import { Setup } from './pages/Setup';
import { Invite } from './pages/Invite';
import { Welcome } from './pages/Welcome';
import { SignUp } from './pages/SignUp';
import { Home } from './pages/Home';
import { Account, Activity, SettingsLayout } from './pages/Settings';
import { Advanced, ScoutSettings } from './pages/ScoutSettings';
import { Audit, Backups, GitHub, Instance, Members, Overview, Terms } from './pages/Control';
import { Keyring } from './pages/Keyring';
import { Fuel } from './pages/Fuel';
import { Agents } from './pages/Agents';
import { Bridges } from './pages/Bridges';
import { OpenRouterDone } from './pages/OpenRouterDone';
import { ProjectPage, Projects } from './pages/Projects';
import { NewWorkOrder, WorkOrderList, WorkOrderPage } from './pages/WorkOrders';
import { RunPage, Runs } from './pages/Runs';
import { Inbox } from './pages/Inbox';
import { ReviewDeck } from './pages/Review';
import { Notifications } from './pages/Notifications';
import { NewPlaybook, PlaybookPage, Playbooks } from './pages/Playbooks';
import { NotFound } from './pages/NotFound';

const setupState = () => get<{ needsSetup: boolean; signedIn?: boolean }>('/api/setup');
const needsSetup = async () => (await setupState()).needsSetup;

/** Signed-in area: send to setup on a fresh Hive, to sign-in when there is no session. */
async function appLoader({ request }: LoaderFunctionArgs) {
  const st = await setupState();
  if (st.needsSetup) throw redirect('/setup');
  const path = new URL(request.url).pathname;
  if (st.signedIn === false) {
    if (path === '/') return null;
    throw redirect(`/sign-in?next=${encodeURIComponent(path + new URL(request.url).search)}`);
  }
  try {
    const me = await get<Me>('/api/auth/me');
    if (me.user.theme === 'dark' || me.user.theme === 'light') setTheme(me.user.theme);
    return me;
  } catch (e) {
    // Signed out on the front page: the public homepage. Anywhere else: sign in first.
    if (e instanceof ApiError && e.status === 401 && new URL(request.url).pathname === '/') return null;
    if (e instanceof ApiError && e.status === 401) throw redirect(`/sign-in${new URL(request.url).pathname !== '/' ? `?next=${encodeURIComponent(new URL(request.url).pathname)}` : ''}`);
    throw e;
  }
}
const adminLoader = async () => {
  const me = await get<Me>('/api/auth/me');
  if (me.user.role !== 'owner' && me.user.role !== 'admin') throw redirect('/');
  return null;
};
async function publicLoader() {
  const st = await setupState();
  if (st.needsSetup) throw redirect('/setup');
  if (st.signedIn) throw redirect('/');
  return null;
}
const setupLoader = async () => ((await needsSetup()) ? null : redirect('/'));

function AppRoot() { const me = useLoaderData() as Me | null; return me ? <Shell me={me} /> : <Welcome />; }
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
  { path: '/setup', loader: setupLoader, element: <Setup />, errorElement: <Failure /> },
  { path: '/sign-in', loader: publicLoader, element: <SignIn />, errorElement: <Failure /> },
  { path: '/recover', loader: publicLoader, element: <Recover />, errorElement: <Failure /> },
  { path: '/sign-up', loader: publicLoader, element: <SignUp />, errorElement: <Failure /> },
  { path: '/invite/:token', element: <Invite />, errorElement: <Failure /> },
  {
    id: 'app', path: '/', loader: appLoader, element: <AppRoot />, errorElement: <Failure />, shouldRevalidate: () => true,
    children: [
      { index: true, element: <Home /> },
      { path: 'settings', element: <SettingsLayout />, children: [
        { index: true, element: <Account /> },
        { path: 'keys', element: <Navigate to="/keyring" replace /> },
        { path: 'activity', element: <Activity /> },
        { path: 'notifications', element: <Notifications /> },
        { path: 'admin', loader: adminLoader, element: <Overview /> },
        { path: 'members', loader: adminLoader, element: <Members /> },
        { path: 'audit', loader: adminLoader, element: <Audit /> },
        { path: 'backups', loader: adminLoader, element: <Backups /> },
        { path: 'github', loader: adminLoader, element: <GitHub /> },
        { path: 'instance', loader: adminLoader, element: <Instance /> },
        { path: 'terms', loader: adminLoader, element: <Terms /> },
        { path: 'scout', element: <ScoutSettings /> },
        { path: 'advanced', element: <Advanced /> },
      ] },
      { path: 'keyring', element: <Keyring /> },
      { path: 'keyring/openrouter', element: <OpenRouterDone /> },
      { path: 'fuel', element: <Fuel /> },
      { path: 'agents', element: <Agents /> },
      { path: 'bridges', element: <Bridges /> },
      { path: 'projects', element: <Projects /> },
      { path: 'projects/:id', element: <ProjectPage /> },
      { path: 'work', element: <WorkOrderList /> },
      { path: 'work/new', element: <NewWorkOrder /> },
      { path: 'work/:id', element: <WorkOrderPage /> },
      { path: 'runs', element: <Runs /> },
      { path: 'runs/:id', element: <RunPage /> },
      { path: 'inbox', element: <Inbox /> },
      { path: 'review/:id', element: <ReviewDeck /> },
      { path: 'playbooks', element: <Playbooks /> },
      { path: 'playbooks/new', element: <NewPlaybook /> },
      { path: 'playbooks/:id', element: <PlaybookPage /> },
      // Old addresses of the admin pages, now tabs in Settings.
      { path: 'control', loader: () => redirect('/settings/admin') },
      { path: 'control/:tab', loader: ({ params, request }) => redirect(`/settings/${params.tab}${new URL(request.url).search}`) },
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
