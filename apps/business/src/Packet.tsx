// /apps/business/packet: the sponsorship packet (PDF). Operations and leads upload the new year's; students download it for pitches.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, DataTable, Icon, Note, PageHeader, Screen, Section, type Column } from "@team6220/ui";
import { FileDrop, ErrorNote } from "./student";

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function Packet({ me }: { me: Me }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof business.packet>> | null>(null);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void business.packet().then(setData, (e) => setError(e instanceof Error ? e.message : "We couldn't load the packet.")), []);
  if (!data) return <Screen><PageHeader title="Sponsorship packet" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;

  const choose = (f: File) => {
    setError("");
    if (f.type !== "application/pdf") return setError("The packet has to be a PDF.");
    if (f.size > 25 * 1024 * 1024) return setError("Pick a PDF up to 25 MB.");
    setFile(f);
  };
  const [opening, setOpening] = useState("");
  const open = (id: string) => { setError(""); setOpening(id); void business.openPacket(id).catch((e) => setError(e instanceof Error ? e.message : "That didn't open.")).finally(() => setOpening("")); };
  const upload = async () => {
    if (!file) return;
    setError(""); setBusy(true);
    try { setData(await business.uploadPacket(file)); setFile(null); } catch (e) { setError(e instanceof Error ? e.message : "That didn't upload."); } finally { setBusy(false); }
  };
  const columns: Column<business.PacketRow>[] = [
    { key: "name", label: "Version", width: "minmax(0, 2fr)", menu: ["text"] },
    { key: "uploadedAt", label: "Uploaded", width: "130px", menu: ["date"], render: (r) => day(r.uploadedAt) },
    { key: "uploadedBy", label: "By", width: "minmax(0, 1fr)", menu: ["group"] },
  ];
  const current = data.current;
  return (
    <Screen>
      <PageHeader title="Sponsorship packet" sub="Operations and leads can upload the new year's packet. Every sponsor pitch uses the newest one." />
      <ErrorNote message={error} />
      {current ? (
        <div className="k-box biz-box biz-row">
          <Icon name="download" />
          <span className="biz-ready-text"><strong>{current.file.name}</strong><br /><span className="k-hint">Uploaded {day(current.uploadedAt)} by {current.uploadedBy} · {mb(current.file.size)}</span></span>
          <Btn disabled={!!opening} onClick={() => open(current._id)}>{opening === current._id ? "Getting it…" : "Download"}</Btn>
        </div>
      ) : <Note>No packet has been uploaded yet.</Note>}
      {me.roles.packetUploader && (
        <Section title="Upload a new version">
          <FileDrop label="The new packet (PDF)" hint="Drop the PDF here, or click to choose" file={file ? { id: "", name: file.name, size: file.size } : null} onFile={choose} />
          <div className="biz-row"><Btn kind="primary" disabled={!file || busy} onClick={() => void upload()}>{busy ? "Uploading…" : "Replace the packet"}</Btn><span className="k-hint">Replacing makes this the packet every sponsor pitch uses. The old version stays in the history below.</span></div>
        </Section>
      )}
      <Section title="History">
        <DataTable columns={columns} rows={data.history} rowKey={(r) => r._id} sort={{ key: "uploadedAt", dir: "desc" }} actionsWidth="110px" actions={(r) => <Btn small disabled={!!opening} onClick={() => open(r._id)}>{opening === r._id ? "Getting it…" : "Download"}</Btn>} empty="Nothing uploaded yet." />
      </Section>
    </Screen>
  );
}
