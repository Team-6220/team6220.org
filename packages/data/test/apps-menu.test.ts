// The sidebar menu (packages/assets/data/apps.json) and the pages must agree: an app with menu items must be marked
// `ready` (or the sidebar shows no menu), and every item's address must be a real page. Production shipped without
// `ready` once and its menu did nothing.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../..");
const apps = JSON.parse(readFileSync(resolve(root, "packages/assets/data/apps.json"), "utf8")) as {
  id: string; href: string; ready?: boolean; sections?: { label: string; items: { name: string; view: string }[] }[];
}[];

const pageFor = (a: (typeof apps)[number], view: string) => {
  const base = resolve(root, "src/pages", a.href.replace(/^\//, ""));
  return view ? existsSync(`${base}/${view}.astro`) || existsSync(`${base}/${view}/index.astro`) : existsSync(`${base}/index.astro`);
};

describe("app menus", () => {
  const withMenus = apps.filter((a) => (a.sections ?? []).some((s) => s.items.length));

  it("shows an app's menu exactly when every one of its items has a page (apps still being rebuilt have no menu yet)", () => {
    const wrong = withMenus
      .map((a) => ({ id: a.id, ready: !!a.ready, pages: (a.sections ?? []).flatMap((s) => s.items).every((i) => pageFor(a, i.view)) }))
      .filter((a) => a.ready !== a.pages);
    expect(wrong).toEqual([]);
  });

  it("never shows a menu item that has no page", () => {
    const missing = withMenus
      .filter((a) => a.ready)
      .flatMap((a) => (a.sections ?? []).flatMap((s) => s.items).filter((i) => !pageFor(a, i.view)).map((i) => `${a.id}: ${i.name}`));
    expect(missing).toEqual([]);
  });
});
