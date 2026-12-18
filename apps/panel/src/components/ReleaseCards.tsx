import { DEFAULT_MINOR_TITLE, type AdminRelease, type ReleaseType } from '@mmp/schema';
import type { CSSProperties } from 'react';

/** Card colours a major release gets until the creator picks its own (Figma: "MAJOR UPDATE"). */
export const DEFAULT_PRIMARY = '#432634';
export const DEFAULT_SECONDARY = '#864353';

export interface ReleaseLook {
  releaseType: ReleaseType;
  title: string;
  description: string;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export const releaseTitle = (r: Pick<ReleaseLook, 'title' | 'releaseType'>) =>
  r.title.trim() || (r.releaseType === 'major' ? '🎉 Major Update' : DEFAULT_MINOR_TITLE);

/** Fill and border for a major release's card. */
export function majorStyle(r: Pick<ReleaseLook, 'primaryColor' | 'secondaryColor'>): CSSProperties {
  return { backgroundColor: r.primaryColor ?? DEFAULT_PRIMARY, borderColor: r.secondaryColor ?? DEFAULT_SECONDARY };
}

/** Short status shown instead of the title while a version isn't ready yet. */
export function importLabel(release: AdminRelease): { text: string; className: string } | null {
  if (release.status === 'importing') return { text: `Importing ${Math.round(release.importProgress * 100)}%`, className: 'text-[#8DF4FF]' };
  if (release.status === 'needs_files') return { text: 'Needs Files', className: 'text-[#ffb957]' };
  if (release.status === 'failed') return { text: 'Import Failed', className: 'text-[#ff6161]' };
  return null;
}

/**
 * One entry in the Versions list (Figma "API Dashboard - Versions"): the launcher's changelog
 * cards. A 74px row for minor releases, a taller coloured card with headline, description and
 * image for major ones. Figma measures from the outer edge; positions below subtract the border.
 */
export function ChangelogListItem({
  name,
  displayDate,
  look,
  image,
  selected = false,
  dimmed = false,
  current = false,
  status,
  onClick,
}: {
  name: string;
  displayDate: string;
  look: ReleaseLook;
  image: string | null;
  selected?: boolean;
  /** Hidden changelogs are drawn faded. */
  dimmed?: boolean;
  /** The release players get now. Only marked; the list stays in version order. */
  current?: boolean;
  status?: { text: string; className: string } | null;
  onClick?: () => void;
}) {
  const header = (
    <div className="min-w-0">
      <div className="flex items-center gap-[8px]">
        <p className="truncate text-[18px] font-black leading-[1.2]">{name}</p>
        {current && (
          <span className="shrink-0 rounded-[6px] bg-[#00c12a] px-[7px] py-[1px] text-[13px] font-bold uppercase leading-[1.3] text-white">
            Current
          </span>
        )}
      </div>
      <p className="truncate text-[18px] font-medium leading-[1.2]">{displayDate}</p>
    </div>
  );

  if (look.releaseType === 'major') {
    return (
      <button
        type="button"
        onClick={onClick}
        style={majorStyle(look)}
        className={`relative flex h-[174px] w-full shrink-0 rounded-[25px] border-[5px] text-left backdrop-blur-[50px] transition ${
          selected ? 'brightness-110' : 'hover:brightness-110'
        } ${dimmed ? 'opacity-50' : ''}`}
      >
        <div className="flex min-w-0 flex-col pl-[16px] pr-[12px] pt-[9px]" style={{ width: image ? 366 : '100%' }}>
          {header}
          {status ? (
            <p className={`mt-[24px] text-[20px] font-semibold ${status.className}`}>{status.text}</p>
          ) : (
            <>
              <p className="mt-[24px] truncate text-[20px] font-medium uppercase leading-[1.2]">{releaseTitle(look)}</p>
              <p className="mt-[4px] line-clamp-2 text-[18px] font-medium leading-[1.2] text-[#d0d0d0]">{look.description}</p>
            </>
          )}
        </div>
        {/* Figma's image box starts 371px in and covers the card's right, top and bottom border. */}
        {image && (
          <div className="absolute -bottom-[5px] -right-[5px] -top-[5px] left-[366px] overflow-hidden rounded-r-[25px] bg-[#0000001f]">
            <img src={image} alt="" className="size-full max-w-none object-cover" />
          </div>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-[74px] w-full shrink-0 items-center justify-between gap-[16px] rounded-[20px] border-2 border-[#939393] pl-[19px] pr-[21px] text-left backdrop-blur-[50px] transition ${
        selected ? 'bg-[#4c4c4c]' : 'bg-[#3a3a3a66] hover:bg-[#4c4c4c99]'
      } ${dimmed ? 'opacity-50' : ''}`}
    >
      {header}
      {status ? (
        <span className={`shrink-0 text-[20px] font-semibold ${status.className}`}>{status.text}</span>
      ) : (
        <span className="max-w-[300px] shrink-0 truncate text-[20px] font-medium leading-[1.2]">{releaseTitle(look)}</span>
      )}
    </button>
  );
}
