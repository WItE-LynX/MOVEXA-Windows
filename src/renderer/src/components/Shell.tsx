import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  Bookmark,
  BookOpen,
  Check,
  Clapperboard,
  Copy,
  Download,
  Film,
  House,
  Library,
  Menu,
  Minus,
  Puzzle,
  Search,
  Settings,
  Sparkles,
  Square,
  Tag,
  Users,
  X
} from 'lucide-react'
import { useApp } from '../store/app'
import { usePlayer } from '../store/player'
import { Avatar } from './Avatar'
import { BrandMark } from './Logo'

// ---------------------------------------------------------------------------
// Frameless window controls (top-right, always available)
// ---------------------------------------------------------------------------

export function WindowControls(): React.JSX.Element {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    let alive = true
    void window.movexa.window.isMaximized().then((m) => {
      if (alive) setMaximized(m)
    })
    const off = window.movexa.window.onMaximizeChange((m) => setMaximized(m))
    return () => {
      alive = false
      off()
    }
  }, [])
  return (
    <div className="win-controls">
      <button
        className="win-btn"
        title="Minimize"
        aria-label="Minimize"
        onClick={() => window.movexa.window.minimize()}
      >
        <Minus size={15} />
      </button>
      <button
        className="win-btn"
        title={maximized ? 'Restore' : 'Maximize'}
        aria-label={maximized ? 'Restore' : 'Maximize'}
        onClick={() => window.movexa.window.toggleMaximize()}
      >
        {maximized ? <Copy size={12} /> : <Square size={12} />}
      </button>
      <button
        className="win-btn win-btn-close"
        title="Close"
        aria-label="Close"
        onClick={() => window.movexa.window.close()}
      >
        <X size={16} />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section switcher (hamburger popup) — Android `SECTIONS` sheet
// ---------------------------------------------------------------------------

type SectionId = 'anime' | 'movies' | 'manga' | 'novels' | 'senpai'

const SECTIONS: { id: SectionId; label: string; icon: React.ComponentType<{ size?: number }>; deferred?: boolean }[] = [
  { id: 'anime', label: 'Anime', icon: Clapperboard },
  { id: 'movies', label: 'Movies & Series', icon: Film },
  { id: 'manga', label: 'Manga', icon: BookOpen, deferred: true },
  { id: 'novels', label: 'Novels', icon: Library, deferred: true },
  { id: 'senpai', label: 'Senpai', icon: Sparkles, deferred: true }
]

const SECTION_KEY = 'movexa:section:v1'

function loadSection(): SectionId {
  try {
    const raw = localStorage.getItem(SECTION_KEY)
    if (raw && SECTIONS.some((s) => s.id === raw && !s.deferred)) return raw as SectionId
  } catch {
    /* ignore */
  }
  return 'movies'
}

interface SectionSwitcherProps {
  onClose: () => void
}

export function SectionSwitcher({ onClose }: SectionSwitcherProps): React.JSX.Element {
  const navigate = useNavigate()
  const toast = useApp((s) => s.toast)
  const [active, setActive] = useState<SectionId>(loadSection)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onDown = (e: MouseEvent): void => {
      const el = ref.current
      if (el && !el.contains(e.target as Node)) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [onClose])

  const pick = (sec: (typeof SECTIONS)[number]): void => {
    if (sec.deferred) {
      toast(`${sec.label} is coming in a future update`, 'info')
      return
    }
    setActive(sec.id)
    try {
      localStorage.setItem(SECTION_KEY, sec.id)
    } catch {
      /* ignore */
    }
    onClose()
  }

  return (
    <div className="section-pop" ref={ref} role="menu" aria-label="Sections">
      <div className="section-pop-head">
        <span className="section-pop-title">SECTIONS</span>
        <Tag size={16} />
      </div>
      <div className="section-pop-list">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon
          const isActive = active === sec.id
          return (
            <button
              key={sec.id}
              className={`section-item ${isActive ? 'active' : ''}`}
              onClick={() => pick(sec)}
              role="menuitem"
            >
              <span className="section-item-icon">
                <Icon size={20} />
              </span>
              <span className="section-item-label">{sec.label}</span>
              {sec.id === 'senpai' && <span className="section-new">NEW</span>}
              {isActive && <Check size={18} className="section-check" />}
            </button>
          )
        })}
      </div>
      <div className="section-pop-foot">
        <button
          className="section-foot-btn"
          onClick={() => {
            onClose()
            navigate('/settings')
          }}
        >
          <Settings size={16} /> Settings
        </button>
        <button
          className="section-foot-btn"
          onClick={() => {
            onClose()
            navigate('/profiles')
          }}
        >
          <Users size={16} /> Profiles
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bottom floating glass dock + separate round hamburger
// ---------------------------------------------------------------------------

export function Dock(): React.JSX.Element | null {
  const location = useLocation()
  const navigate = useNavigate()
  const profile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? s.profiles[0])
  const playerOpen = usePlayer((s) => s.target !== null)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const lastTop = useRef(0)

  useEffect(() => {
    setSwitcherOpen(false)
  }, [location.pathname])

  // Auto-hide on scroll down, reveal on scroll up / near the top (Android dock).
  useEffect(() => {
    const el = document.querySelector('.content')
    if (!el) return
    lastTop.current = el.scrollTop
    const onScroll = (): void => {
      const top = el.scrollTop
      const delta = top - lastTop.current
      lastTop.current = top
      if (top < 90) setHidden(false)
      else if (delta > 8) setHidden(true)
      else if (delta < -8) setHidden(false)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const path = location.pathname
  // The Android profile picker is a standalone full-bleed screen (no dock).
  if (playerOpen || path.startsWith('/profiles')) return null
  const onLibrary = path.startsWith('/library')
  const onSources = path.startsWith('/sources')
  const onProfile = path.startsWith('/profiles') || path.startsWith('/settings')
  const onHome = path.startsWith('/home')

  const go = (to: string): void => {
    if (path !== to) navigate(to)
  }

  return (
    <div className={`dock-wrap ${hidden && !switcherOpen ? 'dock-hidden' : ''}`}>
      {switcherOpen && <SectionSwitcher onClose={() => setSwitcherOpen(false)} />}
      <div className="dock-row">
        <nav className="dock" aria-label="Primary">
          <button
            className={`dock-btn ${onHome ? 'active' : ''}`}
            onClick={() => go('/home')}
            title="Home"
            aria-label="Home"
          >
            <House size={24} strokeWidth={2.1} fill={onHome ? 'currentColor' : 'none'} />
          </button>
          <button
            className={`dock-btn ${onLibrary ? 'active' : ''}`}
            onClick={() => go('/library')}
            title="My List"
            aria-label="My List"
          >
            <Bookmark size={24} strokeWidth={2.1} fill={onLibrary ? 'currentColor' : 'none'} />
          </button>
          <button
            className={`dock-btn ${onSources ? 'active' : ''}`}
            onClick={() => go('/sources')}
            title="Sources"
            aria-label="Sources"
          >
            <Puzzle size={24} strokeWidth={2.1} />
          </button>
          <button
            className={`dock-btn dock-avatar ${onProfile ? 'active' : ''}`}
            onClick={() => go('/profiles')}
            title={profile ? `Profile · ${profile.name}` : 'Profile'}
            aria-label="Profile"
          >
            {profile ? (
              <Avatar avatar={profile.avatar} name={profile.name} size={32} />
            ) : (
              <Users size={22} />
            )}
          </button>
        </nav>
        <button
          className={`dock-menu ${switcherOpen ? 'active' : ''}`}
          onClick={() => setSwitcherOpen((v) => !v)}
          title="Sections"
          aria-label="Open sections menu"
          aria-expanded={switcherOpen}
        >
          <Menu size={24} strokeWidth={2.1} />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Home top bar: brand mark left, three round glass buttons right
// ---------------------------------------------------------------------------

export function HomeTopBar(): React.JSX.Element {
  const navigate = useNavigate()
  const toast = useApp((s) => s.toast)
  const [scrolled, setScrolled] = useState(false)

  // Netflix-style chrome: transparent over the hero, solid glass once the page scrolls.
  useEffect(() => {
    const el = document.querySelector('.content')
    if (!el) return
    const onScroll = (): void => setScrolled(el.scrollTop > 48)
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const openSearch = (): void => {
    navigate('/search')
    setTimeout(() => window.dispatchEvent(new CustomEvent('movexa:focus-search')), 40)
  }

  return (
    <header className={`home-topbar ${scrolled ? 'is-scrolled' : ''}`}>
      <button className="home-brand" onClick={() => navigate('/home')} title="MOVEXA Home">
        <BrandMark size={38} />
      </button>
      <div className="home-topbar-actions">
        <button
          className="round-btn"
          title="Downloads"
          aria-label="Downloads"
          onClick={() => toast('Downloads are coming in a future update', 'info')}
        >
          <Download size={20} />
        </button>
        <button
          className="round-btn"
          title="Notifications"
          aria-label="Notifications"
          onClick={() => toast('Notifications are coming in a future update', 'info')}
        >
          <Bell size={20} />
        </button>
        <button className="round-btn" title="Search" aria-label="Search" onClick={openSearch}>
          <Search size={20} />
        </button>
      </div>
    </header>
  )
}
