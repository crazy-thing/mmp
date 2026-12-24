import type { AdminInviteLink, AdminList } from '@mmp/schema';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../api';
import { notify } from './Toast';
import { CardButton, TextInput } from './ui';

const day = (iso: string) => new Date(iso).toLocaleDateString();

function Row({ name, badge, badgeClass, detail, children }: { name: string; badge: string; badgeClass: string; detail: string; children?: ReactNode }) {
  return (
    <div className="flex h-[70px] items-center rounded-[15px] bg-mm-surface px-[16px]">
      <span className="flex size-[40px] shrink-0 items-center justify-center rounded-full border-2 border-white/30 bg-black/60 text-[18px] font-bold">
        {name.charAt(0).toUpperCase()}
      </span>
      <span className="ml-[14px] max-w-[420px] truncate text-[20px] font-semibold">{name}</span>
      <span className={`ml-[14px] flex h-[20px] items-center rounded-[5px] px-[10px] text-[15px] font-semibold leading-none ${badgeClass}`}>{badge}</span>
      <span className="ml-[14px] text-[16px] text-mm-muted">{detail}</span>
      <div className="ml-auto flex gap-[9px]">{children}</div>
    </div>
  );
}

/** Who can sign in to this panel. Only the owner sees this. */
export default function Admins({ publicUrl }: { publicUrl: string }) {
  const [list, setList] = useState<AdminList | null>(null);
  const [username, setUsername] = useState('');
  const [link, setLink] = useState<{ id: string; username: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);

  const load = async () => setList(await api.listAdmins());

  useEffect(() => {
    load().catch((err) => notify(errorMessage(err)));
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** The token goes after the #, which browsers never send, so it stays out of server and proxy logs. */
  const showLink = (invite: AdminInviteLink) =>
    setLink({ id: invite.id, username: invite.username, url: `${publicUrl || window.location.origin}/invite#${invite.token}` });

  const invite = (e: FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    if (name.length < 3) {
      notify('Usernames need at least 3 characters.');
      return;
    }
    void run(async () => {
      showLink(await api.inviteAdmin(name));
      setUsername('');
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!.url);
      notify('Invite link copied', 'success');
    } catch {
      // Browsers only allow copying on https, so leave it selected for Ctrl+C.
      linkInput.current?.select();
      notify('Press Ctrl+C (or ⌘C) to copy the link.');
    }
  };

  const remove = (id: string, name: string) => {
    if (!confirm(`Remove ${name}? They'll be signed out and can't use this panel anymore. Modpacks they worked on stay.`)) return;
    void run(async () => {
      await api.removeAdmin(id);
      notify(`${name} was removed`, 'success');
    });
  };

  const cancel = (id: string, name: string) => {
    if (!confirm(`Cancel the invite for ${name}? Their link will stop working.`)) return;
    void run(async () => {
      await api.cancelInvite(id);
      if (link?.id === id) setLink(null);
    });
  };

  return (
    <>
      <p className="-mt-[10px] mb-[16px] text-[15px] text-mm-muted">
        Admins can do everything in this panel except manage other admins. Each one signs in with their own password.
      </p>

      <div className="flex flex-col gap-[10px]">
        {list?.admins.map((admin) => (
          <Row
            key={admin.id}
            name={admin.username}
            badge={admin.role === 'owner' ? 'Owner' : 'Admin'}
            badgeClass={admin.role === 'owner' ? 'bg-mm-accent' : 'bg-mm-released'}
            detail={`Added ${day(admin.createdAt)}`}
          >
            {admin.role !== 'owner' && (
              <CardButton tone="danger" disabled={busy} onClick={() => remove(admin.id, admin.username)}>
                Remove
              </CardButton>
            )}
          </Row>
        ))}
        {list?.invites.map((pending) => {
          const expired = new Date(pending.expiresAt) <= new Date();
          return (
            <Row
              key={pending.id}
              name={pending.username}
              badge="Invited"
              badgeClass="bg-mm-dev"
              detail={expired ? 'Link expired' : `Link works until ${day(pending.expiresAt)}`}
            >
              <CardButton tone="secondary" disabled={busy} onClick={() => void run(async () => showLink(await api.renewInvite(pending.id)))}>
                New Link
              </CardButton>
              <CardButton tone="danger" disabled={busy} onClick={() => cancel(pending.id, pending.username)}>
                Cancel Invite
              </CardButton>
            </Row>
          );
        })}
      </div>

      {link && (
        <div className="mt-[16px] rounded-[15px] border border-mm-accent p-[16px]">
          <p className="text-[18px] font-semibold leading-[1.3]">Send this link to {link.username}</p>
          <p className="mt-[4px] text-[15px] text-mm-muted">
            They open it and choose their own password. It works once, for 7 days, and it's only shown here now. Anyone with
            the link can use it, so send it privately.
          </p>
          <div className="mt-[12px] flex items-center gap-[9px]">
            <TextInput
              ref={linkInput}
              readOnly
              aria-label="Invite link"
              className="min-w-0 flex-1"
              value={link.url}
              onFocus={(e) => e.target.select()}
            />
            <CardButton tone="primary" onClick={copy}>
              Copy Link
            </CardButton>
            <CardButton tone="secondary" onClick={() => setLink(null)}>
              Done
            </CardButton>
          </div>
        </div>
      )}

      <form onSubmit={invite} className="mt-[20px] flex items-center gap-[9px]">
        <TextInput
          aria-label="Username for the new admin"
          placeholder="Username for the new admin"
          autoComplete="off"
          className="w-[360px]"
          value={username}
          maxLength={32}
          onChange={(e) => setUsername(e.target.value)}
        />
        <CardButton tone="primary" type="submit" disabled={busy || !username.trim()}>
          Add Admin
        </CardButton>
      </form>
    </>
  );
}
