import type { AdminPack, AdminRelease } from '@mmp/schema';
import { EllipsisVertical } from 'lucide-react';
import { mediaUrl } from '../api';
import { ChangelogListItem } from './ReleaseCards';

const SCALE = 1431 / 1920;

function formatSize(bytes: number): string {
  if (bytes <= 0) return '—';
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * The pack as players will see it in the launcher (Figma: "Launcher - Single Modpack Mode - Play"),
 * drawn at 1920×1080 and scaled into the main panel. Uses the saved pack, the release on the
 * Current channel and the changelogs players can see. Per-player stats and screenshots are placeholders.
 */
export default function LauncherPreview({
  pack,
  releases,
}: {
  pack: AdminPack;
  releases: AdminRelease[];
}) {
  const background = mediaUrl(pack.background);
  const banner = mediaUrl(pack.banner);
  const current = releases.find((r) => r.id === pack.channels.stable && r.status === 'ready') ?? null;
  const changelogs = releases.filter((r) => r.status === 'ready' && r.changelogVisible);
  const glass = 'rounded-[25px] bg-[rgba(0,0,0,0.12)] backdrop-blur-[50px]';

  return (
    <div className="relative size-full overflow-hidden">
      <div
        className="absolute left-0 top-0 h-[1080px] w-[1920px] origin-top-left overflow-hidden bg-mm-bg text-white"
        style={{ transform: `scale(${SCALE})` }}
      >
        {background && <img src={background} alt="" className="absolute inset-0 size-full max-w-none object-cover" />}

        {/* Title */}
        <div className="absolute left-[38px] top-[26px] h-[127px] w-[1100px]">
          {banner ? (
            <img src={banner} alt={pack.name} className="size-full max-w-none object-contain object-left" />
          ) : (
            <p className="text-[64px] font-black uppercase leading-none">{pack.name}</p>
          )}
        </div>

        {/* Connection + settings */}
        <div className="absolute right-[100px] top-[28px] flex h-[42px] items-center gap-[14px] rounded-[10px] bg-black/50 px-[20px] backdrop-blur-[50px]">
          <span className="size-[13px] rounded-full bg-[#1ed760]" />
          <span className="text-[20px] font-semibold leading-none">Connected</span>
        </div>
        <img src="/ui/launcher/gear.svg" alt="" width={46} height={46} className="absolute right-[28px] top-[26px] max-w-none" />

        {/* Play bar */}
        <div className={`absolute left-[38px] top-[189px] h-[118px] w-[1844px] ${glass}`}>
          <div
            className={`absolute left-[14px] top-[16px] flex h-[86px] w-[230px] items-center justify-center rounded-[11px] text-[36px] font-black uppercase leading-none shadow-[0_0_12px_rgba(0,0,0,0.25)] ${
              current ? 'bg-[#3eb633]' : 'bg-[#3d3d3d] text-[#9a9a9a]'
            }`}
            title={current ? undefined : 'Nothing is published on Current yet'}
          >
            {current ? 'Play' : 'No Version'}
          </div>
          <div className="absolute left-[312px] top-[33px] flex gap-[56px]">
            <Stat label="Last Played" value="—" />
            <Stat label="Play Time" value="—" />
            <Stat label="Size On Disk" value={current ? formatSize(current.sizeBytes) : '—'} />
            {current && <Stat label="Version" value={current.name} />}
          </div>
          <div className="absolute right-[16px] top-[24px] flex h-[70px] w-[34px] items-center justify-center rounded-[8px] bg-white/80 text-[#333]">
            <EllipsisVertical size={28} strokeWidth={3} />
          </div>
        </div>

        {/* Your Screenshots */}
        <div className={`absolute left-[38px] top-[354px] h-[507px] w-[1155px] ${glass}`}>
          <p className="pt-[14px] text-center text-[20px] font-semibold leading-none">Your Screenshots</p>
          {/* Each player's own screenshots appear here in the launcher; the panel can't see them. */}
          <p className="px-[80px] pt-[200px] text-center text-[20px] text-white/50">
            Players see the screenshots they take in this pack here.
          </p>
        </div>

        {/* Changelogs */}
        <div className={`absolute bottom-0 left-[1213px] top-[354px] w-[669px] overflow-hidden rounded-b-none ${glass}`}>
          <p className="pt-[14px] text-center text-[20px] font-semibold leading-none">Changelogs</p>
          <div className="mt-[18px] flex h-[calc(100%-52px)] flex-col gap-[16px] overflow-y-auto px-[12px] pb-[20px] [scrollbar-width:none]">
            {changelogs.length === 0 && <p className="pt-[180px] text-center text-[20px] text-white/50">No changelogs yet.</p>}
            {changelogs.map((entry) => (
              <ChangelogListItem key={entry.id} name={entry.name} displayDate={entry.displayDate} look={entry} image={mediaUrl(entry.image)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[20px] leading-none text-[#ccc]">{label}</p>
      <p className="mt-[10px] text-[20px] font-bold uppercase leading-none">{value}</p>
    </div>
  );
}
