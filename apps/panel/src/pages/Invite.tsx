import type { InviteInfo } from '@mmp/schema';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { AuthCard, AuthError, AuthField, AuthSubmit } from '../components/AuthCard';

/** Where an invite link leads: a new admin chooses their password. The token is after the # in the address. */
export default function Invite() {
  const { status, user, refresh, signOut } = useAuth();
  const token = useLocation().hash.slice(1);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('This invite link is incomplete. Copy the whole link and try again.');
      return;
    }
    setError(null);
    api.checkInvite(token).then(setInvite, (err) => setError(errorMessage(err)));
  }, [token]);

  if (status === 'loading') return null;
  if (status === 'signed-in' && accepted) return <Navigate to="/" replace />;

  // Mostly the owner trying the link out, which would use it up and switch their account.
  if (status === 'signed-in') {
    return (
      <AuthCard
        heading="You're already signed in"
        subheading={`This invite is for someone else. You're signed in as ${user?.username}.`}
        onSubmit={(e) => {
          e.preventDefault();
          void signOut();
        }}
      >
        <AuthSubmit text="Sign out and use this invite" />
      </AuthCard>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      setError('The password needs at least 10 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.acceptInvite(token, password);
      setAccepted(true);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!invite) {
    return (
      <AuthCard heading="Admin invite" subheading={error ? "This link can't be used" : 'Checking your link...'} onSubmit={(e) => e.preventDefault()}>
        {error && <AuthError>{error}</AuthError>}
      </AuthCard>
    );
  }

  return (
    <AuthCard
      heading={`Welcome, ${invite.username}`}
      subheading={`You've been invited to help run ${invite.communityName}. Choose a password to sign in with.`}
      onSubmit={submit}
    >
      {/* Read-only, so password managers save the right name. */}
      <AuthField label="Username" value={invite.username} onChange={() => {}} autoComplete="username" readOnly />
      <AuthField label="Password (10+ characters)" value={password} onChange={setPassword} type="password" autoComplete="new-password" />
      <AuthField label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} type="password" autoComplete="new-password" />
      {error && <AuthError>{error}</AuthError>}
      <AuthSubmit text={busy ? 'Creating...' : 'Create account'} disabled={busy} />
    </AuthCard>
  );
}
