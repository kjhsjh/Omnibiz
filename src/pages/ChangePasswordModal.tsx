import { useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { Button, Modal, Field, inputClass } from '@/components/ui';
import { Loader2 } from 'lucide-react';

export default function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState(false);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setOk(false);
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get('password') ?? '');
    const confirm = String(fd.get('confirm') ?? '');
    if (password !== confirm) {
      setError('Les mots de passe ne correspondent pas.');
      setBusy(false);
      return;
    }
    const { error: err } = await apiClient.auth.updateUser({ password });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setOk(true);
    setTimeout(() => {
      setOk(false);
      onClose();
    }, 1500);
  };

  return (
    <Modal open={open} onClose={onClose} title="Mon compte — changer mon mot de passe">
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Nouveau mot de passe" required>
          <input name="password" type="password" required minLength={8} className={inputClass} placeholder="8 caractères min." dir="ltr" />
        </Field>
        <Field label="Confirmer le mot de passe" required>
          <input name="confirm" type="password" required minLength={8} className={inputClass} dir="ltr" />
        </Field>
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>
        )}
        {ok && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            Mot de passe modifié.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Enregistrer
          </Button>
        </div>
      </form>
    </Modal>
  );
}
