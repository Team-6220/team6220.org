// The photo part of an edit form: the picture now, and where to change it. (Uploads go to the team's Drive through the Files helper.)
import { Btn } from "@team6220/ui";
import type { TableKey } from "@team6220/data/inventory";
import { driveThumb } from "./photos";
import type { InventoryData } from "./shared";

export function PhotoEditor({ data, imageId }: { data: InventoryData; table: TableKey; id?: string; imageId: string; onChange: (id: string) => void }) {
  return (
    <div className="inv-photo-edit">
      {imageId ? <img src={driveThumb(imageId, 240)} alt="" width={120} height={120} /> : <div className="inv-photo is-empty">No photo yet</div>}
      <div className="k-row">
        <Btn onClick={() => data.say("Uploading photos is not connected yet. Existing photos still show.", "error")}>Upload a photo</Btn>
      </div>
    </div>
  );
}
