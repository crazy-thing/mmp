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
 * One entry in a changelog list (Figma "Changlogs"): a 74px row for minor releases, a taller
 * coloured card with headline, description and image for major ones.
 */
export function ChangelogListItem({
  name,
  displayDate,
  look,
  image,
  selected = false,
  dimmed = false,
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
  status?: { text: string; className: string } | null;
  onClick?: () => void;
}) {
  const header = (
    <div className="min-w-0">
      <p className="truncate text-[18px] font-bold leading-[1.15]">{name}</p>
      <p className="truncate text-[18px] leading-[1.15]">{displayDate}</p>
    </div>
  );

  if (look.releaseType === 'major') {
    return (
      <button
        type="button"
        onClick={onClick}
        style={majorStyle(look)}
        className={`relative flex h-[174px] w-full shrink-0 overflow-hidden rounded-[15px] border-[3px] text-left transition ${
          selected ? 'brightness-110' : 'hover:brightness-110'
        } ${dimmed ? 'opacity-50' : ''}`}
      >
        <div className="flex min-w-0 flex-1 flex-col px-[18px] pt-[11px]">
          {header}
          {status ? (
            <p className={`mt-[22px] text-[20px] font-semibold ${status.className}`}>{status.text}</p>
          ) : (
            <>
              <p className="mt-[22px] truncate text-[20px] font-semibold uppercase leading-[1.2]">{releaseTitle(look)}</p>
              <p className="mt-[4px] line-clamp-2 text-[17px] leading-[1.25] text-white/90">{look.description}</p>
            </>
          )}
        </div>
        {image && (
          <div className="relative w-[215px] shrink-0 overflow-hidden rounded-l-[12px] border-l-[3px]" style={{ borderColor: look.secondaryColor ?? DEFAULT_SECONDARY }}>
            <img src={image} alt="" className="size-full object-cover" />
          </div>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-[74px] w-full shrink-0 items-center justify-between gap-[16px] rounded-[15px] px-[18px] text-left transition ${
        selected ? 'bg-[#535357]' : 'bg-[#141417] hover:bg-[#232328]'
      } ${dimmed ? 'opacity-50' : ''}`}
    >
      {header}
      {status ? (
        <span className={`shrink-0 text-[20px] font-semibold ${status.className}`}>{status.text}</span>
      ) : (
        <span className="max-w-[300px] shrink-0 truncate text-[20px] leading-none">{releaseTitle(look)}</span>
      )}
    </button>
  );
}
