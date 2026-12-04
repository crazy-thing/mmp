import type { AdminPack, AdminRelease, ChannelName } from '@mmp/schema';
import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { Eye, EyeOff } from 'lucide-react';
import { api, errorMessage, mediaUrl } from '../api';
import PackSidebar from '../components/PackSidebar';
import Shell from '../components/Shell';
import { notify } from '../components/Toast';
import { ChangelogListItem, importLabel, majorStyle, releaseTitle } from '../components/ReleaseCards';
import { usePolling, useRefreshOnFocus } from '../hooks';
import { usePacks } from '../packs';

const parseVersion = (name: string) => {
  const match = name.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)] : [0, 0, 0];
};

/** Newest version number first; the release on Current always on top. */
function sortReleases(releases: AdminRelease[], pack: AdminPack | null): AdminRelease[] {
  const sorted = [...releases].sort((a, b) => {
    const va = parseVersion(a.name);
    const vb = parseVersion(b.name);
    for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return vb[i]! - va[i]!;
    return b.createdAt.localeCompare(a.createdAt);
  });
  const current = sorted.findIndex((r) => r.id === pack?.channels.stable);
  if (current > 0) sorted.unshift(...sorted.splice(current, 1));
  return sorted;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default function Versions() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { packs, loaded, refresh } = usePacks();
  const pack = packs.find((p) => p.id === id) ?? null;
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [fetched, setFetched] = useState(false);
  const selectedId = params.get('selected');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setReleases(await api.listReleases(id));
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setFetched(true);
    }
  }, [id]);

  useEffect(() => {
    setFetched(false);
    void load();
  }, [load]);
  useRefreshOnFocus(load);
  usePolling(releases.some((r) => r.status === 'importing'), 1500, load);

  const sorted = sortReleases(releases, pack);
  const selected = sorted.find((r) => r.id === selectedId) ?? sorted[0] ?? null;

  if (loaded && !pack) return <Navigate to="/" replace />;

  const select = (release: AdminRelease) => setParams({ selected: release.id }, { replace: true });

  const setChannel = async (release: AdminRelease, channel: ChannelName, on: boolean) => {
    if (!pack) return;
    if (on && release.status !== 'ready') {
      notify('A version can be published once its import has finished and no files are missing.');
      return;
    }
    try {
      await api.setChannel(pack.id, channel, on ? release.id : null);
      await Promise.all([refresh(), load()]);
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const toggleVisible = async (release: AdminRelease) => {
    try {
      const updated = await api.updateRelease(release.id, { changelogVisible: !release.changelogVisible });
      setReleases((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const sidebar = (
    <PackSidebar
      activeId={id ?? null}
      actions={{
        left: { label: 'Go Back', tone: 'secondary', onClick: () => navigate(`/packs/${id}`) },
        right: { label: 'Add Version', tone: 'primary', onClick: () => navigate(`/packs/${id}/versions/new`) },
      }}
    />
  );

  return (
    <Shell sidebar={sidebar}>
      {fetched && sorted.length === 0 ? (
        <div className="flex size-full flex-col items-center justify-center gap-[16px] text-[20px] text-[#6b6b6b]">
          <p>No versions yet.</p>
          <button
            type="button"
            className="h-[37px] rounded-[10px] bg-mm-accent px-[20px] font-semibold text-white"
            onClick={() => navigate(`/packs/${id}/versions/new`)}
          >
            Add the first version
          </button>
        </div>
      ) : (
        <>
          {pack && selected && (
            <VersionDetail
              release={selected}
              pack={pack}
              onToggleVisible={() => toggleVisible(selected)}
              onChannel={(channel, on) => setChannel(selected, channel, on)}
              onEdit={() => navigate(`/packs/${id}/versions/${selected.id}`)}
            />
          )}

          {/* Version list */}
          <div className="absolute left-[815px] top-[29px] flex h-[748px] w-[591px] flex-col gap-[16px] overflow-y-auto pb-[4px] [scrollbar-width:none]">
            {sorted.map((release) => (
              <ChangelogListItem
                key={release.id}
                name={release.name}
                displayDate={release.displayDate}
                look={release}
                image={mediaUrl(release.image)}
                selected={selected?.id === release.id}
                dimmed={!release.changelogVisible}
                status={importLabel(release)}
                onClick={() => select(release)}
              />
            ))}
          </div>
        </>
      )}
    </Shell>
  );
}

/** The selected version as a big card: header with eye / Current / Edit Version, then its changelog. */
function VersionDetail({
  release,
  pack,
  onToggleVisible,
  onChannel,
  onEdit,
}: {
  release: AdminRelease;
  pack: AdminPack;
  onToggleVisible: () => void;
  onChannel: (channel: ChannelName, on: boolean) => void;
  onEdit: () => void;
}) {
  const major = release.releaseType === 'major';
  const isCurrent = pack.channels.stable === release.id;
  const isDev = pack.channels.dev === release.id;
  const status = importLabel(release);
  const hasChangelog = release.changelogHtml.replace(/<[^>]*>/g, '').trim() || /<(img|iframe)/.test(release.changelogHtml);

  return (
    <div
      className={`absolute left-[28px] top-[29px] flex h-[748px] w-[729px] flex-col overflow-hidden rounded-[25px] border-[4px] ${
        major ? '' : 'border-[#989898] bg-[#515154]'
      }`}
      style={major ? majorStyle(release) : undefined}
    >
      <div className="flex shrink-0 items-start justify-between px-[17px] pt-[14px]">
        <div className="min-w-0">
          <p className="truncate text-[18px] font-bold leading-[1.15]">{release.name}</p>
          <p className="truncate text-[18px] leading-[1.15]">{release.displayDate}</p>
        </div>
        <div className="flex shrink-0 items-center gap-[10px]">
          <button
            type="button"
            onClick={onToggleVisible}
            title={release.changelogVisible ? 'Changelog shown in the launcher. Click to hide it.' : 'Changelog hidden from the launcher. Click to show it.'}
            aria-label={release.changelogVisible ? 'Hide changelog' : 'Show changelog'}
            className={`flex size-[37px] items-center justify-center rounded-[8px] border-2 border-white bg-black/30 ${release.changelogVisible ? '' : 'opacity-40'}`}
          >
            {release.changelogVisible ? <Eye size={22} strokeWidth={2.5} /> : <EyeOff size={22} strokeWidth={2.5} />}
          </button>
          <ChannelButton
            label="Dev Build"
            activeLabel="Dev Build"
            on={isDev}
            activeClass="bg-mm-dev border-mm-dev"
            title="Only players on the Manage Access list get this version."
            onToggle={(on) => onChannel('dev', on)}
          />
          <ChannelButton
            label="Make Current"
            activeLabel="Current"
            on={isCurrent}
            activeClass="bg-[#00bb29] border-[#00bb29]"
            title="Every player who can see this pack gets this version."
            onToggle={(on) => onChannel('stable', on)}
          />
          <button
            type="button"
            onClick={onEdit}
            className="flex h-[37px] w-[143px] items-center justify-center rounded-[8px] bg-[#83654a] text-[20px] font-medium leading-none hover:brightness-110"
          >
            Edit Version
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-[17px] pb-[24px]">
        <div className="pt-[22px] text-center">
          <p className="text-[40px] font-black uppercase leading-[1.1]">{releaseTitle(release)}</p>
          {major && release.description && <p className="mt-[8px] text-[22px] font-medium leading-[1.2]">{release.description}</p>}
        </div>

        {status && (
          <div className="mt-[20px] rounded-[12px] bg-black/30 px-[16px] py-[12px] text-[17px] leading-[1.3]">
            <p className={`font-semibold ${status.className}`}>{status.text}</p>
            {release.status === 'importing' && <p className="text-mm-muted">{release.importMessage}</p>}
            {release.error && <p className="text-[#ff8a8a]">{release.error}</p>}
            {release.status === 'needs_files' && (
              <button type="button" onClick={onEdit} className="mt-[4px] text-left text-[#ffcf80] underline">
                {release.missing.length} mod{release.missing.length === 1 ? '' : 's'} must be uploaded by hand before this version can be published. Open it to add them →
              </button>
            )}
          </div>
        )}

        {release.status === 'ready' && release.minecraft && (
          <p className="mt-[14px] text-center text-[15px] text-white/60">
            {release.minecraft} · {release.loader?.type} {release.loader?.version ?? ''} · {release.fileCount} files · {formatBytes(release.sizeBytes)}
            {release.cleanInstall && <span className="font-semibold text-[#ff6b6b]"> · Clean install</span>}
          </p>
        )}

        {hasChangelog ? (
          // Sanitised by the server when saved.
          <div className="changelog changelog-panel mt-[10px] text-left" dangerouslySetInnerHTML={{ __html: release.changelogHtml }} />
        ) : (
          <p className="pt-[160px] text-center text-[20px] text-white/40">No changelog for this version.</p>
        )}
      </div>
    </div>
  );
}

function ChannelButton({
  label,
  activeLabel,
  on,
  activeClass,
  title,
  onToggle,
}: {
  label: string;
  activeLabel: string;
  on: boolean;
  activeClass: string;
  title: string;
  onToggle: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      title={`${title} ${on ? 'Click to take it off.' : 'Click to publish.'}`}
      onClick={() => onToggle(!on)}
      className={`flex h-[37px] min-w-[120px] items-center justify-center whitespace-nowrap rounded-[8px] border-2 px-[12px] text-[20px] font-medium leading-none transition ${
        on ? `${activeClass} text-white` : 'border-white bg-black/20 text-white hover:bg-white/10'
      }`}
    >
      {on ? activeLabel : label}
    </button>
  );
}
