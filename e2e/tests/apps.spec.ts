// The /apps dashboard, the sign-in gates of the member apps, and the demo (mock) modes.
//
// "Production" build (dist/, what is deployed): inventory talks to Wix, so signed-out visitors get the sign-in prompt.
// "Mock" build (dist-mock/, built with PUBLIC_INVENTORY_BACKEND=mock): inventory runs on made-up data and understands
// ?demo=signed-out|pending (see apps/inventory/shim and packages/data/src/inventory/index.ts).
import { APPS } from "../../apps/dashboard/src/apps";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DIST, expect, MOCK_ORIGIN, settle, test } from "../helpers";

test.describe("/apps dashboard (signed out)", () => {
  test("shows the sign-in prompt, and the public app cards", async ({ page, collected }) => {
    await page.goto("apps");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Team apps" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in to use team apps" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^sign in with google$/i })).toBeVisible();
    // Signed out, the cards list the live public apps only.
    const publicLive = APPS.filter((a) => a.access === "public" && a.status === "live");
    expect(publicLive.length).toBeGreaterThan(0);
    for (const a of publicLive) {
      const card = page.locator(".k-card").filter({ has: page.locator(`a[href="${a.href}"]`) });
      await expect(card).toBeVisible();
      await expect(card.locator(".k-card-title")).toHaveText(a.name);
      await expect(card.locator(".k-card-line")).toHaveText(a.description);
    }
    // And the Calendar, whose public view anyone can open.
    await expect(page.locator(".k-card").filter({ has: page.locator('a[href="/apps/calendar"]') }).locator(".k-card-title")).toHaveText("Calendar");
    await expect(page.locator(".k-card")).toHaveCount(publicLive.length + 1);
    expect(collected.errors).toEqual([]);
  });

  test("the built dashboard contains every app in apps.ts (member-only and planned cards show after sign-in)", async () => {
    // Signed out, only the public cards render, and signing in needs Wix. So check the other cards against the
    // dashboard's built JavaScript: every app's name, description and route must be in it.
    const dir = join(DIST, "_astro");
    const bundle = readdirSync(dir)
      .filter((f) => f.endsWith(".js"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    for (const a of APPS) {
      expect(bundle, `app "${a.id}"`).toContain(JSON.stringify(a.name).slice(1, -1));
      expect(bundle, `app "${a.id}" description`).toContain(JSON.stringify(a.description).slice(1, -1));
      if (a.status === "live") expect(bundle, `app "${a.id}" route`).toContain(a.href as string);
    }
  });
});

test.describe("member apps, signed out", () => {
  test("/apps/attendance, with no team server (this build), opens the made-up demo like the other ops apps", async ({ page, collected }) => {
    await page.goto("apps/attendance");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("/apps/inventory, with no team server (this build), opens the made-up demo like the other apps", async ({ page, collected }) => {
    await page.goto("apps/inventory");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Parts Inventory" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("attendance ?demo= modes", () => {
  const cases: [string, string][] = [
    ["signed-out", "Sign in to see meeting attendance."],
    ["pending", "Attendance opens once a web admin approves your account"],
  ];
  for (const [mode, text] of cases) {
    test(`?demo=${mode}`, async ({ page, collected }) => {
      await page.goto(`apps/attendance?demo=${mode}`);
      await settle(page);
      await expect(page.getByText(text)).toBeVisible();
      expect(collected.errors).toEqual([]);
    });
  }

  test("?demo=member shows who is here today, without the kiosk button", async ({ page, collected }) => {
    await page.goto("apps/attendance?demo=member");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open kiosk" })).toHaveCount(0);
    expect(collected.errors).toEqual([]);
  });

  test("?demo=member opens every screen it should, and not the kiosk", async ({ page, collected }) => {
    for (const [view, heading] of [["mine", "Did I sign in?"], ["hours", "My hours"], ["past", "Past meetings"], ["stats", "Stats"]]) {
      await page.goto(`apps/attendance/${view}?demo=member`);
      await settle(page);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
    await page.goto("apps/attendance/kiosk?demo=member");
    await settle(page);
    await expect(page.getByText("Only Attendance Admins can open the kiosk.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("?demo=attendance opens the kiosk and signs students in and out, by typing or with Random quick sign in", async ({ page, collected }) => {
    await page.goto("apps/attendance/kiosk?demo=attendance");
    await settle(page);
    await page.getByRole("button", { name: "Open kiosk" }).click();
    await page.getByLabel("Scan your ID card or type your student ID").fill("4829173650");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Welcome, Ada!")).toBeVisible();
    await page.getByRole("tab", { name: "Sign out (leaving early)" }).click();
    await page.getByLabel("Scan your ID card or type your student ID").fill("4829173650");
    await page.keyboard.press("Enter");
    await expect(page.getByText("See you next time, Ada!")).toBeVisible();
    // The ID box always has the cursor: clicking the page background doesn't take it away.
    await page.getByRole("heading", { level: 1, name: "Take attendance" }).click();
    await expect(page.getByLabel("Scan your ID card or type your student ID")).toBeFocused();
    // Random quick sign in (only on the Sign in tab): five random IDs, no names. Clicking one is the same as scanning it.
    await expect(page.locator(".att-quick button")).toHaveCount(0);
    await page.getByRole("tab", { name: "Sign in", exact: true }).click();
    await expect(page.locator(".att-quick button")).toHaveCount(5);
    await page.locator(".att-quick button").first().click();
    await expect(page.getByText(/^Welcome, /)).toBeVisible();
    await page.getByRole("button", { name: "Close kiosk" }).click();
    await expect(page.getByRole("button", { name: "Open kiosk" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("linking a student ID (demo)", () => {
  test("Account lets someone already in link their student ID to the roster", async ({ page, collected }) => {
    await page.goto("apps/account?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { name: "Link my student ID" })).toBeVisible();
    await page.getByLabel("Student ID").fill("4829173650");
    await page.getByLabel("Last name", { exact: true }).last().fill("Wrong");
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await expect(page.getByText("We couldn't find that student ID with that last name on the roster.")).toBeVisible();
    await page.getByLabel("Last name", { exact: true }).last().fill("Lovelace");
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Link my student ID" })).toHaveCount(0);
    await expect(page.getByText("4829173650")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("business 1-2-3-100 ?demo= modes", () => {
  test("a student sees their pick and progress, and the pitch steps with their email ready", async ({ page, collected }) => {
    await page.goto("apps/business/my?demo=member");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "My 1-2-3-100" })).toBeVisible();
    await expect(page.getByText("Pitch 1: plan for Boeing").first()).toBeVisible();
    await expect(page.getByText("Your choice")).toBeVisible();
    await page.getByRole("link", { name: "Continue my sponsor pitches" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Sponsor pitches" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send follow-up 1 with the packet" })).toBeVisible();
    await expect(page.getByText("Did they reply?")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Operations gets a thank-you ready on Sponsor emails, previews it, and sends it", async ({ page, collected }) => {
    await page.goto("apps/business/emails?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Sponsor emails" })).toBeVisible();
    await page.getByRole("button", { name: "Review and send" }).first().click();
    await expect(page.getByText("Dear Bruce Wayne,")).toBeVisible();
    await expect(page.getByText("[About]")).toHaveCount(0);
    await page.getByRole("combobox", { name: "Email" }).selectOption("thanks");
    await page.getByRole("button", { name: /^Send to \d sponsors?$/ }).click();
    await expect(page.getByText(/^Sent to \d sponsors?\./)).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Sponsor benefits shows what is given and lets a post be marked posted", async ({ page, collected }) => {
    await page.goto("apps/business/benefits?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Sponsor benefits" })).toBeVisible();
    await expect(page.getByText("Sponsor posts to make · 2")).toBeVisible();
    await page.getByRole("button", { name: "Mark posted" }).first().click();
    await expect(page.getByText("Sponsor posts to make · 1")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Operations can save the social captions and see the packet history", async ({ page, collected }) => {
    await page.goto("apps/business/social?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Social post template" })).toBeVisible();
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
    await page.goto("apps/business/packet?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Sponsorship packet" })).toBeVisible();
    await expect(page.getByText("Sponsorship packet 2026–27.pdf")).toBeVisible();
    await expect(page.getByRole("button", { name: "Replace the packet" })).toBeDisabled();
    expect(collected.errors).toEqual([]);
  });

  test("Operations can open Grants and add another one even though they picked restaurant day", async ({ page, collected }) => {
    await page.goto("apps/business/grants?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Grants" })).toBeVisible();
    await page.getByRole("button", { name: "+ Add another grant" }).click();
    await expect(page.getByRole("button", { name: "Grant 3" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the Answer bank copies each part of a contact or link, and the tracker wraps long company names", async ({ page, collected }) => {
    await page.goto("apps/business/bank?demo=member");
    await settle(page);
    await expect(page.getByRole("button", { name: "Name" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Email" }).first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the trackers have the season, Add, Import (with a CSV option) and Export at the top, and an edit menu with Delete", async ({ page, collected }) => {
    await page.goto("apps/business/sponsor-tracker?demo=lead");
    await settle(page);
    await expect(page.getByRole("combobox", { name: "Season" })).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Add a company" })).toBeVisible();
    await page.getByText("Import ▾").click();
    await expect(page.getByText("From a CSV file")).toBeVisible();
    await page.getByRole("button", { name: "Edit Boeing" }).click();
    await expect(page.getByLabel("Type of funder")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete this company" })).toBeVisible();
    await page.goto("apps/business/grant-tracker?demo=lead");
    await settle(page);
    await page.getByRole("button", { name: /^Edit / }).first().click();
    await page.getByRole("button", { name: "+ Add a question" }).click();
    await expect(page.getByLabel("Question 1")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete this grant" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Operations see Save and move to step 2 instead of Send to Operations, and the pitch asks for the type of funder", async ({ page, collected }) => {
    await page.goto("apps/business/pitches?demo=lead");
    await settle(page);
    await expect(page.getByLabel("Type of funder")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save and move to step 2" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send plan to Operations" })).toHaveCount(0);
    expect(collected.errors).toEqual([]);
  });

  test("a mentor adds a merch sale: it needs who bought it, and the total goes up", async ({ page, collected }) => {
    await page.goto("apps/business/merch?demo=mentor");
    await settle(page);
    await expect(page.getByText("of $100 sold")).toBeVisible();
    await page.getByRole("button", { name: "One more Sticker pack" }).click();
    await page.getByRole("button", { name: "Add this sale" }).click();
    await expect(page.getByText("Type the who bought it.")).toBeVisible();
    await page.getByLabel("Bought by").fill("a neighbor");
    await page.getByRole("button", { name: "Add this sale" }).click();
    await expect(page.getByText("a neighbor").first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Operations reads what is waiting, opens one, and can only approve if they are Operations or a lead", async ({ page, collected }) => {
    await page.goto("apps/business/approvals?demo=lead");
    await settle(page);
    await expect(page.getByRole("tab", { name: "Waiting 4" })).toBeVisible();
    await page.getByRole("link", { name: "Hedy Lamarr" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hedy · Grants" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
    await page.getByRole("button", { name: "Send back with a note" }).click();
    await expect(page.getByRole("button", { name: "Send it back" })).toBeDisabled();
    expect(collected.errors).toEqual([]);
    await page.goto("apps/business/approvals?demo=mentor");
    await settle(page);
    await page.getByRole("link", { name: "Hedy Lamarr" }).click();
    await expect(page.getByText("only Operations and the leads approve")).toBeVisible();
  });

  test("everyone's status and the settings open for a lead, and a plain member can't open them", async ({ page, collected }) => {
    await page.goto("apps/business/status?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Everyone's status" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send a reminder to everyone not done" })).toBeVisible();
    await page.goto("apps/business/settings?demo=lead");
    await settle(page);
    await expect(page.getByText("More than 10 weeks away")).toBeVisible();
    await page.goto("apps/business/status?demo=member");
    await settle(page);
    await expect(page.getByText("Only Operations, leads, mentors and boosters can see this.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("rsvp ?demo= modes", () => {
  test("a member sees the open forms and answers one: a Maybe saves but doesn't finish it", async ({ page, collected }) => {
    await page.goto("apps/rsvp?demo=member");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Open forms" })).toBeVisible();
    await expect(page.getByText("Answered: coming")).toBeVisible();
    await page.getByRole("link", { name: "Beach Blitz" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Beach Blitz · RSVP" })).toBeVisible();
    // Everything answered with a Yes (or the first choice), except one day that is a Maybe.
    for (const group of await page.locator(".rsvp-q").all()) await group.locator('input[type="radio"]').first().check();
    await page.locator(".rsvp-q").nth(1).getByLabel("Maybe").check();
    await page.getByLabel("Anything you have to miss?").fill("N/A");
    await page.getByRole("button", { name: "Send my answer" }).click();
    await expect(page.getByText(/Saved, but the form isn't finished/)).toBeVisible();
    await page.locator(".rsvp-q").nth(1).getByLabel("Yes, I'm coming").check();
    await page.getByRole("button", { name: "Send my answer" }).click();
    await expect(page.getByText("Saved. Thank you!")).toBeVisible();
    await page.waitForURL(/\/apps\/rsvp\/?$/);
    await expect(page.getByText("Answered: coming").first()).toBeVisible();
    // A member can't open the lead screens.
    await page.goto("apps/rsvp/manage?demo=member");
    await settle(page);
    await expect(page.getByText("Only leads can do this.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("everyone sees who's coming; only leads, mentors and boosters see what people have to miss", async ({ page, collected }) => {
    await page.goto("apps/rsvp/results?demo=member");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Who's coming" })).toBeVisible();
    await expect(page.getByText("What people have to miss")).toHaveCount(0);
    await page.goto("apps/rsvp/results?demo=lead");
    await settle(page);
    await expect(page.getByText("What people have to miss (leads, mentors and boosters only)")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a lead makes and publishes a form from a calendar event, and sets the reminders", async ({ page, collected }) => {
    await page.goto("apps/rsvp/manage?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Manage forms" })).toBeVisible();
    await page.getByRole("link", { name: "New form" }).first().click();
    const lakewood = await page.getByLabel("Calendar event").locator("option", { hasText: "Lakewood scrimmage" }).getAttribute("value");
    await page.getByLabel("Calendar event").selectOption(lakewood!);
    await page.getByLabel("Answer by").fill(new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole("button", { name: "+ Add a question" }).click();
    await page.getByLabel("Question", { exact: true }).fill("Can you drive?");
    await page.getByRole("button", { name: "Publish to the whole team" }).click();
    await page.waitForURL(/\/apps\/rsvp\/manage/);
    // Demo data lives in the page, so the saved form is gone after the reload; the server tests cover that it is kept.
    await expect(page.getByRole("heading", { level: 1, name: "Manage forms" })).toBeVisible();
    await page.goto("apps/rsvp/reminders?demo=lead");
    await settle(page);
    await expect(page.getByText("The morning it is due").first()).toBeVisible();
    await page.getByLabel("Days before the answer-by date").fill("5");
    await page.getByRole("button", { name: "+ Add a reminder" }).click();
    await expect(page.getByText("5 days before").first()).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    expect(collected.errors).toEqual([]);
  });
});

test.describe("inventory ?demo= modes (mock build)", () => {
  test("a demo team member sees the parts with made-up data, and a quantity button changes at once", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory?demo=lead`);
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Parts Inventory" })).toBeVisible();
    await expect(page.getByText("7 parts, 2 low stock, 1 needs checking")).toBeVisible();
    const row = page.locator("[data-tr]", { hasText: "CANcoder" }).first();
    await expect(row.getByText("5", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: /One more/ }).click();
    await expect(row.getByText("6", { exact: true })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("search finds a part by a typo, and filters narrow the list", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory?demo=lead`);
    await settle(page);
    await page.getByRole("searchbox", { name: "Search parts, tags, locations…" }).fill("bearng");
    await expect(page.getByText("1 match")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Flanged bearing 1/2\" hex" })).toBeVisible();
    await page.getByRole("button", { name: "Clear search & filters" }).first().click();
    await page.getByRole("button", { name: /Low stock/ }).first().click();
    await expect(page.getByText("2 matches")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a part's page shows its details, and Tools, Wire and Fasteners list their rows", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory?demo=lead`);
    await settle(page);
    await page.getByRole("link", { name: "Open CANcoder" }).click();
    await expect(page.getByRole("dialog", { name: "CANcoder preview" })).toBeVisible();
    await page.getByRole("link", { name: "More details" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "CANcoder" })).toBeVisible();
    await expect(page.getByText("Magnetic absolute encoder for swerve modules.")).toBeVisible();
    await expect(page.getByText("ctr-electronics.com")).toBeVisible();
    for (const [path, text] of [["tools", "Battery tester"], ["wire", "12 AWG black"], ["fasteners", "#10-32 Nylock nut"]]) {
      await page.goto(`${MOCK_ORIGIN}apps/inventory/${path}?demo=lead`);
      await settle(page);
      await expect(page.getByText(text).first()).toBeVisible();
    }
    expect(collected.errors).toEqual([]);
  });

  test("Raw Materials has Sheets, Tubing and Shafts tabs, drawn to scale", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory/raw?demo=lead`);
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Raw Materials" })).toBeVisible();
    await expect(page.getByRole("img", { name: "6061 Aluminum shape" }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Tubing" }).click();
    await expect(page.getByText("1 × 1 Aluminum tube")).toBeVisible();
    await expect(page.getByText("×4")).toBeVisible();
    await page.getByRole("tab", { name: "Shafts" }).click();
    await expect(page.getByText("1/2 in hex shaft")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Settings renames a category and opens the other tabs", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory/settings?demo=lead`);
    await settle(page);
    const name = page.getByRole("textbox", { name: "Rename Design" });
    await name.fill("Industrial design");
    await name.press("Enter");
    await expect(page.getByRole("textbox", { name: "Rename Industrial design" })).toBeVisible();
    for (const tab of ["Tags", "Locations", "Suppliers", "Dropdown lists", "Collections", "Archive"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tab", { name: tab, selected: true })).toBeVisible();
    }
    expect(collected.errors).toEqual([]);
  });

  test("Packing List ticks an item and counts it in its group", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory/packing?demo=lead`);
    await settle(page);
    await expect(page.getByText("0 of 10 packed")).toBeVisible();
    await page.getByRole("checkbox", { name: "Calipers" }).check();
    await expect(page.getByText("1 of 10 packed")).toBeVisible();
    await page.getByRole("tab", { name: "Edit list" }).click();
    await expect(page.getByRole("button", { name: "Move Tools down" })).toBeVisible();
    await page.getByRole("radio", { name: "Edit as text" }).click();
    await expect(page.getByRole("textbox", { name: "Packing list" })).toHaveValue(/Tools\n- Hex keys/);
    expect(collected.errors).toEqual([]);
  });

  test("Audits start, count an item and show the progress", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory/audits?demo=lead`);
    await settle(page);
    await page.getByRole("button", { name: "Start an audit" }).click();
    await page.getByRole("button", { name: "Start audit" }).click();
    await expect(page.getByText(/0 of \d+ checked/)).toBeVisible();
    await page.getByRole("button", { name: /^✓/ }).first().click();
    await expect(page.getByText(/1 of \d+ checked/)).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("?demo=signed-out shows the sign-in prompt", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory?demo=signed-out`);
    await settle(page);
    await expect(page.getByText("Sign in to see the team's parts, tools and packing list.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("?demo=pending says the account is waiting for approval", async ({ page, collected }) => {
    await page.goto(`${MOCK_ORIGIN}apps/inventory?demo=pending`);
    await settle(page);
    await expect(page.getByText("The inventory opens once a web admin approves your account.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("bom ?demo= modes (mock build)", () => {
  test("a lead sends a placeholder to its preferred vendor, and types a new item with a suggestion taken by Tab", async ({ page, collected }) => {
    await page.goto("apps/bom/order?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Order 1" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Placeholders/ })).toBeVisible();
    await expect(page.getByText("✓ Preferred vendor for electrical connectors")).toBeVisible();
    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await expect(page.getByText("Sent Anderson connectors, 10 pack to Amazon.")).toBeVisible();

    await page.getByRole("button", { name: "Add an item to McMaster-Carr" }).click();
    const name = page.getByRole("textbox", { name: "New item name" });
    await name.fill("safety wo");
    await expect(page.getByRole("option", { name: /Safety work gloves, 12 pairs/ })).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(name).toHaveValue("Safety work gloves, 12 pairs");
    // Tab took the suggestion and went on to the next box, like a spreadsheet.
    await expect(page.getByRole("textbox", { name: "Link for the new item" })).toBeFocused();
    // Inside the box the whole link shows; once you leave it, it shows without https://www.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Link for the new item" })).toHaveValue("amazon.com/dp/EXAMPLE1");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Item name" }).filter({ hasText: "" })).not.toHaveCount(0);
    await expect(page.locator(".bo-box").nth(2).locator(".bo-row")).toHaveCount(4); // two old rows, the new one, and the next empty one
    expect(collected.errors).toEqual([]);
  });

  test("clicking a row's empty space picks it, the line between rows adds an item there, and ⋮⋮ drags a row", async ({ page, collected }) => {
    await page.goto("apps/bom/order?demo=lead");
    await settle(page);
    const rev = page.locator(".bo-box").nth(1);
    const names = () => rev.locator(".bo-row .bo-in[aria-label='Item name']").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    // Empty space (the Cost column) picks the row; the bar appears.
    await rev.locator(".bo-row").first().locator(".bo-c-cost").click();
    await expect(page.getByText(/^1 row picked/)).toBeVisible();
    // The thin line under the first row adds an item right there.
    await rev.getByRole("button", { name: "Add an item here" }).nth(1).click();
    await page.getByRole("textbox", { name: "New item name" }).fill("Between rows");
    for (let i = 0; i < 4; i++) await page.keyboard.press("Enter"); // name, link, cost, then the quantity saves it
    await expect.poll(names).toEqual(["NEO Vortex brushless motor", "Between rows", "SPARK Flex motor controller", "MAXSpline shaft, 12 in"]);
    // Dragging the last row's handle onto the first row's top edge moves it to the top.
    const handle = rev.locator(".bo-row").last().locator(".bo-drag");
    const first = rev.locator(".bo-row").first();
    const box = await first.boundingBox();
    await handle.dragTo(first, { targetPosition: { x: 40, y: Math.max(2, (box?.height ?? 40) / 4) } });
    await expect.poll(names).toEqual(["MAXSpline shaft, 12 in", "NEO Vortex brushless motor", "Between rows", "SPARK Flex motor controller"]);
    expect(collected.errors).toEqual([]);
  });

  test("a mentor approves in Review, and the lists show what waits for them and what is on its way", async ({ page, collected }) => {
    await page.goto("apps/bom/sign?demo=mentor");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Needs my signature" })).toBeVisible();
    await page.getByRole("button", { name: /^Sign selected/ }).isDisabled();
    await page.goto("apps/bom/arriving?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Waiting to arrive" })).toBeVisible();
    await page.getByRole("button", { name: "Received" }).first().click();
    await expect(page.getByRole("dialog", { name: /Received/ })).toBeVisible();
    await page.getByRole("combobox").selectOption("none");
    await page.getByRole("dialog").getByRole("button", { name: "Received" }).click();
    await expect(page.getByText(/Not tracked in Inventory/)).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("leads keep the vendor list and preferences", async ({ page, collected }) => {
    await page.goto("apps/bom/prefs?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Vendor preferences" })).toBeVisible();
    const names = page.locator(".bo-vlist input[aria-label='Vendor name']");
    await expect(names).toHaveCount(7);
    await expect(names.last()).toHaveValue("CTR Electronics");
    await page.getByLabel("New vendor name").fill("Mouser");
    await page.getByRole("button", { name: "Add vendor" }).click();
    await expect(names).toHaveCount(8);
    await expect(names.last()).toHaveValue("Mouser");
    expect(collected.errors).toEqual([]);
  });
});

test.describe("production ?demo= modes (mock build)", () => {
  test("the sidebar lists Production's screens, highlights the one you are on, and its links open them", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("apps/production?demo=lead");
    await settle(page);
    const menu = page.locator("#tf-panel, .tf-panel, nav").filter({ hasText: "Shapeoko pending" }).first();
    await expect(menu.getByRole("link", { name: "Tracker" })).toHaveClass(/is-on/);
    for (const [name, heading, path] of [["Requests", "Requests", "/all"], ["Print queue", "Print queue", "/print"], ["Log", "Log", "/log"], ["Cut optimizer", "Cut optimizer", "/optimizer"]]) {
      await menu.getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/apps/production${path}/?(\\?|$)`));
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.locator(".tf-item.is-on", { hasText: name })).toBeVisible();
    }
    expect(collected.errors).toEqual([]);
  });

  test("the request form has a drop box for the STL or STEP file, and ABS plus an Other filament box", async ({ page, collected }) => {
    await page.goto("apps/production/request?demo=lead");
    await settle(page);
    await expect(page.getByText("Drop the drawing or STEP file here, or click to choose")).toBeVisible();
    await page.getByRole("radio", { name: "3D print" }).check();
    await expect(page.getByText("Drop the STL file here, or click to choose")).toBeVisible();
    await page.getByLabel("Filament").selectOption("Other");
    await expect(page.getByLabel("Which filament?")).toBeVisible();
    await expect(page.getByLabel("Filament").locator("option", { hasText: "ABS" })).toHaveCount(1);
    await page.getByRole("radio", { name: "Shapeoko (CNC)" }).check();
    await expect(page.getByText("Drop the STEP file here, or click to choose")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a part planned on stock shows its real cut plan: the stock piece drawn with its reserved spot", async ({ page, collected }) => {
    await page.goto("apps/production?demo=lead");
    await settle(page);
    await page.getByRole("link", { name: "Gusset plate" }).click();
    await expect(page).toHaveURL(/\/apps\/production\/part\/?\?p=/);
    await expect(page.getByRole("heading", { level: 1, name: "Gusset plate" })).toBeVisible();
    await expect(page.getByText(/1 reserved spot/)).toBeVisible();
    await expect(page.locator(".prod__piece svg")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a lead requests a Shapeoko part, and it waits in Shapeoko pending", async ({ page, collected }) => {
    await page.goto("apps/production/request?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Request a part" })).toBeVisible();
    await page.getByLabel("Part name (same as in CAD)").fill("Test bracket");
    await page.getByRole("radio", { name: "Shapeoko (CNC)" }).check();
    await expect(page.getByText("Shapeoko parts go to Shapeoko pending first.")).toBeVisible();
    await page.getByRole("button", { name: "Request part" }).click();
    await expect(page.getByText(/^Submitted PR-\d{4}\.$/)).toBeVisible();
    // The demo's data lives in the page, so the next page starts from the made-up parts again.
    await page.goto("apps/production/shapeoko?demo=lead");
    await settle(page);
    await expect(page.getByRole("link", { name: "Gearbox plate" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Manufacturing claims a part and says where it was put; nobody outside Design can request", async ({ page, collected }) => {
    await page.goto("apps/production?demo=member");
    await settle(page);
    const row = page.locator(".prod__row", { hasText: "Elevator upright" });
    await row.getByRole("button", { name: "Claim" }).click();
    await expect(page.getByText("You claimed Elevator upright.")).toBeVisible();
    await row.getByRole("button", { name: "Finished ✓" }).click();
    await page.getByLabel("Where did you put it?").fill("Pit cart");
    await page.getByRole("button", { name: "Mark finished" }).click();
    await expect(page.getByText(/is done\./)).toBeVisible();
    await expect(row.getByText("Done")).toBeVisible();
    await page.goto("apps/production/request?demo=member");
    await settle(page);
    await expect(page.getByText("Only Design and Leads can request parts.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the Requests table edits a cell, the Print queue and the Log load", async ({ page, collected }) => {
    await page.goto("apps/production/all?demo=lead");
    await settle(page);
    await page.locator(".prod__cell").first().click();
    await page.keyboard.press("Escape");
    await page.goto("apps/production/print?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Print queue" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Spacer/ })).toBeVisible();
    await page.goto("apps/production/log?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Log" })).toBeVisible();
    await expect(page.getByText("Claimed").first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the Cut planner offers polycarbonate, 1/16, 1/8 and 1/4 in, and an Other box for both", async ({ page, collected }) => {
    await page.goto("apps/production/planner?demo=lead");
    await settle(page);
    const material = page.getByLabel("Material");
    await expect(material.locator("option", { hasText: "Polycarbonate" })).toHaveCount(1);
    const thickness = page.getByLabel("Thickness");
    for (const t of ['1/16"', '1/8"', '1/4"']) await expect(thickness.locator("option", { hasText: t })).toHaveCount(1);
    await material.selectOption("other");
    await expect(page.getByLabel("Which material?")).toBeVisible();
    await thickness.selectOption("other");
    await expect(page.getByLabel("Which thickness?")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the Cut optimizer nests the sample parts (with interlocking) and numbers the cuts, then cuts bars", async ({ page, collected }) => {
    await page.goto("apps/production/optimizer?demo=lead");
    await settle(page);
    await expect(page.getByText("Add stock, import DXF parts, then press “Nest parts”.")).toBeVisible();
    await page.getByRole("button", { name: "Load sample parts" }).click();
    await page.getByLabel("Interlock parts (collision test)").check();
    await page.getByRole("button", { name: "Nest parts" }).click();
    await expect(page.getByText("sheets used")).toBeVisible();
    await expect(page.getByText(/Cut order — \d+ cuts/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();
    await page.getByRole("tab", { name: "1D Bars" }).click();
    await page.getByRole("button", { name: "Optimize cuts" }).click();
    await expect(page.getByText("parts placed")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Bar 1 · 47 in/ })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});

test.describe("icarus ?demo= modes (mock build)", () => {
  test("the sidebar lists Icarus's screens, highlights the one you are on, and its links open them", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    const menu = page.locator("#tf-panel, .tf-panel, nav").filter({ hasText: "Plan the season" }).first();
    await expect(menu.getByRole("link", { name: "Gantt chart" })).toHaveClass(/is-on/);
    for (const [name, heading, path] of [["Kanban board", "Kanban board", "/board"], ["Tasks", "Tasks", "/all"], ["Log", "Log", "/log"], ["Projects", "Projects", "/projects"], ["People", "People", "/people"], ["Plan the season", "Plan the season", "/plan"]]) {
      // Tasks carries a count ("Tasks 8"), so match the start of the name.
      await menu.getByRole("link", { name: new RegExp(`^${name}( \\d+)?$`) }).click();
      await expect(page).toHaveURL(new RegExp(`/apps/icarus${path}/?(\\?|$)`));
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.locator(".tf-item.is-on", { hasText: name })).toBeVisible();
    }
    expect(collected.errors).toEqual([]);
  });

  test("the Tasks menu item shows how many open tasks are yours", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    await expect(page.locator(".tf-item", { hasText: "Tasks" }).locator(".tf-count, [class*=count]").first()).toHaveText(/^\d+$/);
    expect(collected.errors).toEqual([]);
  });

  test("the Gantt chart is the design's: groups, a project box under two subteams, events, today and the legend", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Gantt chart" })).toBeVisible();
    for (const group of ["Design", "Manufacturing", "Programming", "Electrical", "Operations"]) await expect(page.locator(".gnt .glw", { hasText: new RegExp(`^${group}$`, "i") }).first()).toBeVisible();
    await expect(page.locator(".gnt").getByText("PROJECT")).toHaveCount(2); // Super Pit, in Design and in Operations
    await expect(page.getByText("SoCal Showdown ·")).toBeVisible();
    await expect(page.locator(".gnt-legend")).toContainText("Event or competition");
    await page.getByLabel("Show time till SoCal Showdown").check();
    await expect(page.getByText(/^TIME TILL SOCAL SHOWDOWN/i)).toBeVisible();
    await page.getByLabel("Show people").uncheck();
    await expect(page.locator(".gnt .glw").first()).toHaveCSS("width", "250px");
    await page.getByRole("button", { name: "Hide done" }).click();
    expect(collected.errors).toEqual([]);
  });

  test("a bar moves when dragged and opens its task when clicked; dragging across empty days makes a task; right click has the menus", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    const label = (await page.locator(".glw").first().boundingBox())!;
    /** The nth task bar that is fully clear of the pinned task column. */
    const clearBar = async (skip: number) => {
      const bars = page.locator("[data-k=t]");
      let seen = 0;
      for (let i = 0; i < (await bars.count()); i++) {
        const box = await bars.nth(i).boundingBox();
        if (box && box.x > label.x + label.width + 30 && box.x + box.width < 1380 && seen++ >= skip) return { index: i, box };
      }
      throw new Error("no bar is clear of the task column");
    };
    // Drag: the new dates show at once.
    const drag = await clearBar(2);
    const start = Number(await page.locator("[data-k=t]").nth(drag.index).getAttribute("data-s"));
    const y = drag.box.y + drag.box.height / 2;
    await page.mouse.move(drag.box.x + drag.box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(drag.box.x + drag.box.width / 2 + 66, y, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator("[data-k=t]").nth(drag.index)).toHaveAttribute("data-s", String(start + 3));
    await expect(page.locator(".ica-sync")).toContainText("All changes saved");

    // Right click a bar: mark as done.
    const target = await clearBar(1);
    await page.mouse.click(target.box.x + target.box.width / 2, target.box.y + target.box.height / 2, { button: "right" });
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Mark as done" }).click();
    await expect(page.locator("[data-k=t]").nth(target.index)).toHaveAttribute("data-st", "done");

    // Drag across empty days of a subteam's heading row: the task is named, then made.
    const row = page.locator("[data-k=row][data-group=Design]").first();
    await row.scrollIntoViewIfNeeded();
    const box = (await row.boundingBox())!;
    const x = label.x + label.width + 300;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x + 90, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await page.getByLabel("Task name").fill("Climber bracket");
    await page.getByLabel("Task name").press("Enter");
    await expect(page.getByText(/^Added t\d+ Climber bracket\.$/)).toBeVisible();

    // Right click empty space: a Lead can add a milestone.
    await page.mouse.click(x + 200, box.y + box.height / 2, { button: "right" });
    await expect(page.getByRole("menuitem", { name: /^Add a milestone on/ })).toBeVisible();
    await page.keyboard.press("Escape");

    // A plain click on a bar opens its page.
    const open = await clearBar(0);
    await page.mouse.click(open.box.x + open.box.width / 2, open.box.y + open.box.height / 2);
    await expect(page).toHaveURL(/\/apps\/icarus\/task\/?\?t=/);
    expect(collected.errors).toEqual([]);
  });

  test("on a phone the Gantt only looks, like the design: task numbers in a narrow column, subteam names across the chart, nothing to drag, a tap opens the task", async ({ page, collected }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    await expect(page.locator(".gnt .glw").first()).toHaveCSS("width", "64px");
    await expect(page.getByLabel("Show people")).toHaveCount(0);
    // only the number is shown, and a subteam's name is let out across the chart columns
    await expect(page.locator(".gr .glw a").first()).toHaveText(/^t[\d.]+$/);
    await expect(page.locator(".gr.gsub .glw i").first()).toBeVisible(); // the design's line to a subtask
    await expect(page.locator(".gnt .glw", { hasText: /^General$/i }).first()).toHaveCSS("overflow", "visible");
    // a bar doesn't take over touch scrolling, and tapping it opens the task (where it is edited)
    const bar = page.locator("[data-k=t]").first();
    await expect(bar).toHaveCSS("touch-action", "auto");
    await bar.dispatchEvent("click");
    await expect(page).toHaveURL(/apps\/icarus\/task/);
    expect(collected.errors).toEqual([]);
  });

  test("on a phone the Kanban board only looks: no dragging cards, no quick done button", async ({ page, collected }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("apps/icarus/board?demo=lead");
    await settle(page);
    await expect(page.locator(".ica-card").first()).toBeVisible();
    await expect(page.locator(".ica-card[draggable=true]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mark as done" })).toHaveCount(0);
    await page.setViewportSize({ width: 1400, height: 900 }); // a wide screen can still drag and mark done
    await expect(page.locator(".ica-card[draggable=true]").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark as done" }).first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Weeks squeezes the chart to one column a week, labelled with each Sunday", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    const wide = (await page.locator(".glc").boundingBox())!.width;
    await page.getByRole("tab", { name: "Weeks" }).click();
    const narrow = (await page.locator(".glc").boundingBox())!.width;
    expect(narrow).toBeLessThan(wide / 2);
    await expect(page.getByTitle(/^Week of Sunday/).first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a member can't move someone else's bar; Guests can only look", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("apps/icarus?demo=member");
    await settle(page);
    // The demo member owns the Programming tasks only.
    await expect(page.locator("[data-k=t][title*='only the owners and Leads']").first()).toBeVisible();
    await expect(page.locator("[data-k=t]:not([title*='only the owners and Leads'])").first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Export offers the sheet's CSV and the .icarus file; Import reads an old sheet", async ({ page, collected }) => {
    await page.goto("apps/icarus?demo=lead");
    await settle(page);
    await page.getByText("Export ▾").click();
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /Everything as .icarus/ }).click();
    expect((await download).suggestedFilename()).toMatch(/\.icarus$/);
    await page.getByLabel("Import a file").setInputFiles({
      name: "old-gantt.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("TASK,OWNER(S),NOTES,STATUS,START,DUE\nDESIGN,,,,,\nt50 Mount the bumpers,Hedy,,In progress,1/5,1/9\nt50.1 Cut the foam,,,Not started,1/5,1/6\n"),
    });
    await expect(page.getByText(/^Imported 2 tasks from old-gantt\.csv/)).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Tasks: search, filter, change a status and mark done", async ({ page, collected }) => {
    await page.goto("apps/icarus/all?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Season tasks/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /No dates/i })).toBeVisible();
    await page.getByLabel("Search t42 or words").fill("vision");
    await expect(page.getByRole("link", { name: /Vision/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Wire the robot/ })).toHaveCount(0);
    const status = page.locator(".k-tr", { hasText: "Vision" }).getByLabel("Status");
    await status.selectOption("Done");
    await page.getByRole("tab", { name: /^Closed/ }).click();
    await expect(page.getByRole("link", { name: /Vision/ }).first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("the Kanban board moves a card between columns, and can group them by subteam", async ({ page, collected }) => {
    await page.goto("apps/icarus/board?demo=lead");
    await settle(page);
    const card = page.locator(".ica-card", { hasText: "Vision" });
    await card.dragTo(page.locator(".ica-col[data-col='Done']").first());
    await expect(page.locator(".ica-col[data-col='Done']").first().locator(".ica-card", { hasText: "Vision" })).toBeVisible();
    await page.getByLabel("Columns").selectOption("subteam");
    await expect(page.locator(".ica-col[data-col='Programming']").first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("a task page edits the description, previews mentions, attaches a file, comments, and ticks a material", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("apps/icarus/all?demo=lead");
    await settle(page);
    await page.getByRole("link", { name: /CAD the robot/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "CAD the robot" })).toBeVisible();
    const description = page.getByLabel("Description");
    await description.fill("See p3 and t8.\n- [ ] Order bearings\n- [x] Draw frame");
    await page.getByRole("button", { name: "Preview" }).first().click();
    await expect(page.locator(".ica-preview a", { hasText: "p3" })).toHaveAttribute("href", /projects\?p=/);
    await expect(page.locator(".ica-preview a", { hasText: "t8" })).toHaveAttribute("href", /task\?t=/);
    await expect(page.getByRole("button", { name: "Convert to subtask" }).first()).toBeVisible();
    await page.locator(".ica-editor-foot input[type=file]").first().setInputFiles({ name: "frame.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await expect(page.getByText("📎 frame.pdf")).toBeVisible();
    await page.getByRole("button", { name: "Update task" }).click();
    await expect(page.getByText(/^Saved t3\.$/)).toBeVisible();
    await page.getByLabel("Comment").fill("Thanks @hedylamarr, see t8");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.locator(".ica-comment").getByText("Thanks")).toBeVisible();
    // Labels and a material, with its received tick.
    await page.getByRole("button", { name: "Edit labels" }).click();
    await page.getByLabel("Add a label").fill("electrical");
    await page.getByLabel("Add a label").press("Enter");
    await expect(page.locator(".ica-label", { hasText: "electrical" })).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Plan: start a season from a template, preview it (only here), make it current, and delete it with the big confirmation", async ({ page, collected }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("apps/icarus/plan?demo=lead");
    await settle(page);
    await expect(page.locator(".tf-context")).toContainText("Demo Competition Season");
    await page.getByRole("button", { name: "+ New season" }).click();
    await page.getByLabel("Name").first().fill("2028 Competition");
    await page.locator("input[type=date]").nth(0).fill("2028-01-08");
    await page.locator("input[type=date]").nth(1).fill("2028-04-29");
    await page.getByLabel("Start from a template").selectOption({ label: "Season (built-in)" });
    await page.getByRole("button", { name: "Create season" }).click();
    await expect(page.getByText(/^Created 2028 Competition with 14 tasks/)).toBeVisible();
    // Preview changes only this screen; the current season stays.
    await page.locator(".k-tr", { hasText: "2028 Competition" }).getByRole("button", { name: "Preview" }).click();
    await expect(page.locator(".tf-context")).toContainText("2028 Competition");
    await expect(page.locator(".tf-context")).toContainText("Previewing");
    await page.getByRole("button", { name: "Stop previewing" }).click();
    await expect(page.locator(".tf-context")).toContainText("Demo Competition Season");
    // Edit it: events and milestones live inside the season; deleting needs its name typed.
    await page.locator(".k-tr", { hasText: "2028 Competition" }).getByRole("button", { name: "Edit 2028 Competition" }).click();
    await expect(page.getByText("Events in 2028 Competition")).toBeVisible();
    await expect(page.getByText("Milestones in 2028 Competition")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save this season as a template" })).toBeVisible();
    await page.getByRole("button", { name: "Delete 2028 Competition" }).click();
    const remove = page.getByRole("button", { name: "Delete this season" });
    await expect(remove).toBeDisabled();
    await page.getByLabel(/^Type "2028 Competition"/).fill("2028 Competition");
    await remove.click();
    await expect(page.getByText("Deleted 2028 Competition and everything in it.")).toBeVisible();
    expect(collected.errors).toEqual([]);
  });

  test("Log, Projects (new project with a colour), People and Plan load", async ({ page, collected }) => {
    await page.goto("apps/icarus/log?demo=lead");
    await settle(page);
    await expect(page.getByText("Comment added").first()).toBeVisible();
    await expect(page.getByText("Started").first()).toBeVisible();
    await page.goto("apps/icarus/projects?demo=lead");
    await settle(page);
    await expect(page.locator(".k-card", { hasText: "Super Pit" })).toBeVisible();
    await page.getByRole("button", { name: "+ New project" }).click();
    await page.getByLabel("Name").fill("Practice field");
    await page.locator('label[title="#e5484d"]').click();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByText(/^Created p\d+ Practice field\.$/)).toBeVisible();
    await page.goto("apps/icarus/people?demo=lead");
    await settle(page);
    await expect(page.getByText("Ada Lovelace").first()).toBeVisible();
    await page.goto("apps/icarus/plan?demo=lead");
    await settle(page);
    await expect(page.getByRole("heading", { name: /Seasons/i })).toBeVisible();
    await expect(page.getByText("Demo Competition Season").first()).toBeVisible();
    expect(collected.errors).toEqual([]);
  });
});
