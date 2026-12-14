// Design > Part preview: pressing a part in the list opens its photo large, with its name and where it is, Previous and Next through
// the list as it is filtered, and Edit part or More details (the part's page).
import { useEffect } from "react";
import type { Row } from "@team6220/data/inventory";
import { NoPhoto } from "./icons";
import { Photo } from "./photos";
import { partHref, type InventoryData } from "./shared";

export function PartPreview({ data, list, id, onShow, onClose }: { data: InventoryData; list: Row[]; id: string; onShow: (id: string) => void; onClose: () => void }) {
  const at = list.findIndex((p) => p.id === id);
  const part = list[at] ?? data.get("parts", id);
  const previous = at > 0 ? list[at - 1] : undefined;
  const next = at >= 0 && at < list.length - 1 ? list[at + 1] : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && previous) onShow(previous.id);
      if (e.key === "ArrowRight" && next) onShow(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next, onShow, onClose]);

  if (!part) return null;
  return (
    <div className="inv-lightbox" role="dialog" aria-modal="true" aria-label={`${part.name} preview`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="inv-preview">
        <div className="inv-preview-top">
          <button type="button" className="inv-close" onClick={onClose} aria-label="Close the preview">✕ Close</button>
        </div>
        <div className="inv-preview-pic">{part.imageId ? <Photo imageId={String(part.imageId)} width={1200} alt={`${part.name} photo`} /> : <NoPhoto size={120} />}</div>
        <div className="inv-preview-name">
          <div className="inv-h">{String(part.name)}</div>
          <div className="inv-preview-where">{data.where(part.locationId) || "No location"}</div>
        </div>
        <div className="k-row">
          {!data.readOnly && <a className="inv-btn is-primary" href={partHref(part.id, true)}>Edit part</a>}
          <a className="inv-btn" href={partHref(part.id)}>More details</a>
        </div>
        <div className="inv-preview-nav">
          <button type="button" className="inv-btn" disabled={!previous} onClick={() => previous && onShow(previous.id)}>‹ Previous</button>
          <span className="inv-sub">{at >= 0 ? `${at + 1} of ${list.length}` : ""}</span>
          <button type="button" className="inv-btn" disabled={!next} onClick={() => next && onShow(next.id)}>Next ›</button>
        </div>
      </div>
    </div>
  );
}
