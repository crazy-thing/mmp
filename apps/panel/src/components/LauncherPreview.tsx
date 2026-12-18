import { sortByVersionDesc, type AdminPack, type AdminRelease } from '@mmp/schema';
import { mediaUrl } from '../api';
import { majorStyle, releaseTitle } from './ReleaseCards';

const SCALE = 1431 / 1920;

/** The launcher's panels: "Your Screenshots" and "Changlogs" at #0000001f, the play bar darker at #00000040. */
const glass = 'rounded-[25px] bg-[#0000001f] backdrop-blur-[50px] shadow-[0_0_75px_0_#0000004d]';
const titleGlass = 'rounded-[25px] bg-[#00000040] backdrop-blur-[50px]';

function formatSize(bytes: number): string {
  if (bytes <= 0) return '--';
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * The pack as players will see it in the launcher (Figma: "Launcher - Single Modpack Mode - Play",
 * which the "API Dashboard" frames show scaled into the main panel), drawn at 1920×1080 and scaled
 * down. Keep it in step with the launcher's PackDetail. Uses the saved pack, the release on the
 * Current channel and the changelogs players can see; per-player stats and screenshots are placeholders.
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
  const changelogs = sortByVersionDesc(releases.filter((r) => r.status === 'ready' && r.changelogVisible));

  return (
    <div className="relative size-full overflow-hidden">
      <div
        className="absolute left-0 top-0 h-[1080px] w-[1920px] origin-top-left overflow-hidden bg-mm-bg text-white"
        style={{ transform: `scale(${SCALE})` }}
      >
        {background && <img src={background} alt="" className="absolute inset-0 size-full max-w-none object-cover" />}

        {/* Title */}
        <div className="absolute left-[38px] top-[32px] h-[127px] w-[1100px]">
          {banner ? (
            <img src={banner} alt={pack.name} className="size-full max-w-none object-contain object-left" />
          ) : (
            <p className="text-[64px] font-extrabold uppercase leading-none">{pack.name}</p>
          )}
        </div>

        {/* Connection + settings */}
        <div className="absolute right-[107px] top-[32px] flex h-[48px] min-w-[196px] items-center gap-[16px] rounded-[10px] bg-[#00000040] pl-[24px] pr-[30px] backdrop-blur-[50px]">
          <span className="size-[15px] shrink-0 rounded-full bg-[#15ff00]" />
          <span className="text-[22px] font-bold leading-none">Connected</span>
        </div>
        {/* The asset draws the #00000040 square; the blur behind it has to come from CSS. */}
        <img
          src="/ui/launcher/gear.svg"
          alt=""
          width={48}
          height={48}
          className="absolute right-[36px] top-[32px] max-w-none rounded-[10px] backdrop-blur-[50px]"
        />

        {/* Play bar */}
        <div className={`absolute left-[38px] right-[36px] top-[189px] h-[118px] ${titleGlass}`}>
          {current ? (
            <div className="absolute left-[17px] top-[16px] flex h-[86px] w-[230px] items-center justify-center rounded-[15px] bg-[#3eb633] text-[36px] font-extrabold uppercase leading-none shadow-[0_0_12px_rgba(0,0,0,0.25)]">
              Play
            </div>
          ) : (
            <div
              className="absolute left-[17px] top-[16px] flex h-[86px] w-[230px] items-center justify-center rounded-[15px] bg-[#00000040] text-center text-[22px] font-semibold leading-[1.1] text-[#ccc]"
              title="Nothing is published on Current yet"
            >
              Nothing published yet
            </div>
          )}
          <div className="absolute left-[315px] top-[33px] flex">
            <Stat width={239} label="Last Played" value="--" />
            <Stat width={191} label="Play Time" value="--" />
            <Stat width={200} label="Size On Disk" value={current ? formatSize(current.sizeBytes) : '--'} />
          </div>
          <div className="absolute right-[17px] top-[16px] flex h-[86px] w-[45px] items-center justify-center rounded-[15px] bg-[#7e7e7e] text-white shadow-[0_0_12px_0_#00000040]">
            <svg width={28} height={28} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <circle cx="12" cy="5" r="2.2" />
              <circle cx="12" cy="12" r="2.2" />
              <circle cx="12" cy="19" r="2.2" />
            </svg>
          </div>
        </div>

        {/* Your Screenshots */}
        <div className={`absolute left-[38px] top-[354px] h-[508px] w-[1157px] ${glass}`}>
          <p className="pt-[11px] text-center text-[22px] font-bold leading-[1.2]">Your Screenshots</p>
          {/* Each player's own screenshots appear here in the launcher; the panel can't see them. */}
          <p className="px-[60px] pt-[170px] text-center text-[24px] leading-[1.3] text-white/60">
            Players see the screenshots they take in this pack here.
          </p>
        </div>

        {/* Changelogs */}
        <div className={`absolute bottom-[-32px] right-[36px] top-[354px] w-[622px] ${glass}`}>
          <p className="pt-[11px] text-center text-[22px] font-bold leading-[1.2]">Changelogs</p>
          <div className="absolute bottom-[32px] left-0 right-0 top-[64px] flex flex-col gap-[16px] overflow-y-auto px-[15.5px] pb-[18px] [scrollbar-width:none]">
            {changelogs.length === 0 && <p className="pt-[160px] text-center text-[24px] text-white/60">No changelogs yet.</p>}
            {changelogs.map((entry) => (
              <LauncherChangelogItem key={entry.id} release={entry} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, width }: { label: string; value: string; width: number }) {
  return (
    <div className="pr-[20px]" style={{ width }}>
      <p className="text-[22px] font-light leading-none text-[#d0d0d0]">{label}</p>
      <p className="mt-[7px] truncate text-[25px] font-semibold uppercase leading-none">{value}</p>
    </div>
  );
}

/** A changelog entry as the launcher draws it (launcher Changelogs.tsx, ChangelogItem). */
function LauncherChangelogItem({ release }: { release: AdminRelease }) {
  const image = mediaUrl(release.image);
  const header = (
    <span className="block min-w-0">
      <span className="block truncate text-[18px] font-black leading-[1.2]">{release.name}</span>
      <span className="block truncate text-[18px] font-medium leading-[1.2]">{release.displayDate}</span>
    </span>
  );

  if (release.releaseType === 'major') {
    return (
      <div style={majorStyle(release)} className="flex h-[174px] w-full shrink-0 overflow-hidden rounded-[25px] border-[5px] text-white backdrop-blur-[50px]">
        <span className="flex min-w-0 flex-1 flex-col pl-[16px] pr-[5px] pt-[9px]">
          {header}
          <span className="mt-[24px] truncate text-[20px] font-medium uppercase leading-[1.2]">{releaseTitle(release)}</span>
          <span className="mt-[4px] line-clamp-2 text-[18px] font-medium leading-[1.2] text-[#d0d0d0]">{release.description}</span>
        </span>
        {image && (
          <span className="block w-[215px] shrink-0 overflow-hidden bg-[#0000001f]">
            <img src={image} alt="" className="size-full max-w-none object-cover" />
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-[74px] w-full shrink-0 items-center justify-between gap-[16px] rounded-[20px] border-2 border-[#939393] bg-[#3a3a3a66] pl-[19px] pr-[23px] text-white backdrop-blur-[50px]">
      {header}
      <span className="max-w-[300px] shrink-0 truncate text-[20px] font-medium leading-[1.2]">{releaseTitle(release)}</span>
    </div>
  );
}
