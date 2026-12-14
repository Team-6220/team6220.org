// Reading a CSV file into tracker rows (the "Import from a CSV file" menu on the Sponsor and Grant trackers). Pure, so the
// server and the demo backend can both use it. The first line names the columns, in any order; names are matched loosely
// ("Company", "company name" and "Company Name" are the same).

/** The cells of a CSV text: quoted cells, commas and line breaks inside quotes, and a leading byte-order mark are handled. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const FIELDS: Record<"sponsor" | "grant", Record<string, string>> = {
  sponsor: {
    company: "company", companyname: "company", name: "company", sponsor: "company",
    studentcontact: "studentContact", student: "studentContact",
    contact: "contact", companycontact: "contact", email: "contact",
    status: "status", stage: "status",
    typeofsupport: "support", support: "support",
    amount: "amount", amountordetails: "amount", details: "amount",
    notes: "notes", note: "notes",
    tier: "tier",
    typeoffunder: "kind", funder: "kind", funderkind: "kind", kind: "kind",
  },
  grant: {
    grant: "title", granttitle: "title", title: "title", name: "title",
    organization: "organization", company: "organization", organizationorcompany: "organization",
    link: "link", applicationlink: "link", url: "link",
    writer: "writer", grantwriter: "writer",
    status: "status", stage: "status",
    deadline: "deadline",
    amount: "amount", received: "amount",
    notes: "notes", note: "notes",
    typeoffunder: "kind", funder: "kind", kindoffunder: "kind", kind: "kind",
  },
};

/** One object per data line, keyed by the tracker's field names. Columns that aren't recognised are left out. */
export function rowsFromCsv(kind: "sponsor" | "grant", text: string): Record<string, string>[] {
  const [head, ...lines] = parseCsv(text);
  if (!head) return [];
  const map = head.map((h) => FIELDS[kind][h.toLowerCase().replace(/[^a-z]/g, "")] ?? "");
  return lines.map((line) => {
    const out: Record<string, string> = {};
    map.forEach((field, i) => { if (field && line[i]?.trim() && !(field in out)) out[field] = line[i].trim(); });
    return out;
  });
}
