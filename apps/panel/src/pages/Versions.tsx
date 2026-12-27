import type { AdminPack, AdminRelease, ChannelName } from '@mmp/schema';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, errorMessage, mediaUrl } from '../api';
import PackSidebar from '../components/PackSidebar';
import Shell from '../components/Shell';
import { notify } from '../components/Toast';
import { ChangelogListItem, importLabel, majorStyle, releaseTitle } from '../components/ReleaseCards';
import { usePolling, useRefreshOnFocus } from '../hooks';
import { usePacks } from '../packs';
import { sortByDateDesc } from '../release-date';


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

  const sorted = sortByDateDesc(releases);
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
                current={pack?.channels.stable === release.id}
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
  const status = importLabel(release);
  const hasChangelog = release.changelogHtml.replace(/<[^>]*>/g, '').trim() || /<(img|iframe)/.test(release.changelogHtml);

  // Figma ("API Dashboard - Versions - Minor/Major") measures from the outer edge of a 5px
  // border, so every position below is Figma's minus 5.
  return (
    <div
      className={`absolute left-[28px] top-[29px] h-[748px] w-[729px] overflow-hidden border-[5px] backdrop-blur-[50px] ${
        major ? 'rounded-[25px]' : 'rounded-[20px] border-[#989898] bg-[#ffffff40]'
      }`}
      style={major ? majorStyle(release) : undefined}
    >
      <div className="absolute inset-0 overflow-y-auto pb-[32px] pl-[14px] pr-[15px] pt-[9px]">
        <p className="truncate pl-[2px] pr-[380px] text-[18px] font-black leading-[1.2]">{release.name}</p>
        <p className="truncate pl-[2px] pr-[380px] text-[18px] font-medium leading-[1.2]">{release.displayDate}</p>

        <div className="mt-[53px] text-center">
          <p className="text-[45px] font-black uppercase leading-none">{releaseTitle(release)}</p>
          {major && release.description && <p className="mt-[10px] text-[22px] font-medium leading-none">{release.description}</p>}
        </div>

        {status && (
          <div className="mt-[24px] rounded-[12px] bg-black/30 px-[16px] py-[12px] text-[17px] leading-[1.3]">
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

        {hasChangelog ? (
          // Sanitised by the server when saved.
          <div className="changelog changelog-panel mt-[24px] text-left" dangerouslySetInnerHTML={{ __html: release.changelogHtml }} />
        ) : (
          <p className="pt-[160px] text-center text-[20px] text-white/40">No changelog for this version.</p>
        )}

      </div>

      {/* Not in Figma: what the version contains, behind an info button pinned to the bottom right. */}
      {release.status === 'ready' && release.minecraft && (
        <InfoTip>
          <p className="whitespace-nowrap">Minecraft {release.minecraft}</p>
          <p className="whitespace-nowrap capitalize">
            {release.loader?.type} {release.loader?.version ?? ''}
          </p>
          <p className="whitespace-nowrap">
            {release.fileCount} files · {formatBytes(release.sizeBytes)}
          </p>
          {release.cleanInstall && <p className="whitespace-nowrap font-semibold text-[#ff6b6b]">Clean install</p>}
        </InfoTip>
      )}

      {/* Buttons stay put while the changelog scrolls. Figma: 38px tall, 13px apart, 22px from the right edge. */}
      <div className="absolute right-[17px] top-[7px] flex items-center gap-[13px]">
        <button
          type="button"
          onClick={onToggleVisible}
          title={release.changelogVisible ? 'Changelog shown in the launcher. Click to hide it.' : 'Changelog hidden from the launcher. Click to show it.'}
          aria-label={release.changelogVisible ? 'Hide changelog' : 'Show changelog'}
          className={`size-[38px] transition hover:brightness-125 ${release.changelogVisible ? '' : 'opacity-40'}`}
        >
          <img src="/ui/head-eye-38.svg" alt="" width={38} height={38} className="max-w-none" />
        </button>
        <ChannelButton
          label="Make Current"
          activeLabel="Current"
          on={isCurrent}
          activeClass="bg-[#00c12a]"
          title="Every player who can see this pack gets this version."
          onToggle={(on) => onChannel('stable', on)}
        />
        <button
          type="button"
          onClick={onEdit}
          className="flex h-[38px] w-[143px] items-center justify-center rounded-[10px] bg-[#8a6a4d] text-[20px] font-medium leading-none shadow-[0_0_75px_0_#0000004d] backdrop-blur-[50px] hover:brightness-110"
        >
          Edit Version
        </button>
      </div>
    </div>
  );
}

/** Figma: off is #282a2e with a 2px white outline, on is filled (Current #00c12a). */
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
      className={`flex h-[38px] w-[143px] items-center justify-center whitespace-nowrap rounded-[10px] text-[20px] font-medium leading-none transition ${
        on ? `${activeClass} text-white shadow-[0_0_75px_0_#0000004d]` : 'border-2 border-white bg-mm-chip text-white hover:brightness-125'
      }`}
    >
      {on ? activeLabel : label}
    </button>
  );
}

/** Small "i" button; its tooltip opens on hover, and a click pins it open until you click elsewhere. */
function InfoTip({ children }: { children: ReactNode }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pinned) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPinned(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [pinned]);

  const open = hover || pinned;
  return (
    <div ref={ref} className="absolute bottom-[14px] right-[14px] z-10" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {open && (
        <div
          role="tooltip"
          className="absolute bottom-[calc(100%+10px)] right-0 flex flex-col gap-[4px] rounded-[12px] border-2 border-white/15 bg-[#0e0e12e6] px-[14px] py-[10px] text-[16px] leading-[1.2] text-white/80 shadow-[0_0_30px_0_#0000004d] backdrop-blur-[50px]"
        >
          {children}
        </div>
      )}
      <button
        type="button"
        aria-label="Version info"
        aria-expanded={open}
        onClick={() => setPinned((p) => !p)}
        className={`flex size-[30px] items-center justify-center rounded-full border-2 font-serif text-[17px] font-bold italic leading-none transition ${
          open ? 'border-white bg-white/20 text-white' : 'border-white/50 bg-black/20 text-white/70 hover:border-white hover:text-white'
        }`}
      >
        i
      </button>
    </div>
  );
}
