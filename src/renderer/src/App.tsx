import { useEffect } from 'react'
import {
  HashRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate
} from 'react-router-dom'
import { useApp } from './store/app'
import { Dock, WindowControls } from './components/Shell'
import { Toasts } from './components/Toasts'
import { Splash } from './screens/Splash'
import { Onboarding } from './screens/Onboarding'
import { Home } from './screens/Home'
import { Search } from './screens/Search'
import { Detail } from './screens/Detail'
import { Library } from './screens/Library'
import { Sources } from './screens/Sources'
import { Settings } from './screens/Settings'
import { Profiles } from './screens/Profiles'
import { WatchLauncher } from './screens/WatchLauncher'
import { PlayerOverlay } from './player/Player'

/** Scrolls the main content area back to the top whenever the route changes. */
function ScrollReset(): null {
  const location = useLocation()
  useEffect(() => {
    const el = document.querySelector('.content')
    if (el) el.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname])
  return null
}

/** Global Ctrl+K → focus the search field from anywhere. */
function GlobalShortcuts(): null {
  const navigate = useNavigate()
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigate('/search')
        setTimeout(() => window.dispatchEvent(new CustomEvent('movexa:focus-search')), 40)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])
  return null
}

function RequireOnboarding(): React.JSX.Element {
  const done = useApp((s) => s.settings.onboardingDone)
  const location = useLocation()
  if (!done) {
    return <Navigate to="/onboarding" replace state={{ from: location.pathname }} />
  }
  return <Outlet />
}

function RootRedirect(): React.JSX.Element {
  const done = useApp((s) => s.settings.onboardingDone)
  return <Navigate to={done ? '/home' : '/onboarding'} replace />
}

/** Full-width bare shell — used by onboarding. */
function BareShell(): React.JSX.Element {
  return (
    <div className="app-shell bare-shell">
      <div className="win-drag" />
      <WindowControls />
      <main className="content content-full">
        <ScrollReset />
        <Outlet />
      </main>
    </div>
  )
}

/** Android MOVEXA shell: content canvas + bottom floating glass dock + hamburger. No sidebar. */
function Shell(): React.JSX.Element {
  return (
    <div className="app-shell">
      <div className="win-drag" />
      <WindowControls />
      <main className="content">
        <ScrollReset />
        <Outlet />
      </main>
      <Dock />
      <PlayerOverlay />
    </div>
  )
}

export function App(): React.JSX.Element {
  const ready = useApp((s) => s.ready)
  const bootError = useApp((s) => s.bootError)
  const hasProfiles = useApp((s) => s.profiles.length > 0)
  const settings = useApp((s) => s.settings)
  const init = useApp((s) => s.init)

  useEffect(() => {
    if (!ready && !bootError) void init()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reflect appearance settings onto the document root.
  useEffect(() => {
    const root = document.documentElement
    root.dataset.accent = settings.accent
    root.dataset.posterSize = settings.posterSize
    root.classList.toggle('reduce-motion', settings.reduceMotion)
  }, [settings.accent, settings.posterSize, settings.reduceMotion])

  if (!ready || (bootError && !hasProfiles)) {
    return <Splash />
  }

  return (
    <HashRouter>
      <ScrollReset />
      <GlobalShortcuts />
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route element={<BareShell />}>
          <Route path="/onboarding" element={<Onboarding />} />
        </Route>
        <Route element={<RequireOnboarding />}>
          <Route element={<Shell />}>
            <Route path="/home" element={<Home />} />
            <Route path="/search" element={<Search />} />
            <Route path="/detail/:providerId" element={<Detail />} />
            <Route path="/watch/:providerId" element={<WatchLauncher />} />
            <Route path="/library" element={<Library />} />
            <Route path="/sources" element={<Sources />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/profiles" element={<Profiles />} />
          </Route>
        </Route>
        <Route path="*" element={<RootRedirect />} />
      </Routes>
      <Toasts />
    </HashRouter>
  )
}
