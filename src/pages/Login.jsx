import { useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import LanguageSwitcher from '../components/LanguageSwitcher'

// Returns a translation key (not text), so a message that is already on screen
// changes language immediately when the language is switched.
function friendlyAuthError(error) {
    const message = (error?.message || '').toLowerCase()
    const code = error?.code || ''

    if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
        return 'login.error.invalidCredentials'
    }
    if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
        return 'login.error.emailNotConfirmed'
    }
    if (error?.status === 429 || code === 'over_request_rate_limit' || message.includes('rate limit')) {
        return 'login.error.rateLimit'
    }
    if (
        error?.name === 'AuthRetryableFetchError' ||
        message.includes('failed to fetch') ||
        message.includes('network')
    ) {
        return 'login.error.network'
    }
    return 'login.error.generic'
}

// Messages produced by AuthContext, matched by their exact English wording.
// A message that is not listed here is shown as it is (English).
const AUTH_MESSAGE_KEYS = {
    'We could not load your account details. Please check your connection and try again.':
        'login.error.profileLoad',
    'Your account has not been set up yet. Please contact the shop owner.':
        'login.error.notSetUp',
    'This account has been deactivated. Please contact the shop owner.':
        'login.error.deactivated',
}

function EyeIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    )
}

function EyeOffIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
            <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
    )
}

export default function Login() {
    const { profile, loading, initializing, authMessage, clearAuthMessage } = useAuth()
    const { t } = useLanguage()
    const location = useLocation()

    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState('')

    const redirectTo = location.state?.from?.pathname || '/dashboard'

    // Already logged in with a valid, active profile -> go to the app
    if (!loading && profile) {
        return <Navigate to={redirectTo} replace />
    }

    // First moment of page load, while we check for an existing session
    if (initializing) {
        return (
            <div className="page-loader" role="status" aria-label={t('login.loading')}>
                <span className="spinner spinner-dark" />
            </div>
        )
    }

    const busy = submitting || loading
    const authMessageKey = AUTH_MESSAGE_KEYS[authMessage]
    const shownError = formError
        ? t(formError)
        : authMessageKey
            ? t(authMessageKey)
            : authMessage

    async function handleSubmit(event) {
        event.preventDefault()
        if (busy) return

        clearAuthMessage()
        setFormError('')

        const cleanEmail = email.trim().toLowerCase()
        if (!cleanEmail || !password) {
            setFormError('login.error.missingFields')
            return
        }

        setSubmitting(true)
        try {
            const { error } = await supabase.auth.signInWithPassword({
                email: cleanEmail,
                password,
            })
            if (error) setFormError(friendlyAuthError(error))
            // On success, AuthContext loads the profile and this page redirects automatically.
        } catch (error) {
            setFormError(friendlyAuthError(error))
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="login">
            <aside className="login-brand">
                <div className="brand-mark">
                    <span className="brand-logo">C</span>
                    <span className="brand-name">Clothify</span>
                </div>

                <div className="brand-copy">
                    <h2>{t('login.brandHeadline')}</h2>
                    <ul>
                        <li>{t('login.brandPoint1')}</li>
                        <li>{t('login.brandPoint2')}</li>
                        <li>{t('login.brandPoint3')}</li>
                    </ul>
                </div>

                <p className="brand-footer">Clothify &middot; {t('login.brandFooter')}</p>
            </aside>

            <main className="login-panel">
                <div className="login-card">
                    <div className="login-lang">
                        <LanguageSwitcher />
                    </div>

                    <div className="login-header">
                        <span className="brand-logo brand-logo-small">C</span>
                        <h1>{t('login.welcome')}</h1>
                        <p>{t('login.subtitle')}</p>
                    </div>

                    {shownError && (
                        <div className="alert alert-error" role="alert">
                            {shownError}
                        </div>
                    )}

                    <form onSubmit={handleSubmit} noValidate>
                        <div className="field">
                            <label htmlFor="email">{t('login.email')}</label>
                            <input
                                id="email"
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com"
                                autoComplete="email"
                                autoFocus
                                disabled={busy}
                            />
                        </div>

                        <div className="field">
                            <label htmlFor="password">{t('login.password')}</label>
                            <div className="password-wrap">
                                <input
                                    id="password"
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder={t('login.passwordPlaceholder')}
                                    autoComplete="current-password"
                                    disabled={busy}
                                />
                                <button
                                    type="button"
                                    className="toggle-password"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                                    aria-pressed={showPassword}
                                >
                                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                                </button>
                            </div>
                        </div>

                        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                            {busy ? (
                                <>
                                    <span className="spinner" aria-hidden="true" />
                                    {t('login.signingIn')}
                                </>
                            ) : (
                                t('login.signIn')
                            )}
                        </button>
                    </form>

                    <p className="login-help">
                        {t('login.help')}
                    </p>
                </div>
            </main>
        </div>
    )
}