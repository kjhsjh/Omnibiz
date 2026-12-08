import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Globe2, ShieldCheck, Loader2 } from 'lucide-react';
import { apiClient } from '../lib/api-client';
import { Button, inputClass } from '../components/ui';
import { useT } from '../lib/i18n-hooks';
import { useAuth } from '../lib/auth';

export default function AuthPage({ mode }: { mode: 'signin' | 'signup' }) {
  const t = useT();
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { data, error: err } = await apiClient.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName, locale: 'fr' } },
        });
        if (err) {
          setError(err.message.includes('already') ? t('auth.errorEmailTaken') : err.message);
          return;
        }
        if (!data.session) {
          setNotice('Compte créé. Vérifiez votre e-mail pour confirmer votre adresse, puis connectez-vous.');
          return;
        }
        const user = data.user;
        if (!user) throw new Error('Le compte a été créé, mais la session utilisateur est introuvable.');
        const { error: profileError } = await apiClient.from('profiles').upsert({
          id: user.id,
          email,
          full_name: fullName,
          locale: 'fr',
        });
        if (profileError) throw profileError;
      } else {
        const { data: signInData, error: err } = await apiClient.auth.signInWithPassword({ email, password });
        if (err) {
          setError(err.message);
          return;
        }
        if (signInData.user) {
          const { data: existingProfile, error: lookupError } = await apiClient
            .from('profiles')
            .select('id')
            .eq('id', signInData.user.id)
            .maybeSingle();
          if (lookupError) throw lookupError;
          if (!existingProfile) {
            const { error: profileError } = await apiClient.from('profiles').upsert({
              id: signInData.user.id,
              email: signInData.user.email ?? email,
              full_name: String(signInData.user.user_metadata?.full_name ?? ''),
              locale: 'fr',
            });
            if (profileError) throw profileError;
          }
        }
      }
      const { error: bootstrapError } = await apiClient.rpc('bootstrap_super_admin');
      if (bootstrapError) throw bootstrapError;
      await refresh();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur inattendue est survenue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Left panel */}
      <div className="relative hidden w-1/2 overflow-hidden bg-blue-950 lg:block">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-blue-600/30 blur-3xl" />
        <div className="absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-2 text-white">
            <Globe2 className="h-8 w-8" />
            <span className="text-2xl font-bold">{t('app.name')}</span>
          </div>
          <div>
            <h2 className="max-w-md text-3xl font-bold leading-tight text-white">{t('app.tagline')}</h2>
            <p className="mt-4 max-w-md text-blue-200">{t('auth.subtitle')}</p>
            <div className="mt-10 space-y-4">
              {[
                { icon: Building2, text: 'Commerces, restaurants, écoles, spas...' },
                { icon: ShieldCheck, text: 'Données strictement isolées par entreprise' },
                { icon: Globe2, text: 'Français, العربية, English' },
              ].map(({ icon: Icon, text }) => (
                <div key={text} className="flex items-center gap-3 text-blue-100">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <span className="text-sm">{text}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-blue-300">© 2026 {t('app.name')}</p>
        </div>
      </div>

      {/* Right panel */}
      <div className="flex w-full items-center justify-center px-4 lg:w-1/2">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <Globe2 className="h-7 w-7 text-blue-600" />
            <span className="text-xl font-bold text-slate-900 dark:text-white">{t('app.name')}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {mode === 'signin' ? t('auth.signin') : t('auth.signup')}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('auth.subtitle')}</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  {t('auth.name')}
                </label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className={inputClass}
                  placeholder="Jean Dupont"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                {t('auth.email')}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className={inputClass}
                placeholder="vous@exemple.com"
                dir="ltr"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                {t('auth.password')}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                className={inputClass}
                placeholder="••••••••"
                dir="ltr"
              />
            </div>

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                {notice}
              </p>
            )}

            <Button type="submit" disabled={busy} className="w-full">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'signin' ? t('auth.signin') : t('auth.signup')}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {mode === 'signin' ? t('auth.noAccount') : t('auth.hasAccount')}{' '}
            <Link
              to={mode === 'signin' ? '/signup' : '/signin'}
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              {mode === 'signin' ? t('auth.signup') : t('auth.signin')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
