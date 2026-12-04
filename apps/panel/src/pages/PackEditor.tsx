import { PACK_STATUSES, type PackBody, type PackStatus } from '@mmp/schema';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { api, errorMessage, mediaUrl } from '../api';
import PackSidebar from '../components/PackSidebar';
import Shell from '../components/Shell';
import { notify } from '../components/Toast';
import { Checkbox, Empty, Frame, IMAGE_ACCEPT, RemoveButton, STATUS_META, pickFiles } from '../components/ui';
import { usePacks } from '../packs';

type ImageField = 'thumbnail' | 'banner' | 'background';

const MARK_LABELS: Record<PackStatus, string> = { released: 'Release Version', dev: 'In Development', unreleased: 'Unreleased' };

const STATUS_HELP: Record<PackStatus, string> = {
  released: 'Shown to every player.',
  dev: 'Only shown to players on the Manage Access list.',
  unreleased: 'Hidden from the launcher.',
};

/** Edit Details: logo, title image, background, title and status. Also used for a new pack. */
export default function PackEditor({ isNew = false }: { isNew?: boolean }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { packs, loaded, refresh } = usePacks();
  const pack = isNew ? null : packs.find((p) => p.id === id) ?? null;

  const [form, setForm] = useState<PackBody | null>(null);
  const [pendingImages, setPendingImages] = useState<Partial<Record<ImageField, File>>>({});
  const [saving, setSaving] = useState(false);

  // Load the form once, from the saved pack or a fresh "Untitled Modpack N".
  useEffect(() => {
    if (form || !loaded) return;
    if (isNew) {
      const taken = new Set(packs.map((p) => p.name));
      let n = 1;
      while (taken.has(`Untitled Modpack ${n}`)) n++;
      setForm({ name: `Untitled Modpack ${n}`, status: 'unreleased', thumbnail: null, banner: null, background: null });
    } else if (pack) {
      setForm({ name: pack.name, status: pack.status, thumbnail: pack.thumbnail, banner: pack.banner, background: pack.background });
    }
  }, [form, loaded, isNew, pack, packs]);

  const previews = useMemo(() => {
    const urls: Partial<Record<ImageField, string>> = {};
    for (const [field, file] of Object.entries(pendingImages)) if (file) urls[field as ImageField] = URL.createObjectURL(file);
    return urls;
  }, [pendingImages]);
  useEffect(() => () => Object.values(previews).forEach((u) => URL.revokeObjectURL(u)), [previews]);

  if (!isNew && loaded && !pack) return <Navigate to="/" replace />;

  const imageUrl = (field: ImageField) => previews[field] ?? mediaUrl(form?.[field]);
  const set = <K extends keyof PackBody>(key: K, value: PackBody[K]) => setForm((prev) => (prev ? { ...prev, [key]: value } : prev));

  const chooseImage = async (field: ImageField) => {
    const [file] = await pickFiles(IMAGE_ACCEPT);
    if (file) setPendingImages((prev) => ({ ...prev, [field]: file }));
  };
  const clearImage = (field: ImageField) => {
    setPendingImages((prev) => ({ ...prev, [field]: undefined }));
    set(field, null);
  };

  const leave = () => navigate(isNew ? '/' : `/packs/${id}`);

  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) {
      notify('Give the modpack a title first.');
      return;
    }
    setSaving(true);
    try {
      const body = { ...form, name: form.name.trim() };
      for (const [field, file] of Object.entries(pendingImages) as [ImageField, File | undefined][]) {
        if (file) body[field] = (await api.uploadMedia(file, field)).sha256;
      }
      const saved = isNew ? await api.createPack(body) : await api.updatePack(id!, body);
      await refresh();
      notify('Modpack saved', 'success');
      navigate(`/packs/${saved.id}`);
    } catch (err) {
      notify(`Couldn't save the modpack: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!pack || !confirm(`Delete ${pack.name} and all of its versions? This can't be undone.`)) return;
    try {
      await api.deletePack(pack.id);
      await refresh();
      notify('Modpack deleted', 'success');
      navigate('/');
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const sidebar = (
    <PackSidebar
      activeId={isNew ? 'new' : id!}
      lock
      draft={form ? { name: form.name, status: form.status, thumbnail: imageUrl('thumbnail') } : undefined}
      actions={{
        left: { label: 'Discard', tone: 'secondary', onClick: leave, disabled: saving },
        right: { label: saving ? 'Saving…' : 'Save', tone: 'primary', onClick: save, disabled: saving || !form },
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

  const logo = imageUrl('thumbnail');
  const banner = imageUrl('banner');
  const background = imageUrl('background');

  return (
    <Shell sidebar={sidebar} background={background}>
      {/* Modpack logo */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => chooseImage('thumbnail')}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && chooseImage('thumbnail')}
        className="group absolute left-[22px] top-[19px] size-[150px] cursor-pointer overflow-hidden rounded-[25px] border-2 border-mm-frame bg-mm-bg text-left backdrop-blur-[50px]"
      >
        {logo ? (
          <>
            <img src={logo} alt="Modpack logo" className="size-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[18px] font-semibold opacity-0 transition group-hover:opacity-100">
              Replace
            </span>
            <RemoveButton label="Remove logo" onClick={() => clearImage('thumbnail')} className="absolute right-[8px] top-[8px]" />
          </>
        ) : (
          <span className="absolute left-[16px] top-[13px] text-[20px] font-semibold leading-[1.22]">
            Upload
            <br />
            Modpack
            <br />
            Logo
          </span>
        )}
      </div>

      {/* Title image */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => chooseImage('banner')}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && chooseImage('banner')}
        className="group absolute left-[22px] top-[211px] h-[150px] w-[694px] cursor-pointer overflow-hidden rounded-[25px] border-2 border-mm-frame bg-mm-bg text-left backdrop-blur-[50px]"
      >
        {banner ? (
          <>
            <img src={banner} alt="Title image" className="size-full object-contain p-[10px]" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[20px] font-semibold opacity-0 transition group-hover:opacity-100">
              Replace Title Image
            </span>
            <RemoveButton label="Remove title image" onClick={() => clearImage('banner')} className="absolute right-[10px] top-[10px]" />
          </>
        ) : (
          <>
            <span className="absolute left-[20px] top-[16px] text-[20px] font-semibold leading-none">Upload Title Image</span>
            <span className="absolute bottom-[16px] left-[20px] text-[15px] text-mm-muted">
              Shown above the Play button. Without one the launcher shows the title as text.
            </span>
          </>
        )}
      </div>

      {/* Background */}
      <div className="absolute left-[1131px] top-[21px] flex h-[54px] w-[279px] items-center overflow-hidden rounded-[10px] border-2 border-mm-frame bg-mm-bg backdrop-blur-[50px]">
        <button type="button" onClick={() => chooseImage('background')} className="h-full flex-1 text-[20px] font-semibold leading-none hover:text-mm-accent">
          {background ? 'Change Background' : 'Upload Background Image'}
        </button>
        {background && <RemoveButton label="Remove background" onClick={() => clearImage('background')} className="mr-[10px]" />}
      </div>

      {/* Title */}
      <Frame className="absolute left-[22px] top-[403px] h-[94px] w-[306px] rounded-[15px] backdrop-blur-[50px]">
        <p className="absolute left-[17px] top-[14px] text-[20px] font-semibold leading-none">Modpack Title</p>
        <input
          aria-label="Modpack title"
          value={form.name}
          maxLength={80}
          onChange={(e) => set('name', e.target.value)}
          className="absolute left-[17px] top-[42px] h-[37px] w-[273px] rounded-[2px] bg-mm-chip px-[10px] text-[18px] text-white outline-none focus:ring-1 focus:ring-mm-accent"
        />
      </Frame>

      {/* Status */}
      <Frame className="absolute left-[22px] top-[539px] h-[93px] w-[624px] rounded-[15px] backdrop-blur-[50px]">
        <p className="absolute left-[17px] top-[11px] text-[20px] font-semibold leading-none">Mark as:</p>
        {PACK_STATUSES.map((status, i) => {
          const meta = STATUS_META[status];
          return (
            <div key={status} className="absolute top-[45px] flex items-center gap-[10px]" style={{ left: 17 + i * 212 }}>
              <button
                type="button"
                onClick={() => set('status', status)}
                title={STATUS_HELP[status]}
                className={`flex h-[28px] w-[130px] items-center justify-center rounded-[5px] text-[15px] font-semibold leading-none ${meta.color}`}
              >
                {MARK_LABELS[status]}
              </button>
              <Checkbox label={MARK_LABELS[status]} checked={form.status === status} onChange={() => set('status', status)} />
            </div>
          );
        })}
      </Frame>

      {pack && (
        <div className="absolute bottom-[22px] right-[21px] flex items-center gap-[18px]">
          <span className="text-[15px] text-mm-muted">
            Launcher ID: <span className="text-white">{pack.slug}</span>
          </span>
          <button
            type="button"
            onClick={remove}
            className="h-[37px] rounded-[10px] border border-[#7a2a2a] px-[18px] text-[18px] font-semibold text-[#ff8a8a] hover:bg-[#5a1f24] hover:text-white"
          >
            Delete Modpack
          </button>
        </div>
      )}
    </Shell>
  );
}
