import { DEFAULT_MINOR_TITLE, type AdminRelease, type MissingFile, type ReleaseType } from '@mmp/schema';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { api, errorMessage, mediaUrl, releaseZipUrl } from '../api';
import ColorPicker from '../components/ColorPicker';
import PackSidebar from '../components/PackSidebar';
import Shell from '../components/Shell';
import TextEdit from '../components/TextEdit';
import { notify } from '../components/Toast';
import { DEFAULT_PRIMARY, DEFAULT_SECONDARY } from '../components/ReleaseCards';
import { Checkbox, Empty, Frame, IMAGE_ACCEPT, RemoveButton, TextInput, pickFiles } from '../components/ui';
import { usePolling } from '../hooks';
import { usePacks } from '../packs';

interface VersionForm {
  name: string;
  displayDate: string;
  changelogHtml: string;
  changelogVisible: boolean;
  cleanInstall: boolean;
  releaseType: ReleaseType;
  title: string;
  description: string;
  primaryColor: string | null;
  secondaryColor: string | null;
  image: string | null;
}

const fromRelease = (r: AdminRelease): VersionForm => ({
  name: r.name,
  displayDate: r.displayDate,
  changelogHtml: r.changelogHtml,
  changelogVisible: r.changelogVisible,
  cleanInstall: r.cleanInstall,
  releaseType: r.releaseType,
  title: r.title,
  description: r.description,
  primaryColor: r.primaryColor,
  secondaryColor: r.secondaryColor,
  image: r.image,
});

/** "October 20th, 2026", the style the design uses for release dates. */
function todayLabel(): string {
  const now = new Date();
  const day = now.getDate();
  const suffix = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th';
  return `${now.toLocaleString('en-US', { month: 'long' })} ${day}${suffix}, ${now.getFullYear()}`;
}

/** Add Version / edit an existing version. */
export default function VersionEditor() {
  const { id, versionId } = useParams();
  const isNew = !versionId || versionId === 'new';
  const navigate = useNavigate();
  const { packs, loaded, refresh } = usePacks();
  const pack = packs.find((p) => p.id === id) ?? null;

  const [release, setRelease] = useState<AdminRelease | null>(null);
  const [form, setForm] = useState<VersionForm | null>(
    isNew
      ? {
          name: '',
          displayDate: todayLabel(),
          changelogHtml: '',
          changelogVisible: true,
          cleanInstall: false,
          releaseType: 'minor',
          title: DEFAULT_MINOR_TITLE,
          description: '',
          primaryColor: null,
          secondaryColor: null,
          image: null,
        }
      : null,
  );
  const [zip, setZip] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const pendingImageUrl = useMemo(() => (pendingImage ? URL.createObjectURL(pendingImage) : null), [pendingImage]);
  useEffect(() => () => {
    if (pendingImageUrl) URL.revokeObjectURL(pendingImageUrl);
  }, [pendingImageUrl]);

  const loadRelease = useCallback(async () => {
    if (isNew) return;
    try {
      const data = await api.getRelease(versionId!);
      setRelease(data);
      setForm((prev) => prev ?? fromRelease(data));
    } catch (err) {
      notify(errorMessage(err));
      navigate(`/packs/${id}/versions`, { replace: true });
    }
  }, [isNew, versionId, id, navigate]);

  useEffect(() => {
    void loadRelease();
  }, [loadRelease]);
  usePolling(release?.status === 'importing', 1500, loadRelease);

  if (loaded && !pack) return <Navigate to="/" replace />;

  const set = <K extends keyof VersionForm>(key: K, value: VersionForm[K]) => setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  const back = () => navigate(`/packs/${id}/versions${release ? `?selected=${release.id}` : ''}`);

  const chooseZip = async () => {
    const [file] = await pickFiles('.zip,.mrpack');
    if (file) setZip(file);
  };

  const save = async () => {
    if (!id || !form) return;
    if (!form.name.trim()) {
      notify('Give this version a number first.');
      return;
    }
    if (isNew && !zip) {
      notify('Upload the modpack export (.zip or .mrpack) first.');
      return;
    }
    setSaving(true);
    setProgress(0);
    try {
      const image = pendingImage ? (await api.uploadMedia(pendingImage, 'release')).sha256 : form.image;
      const uploadId = zip ? await api.uploadFile(zip, setProgress) : null;
      const body = { ...form, image, name: form.name.trim() };
      let saved: AdminRelease;
      if (isNew) {
        saved = await api.createRelease(id, { ...body, uploadId: uploadId! });
      } else {
        saved = await api.updateRelease(versionId!, body);
        if (uploadId) saved = await api.reimportRelease(versionId!, uploadId);
      }
      await refresh();
      notify(uploadId ? 'Uploaded. The import runs in the background.' : 'Version saved', 'success');
      navigate(`/packs/${id}/versions?selected=${saved.id}`);
    } catch (err) {
      notify(`Couldn't save the version: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
      setProgress(0);
    }
  };

  const remove = async () => {
    if (!release || !confirm(`Delete ${release.name}? This can't be undone.`)) return;
    try {
      await api.deleteRelease(release.id);
      await refresh();
      notify('Version deleted', 'success');
      navigate(`/packs/${id}/versions`);
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const setType = (releaseType: ReleaseType) =>
    setForm((prev) => {
      if (!prev || prev.releaseType === releaseType) return prev;
      // Swap the stock headline so a new major release doesn't keep the minor one.
      const title =
        releaseType === 'major' && prev.title === DEFAULT_MINOR_TITLE
          ? '🎉 MAJOR UPDATE'
          : releaseType === 'minor' && !prev.title.trim()
            ? DEFAULT_MINOR_TITLE
            : prev.title;
      return { ...prev, releaseType, title };
    });

  const sidebar = (
    <PackSidebar
      activeId={id ?? null}
      lock
      actions={{
        left: { label: 'Discard', tone: 'secondary', onClick: back, disabled: saving },
        right: {
          label: saving ? (progress < 100 && zip ? `Uploading ${progress}%` : 'Saving…') : 'Save',
          tone: 'primary',
          onClick: save,
          disabled: saving || !form,
        },
      }}
    />
  );

  if (!form) {
    return (
      <Shell sidebar={sidebar}>
        <Empty>Loading…</Empty>
      </Shell>
    );
  }

  const fileLabel = zip?.name ?? release?.sourceFilename ?? 'Click to Upload File';
  const major = form.releaseType === 'major';
  const hasFile = !!(release || zip);
  // Hidden while a replacement is chosen, since the name shown is then the new file's.
  const showDownload = !!release && !zip;
  const shift = hasFile ? 58 : 0;
  const imageUrl = pendingImageUrl ?? mediaUrl(form.image);

  return (
    <Shell sidebar={sidebar}>
      {/* Left column: Figma's 311×729 box. Positions are Figma's (outer edge); with a file chosen,
          the "Select again" note pushes everything below it down 58px, as in the Edit frames. */}
      <div className="absolute left-[28px] top-[26px] flex h-[754px] w-[311px] flex-col gap-[14px] overflow-y-auto [scrollbar-width:none]">
        <Frame className="h-[729px] w-[311px] shrink-0 rounded-[15px] backdrop-blur-[50px]">
          <button
            type="button"
            onClick={chooseZip}
            disabled={saving}
            title={zip?.name ?? release?.sourceFilename ?? 'CurseForge export (.zip) or Modrinth pack (.mrpack)'}
            className={`absolute left-[20px] top-[18px] flex h-[37px] items-center justify-center overflow-hidden rounded-[10px] px-[12px] text-[20px] font-semibold leading-none hover:brightness-110 ${
              showDownload ? 'w-[228px]' : 'w-[273px]'
            } ${
              hasFile ? 'border-2 border-mm-accent bg-[#0e4c41]' : 'bg-mm-accent'
            }`}
          >
            <span className="truncate">{fileLabel}</span>
          </button>
          {release && showDownload && (
            <a
              href={release.hasZip ? releaseZipUrl(release.id) : undefined}
              aria-disabled={!release.hasZip}
              download={release.sourceFilename}
              aria-label="Download this version's file"
              title={release.hasZip ? `Download ${release.sourceFilename}` : "This version's original zip isn't on the server. Upload it again, or import it again from the old panel."}
              className={`absolute left-[256px] top-[18px] flex size-[37px] items-center justify-center rounded-[10px] border-2 border-mm-accent bg-[#0e4c41] ${
                release.hasZip ? 'hover:brightness-110' : 'cursor-not-allowed opacity-40'
              }`}
            >
              <img src="/ui/download-zip.svg" alt="" width={20} height={21} />
            </a>
          )}
          {saving && zip && (
            <div className="absolute left-[20px] top-[58px] h-[4px] w-[273px] overflow-hidden rounded-full bg-mm-chip">
              <div className="h-full bg-mm-accent transition-[width]" style={{ width: `${progress}%` }} />
            </div>
          )}
          {hasFile && (
            <p className="absolute left-[20px] top-[63px] w-[274px] font-medium text-[#acacac]">
              <span className="text-[18px] leading-[1.15]">Select again to replace the file.</span>
              {release && (
                <span className="block text-[14px] leading-[1.15] text-[#717171]">(This can only be done if the version is not marked as Current)</span>
              )}
            </p>
          )}

          <p className="absolute left-[20px] text-[20px] font-semibold leading-none" style={{ top: 79 + shift }}>Version #</p>
          <TextInput
            aria-label="Version number"
            value={form.name}
            maxLength={64}
            placeholder="v1.0.0"
            onChange={(e) => set('name', e.target.value)}
            className="absolute left-[20px] w-[273px] font-semibold !text-[20px]"
            style={{ top: 107 + shift }}
          />

          <p className="absolute left-[20px] text-[20px] font-semibold leading-none" style={{ top: 162 + shift }}>Release Date</p>
          <TextInput
            aria-label="Release date"
            value={form.displayDate}
            maxLength={64}
            onChange={(e) => set('displayDate', e.target.value)}
            className="absolute left-[20px] w-[273px] font-semibold !text-[20px]"
            style={{ top: 190 + shift }}
          />

          <p className="absolute left-[20px] text-[20px] font-semibold leading-none" style={{ top: 259 + shift }}>Clean Install</p>
          <div className="absolute left-[20px]" style={{ top: 287 + shift }}>
            <Checkbox label="Clean install" danger size={37} checked={form.cleanInstall} onChange={(v) => set('cleanInstall', v)} />
          </div>
          <p className="absolute left-[20px] w-[274px] text-[18px] font-light leading-[1.15] text-[#acacac]" style={{ top: 332 + shift }}>
            <span className="text-[red]">WARNING:</span> This option will wipe any previously installed modpack files. Make sure users have any data
            they want to keep backed up before updating!
          </p>

          <p className="absolute left-[20px] text-[20px] font-semibold leading-none" style={{ top: 469 + shift }}>Release Type</p>
          {(['major', 'minor'] as const).map((type, i) => (
            <button
              key={type}
              type="button"
              onClick={() => setType(type)}
              style={{ top: 497 + shift, left: 20 + i * 108 }}
              className={`absolute h-[37px] w-[100px] rounded-[5px] text-[20px] font-semibold leading-none transition ${
                form.releaseType === type ? 'bg-mm-frame text-white' : 'bg-[#1b1c20] text-mm-muted hover:text-white'
              }`}
            >
              {type === 'major' ? 'Major' : 'Minor'}
            </button>
          ))}
          <button
            type="button"
            disabled={!major}
            onClick={() => setCustomizing(true)}
            title={major ? 'Card colours and image' : 'Only major releases can be customised'}
            style={{ top: 542 + shift }}
            className={`absolute left-[20px] h-[37px] w-[273px] rounded-[10px] text-[20px] font-normal leading-none transition ${
              major ? 'border-2 border-mm-frame bg-mm-chip text-white hover:brightness-125' : 'bg-[#1b1c20] text-[#717171]'
            }`}
          >
            Customize Major Release
          </button>

          {release && (
            <button
              type="button"
              onClick={remove}
              disabled={saving || release.status === 'importing'}
              title={release.status === 'importing' ? 'Wait for the import to finish' : undefined}
              className="absolute left-[20px] top-[673px] h-[37px] w-[273px] rounded-[10px] border border-[#dd3838] bg-[#540000] text-[20px] font-semibold leading-none hover:brightness-125 disabled:opacity-50"
            >
              Delete Version
            </button>
          )}
        </Frame>

        {release && <ImportStatus release={release} onChange={setRelease} />}
      </div>

      {/* Right column: 55px fields 12px apart; on major releases the toolbar sits 38px under the description. */}
      <div className="absolute left-[371px] top-[26px] flex h-[729px] w-[1036px] flex-col gap-[12px]">
        <input
          aria-label="Update title"
          value={form.title}
          maxLength={120}
          placeholder="Update Title..."
          onChange={(e) => set('title', e.target.value)}
          className="h-[55px] w-full shrink-0 rounded-[15px] border-2 border-mm-frame bg-mm-bg pl-[17px] pr-[16px] text-[20px] font-semibold text-white outline-none backdrop-blur-[50px] placeholder:text-[#ccc] focus:border-mm-accent"
        />
        {major && (
          <input
            aria-label="Update description"
            value={form.description}
            maxLength={500}
            placeholder="Short description..."
            onChange={(e) => set('description', e.target.value)}
            className="h-[55px] w-full shrink-0 rounded-[15px] border-2 border-mm-frame bg-mm-bg pl-[17px] pr-[16px] text-[20px] font-semibold text-white outline-none backdrop-blur-[50px] placeholder:text-[#888] focus:border-mm-accent"
          />
        )}
        <TextEdit
          key={release?.id ?? 'new'}
          className={`min-h-0 flex-1 ${major ? 'mt-[26px]' : ''}`}
          existingHtml={form.changelogHtml}
          handleFormChange={(changelogHtml) => setForm((prev) => (prev ? { ...prev, changelogHtml } : prev))}
        />
      </div>

      {customizing && (
        <CustomizeDialog
          primaryColor={form.primaryColor ?? DEFAULT_PRIMARY}
          secondaryColor={form.secondaryColor ?? DEFAULT_SECONDARY}
          image={imageUrl}
          onClose={() => setCustomizing(false)}
          onSave={(next) => {
            setForm((prev) => (prev ? { ...prev, primaryColor: next.primaryColor, secondaryColor: next.secondaryColor, image: next.clearImage ? null : prev.image } : prev));
            if (next.file) setPendingImage(next.file);
            else if (next.clearImage) setPendingImage(null);
            setCustomizing(false);
          }}
        />
      )}
    </Shell>
  );
}

/** Customize Major Release: the card's two colours and its image. */
function CustomizeDialog({
  primaryColor,
  secondaryColor,
  image,
  onClose,
  onSave,
}: {
  primaryColor: string;
  secondaryColor: string;
  image: string | null;
  onClose: () => void;
  onSave: (value: { primaryColor: string; secondaryColor: string; file: File | null; clearImage: boolean }) => void;
}) {
  const [primary, setPrimary] = useState(primaryColor);
  const [secondary, setSecondary] = useState(secondaryColor);
  /** Which colour's wheel is open. */
  const [picking, setPicking] = useState<'primary' | 'secondary' | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [cleared, setCleared] = useState(false);
  const fileUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }, [fileUrl]);
  const shown = fileUrl ?? (cleared ? null : image);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (picking) setPicking(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, picking]);

  const pickImage = async () => {
    const [picked] = await pickFiles(IMAGE_ACCEPT);
    if (picked) {
      setFile(picked);
      setCleared(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#000000cc]" onMouseDown={() => (picking ? setPicking(null) : onClose())}>
      <div
        className="relative w-[591px]"
        onMouseDown={(e) => {
          e.stopPropagation();
          setPicking(null);
        }}
        role="dialog"
        aria-label="Customize major release"
      >
        {/* Beside the card, so its colours can be watched while picking. */}
        {picking && (
          <div
            key={picking}
            className="absolute right-full top-1/2 mr-[24px] -translate-y-1/2 transition-opacity duration-150 starting:opacity-0"
            onMouseDown={(e) => e.stopPropagation()}
          >
            {picking === 'primary' ? (
              <ColorPicker label="Primary Color" value={primary} onChange={setPrimary} />
            ) : (
              <ColorPicker label="Secondary Color" value={secondary} onChange={setSecondary} />
            )}
          </div>
        )}
        {/* Figma "Customize Release": the card itself, 591×174, 5px secondary border, image strip at x 371. */}
        <div className="relative h-[174px] overflow-hidden rounded-[25px] border-[5px] backdrop-blur-[50px]" style={{ backgroundColor: primary, borderColor: secondary }}>
          <div className="absolute left-[14px] top-[12px]">
            <ColorField label="Primary Color" value={primary} open={picking === 'primary'} onClick={() => setPicking(picking === 'primary' ? null : 'primary')} />
          </div>
          <div className="absolute left-[14px] top-[93px]">
            <ColorField label="Secondary Color" value={secondary} open={picking === 'secondary'} onClick={() => setPicking(picking === 'secondary' ? null : 'secondary')} />
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={pickImage}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && pickImage()}
            className="group absolute bottom-0 left-[371px] right-0 top-0 cursor-pointer overflow-hidden rounded-r-[20px] bg-[#0000001f] text-left"
          >
            {shown && (
              <span className="absolute inset-0 border border-white">
                <img src={shown} alt="" className="size-full object-cover" />
                <span className="absolute inset-0 bg-[#00000080]" />
              </span>
            )}
            <span className="absolute left-[14px] top-[13px] text-[20px] font-semibold leading-[1.2]">
              {shown ? (
                <>
                  Click to
                  <br />
                  Replace
                  <br />
                  Screenshot
                </>
              ) : (
                <>
                  Click to
                  <br />
                  Upload
                  <br />
                  Screenshot
                </>
              )}
            </span>
            {shown && (
              <RemoveButton
                label="Remove image"
                onClick={() => {
                  setFile(null);
                  setCleared(true);
                }}
                className="absolute bottom-[10px] right-[10px] opacity-0 group-hover:opacity-100"
              />
            )}
          </div>
        </div>
        <div className="mt-[18px] flex justify-between">
          <button type="button" onClick={onClose} className="h-[37px] w-[273px] rounded-[10px] bg-mm-chip text-[20px] font-semibold leading-none hover:brightness-125">
            Discard
          </button>
          <button
            type="button"
            onClick={() => onSave({ primaryColor: primary, secondaryColor: secondary, file, clearImage: cleared && !file })}
            className="h-[37px] w-[273px] rounded-[10px] bg-mm-accent text-[20px] font-semibold leading-none hover:brightness-110"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function ColorField({ label, value, open, onClick }: { label: string; value: string; open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      title={value.toUpperCase()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className="group flex flex-col gap-[8px] text-left"
    >
      <span className="text-[20px] font-semibold leading-none">{label}</span>
      <span
        className={`size-[30px] rounded-full border-2 border-white transition-shadow ${open ? 'shadow-[0_0_0_3px_rgba(255,255,255,0.35)]' : 'group-hover:shadow-[0_0_0_3px_rgba(255,255,255,0.2)]'}`}
        style={{ backgroundColor: value }}
      />
    </button>
  );
}

/** Import progress, errors, or mods that must be uploaded by hand. */
function ImportStatus({ release, onChange }: { release: AdminRelease; onChange: (r: AdminRelease) => void }) {
  if (release.status === 'ready') return null;
  return (
    <Frame className="w-[311px] shrink-0 rounded-[15px] px-[18px] py-[16px]">
      {release.status === 'importing' && (
        <>
          <p className="text-[20px] font-semibold text-[#8DF4FF]">Importing {Math.round(release.importProgress * 100)}%</p>
          <div className="mt-[8px] h-[6px] overflow-hidden rounded-full bg-mm-chip">
            <div className="h-full bg-[#8DF4FF]" style={{ width: `${Math.round(release.importProgress * 100)}%` }} />
          </div>
          <p className="mt-[8px] truncate text-[15px] text-mm-muted">{release.importMessage}</p>
        </>
      )}
      {release.status === 'failed' && (
        <>
          <p className="text-[20px] font-semibold text-[#ff6161]">Import Failed</p>
          <p className="mt-[6px] text-[16px] leading-[1.25]">{release.error}</p>
          <p className="mt-[8px] text-[15px] text-mm-muted">Choose a new file above and save to try again.</p>
        </>
      )}
      {release.status === 'needs_files' && (
        <>
          <p className="text-[20px] font-semibold text-[#ffb957]">Missing Files ({release.missing.length})</p>
          <p className="mt-[6px] text-[15px] leading-[1.25] text-mm-muted">
            These authors don&apos;t allow other launchers to download their files. Download each one and upload it here.
          </p>
          <div className="mt-[10px] flex flex-col gap-[8px]">
            {release.missing.map((file) => (
              <MissingFileRow key={file.path} release={release} file={file} onChange={onChange} />
            ))}
          </div>
        </>
      )}
    </Frame>
  );
}

function MissingFileRow({ release, file, onChange }: { release: AdminRelease; file: MissingFile; onChange: (r: AdminRelease) => void }) {
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    const [picked] = await pickFiles('.jar,.zip');
    if (!picked) return;
    setBusy(true);
    try {
      const uploadId = await api.uploadFile(picked);
      onChange(await api.resolveMissing(release.id, file.path, uploadId));
    } catch (err) {
      notify(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-[8px] rounded-[10px] bg-mm-surface px-[10px] py-[8px]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[16px] font-semibold">{file.projectName}</p>
        {file.pageUrl ? (
          <a href={file.pageUrl} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-[#8DF4FF] underline">
            {file.fileName}
          </a>
        ) : (
          <p className="truncate text-[13px] text-mm-muted">{file.fileName}</p>
        )}
      </div>
      <button
        type="button"
        onClick={upload}
        disabled={busy}
        className="h-[30px] shrink-0 rounded-[8px] bg-mm-accent px-[12px] text-[15px] font-semibold disabled:opacity-60"
      >
        {busy ? '…' : 'Upload'}
      </button>
    </div>
  );
}
