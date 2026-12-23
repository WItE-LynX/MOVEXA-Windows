import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  Globe,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Shield,
  Sparkles,
  User
} from 'lucide-react'
import { AVATARS, Avatar, isArtAvatar } from '../components/Avatar'
import { BrandMark } from '../components/Logo'
import { useApp, notifySourcesChanged } from '../store/app'
import { clamp } from '@shared/util'

const STEP_TITLES = ['Welcome', 'Profile', 'Sources']

export function Onboarding(): React.JSX.Element {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const stepParam = params.get('step') || '0'
  const initialStep = clamp(parseInt(stepParam, 10) || 0, 0, 2)
  const [step, setStep] = useState(initialStep)
  // Deep links like #/onboarding?step=1 update the hash without remounting.
  useEffect(() => {
    setStep(clamp(parseInt(stepParam, 10) || 0, 0, 2))
  }, [stepParam])
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState('letter')
  const [nameTouched, setNameTouched] = useState(false)

  const profiles = useApp((s) => s.profiles)
  const activeProfileId = useApp((s) => s.activeProfileId)
  const updateSettings = useApp((s) => s.updateSettings)
  const reloadProfiles = useApp((s) => s.reloadProfiles)
  const installed = useApp((s) => s.installed)
  const reloadInstalled = useApp((s) => s.reloadInstalled)
  const repo = useApp((s) => s.repo)
  const repoLoading = useApp((s) => s.repoLoading)
  const refreshRepo = useApp((s) => s.refreshRepo)
  const toast = useApp((s) => s.toast)

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0]

  useEffect(() => {
    if (activeProfile && !nameTouched) {
      setName(activeProfile.name)
      setAvatar(activeProfile.avatar)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProfile?.id])

  const backgroundFor = (avatarKey: string): string | undefined =>
    isArtAvatar(avatarKey) ? `profile_${avatarKey.slice(4)}.webp` : undefined

  const finish = async (): Promise<void> => {
    // Persist profile edits from step 2 if the user made any.
    if (activeProfile && name.trim() && (name.trim() !== activeProfile.name || avatar !== activeProfile.avatar)) {
      try {
        const bg = backgroundFor(avatar)
        await window.movexa.profiles.update(activeProfile.id, {
          name: name.trim(),
          avatar,
          ...(bg ? { background: bg } : {})
        })
        await reloadProfiles()
      } catch {
        /* non-fatal */
      }
    }
    await updateSettings({ onboardingDone: true })
    navigate('/home', { replace: true })
  }

  const next = async (): Promise<void> => {
    if (step === 1 && activeProfile) {
      const clean = name.trim() || activeProfile.name
      const patch: { name?: string; avatar?: string; background?: string } = {}
      if (clean !== activeProfile.name) patch.name = clean
      if (avatar !== activeProfile.avatar) {
        patch.avatar = avatar
        const bg = backgroundFor(avatar)
        if (bg) patch.background = bg
      }
      if (Object.keys(patch).length > 0) {
        try {
          await window.movexa.profiles.update(activeProfile.id, patch)
          await reloadProfiles()
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Could not update profile', 'error')
        }
      }
    }
    if (step >= 2) {
      await finish()
      return
    }
    setStep(step + 1)
  }

  return (
    <div className="onboarding">
      <div className="onboarding-orb onboarding-orb-a" />
      <div className="onboarding-orb onboarding-orb-b" />

      <div className="onboarding-brand-row">
        <BrandMark size={40} />
        <div>
          <div className="onboarding-word">MOVEXA</div>
          <div className="onboarding-tag">Your Gateway to Endless Fantasies</div>
        </div>
      </div>

      <div className="onboarding-card">
        <aside className="onboarding-side">
          <div className="onboarding-side-mark">
            <BrandMark size={58} />
          </div>
          <h2 className="onboarding-side-title">A frosted, fast desktop gateway for anime, movies and series.</h2>
          <p className="onboarding-side-desc">
            Built for Windows — owned entirely by you. No accounts, no telemetry, no bundled providers.
          </p>
          <div className="onboarding-points">
            <div className="onboarding-point">
              <span className="op-icon">
                <Radio size={15} />
              </span>
              <span>
                <strong>Bring your own sources.</strong>
                Providers are fetched from a manifest, checksum-verified and installed as plain JS.
              </span>
            </div>
            <div className="onboarding-point">
              <span className="op-icon">
                <User size={15} />
              </span>
              <span>
                <strong>Local profiles.</strong>
                No sign-ins. Library, history and progress stay on this PC.
              </span>
            </div>
            <div className="onboarding-point">
              <span className="op-icon">
                <Play size={15} />
              </span>
              <span>
                <strong>Built to binge.</strong>
                HLS playback, subtitle styling, resume-watching, next episode and external players.
              </span>
            </div>
          </div>
          <div className="onboarding-side-foot">MOVEXA for Windows · v0.1.0 · GPL-3.0-or-later</div>
        </aside>

        <div className="onboarding-panel">
          <div className="onboarding-steps">
            {STEP_TITLES.map((t, i) => (
              <div key={t} className={`ob-step ${i === step ? 'active' : i < step ? 'done' : ''}`}>
                <span className="ob-step-dot">{i < step ? <Check size={12} /> : i + 1}</span>
                <span className="ob-step-label">{t}</span>
                {i < STEP_TITLES.length - 1 && <span className="ob-step-line" />}
              </div>
            ))}
          </div>

          <div className="onboarding-panel-body" key={step}>
            {step === 0 && (
              <div className="ob-content">
                <span className="eyebrow">
                  <Sparkles size={14} /> Welcome
                </span>
                <h1 className="ob-title">
                  A cleaner way to <span className="grad-text">watch everything.</span>
                </h1>
                <p className="ob-lead">
                  MOVEXA is a desktop media gateway. It ships with <strong>zero bundled providers</strong> — instead
                  you connect it to a provider repository you trust, and MOVEXA verifies and installs the sources for
                  you.
                </p>
                <div className="ob-cards">
                  <div className="ob-mini-card">
                    <Shield size={18} />
                    <div>
                      <strong>Verified sources</strong>
                      <span>Every provider is pinned to a SHA-256 checksum before it ever runs.</span>
                    </div>
                  </div>
                  <div className="ob-mini-card">
                    <Globe size={18} />
                    <div>
                      <strong>Nothing phones home</strong>
                      <span>No accounts, no telemetry. Your library lives in a JSON folder on your PC.</span>
                    </div>
                  </div>
                </div>
                <div className="ob-actions">
                  <button className="btn btn-primary btn-lg" onClick={() => setStep(1)}>
                    Get started <ArrowRight size={18} />
                  </button>
                  <button className="btn btn-ghost btn-lg" onClick={() => void finish()}>
                    Skip setup
                  </button>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="ob-content">
                <span className="eyebrow">
                  <User size={14} /> Your profile
                </span>
                <h1 className="ob-title">
                  Who&apos;s <span className="grad-text">watching?</span>
                </h1>
                <p className="ob-lead">
                  Profiles keep My List, Continue Watching and history separate. Everything is stored locally on this
                  computer.
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 18 }}>
                  <Avatar avatar={avatar} name={name || 'Profile'} size={54} glow />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label className="field-label" htmlFor="ob-name">
                      Profile name
                    </label>
                    <input
                      id="ob-name"
                      className="text-input text-input-lg"
                      value={name}
                      maxLength={28}
                      placeholder="Lynx"
                      onChange={(e) => {
                        setName(e.target.value)
                        setNameTouched(true)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void next()
                      }}
                      autoFocus
                    />
                  </div>
                </div>
                <div className="editor-section-label">
                  <span className="field-label">Pick an avatar</span>
                  <span className="editor-section-hint">{AVATARS.length} choices · artwork doubles as profile backdrop</span>
                </div>
                <div className="avatar-grid">
                  {AVATARS.map((a) => (
                    <button
                      key={a.key}
                      className={`avatar-choice ${avatar === a.key ? 'active' : ''}`}
                      onClick={() => {
                        setAvatar(a.key)
                        setNameTouched(true)
                      }}
                      title={a.label}
                      type="button"
                    >
                      <Avatar avatar={a.key} size={46} glow={avatar === a.key} />
                      <span>{a.label.replace(/^Artwork\s+/, '')}</span>
                    </button>
                  ))}
                </div>
                <div className="ob-actions">
                  <button className="btn btn-ghost btn-lg" onClick={() => setStep(0)}>
                    <ArrowLeft size={18} /> Back
                  </button>
                  <button className="btn btn-primary btn-lg" onClick={() => void next()}>
                    Continue <ArrowRight size={18} />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <SourcesStep
                onBack={() => setStep(1)}
                onFinish={() => void finish()}
                installed={installed}
                reloadInstalled={async () => {
                  notifySourcesChanged()
                  await reloadInstalled()
                }}
                repo={repo}
                repoLoading={repoLoading}
                refreshRepo={refreshRepo}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface SourcesStepProps {
  onBack: () => void
  onFinish: () => void
  installed: ReturnType<typeof useApp.getState>['installed']
  reloadInstalled: () => Promise<void>
  repo: ReturnType<typeof useApp.getState>['repo']
  repoLoading: boolean
  refreshRepo: (refresh?: boolean) => Promise<unknown>
}

function SourcesStep({
  onBack,
  onFinish,
  installed,
  reloadInstalled,
  repo,
  repoLoading,
  refreshRepo
}: SourcesStepProps): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [current, setCurrent] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [doneIds, setDoneIds] = useState<Record<string, boolean>>({})

  const sources = (repo?.manifest?.sources ?? []).filter((s) => !s.nsfw)
  const installedIds = new Set(installed.map((p) => p.id))
  const pending = sources.filter((s) => !installedIds.has(s.id))

  const installAll = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setErrors({})
    for (const src of pending) {
      setCurrent(src.name)
      try {
        await window.movexa.sources.install(src.id)
        setDoneIds((d) => ({ ...d, [src.id]: true }))
        await reloadInstalled()
      } catch (err) {
        setErrors((e) => ({ ...e, [src.id]: err instanceof Error ? err.message : String(err) }))
      }
    }
    setCurrent('')
    setBusy(false)
  }

  const allInstalled = sources.length > 0 && pending.length === 0

  return (
    <div className="ob-content">
      <span className="eyebrow">
        <Radio size={14} /> Sources
      </span>
      <h1 className="ob-title">
        Bring your <span className="grad-text">own sources.</span>
      </h1>
      <p className="ob-lead">
        MOVEXA pulls its provider list from the official <strong>MOVEXA-PROVIDERS</strong> manifest. Each provider is
        checked against its <code>sha256</code> before it is installed and run in a sandbox.
      </p>

      <div className="ob-repo-card">
        <div className="ob-repo-head">
          <div>
            <div className="ob-repo-name">{repo?.manifest?.name || 'Provider repository'}</div>
            <div className="ob-repo-url">{repo?.repoUrl || 'Loading…'}</div>
          </div>
          <button
            className="icon-btn"
            title="Refresh manifest"
            disabled={repoLoading || busy}
            onClick={() => void refreshRepo(true)}
          >
            <RefreshCw size={16} className={repoLoading ? 'spin' : ''} />
          </button>
        </div>

        {repo?.error && (
          <div className="ob-repo-error">
            <CircleAlert size={16} />
            <span>
              {repo.manifest
                ? `Showing the cached manifest — refresh failed: ${repo.error}`
                : `Could not reach the manifest: ${repo.error}`}
            </span>
          </div>
        )}

        {repoLoading && !repo?.manifest && (
          <div className="ob-source-row">
            <Loader2 size={16} className="spin" /> <span>Fetching manifest…</span>
          </div>
        )}

        <div className="ob-source-list">
          {sources.map((src) => {
            const isInstalled = installedIds.has(src.id) || doneIds[src.id]
            const err = errors[src.id]
            const isCurrent = busy && current === src.name
            return (
              <div className="ob-source-row" key={src.id}>
                <span className={`ob-source-status ${isInstalled ? 'ok' : err ? 'err' : ''}`}>
                  {isInstalled ? (
                    <Check size={14} />
                  ) : isCurrent ? (
                    <Loader2 size={14} className="spin" />
                  ) : err ? (
                    <CircleAlert size={14} />
                  ) : (
                    <span className="dot" />
                  )}
                </span>
                <div className="ob-source-info">
                  <div className="ob-source-name">
                    {src.name}
                    <span className="ob-source-meta">
                      {src.type || 'anime'} · {src.lang || 'en'}
                    </span>
                  </div>
                  <div className="ob-source-desc">{err || src.description || src.domain || src.url}</div>
                </div>
                {isInstalled && <span className="pill pill-success">Installed</span>}
              </div>
            )
          })}
          {!repoLoading && sources.length === 0 && !repo?.error && (
            <div className="ob-source-row">
              <span>No providers found in this manifest.</span>
            </div>
          )}
        </div>
      </div>

      {allInstalled && (
        <div className="ob-all-done">
          <Check size={16} /> All {sources.length} sources are installed and ready.
        </div>
      )}

      <div className="ob-actions">
        <button className="btn btn-ghost btn-lg" onClick={onBack} disabled={busy}>
          <ArrowLeft size={18} /> Back
        </button>
        <div className="ob-actions-right">
          {!allInstalled && sources.length > 0 && (
            <button className="btn btn-primary btn-lg" onClick={() => void installAll()} disabled={busy}>
              {busy ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
              {busy
                ? `Installing ${current || '…'}`
                : `Install ${pending.length === 1 ? pending[0].name : `${pending.length} sources`}`}
            </button>
          )}
          <button
            className={`btn btn-lg ${allInstalled ? 'btn-primary' : 'btn-glass'}`}
            onClick={onFinish}
            disabled={busy}
          >
            {allInstalled ? 'Start watching' : 'Finish'} <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
