import type { LegacyImportStatus, LegacyPreview } from '@mmp/schema';
import { useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../api';
import { usePolling } from '../hooks';
import { usePacks } from '../packs';
import { notify } from './Toast';
import { CardButton, Checkbox, StatusBadge, TextInput, pickFiles } from './ui';

const formatSize = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

function Option({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-[10px] text-[17px] text-[#ccc]">
      <Checkbox label={children} checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-[15px] leading-[1.3] text-mm-muted">{children}</p>;

/** Progress while the server works, then what happened. Survives leaving the page. */
function Progress({ status, onStop, onAgain }: { status: LegacyImportStatus; onStop: () => void; onAgain: () => void }) {
  const running = status.state === 'running';
  const title = { idle: '', running: 'Importing', finished: 'Import Finished', stopped: 'Import Stopped', failed: 'Import Interrupted' }[status.state];
  const percent = status.total > 0 ? Math.round((status.done / status.total) * 100) : running ? 0 : 100;
  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex items-end justify-between text-[20px] font-semibold leading-none">
        <span className={status.state === 'failed' ? 'text-[#ff6161]' : ''}>{title}</span>
        <span className="text-[17px] text-mm-muted">
          {status.done} of {status.total} versions
        </span>
      </div>
      <div className="h-[8px] overflow-hidden rounded-full bg-mm-chip">
        <div className="h-full bg-mm-accent transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
      {status.message && <p className="truncate text-[17px]">{status.message}</p>}
      <p className="text-[17px] text-[#ccc]">
        {status.ready} ready · {status.needsFiles} need files · {status.failed} failed · {status.skipped} already here
        {status.zips > 0 ? ` (${status.zips} got their zip)` : ''}
      </p>
      {status.warnings.length > 0 && (
        <ul className="max-h-[200px] list-disc overflow-y-auto rounded-[10px] bg-mm-surface py-[12px] pl-[32px] pr-[14px] text-[15px] leading-[1.4] text-[#ffb957]">
          {status.warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
      {running ? (
        <CardButton tone="secondary" onClick={onStop}>
          Stop
        </CardButton>
      ) : (
        <CardButton tone="primary" onClick={onAgain}>
          Import Again
        </CardButton>
      )}
    </div>
  );
}

/** Uploads a v4 database, lets the admin choose packs, and follows the import. */
export default function LegacyImport({ hasCurseforgeApiKey }: { hasCurseforgeApiKey: boolean }) {
  const { refresh } = usePacks();
  const [status, setStatus] = useState<LegacyImportStatus | null>(null);
  const [upload, setUpload] = useState<{ id: string; preview: LegacyPreview } | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [sourceUrl, setSourceUrl] = useState('');
  const [currentOnly, setCurrentOnly] = useState(false);
  const [usernames, setUsernames] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const poll = async () => {
    const next = await api.legacyImportStatus();
    if (status?.state === 'running' && next.state !== 'running') void refresh();
    setStatus(next);
  };
  useEffect(() => {
    poll().catch((err) => notify(errorMessage(err)));
  }, []);
  usePolling(status?.state === 'running', 1000, () => poll().catch(() => {}));

  const choose = async () => {
    const [file] = await pickFiles('.db,.sqlite,.sqlite3');
    if (!file) return;
    setBusy('Reading…');
    try {
      const id = await api.uploadFile(file);
      const preview = await api.previewLegacyImport(id);
      setUpload({ id, preview });
      // Packs already here start unticked, unless they may be left over from an earlier import.
      const resuming = status !== null && status.state !== 'idle';
      setChosen(new Set(preview.packs.filter((p) => p.newVersions + p.newZips > 0 && (!p.exists || resuming)).map((p) => p.id)));
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const start = async () => {
    if (!upload) return;
    setBusy('Connecting…');
    try {
      const next = await api.startLegacyImport({
        uploadId: upload.id,
        sourceUrl: sourceUrl.trim(),
        packIds: [...chosen],
        currentOnly,
        usernames: usernames && upload.preview.usernames > 0,
      });
      setUpload(null);
      setStatus(next);
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const stop = () => {
    api.stopLegacyImport().then(setStatus).catch((err) => notify(errorMessage(err)));
  };

  if (!status) return null;

  if (!upload) {
    if (status.state !== 'idle') return <Progress status={status} onStop={stop} onAgain={() => void choose()} />;
    return (
      <div className="flex items-center justify-between gap-[24px]">
        <Note>
          Brings over modpacks, versions, changelogs and images from MMP v4. Choose the SQLite file made from its MongoDB. The old
          server must still be running, because the zips and images are downloaded from it.
        </Note>
        <CardButton tone="primary" className="shrink-0" onClick={() => void choose()} disabled={!!busy}>
          {busy ?? 'Import'}
        </CardButton>
      </div>
    );
  }

  const { preview } = upload;
  const picked = preview.packs.filter((p) => chosen.has(p.id));
  const size = picked.reduce((sum, p) => sum + (currentOnly ? p.newCurrentBytes : p.newBytes), 0);
  const count = picked.reduce((sum, p) => sum + (currentOnly ? p.newCurrent : p.newVersions), 0);
  const zips = picked.reduce((sum, p) => sum + (currentOnly ? p.newCurrentZips : p.newZips), 0);
  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-[6px]">
        {preview.packs.map((pack) => (
          <label key={pack.id} className="flex h-[46px] cursor-pointer items-center gap-[14px] rounded-[10px] bg-mm-surface px-[14px] text-[18px]">
            <Checkbox label={pack.name} checked={chosen.has(pack.id)} onChange={(on) => toggle(pack.id, on)} />
            <span className="min-w-0 flex-1 truncate font-semibold">{pack.name}</span>
            {pack.exists && <span className="text-[15px] text-[#ffb957]">{['Already here', pack.newVersions > 0 && `${pack.newVersions} to add`, pack.newZips > 0 && `${pack.newZips} missing their zip`].filter(Boolean).join(', ')}</span>}
            <span className="w-[250px] truncate text-right text-[15px] text-mm-muted">
              {pack.versions} {pack.versions === 1 ? 'version' : 'versions'}
              {pack.currentVersion ? `, current ${pack.currentVersion}` : ''}
            </span>
            <span className="w-[80px] text-right text-[15px] text-mm-muted">{pack.newBytes > 0 ? formatSize(pack.newBytes) : '-'}</span>
            <span className="flex w-[90px] justify-end">
              <StatusBadge status={pack.status} />
            </span>
          </label>
        ))}
      </div>

      <label className="flex flex-col">
        <span className="text-[20px] font-semibold leading-none">Old Server Address</span>
        <TextInput className="mt-[10px] w-full" value={sourceUrl} placeholder="http://" onChange={(e) => setSourceUrl(e.target.value)} />
        <span className="mt-[6px] text-[15px] leading-[1.3] text-mm-muted">
          The old API, usually on port 10000. Zips and images are downloaded from its /uploads folder.
        </span>
      </label>

      <Option checked={currentOnly} onChange={setCurrentOnly}>
        {"Only import each modpack's current version"}
      </Option>
      {preview.usernames > 0 && (
        <Option checked={usernames} onChange={setUsernames}>
          {`Give the ${preview.usernames} old allowed ${preview.usernames === 1 ? 'username' : 'usernames'} access in Manage Access`}
        </Option>
      )}
      {!hasCurseforgeApiKey && (
        <p className="text-[16px] leading-[1.3] text-[#ffb957]">
          No CurseForge API key is saved. Versions exported from CurseForge will fail until you add one above and save.
        </p>
      )}

      <div className="flex items-center gap-[14px]">
        <CardButton tone="secondary" onClick={() => setUpload(null)} disabled={!!busy}>
          Cancel
        </CardButton>
        <CardButton tone="primary" onClick={() => void start()} disabled={!!busy || picked.length === 0 || !sourceUrl.trim()}>
          {busy ?? 'Start Import'}
        </CardButton>
        <span className="text-[17px] text-[#ccc]">
          {picked.length} {picked.length === 1 ? 'modpack' : 'modpacks'}, {count} {count === 1 ? 'version' : 'versions'}
          {zips > 0 ? `, ${zips} original ${zips === 1 ? 'zip' : 'zips'}` : ''}
          {size > 0 ? `, about ${formatSize(size)} to download` : ''}
        </span>
      </div>
    </div>
  );
}
