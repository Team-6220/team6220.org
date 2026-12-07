// Photos. A part's, tool's or packing item's picture is a file in the team's Google Drive (shared by link), kept as its Drive file ID
// (`imageId`). Drive makes the sizes. Uploading a new one goes through the team's Files helper (see photoUpload in ./photoUpload.ts).
import { useEffect, useState, type ReactNode } from "react";
import { Btn } from "@team6220/ui";
import { photoUrl } from "./photoUpload";

/** The address of a Drive photo at a given width. */
export const driveThumb = (fileId: string, width = 400) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${width}`;

/** What to show for a photo: older ones come straight from Drive; ones uploaded here ("drive:<id>") are fetched through the site. */
export function usePhotoSrc(imageId: string, width: number): string {
  const kept = imageId.startsWith("drive:");
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!kept) return;
    let live = true;
    photoUrl(imageId).then((url) => live && setSrc(url), () => live && setSrc(""));
    return () => { live = false; };
  }, [imageId, kept]);
  return kept ? src : imageId ? driveThumb(imageId, width) : "";
}

/** A picture of an item at a size. */
export function Photo({ imageId, width, ...rest }: { imageId: string; width: number } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src">) {
  const src = usePhotoSrc(imageId, width);
  return src ? <img src={src} {...rest} /> : <span className="inv-thumb is-loading" aria-hidden="true" />;
}

/** A small square picture for a list row. */
export function Thumb({ imageId, name }: { imageId: string; name: string }) {
  if (!imageId) return null;
  return <Photo imageId={imageId} width={96} className="inv-thumb" alt="" aria-hidden="true" height={34} loading="lazy" title={name} />;
}

/** The picture on a page. Press it to see it large (the photo preview from the design). */
export function PhotoBox({ imageId, name, caption, previous, next, more }: { imageId: string; name: string; caption?: string; previous?: string; next?: string; more?: ReactNode }) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get("photo") === "1");
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowLeft" && previous) location.assign(`${previous}&photo=1`);
      if (e.key === "ArrowRight" && next) location.assign(`${next}&photo=1`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, previous, next]);

  if (!imageId) return <div className="inv-photo is-empty" role="img" aria-label={`No photo of ${name}`}>No photo yet</div>;
  return (
    <>
      <button type="button" className="inv-photo" aria-label={`Show ${name} large`} onClick={() => setOpen(true)}>
        <Photo imageId={imageId} width={800} alt={name} />
        <span className="inv-photo-hint">Tap to enlarge</span>
      </button>
      {open && (
        <div className="inv-lightbox" role="dialog" aria-modal="true" aria-label={`${name} photo`} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="k-box inv-lightbox-card">
            <div className="inv-lightbox-top">
              {previous ? <Btn href={`${previous}&photo=1`}>‹ Previous</Btn> : <span />}
              <span className="inv-lightbox-gap" />
              {next && <Btn href={`${next}&photo=1`}>Next ›</Btn>}
              <Btn onClick={() => setOpen(false)}>Close</Btn>
            </div>
            <Photo imageId={imageId} width={1600} alt={name} />
            <div className="inv-lightbox-name"><strong>{name}</strong>{caption && <span>{caption}</span>}</div>
            {more && <div className="k-row">{more}</div>}
          </div>
        </div>
      )}
    </>
  );
}
