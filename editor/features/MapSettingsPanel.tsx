/** 右侧「谱面设置」面板的内嵌形态：两列元数据（标题 / 标题 Unicode / 艺术家 / 艺术家 Unicode / 谱师 / 来源），
 *  难度名与标签、OD / HP / 键数、谱面 ID 与谱面集 ID。
 *  布局用两列 / 三列网格并放在可滚动的内嵌面板里；只读状态下输入框不可改，不写回 .osu。 */
import type { ReactNode } from "react";
import { Modal } from "../components/ui/Modal";
import { DraftNumberInput, TextInput } from "../components/ui/Controls";
import { useT } from "../state/index";

export type MapSettingsMeta = {
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  creator: string;
  source: string;
  tags: string;
  beatmapSetId: string;
};

export type MapSettingsDiff = {
  name: string;
  overallDifficulty: number;
  hpDrainRate: number;
  keyCount: number;
  beatmapId: string;
};

type Props = {
  open: boolean;
  inline?: boolean;
  onClose: () => void;
  meta: MapSettingsMeta;
  diff?: MapSettingsDiff | null;
  onMetaChange?: (patch: Partial<MapSettingsMeta>) => void;
  onDiffChange?: (patch: Partial<MapSettingsDiff>) => void;
  /** 改键数：按列中心等比例把全部音符映射到新键数（CircleSize/x 一起写回，可撤销）。不传则键数只读。 */
  onRemapKeys?: (keys: number) => void;
};


export function MapSettingsPanel({ open, inline, onClose, meta, diff, onMetaChange, onDiffChange, onRemapKeys }: Props) {
  const editable = !!onMetaChange || !!onDiffChange;
  const t = useT();
  const draft = diff ?? null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      inline={inline}
      title={t("mapSettings.title")}
      width="max-w-xl"
      height="max-h-[min(42rem,80vh)]"
      bodyClassName="px-4 py-3"
    >
      {/* 与她写的 SettingsModal 同样的容器：两列紧凑字段、每段 py-3 的 hairline 分隔。 */}
      <div className="ce-ms-wrap">
        <div className="ce-ms-sections">
          <section className="ce-ms-section">
            <div className="ce-ms-grid">
              <FieldBox label={t("mapSettings.fieldTitle")}>
                <TextInput value={meta.title} readOnly={!editable} onChange={(e) => onMetaChange?.({ title: e.target.value })} />
              </FieldBox>
              <FieldBox label={t("mapSettings.fieldTitleUnicode")}>
                <TextInput value={meta.titleUnicode} readOnly={!editable} onChange={(e) => onMetaChange?.({ titleUnicode: e.target.value })} />
              </FieldBox>
              <FieldBox label={t("mapSettings.fieldArtist")}>
                <TextInput value={meta.artist} readOnly={!editable} onChange={(e) => onMetaChange?.({ artist: e.target.value })} />
              </FieldBox>
              <FieldBox label={t("mapSettings.fieldArtistUnicode")}>
                <TextInput value={meta.artistUnicode} readOnly={!editable} onChange={(e) => onMetaChange?.({ artistUnicode: e.target.value })} />
              </FieldBox>
              <FieldBox label={t("mapSettings.fieldCreator")}>
                <TextInput value={meta.creator} readOnly={!editable} onChange={(e) => onMetaChange?.({ creator: e.target.value })} />
              </FieldBox>
              <FieldBox label={t("mapSettings.fieldSource")}>
                <TextInput value={meta.source} readOnly={!editable} onChange={(e) => onMetaChange?.({ source: e.target.value })} />
              </FieldBox>
            </div>
          </section>

          {draft && (
            <section className="ce-ms-section">
              <div className="ce-ms-grid ce-ms-grid-1">
                <FieldBox label={t("mapSettings.fieldDifficultyName")}>
                  <TextInput value={draft.name} readOnly={!editable} onChange={(e) => onDiffChange?.({ name: e.target.value })} />
                </FieldBox>
                <FieldBox label={t("mapSettings.fieldTags")}>
                  <TextInput value={meta.tags} readOnly={!editable} onChange={(e) => onMetaChange?.({ tags: e.target.value })} placeholder={t("mapSettings.tagsPlaceholder")} />
                </FieldBox>
              </div>
              <div className="ce-ms-grid ce-ms-grid-3 ce-ms-gap-top">
                <FieldBox label={t("diffModal.od")}>
                  <DraftNumberInput min={0} max={10} step={0.1} value={draft.overallDifficulty} readOnly={!editable} onValueChange={(v) => { if (v !== draft.overallDifficulty) onDiffChange?.({ overallDifficulty: v }); }} />
                </FieldBox>
                <FieldBox label={t("diffModal.hp")}>
                  <DraftNumberInput min={0} max={10} step={0.1} value={draft.hpDrainRate} readOnly={!editable} onValueChange={(v) => { if (v !== draft.hpDrainRate) onDiffChange?.({ hpDrainRate: v }); }} />
                </FieldBox>
                <FieldBox label={t("diffModal.keys")}>
                  <DraftNumberInput min={1} max={18} step={1} value={draft.keyCount} readOnly={!editable || !onRemapKeys} title={t("diffModal.keysLocked")} onValueChange={(raw) => { const v = Math.round(raw); if (v >= 1 && v <= 18 && v !== draft.keyCount) onRemapKeys?.(v); }} />
                </FieldBox>
              </div>
            </section>
          )}

          <section className="ce-ms-section">
            <div className="ce-ms-grid">
              <FieldBox label={t("mapSettings.beatmapId")} shortLabel={t("mapSettings.beatmapIdShort")}>
                <TextInput type="number" step={1} value={draft?.beatmapId ?? ""} readOnly={!editable} onChange={(e) => onDiffChange?.({ beatmapId: e.target.value })} placeholder="0" />
              </FieldBox>
              <FieldBox label={t("mapSettings.beatmapSetId")} shortLabel={t("mapSettings.beatmapSetIdShort")}>
                <TextInput type="number" step={1} value={meta.beatmapSetId} readOnly={!editable} onChange={(e) => onMetaChange?.({ beatmapSetId: e.target.value })} placeholder="-1" />
              </FieldBox>
            </div>
          </section>
        </div>
      </div>
    </Modal>
  );
}

/** A compact vertical field: small caption over an input that fills its grid cell. */
function FieldBox({ label, shortLabel, children }: { label: string; shortLabel?: string; children: ReactNode }) {
  return (
    <label className="ce-ms-field">
      <span title={label} className="ce-ms-field-label">{shortLabel ?? label}</span>
      <span className="ce-ms-control">{children}</span>
    </label>
  );
}