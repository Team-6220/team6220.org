// A part's cut plan: the stock piece it is planned on, drawn to scale, with this part's reserved spots in gold and anything else reserved on
// the same piece dimmed. Reads Inventory's cut jobs (the Cut planner reserved them). A finished part says what it was cut from.
import { useEffect, useState } from "react";
import { cutting, type Part } from "@team6220/data";
import { Box } from "@team6220/ui";
import { formatInches } from "@team6220/cut-engine";
import { PieceDrawing } from "./PieceDrawing";

type Loaded = Awaited<ReturnType<typeof cutting.load>>;

export function CutPlan({ part }: { part: Part }) {
  const planned = (part.cutJobIds ?? []).length > 0;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!planned || part.status === "done" || part.status === "cancelled") return;
    cutting.load().then(setData, () => setError(true));
  }, [planned, part.status, part._id]);

  if (!planned) {
    return (
      <Box className="k-form">
        <p className="k-hint">{part.method === "print" ? "3D prints are not cut from stock." : "Not planned on stock yet."}{part.method !== "print" && part.status !== "done" && part.status !== "cancelled" && <> <a href="/apps/production/planner">Plan it in the Cut planner</a>.</>}</p>
      </Box>
    );
  }
  if (part.status === "done" || part.status === "cancelled") {
    return <Box className="k-form"><p className="k-hint">{part.status === "done" ? `Cut from ${part.cutStock}. The leftover is in Inventory.` : "Cancelled: its spots on the stock were given back."}</p></Box>;
  }
  if (error) return <Box className="k-form"><p className="k-hint">Planned on {part.cutStock}. Inventory's stock couldn't be loaded to draw it.</p></Box>;
  if (!data) return <Box className="k-form"><p className="k-hint" role="status">Loading the plan…</p></Box>;

  const mine = data.reserved.filter((r) => part.cutJobIds.includes(r.jobId));
  const pieces = [...new Map(mine.map((r) => [`${r.pieceId}#${r.copy}`, r])).values()].map((first) => ({
    piece: data.pieces.find((p) => p.id === first.pieceId),
    copy: first.copy,
    spots: data.reserved.filter((r) => r.pieceId === first.pieceId && r.copy === first.copy),
  }));
  if (!pieces.length || pieces.every((p) => !p.piece)) {
    return <Box className="k-form"><p className="k-hint">Planned on {part.cutStock}, but its stock piece has changed since. Plan it again in the Cut planner.</p></Box>;
  }
  return (
    <Box className="k-form">
      <p className="k-hint">{part.cutStock} · {mine.length} reserved {mine.length === 1 ? "spot" : "spots"}. This part is in gold; other reserved cuts on the same piece are dimmed.</p>
      <div className="prod__pieces">
        {pieces.filter((p) => p.piece).map(({ piece, copy, spots }) => (
          <PieceDrawing
            key={`${piece!.id}#${copy}`}
            points={piece!.points}
            title={`${piece!.description || "Stock piece"}${piece!.quantity > 1 ? ` (sheet ${copy + 1} of ${piece!.quantity})` : ""} · ${formatInches(Math.max(...piece!.points.map((q) => q[0])))} × ${formatInches(Math.max(...piece!.points.map((q) => q[1])))}`}
            parts={spots.map((r) => ({ placement: r.placement, label: part.cutJobIds.includes(r.jobId) ? part.partName : r.partName, kind: part.cutJobIds.includes(r.jobId) ? ("new" as const) : ("reserved" as const) }))}
          />
        ))}
      </div>
    </Box>
  );
}
