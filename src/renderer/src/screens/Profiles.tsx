import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Loader2, Pencil, Plus, Settings2, Trash2, Users } from 'lucide-react'
import type { Profile } from '@shared/types'
import { useApp } from '../store/app'
import { BrandMark } from '../components/Logo'
import { Avatar, AVATARS, isArtAvatar } from '../components/Avatar'
import { Modal } from '../components/Modal'
import { Toggle } from '../components/controls'
import { PROFILE_ART_LIST, profileArtUrl } from '../lib/assets'

interface Stats {
  library: number
  progress: number
  history: number
}

function bgForAvatar(avatar: string): string {
  return isArtAvatar(avatar) ? `profile_${avatar.slice(4)}.webp` : 'profile_01.webp'
}

function cleanArtLabel(label: string): string {
  return label.replace(/^Artwork\s+/, '')
}

export function Profiles(): React.JSX.Element {
  const navigate = useNavigate()
  const profiles = useApp((s) => s.profiles)
  const activeId = useApp((s) => s.activeProfileId)
  const reloadProfiles = useApp((s) => s.reloadProfiles)
  const setActiveProfile = useApp((s) => s.setActiveProfile)
  const reloadFromDisk = useApp((s) => s.reloadFromDisk)
  const toast = useApp((s) => s.toast)
  const liveData = useApp((s) => s.profileData)
  const onboardingDone = useApp((s) => s.settings.onboardingDone)

  const [stats, setStats] = useState<Record<string, Stats>>({})
  const [editing, setEditing] = useState<Profile | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Profile | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)
  const [manage, setManage] = useState(false)
  const [focusBg, setFocusBg] = useState<string | null>(null)

  const activeProfile = profiles.find((p) => p.id === activeId) ?? profiles[0]
  const backdropName = useMemo(() => {
    if (focusBg) return focusBg
    return activeProfile?.background || bgForAvatar(activeProfile?.avatar || 'art:01')
  }, [focusBg, activeProfile])

  // Load lightweight stats for every profile so cards can show activity.
  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      const next: Record<string, Stats> = {}
      await Promise.all(
        profiles.map(async (p) => {
          if (p.id === activeId) {
            next[p.id] = {
              library: liveData.library.length,
              progress: liveData.progress.length,
              history: liveData.history.length
            }
            return
          }
          try {
            const d = await window.movexa.library.get(p.id)
            next[p.id] = { library: d.library.length, progress: d.progress.length, history: d.history.length }
          } catch {
            next[p.id] = { library: 0, progress: 0, history: 0 }
          }
        })
      )
      if (alive) setStats(next)
    }
    void load()
    return () => {
      alive = false
    }
  }, [profiles, activeId, liveData])

  const switchTo = async (p: Profile): Promise<void> => {
    if (switching) return
    if (p.id !== activeId) {
      setSwitching(p.id)
      await setActiveProfile(p.id)
      setSwitching(null)
      toast(`Switched to ${p.name}`, 'success')
    }
    navigate('/home')
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleting) return
    const target = deleting
    setDeleting(null)
    try {
      await window.movexa.profiles.remove(target.id)
      await reloadFromDisk()
      toast(`${target.name} was deleted`, 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete profile', 'error')
    }
  }

  return (
    <div className="screen profiles-screen">
      <div
        className="profiles-bg"
        style={{ backgroundImage: `url("${profileArtUrl(backdropName)}")` }}
        aria-hidden="true"
      />

      <div className="profiles-top">
        <div className="profiles-brand">
          <BrandMark size={30} />
          <span>MOVEXA</span>
        </div>
        {onboardingDone && (
          <button className="profiles-back" onClick={() => navigate(-1)}>
            <ArrowLeft size={16} /> Back
          </button>
        )}
      </div>

      <div className="profiles-center">
        <h1 className="profiles-title">Who&apos;s watching?</h1>
        <p className="profiles-tagline">
          Pick a profile to continue. Each one keeps its own list, progress and history on this PC.
        </p>

        <div className="profiles-row">
          {profiles.map((p) => {
            const isActive = p.id === activeId
            const st = stats[p.id]
            const bg = p.background || bgForAvatar(p.avatar)
            return (
              <div
                key={p.id}
                className={`profile-pick ${isActive ? 'active' : ''} ${switching === p.id ? 'spinner' : ''}`}
                onMouseEnter={() => setFocusBg(bg)}
                onMouseLeave={() => setFocusBg(null)}
              >
                <button
                  type="button"
                  className="profile-pick-ring"
                  style={{ background: 'none' }}
                  onClick={() => {
                    if (manage) setEditing(p)
                    else void switchTo(p)
                  }}
                  title={manage ? `Edit ${p.name}` : `Continue as ${p.name}`}
                >
                  <Avatar avatar={p.avatar} name={p.name} size={116} glow={isActive} />
                  {isActive && (
                    <span className="profile-pick-badge" title="Active profile">
                      <Check size={14} />
                    </span>
                  )}
                  {switching === p.id && (
                    <span className="profile-pick-badge" title="Switching…">
                      <Loader2 size={14} className="spin" />
                    </span>
                  )}
                </button>
                <div className="profile-pick-name">{p.name}</div>
                <div className="profile-pick-sub">
                  {p.kids ? 'Kids' : isActive ? 'Watching now' : 'Profile'}
                  {st ? ` · ${st.library} saved` : ''}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title={`Edit ${p.name}`}
                    onClick={() => setEditing(p)}
                    style={{ width: 32, height: 32 }}
                  >
                    <Pencil size={15} />
                  </button>
                  {profiles.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn danger-hover"
                      title={`Delete ${p.name}`}
                      onClick={() => setDeleting(p)}
                      style={{ width: 32, height: 32 }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}

          <div className="profile-pick add">
            <button
              type="button"
              className="profile-pick-ring"
              onClick={() => setEditing('new')}
              title="Add a profile"
            >
              <Plus size={44} />
            </button>
            <div className="profile-pick-name">Add profile</div>
            <div className="profile-pick-sub">A fresh list &amp; progress</div>
          </div>
        </div>

        <div className="profiles-foot">
          <button type="button" className="profiles-manage" onClick={() => setManage((v) => !v)}>
            {manage ? <Check size={16} /> : <Settings2 size={16} />}
            {manage ? 'Done managing' : 'Manage profiles'}
          </button>
          <div className="profiles-note">
            <Users size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            No accounts, no sign-ins — profiles stay on this PC.
          </div>
        </div>
      </div>

      {editing && (
        <ProfileEditor
          profile={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (name, created) => {
            setEditing(null)
            await reloadProfiles()
            toast(created ? `Profile “${name}” created` : `Profile “${name}” updated`, 'success')
          }}
        />
      )}

      {deleting && (
        <Modal
          title={`Delete ${deleting.name}?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn btn-glass" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={() => void confirmDelete()}>
                <Trash2 size={15} /> Delete profile
              </button>
            </>
          }
        >
          <p className="modal-text">
            My List, Continue Watching, watch history and preferences for <strong>{deleting.name}</strong> will be
            permanently removed from this PC. Sources and other profiles are not affected.
          </p>
        </Modal>
      )}
    </div>
  )
}

function ProfileEditor({
  profile,
  onClose,
  onSaved
}: {
  profile: Profile | null
  onClose: () => void
  onSaved: (name: string, created: boolean) => void | Promise<void>
}): React.JSX.Element {
  const initialAvatar = profile?.avatar ?? AVATARS[1].key
  const [name, setName] = useState(profile?.name ?? '')
  const [avatar, setAvatar] = useState(initialAvatar)
  const [background, setBackground] = useState(profile?.background ?? bgForAvatar(initialAvatar))
  const [bgTouched, setBgTouched] = useState(false)
  const [kids, setKids] = useState(profile?.kids ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toast = useApp((s) => s.toast)

  const pickAvatar = (key: string): void => {
    setAvatar(key)
    if (!bgTouched) setBackground(bgForAvatar(key))
  }

  const save = async (): Promise<void> => {
    const clean = name.trim()
    if (!clean) {
      setError('Give this profile a name.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (profile) {
        await window.movexa.profiles.update(profile.id, { name: clean, avatar, background, kids })
      } else {
        await window.movexa.profiles.create({ name: clean, avatar, background, kids })
      }
      await onSaved(clean, !profile)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save profile'
      setError(message)
      toast(message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={profile ? 'Edit profile' : 'New profile'}
      subtitle={
        profile
          ? 'Update the name, artwork, backdrop or kids label for this profile.'
          : 'Create a separate space for someone else on this PC.'
      }
      onClose={() => !busy && onClose()}
      width={640}
      footer={
        <>
          <button className="btn btn-glass" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
            {profile ? 'Save changes' : 'Create profile'}
          </button>
        </>
      }
    >
      <div
        className="editor-preview"
        style={{
          backgroundImage: `linear-gradient(90deg, rgba(16,16,20,0.94) 0%, rgba(16,16,20,0.72) 55%, rgba(16,16,20,0.4) 100%), url("${profileArtUrl(background)}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center 30%'
        }}
      >
        <Avatar avatar={avatar} name={name || 'Profile'} size={62} glow />
        <div>
          <div className="editor-preview-name">{name.trim() || 'Profile name'}</div>
          <div className="editor-preview-sub">{kids ? 'Kids profile' : 'Standard profile'}</div>
        </div>
      </div>

      <label className="field-label" htmlFor="profile-name-input">
        Name
      </label>
      <input
        id="profile-name-input"
        className="text-input"
        value={name}
        maxLength={28}
        placeholder="e.g. Lynx, Sassy, Movie night…"
        onChange={(e) => {
          setName(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save()
        }}
        autoFocus
      />
      {error && (
        <div className="source-error" style={{ marginTop: 10 }}>
          {error}
        </div>
      )}

      <div className="editor-section-label">
        <span className="field-label">Avatar artwork</span>
        <span className="editor-section-hint">{AVATARS.length} choices</span>
      </div>
      <div className="avatar-grid">
        {AVATARS.map((a) => (
          <button
            key={a.key}
            type="button"
            className={`avatar-choice ${avatar === a.key ? 'active' : ''}`}
            onClick={() => pickAvatar(a.key)}
            title={a.label}
          >
            <Avatar avatar={a.key} name={name || 'P'} size={44} glow={avatar === a.key} />
            <span>{cleanArtLabel(a.label)}</span>
          </button>
        ))}
      </div>

      <div className="editor-section-label">
        <span className="field-label">Profile backdrop</span>
        <span className="editor-section-hint">{profileArtUrl(background).split('/').pop()?.slice(0, 24)}</span>
      </div>
      <div className="bg-grid">
        {PROFILE_ART_LIST.map((art, i) => (
          <button
            key={art.name}
            type="button"
            className={`bg-choice ${background === art.name ? 'active' : ''}`}
            style={{ backgroundImage: `url("${art.url}")` }}
            onClick={() => {
              setBackground(art.name)
              setBgTouched(true)
            }}
            title={`Backdrop ${i + 1}`}
          >
            {background === art.name && (
              <span className="bg-choice-check">
                <Check size={13} />
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="editor-kids-row">
        <div>
          <div className="setting-title">Kids profile</div>
          <div className="setting-desc">Marks this profile for younger viewers. You can still switch it off any time.</div>
        </div>
        <Toggle checked={kids} onChange={setKids} label="Kids profile" />
      </div>
    </Modal>
  )
}
