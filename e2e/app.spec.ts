import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { BACKEND_DIR } from "../playwright.config";

const LOCAL = /^(http:\/\/127\.0\.0\.1:8799\/|data:|blob:)/;

function trackExternal(page: Page) {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!LOCAL.test(r.url())) external.push(r.url());
  });
  // Hard block anything non-local so an accidental dependency fails loudly.
  page.route(/^https?:\/\/(?!127\.0\.0\.1:8799\/)/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  return external;
}

test.describe.configure({ mode: "serial" });

// Drawings and layers belong to the device that made them (D-069). The test browser and the test's own API calls
// use one fixed device id, so the API sees what the page drew.
const DEVICE = "e2e-device-0001";
test.use({ extraHTTPHeaders: { "X-TA-Client": DEVICE } });
test.beforeEach(async ({ page }) => {
  await page.addInitScript((id) => localStorage.setItem("ta.client", id), DEVICE);
});

type Req = import("@playwright/test").APIRequestContext;
const ADMIN_PASSWORD = "e2e-pass";

/** Instructor token for API calls (sets the local password on first use). */
async function adminToken(request: Req): Promise<string> {
  const st = await (await request.get("/api/v1/admin/auth/status")).json();
  const r = await request.post(`/api/v1/admin/auth/${st.configured ? "login" : "setup"}`, { data: { password: ADMIN_PASSWORD } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()).token;
}

async function home(page: Page) {
  await expect(page.getByTestId("home-screen")).toBeVisible();
  await expect(page.getByTestId("backend-status")).toHaveText("שרת מקומי מחובר");
}

async function enterFree(page: Page) {
  await home(page);
  await page.getByRole("button", { name: /^ניתוח שטח חופשי/ }).click();
  await expect(page.getByTestId("home-screen")).toHaveCount(0);
}

async function enterExam(page: Page, name: string, number: string, exam?: string) {
  await home(page);
  await page.getByRole("button", { name: /^כניסה למבחן/ }).click();
  const entry = page.getByTestId("exam-entry");
  if (exam) await entry.getByRole("radio", { name: new RegExp(exam) }).check();
  await entry.getByLabel("שם מלא").fill(name);
  await entry.getByLabel("מספר אישי").fill(number);
  await entry.getByRole("button", { name: "התחלת המבחן" }).click();
  await expect(page.getByTestId("mode-label")).toHaveText("מבחן");
}

async function enterAdmin(page: Page) {
  await home(page);
  await page.getByRole("button", { name: /^מצב מדריך/ }).click();
  const entry = page.getByTestId("admin-entry");
  await entry.getByLabel("סיסמת מדריך").fill(ADMIN_PASSWORD);
  if (await entry.getByLabel("אימות סיסמה").count()) await entry.getByLabel("אימות סיסמה").fill(ADMIN_PASSWORD);
  await entry.getByRole("button", { name: /^(כניסה|שמירה וכניסה)$/ }).click();
  await expect(page.getByTestId("mode-label")).toHaveText("מדריך");
}

async function goHome(page: Page) {
  await page.getByRole("button", { name: "מסך הבית" }).first().click();
  await home(page);
}

/**
 * Free analysis on the last used area, which opens CLEAN (previous markings hidden). Tests that rely on
 * existing markings reveal them through the objects panel and then restore the panel state.
 */
async function openActiveArea(page: Page, request: Req) {
  const areas: { id: string; is_active: boolean }[] = await (await request.get("/api/v1/simulation-areas")).json();
  const active = areas.find((a) => a.is_active);
  expect(active).toBeTruthy();
  await enterFree(page);
  await expect(page.getByLabel("אזור סימולציה פעיל")).toHaveValue(active!.id);
  const before = await page.evaluate(() => localStorage.getItem("ta.panel") ?? "none");
  const rail = { objects: "אובייקטים", measure: "מדידה", data: "נתונים" } as Record<string, string>;
  if (before !== "objects") await page.getByRole("button", { name: "אובייקטים", exact: true }).first().click();
  await page.getByTestId("clean-view").getByRole("button", { name: "הצגת הסימונים הקודמים" }).click();
  await expect(page.getByTestId("clean-view")).toHaveCount(0);
  if (before === "none") await page.getByRole("button", { name: "אובייקטים", exact: true }).first().click();
  else if (before !== "objects") await page.getByRole("button", { name: rail[before], exact: true }).first().click();
}

test("starts offline, imports Excel boundary, shows features", async ({ page }) => {
  const external = trackExternal(page);
  await page.goto("/");
  await enterFree(page);
  await expect(page.getByText("לא הוגדר אזור סימולציה")).toBeVisible();
  // Example workbook downloads as a real XLSX (verified client-side, never the web page)
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /הורדת קובץ Excel לדוגמה/ }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);
  const fs = await import("node:fs/promises");
  expect((await fs.readFile((await dl.path())!)).subarray(0, 2).toString()).toBe("PK");

  await page.getByRole("button", { name: "ייבוא קובץ Excel" }).click();
  const fixture = path.join(BACKEND_DIR, ".e2e", "fixture.xlsx");
  await page.getByLabel("קובץ Excel").setInputFiles(fixture);
  await expect(page.getByText("תצוגה מקדימה של הגיליון")).toBeVisible();
  const previewBtn = page.getByRole("button", { name: "בדיקה ותצוגה מקדימה" });
  await expect(previewBtn).toBeDisabled(); // CRS must be confirmed explicitly
  await page.getByRole("checkbox").check();
  await previewBtn.click();
  const preview = page.getByTestId("import-preview");
  await expect(preview).toContainText('תיחום "תיחום גדול לדוגמא" תקין (קו סגור הומר לפוליגון)');
  await expect(preview).toContainText("נמצא מחוץ לתיחום");
  await expect(preview).toContainText("WKT לא תקין");
  await page.getByRole("button", { name: "אישור וייבוא" }).click();

  await expect(page.getByLabel("אזור סימולציה פעיל")).toHaveValue(/.+/);
  await page.getByRole("button", { name: "אובייקטים", exact: true }).click();
  await expect(page.getByTestId("feature-list").locator("li")).toHaveCount(15); // 14 objects + the boundary
  await expect(page.getByTestId("dataset-status")).toHaveText("אין מאגר נתונים");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);

  // feature selection
  await page.getByTestId("feature-list").getByText("מעיין").click();
  await expect(page.getByTestId("feature-details")).toBeVisible();
  await expect(page.getByTestId("feature-details")).not.toContainText("CRS מקור"); // trimmed details (user request)

  // Imported objects are editable: rename, then undo
  const edit = page.getByTestId("feature-edit");
  await edit.getByLabel("שם האובייקט").fill("מעיין (שונה)");
  await edit.getByRole("button", { name: "שינוי שם" }).click();
  await expect(page.getByTestId("feature-list").getByText("מעיין (שונה)")).toBeVisible();
  await expect(edit).toContainText("נערך לאחר הייבוא");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("feature-list").getByText("מעיין (שונה)")).toHaveCount(0);

  // The boundary is listed first and can be deleted (objects become "ללא תיחום") and restored with undo
  const list = page.getByTestId("feature-list");
  await list.locator("li").first().getByRole("button").click();
  await expect(list.locator("li").first()).toContainText("תיחום");
  await edit.getByRole("button", { name: "מחיקה", exact: true }).click();
  await expect(edit.getByRole("note")).toContainText("ללא תיחום");
  await edit.getByRole("button", { name: /אישור מחיקת התיחום/ }).click();
  await expect(list.locator("li")).toHaveCount(14);
  await expect(list.getByRole("button", { name: /^נקודה מעיין/ })).toHaveAccessibleName(/ללא תיחום/);
  await page.keyboard.press("Control+z");
  await expect(list.locator("li")).toHaveCount(15);
  await expect(list.getByRole("button", { name: /^נקודה מעיין/ })).not.toHaveAccessibleName(/ללא תיחום/);

  // Import is always reachable from the top bar; the example workbook is built on the open area
  await page.getByRole("button", { name: "ייבוא נתונים" }).click();
  const areaId = await page.getByLabel("אזור סימולציה פעיל").inputValue();
  const areaTpl = page.waitForRequest((r) => r.url().endsWith(`/api/v1/imports/template?area_id=${areaId}`));
  const [dl2] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /הורדת קובץ Excel לדוגמה \(על תיחום האזור הפתוח\)/ }).click(),
  ]);
  await areaTpl;
  expect(dl2.suggestedFilename()).toMatch(/\.xlsx$/);
  await page.getByRole("dialog", { name: "ייבוא Excel" }).getByRole("button", { name: "סגירה" }).click();

  // Next start: the same area opens CLEAN – terrain only, previous markings hidden (not deleted)
  await page.reload();
  await enterFree(page);
  await expect(page.getByLabel("אזור סימולציה פעיל")).toHaveValue(areaId);
  // the objects panel stays open across the reload (per-viewer convenience)
  await expect(page.getByTestId("clean-view")).toBeVisible();
  await expect(page.getByTestId("feature-list").locator("li")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__map.viewer.entities.values.length)).toBe(0);
  await page.getByRole("button", { name: "הצגת הסימונים הקודמים" }).click();
  await expect(page.getByTestId("feature-list").locator("li")).toHaveCount(15); // 14 objects + the boundary

  expect(external).toEqual([]);
});

test("DEMO environment: terrain tiles, 2D/3D morph and teleport", async ({ page, request }) => {
  const external = trackExternal(page);
  const r = await request.post("/api/v1/demo/setup");
  expect(r.ok()).toBeTruthy();
  await page.goto("/");
  await openActiveArea(page, request);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(page.getByTestId("dataset-status")).toHaveText("DEMO – נתונים סינתטיים");

  const terrainTile = page.waitForResponse((res) => res.url().includes("/terrain/") && res.status() === 200);
  await terrainTile;

  // 2D -> 3D -> 2D is a camera rotation around the point at the centre of the view: that point stays put
  const centre = () =>
    page.evaluate(() => {
      const m = (window as any).__map;
      const c = m.canvas;
      const p = m.pickLonLat({ x: c.clientWidth / 2, y: c.clientHeight / 2 });
      return [p.lon, p.lat];
    });
  const pitch = () => page.evaluate(() => Math.round(((window as any).__map.viewer.camera.pitch * 180) / Math.PI));
  await page.waitForTimeout(1500);
  expect(await pitch()).toBe(-90); // 2D = straight down
  const c0 = await centre();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("3D");
  await expect.poll(pitch).toBe(-45); // oblique 3D view
  const c1 = await centre();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("2D");
  await expect.poll(pitch).toBe(-90);
  const c2 = await centre();
  // Back in 2D the view is over exactly the same point. In the oblique view the centre ray may meet a hill in front of
  // that point while the synthetic terrain is still at low resolution, so the picked point can differ by ~the hill
  // height along the view direction.
  expect(Math.abs(c2[0] - c0[0])).toBeLessThan(1e-3);
  expect(Math.abs(c2[1] - c0[1])).toBeLessThan(1e-3);
  expect(Math.abs(c1[0] - c0[0])).toBeLessThan(1e-2);
  expect(Math.abs(c1[1] - c0[1])).toBeLessThan(1e-2);

  // Teleport via coordinate search (lat, lon)
  await page.getByLabel("קואורדינטות יעד").fill("0.030000, 0.025000");
  await page.getByRole("button", { name: "טלפורט", exact: true }).click();
  const info = page.getByTestId("teleport-info");
  await expect(info).toContainText("ממודל הגובה");
  await expect(page.getByTestId("view-mode")).toHaveText("3D");
  const cam = await page.evaluate(() => {
    const m = (window as any).__map;
    const c = m.viewer.camera.positionCartographic;
    return { h: c.height, pitch: (m.viewer.camera.pitch * 180) / Math.PI };
  });
  const elev = Number((await info.innerText()).match(/גובה: ([\d.]+) m/)![1]);
  expect(cam.h).toBeGreaterThan(elev); // camera above terrain target
  expect(cam.pitch).toBeLessThan(0);

  await info.getByRole("button", { name: "חזרה לתצוגת 2D" }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("2D");

  // Slope-coloured measurement line (values from the backend profile)
  await page.getByRole("button", { name: "מדידה", exact: true }).first().click();
  const measurePanel = page.getByTestId("measure-panel");
  await expect(measurePanel).toBeVisible();
  const addPts = measurePanel.getByRole("button", { name: "הוספת נקודות מדידה" });
  if (await addPts.isVisible()) await addPts.click();
  await expect(measurePanel.getByRole("button", { name: "סיום הוספת נקודות" })).toBeVisible();
  const areaBox = (await (await request.get("/api/v1/simulation-areas")).json()).find((x: any) => x.is_active).bbox;
  await page.evaluate((b) => (window as any).__map.frameBBox(b), areaBox);
  // wait until the camera has actually arrived over the area (the flight is slower on loaded machines)
  await expect
    .poll(
      () =>
        page.evaluate((b) => {
          const r = (window as any).__map.viewRectangle();
          const d = 180 / Math.PI;
          const cx = ((r.west + r.east) / 2) * d;
          const cy = ((r.south + r.north) / 2) * d;
          return cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3] && (r.east - r.west) * d < (b[2] - b[0]) * 4;
        }, areaBox),
      { timeout: 20000 },
    )
    .toBe(true);
  await page.waitForTimeout(800);
  const mbox = (await page.getByTestId("map").boundingBox())!;
  await page.mouse.click(mbox.x + mbox.width * 0.45, mbox.y + mbox.height * 0.48);
  await page.waitForTimeout(400);
  await page.mouse.click(mbox.x + mbox.width * 0.55, mbox.y + mbox.height * 0.52);
  await page.getByRole("button", { name: "חישוב מרחקים ושיפוע" }).click();
  const prof = page.getByTestId("slope-profile");
  await expect(prof).toBeVisible();
  await expect(prof.getByRole("list", { name: "מקרא שיפועים" }).locator("li")).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => !!(window as any).__map.viewer.entities.getById("measure:slope:0:0"))).toBe(true);
  await measurePanel.getByRole("button", { name: "ניקוי", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__map.viewer.entities.getById("measure:slope:0:0"))).toBe(false);
  await page.keyboard.press("Escape");

  // invalid coordinate input is rejected, not guessed
  await page.getByLabel("קואורדינטות יעד").fill("95, 35");
  await page.getByRole("button", { name: "טלפורט", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "קו רוחב" })).toBeVisible();

  expect(external).toEqual([]);
});

test("M5 drawing: line by coordinates, line points, polygon validation, undo/redo, delete, restore", async ({ page, request }) => {
  const external = trackExternal(page);
  const areas = (await (await request.get("/api/v1/simulation-areas")).json()) as any[];
  if (!areas.some((a) => a.is_active && a.is_demo)) expect((await request.post("/api/v1/demo/setup")).ok()).toBeTruthy();
  await page.goto("/");
  await openActiveArea(page, request);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  const toolbar = page.getByRole("group", { name: "כלי שרטוט" });
  const annotations = async () => (await (await request.get("/api/v1/features?role=annotation")).json()) as any[];
  const coord = page.getByLabel("קואורדינטות לקודקוד");
  const add = async (latLon: string) => {
    await coord.fill(latLon);
    await coord.press("Enter");
  };

  await page.getByRole("button", { name: "אובייקטים", exact: true }).click();
  // Line with exact coordinates (lat, lon)
  await toolbar.getByRole("button", { name: "קו", exact: true }).click();
  await add("0.0200000000001, 0.0200000000001");
  await add("0.02, 0.03");
  await add("0.03, 0.03");
  await expect(page.getByTestId("draft-count")).toHaveText("3 קודקודים");
  await page.getByTestId("draw-panel").getByRole("button", { name: "סיום" }).click();
  await expect.poll(async () => (await annotations()).length).toBe(1);
  const line = (await annotations())[0];
  expect(line.geometry_geojson.coordinates).toEqual([
    [0.0200000000001, 0.0200000000001],
    [0.03, 0.02],
    [0.03, 0.03],
  ]);
  await expect(page.getByTestId("save-status")).toHaveText("נשמר");

  // Self-intersecting polygon is allowed and saved as drawn (D-043); undo removes it again
  await toolbar.getByRole("button", { name: "פוליגון", exact: true }).click();
  for (const p of ["0.04, 0.04", "0.05, 0.05", "0.04, 0.05", "0.05, 0.04"]) await add(p);
  await page.getByTestId("draw-panel").getByRole("button", { name: "סיום" }).click();
  await expect.poll(async () => (await annotations()).length).toBe(2);
  const bowtie = (await annotations()).find((f) => f.geometry_type === "Polygon");
  expect(bowtie.validity).toBe("VALID");
  expect(bowtie.validation_messages.map((m: { code: string }) => m.code)).toContain("self_intersecting_polygon");
  await page.getByTestId("draw-panel").getByRole("button", { name: "סגירת הכלי" }).click();
  await toolbar.getByRole("button", { name: /ביטול/ }).click();
  await expect.poll(async () => (await annotations()).length).toBe(1);

  // Line points: select the line, add two points near it (snapped by the backend)
  await page.getByTestId("feature-list").getByRole("button", { name: /^קו קו 1/ }).click();
  await page.getByTestId("feature-edit").getByRole("button", { name: "הוספת נקודה על הקו" }).click();
  await add("0.02001, 0.025");
  await add("0.025, 0.02999");
  await expect(page.getByTestId("line-points").locator("li")).toHaveCount(2);
  const lps = (await annotations()).filter((f) => f.parent_feature_id === line.id);
  expect(lps.map((f) => f.properties.sequence).sort()).toEqual([1, 2]);
  const first = lps.find((f) => f.properties.sequence === 1);
  expect(first.geometry_geojson.coordinates[1]).toBeCloseTo(0.0200000000001, 9); // snapped onto the line
  await page.getByTestId("draw-panel").getByRole("button", { name: "סגירת הכלי" }).click();

  // Undo removes the last line point, redo restores it with the same id
  const before = (await annotations()).map((f) => f.id).sort();
  await toolbar.getByRole("button", { name: /ביטול/ }).click();
  await expect.poll(async () => (await annotations()).length).toBe(2);
  await toolbar.getByRole("button", { name: /חזרה/ }).click();
  await expect.poll(async () => (await annotations()).map((f) => f.id).sort()).toEqual(before);

  // Delete the line → its line points go too; undo restores all three with the same ids
  await page.getByTestId("feature-list").getByRole("button", { name: /^קו קו 1/ }).click();
  await page.getByTestId("feature-edit").getByRole("button", { name: "מחיקה" }).click();
  await page.getByTestId("feature-edit").getByRole("button", { name: /אישור מחיקה/ }).click();
  await expect.poll(async () => (await annotations()).length).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await annotations()).map((f) => f.id).sort()).toEqual(before);

  // Point placed by clicking the map
  await toolbar.getByRole("button", { name: "נקודה", exact: true }).click();
  const box = (await page.getByTestId("map").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5);
  await expect.poll(async () => (await annotations()).length).toBe(4);
  await page.keyboard.press("Escape");

  // Restore: everything is still there after a full reload
  await page.reload();
  await openActiveArea(page, request);
  await expect(page.getByTestId("feature-list").getByRole("button", { name: /^קו קו 1/ })).toBeVisible();
  await expect(page.getByTestId("feature-list").getByRole("button", { name: /^נקודה נקודה 1/ })).toBeVisible();

  expect(external).toEqual([]);
});

test("M7 exam: all 8 question types, tool activation, confirm, resume with name + number", async ({ page, request }) => {
  const external = trackExternal(page);
  const areas = (await (await request.get("/api/v1/simulation-areas")).json()) as any[];
  const active = areas.find((a) => a.is_active);
  const exs = active ? ((await (await request.get(`/api/v1/exercises?simulation_area_id=${active.id}`)).json()) as any[]) : [];
  if (!active?.is_demo || !exs.length) expect((await request.post("/api/v1/demo/setup")).ok()).toBeTruthy();

  await page.goto("/");
  await enterExam(page, "נבחן E2E", "1111111");
  const view = page.getByTestId("attempt-view");
  await expect(view.getByTestId("progress")).toHaveText("0/8 אושרו");
  const confirmBtn = view.getByRole("button", { name: "אישור תשובה" });
  const coord = page.getByLabel("קואורדינטות לקודקוד");
  const add = async (latLon: string) => {
    await coord.fill(latLon);
    await coord.press("Enter");
  };
  // "אישור תשובה" confirms and moves on to the next question
  let confirmedCount = 0;
  const confirmed = async () => {
    await confirmBtn.click();
    await expect(view.getByTestId("progress")).toHaveText(`${++confirmedCount}/8 אושרו`);
  };

  // 1 open text – empty cannot be confirmed
  await confirmBtn.click();
  await expect(view.getByTestId("answer-error")).toBeVisible();
  await view.getByLabel("תשובה").fill("שטח הררי עם עמק");
  await confirmed();

  // 2 dropdown
  await view.getByRole("radio", { name: /נקודה מחוץ לתיחום/ }).check();
  await confirmed();

  // 3 select point – the question activates the Point tool
  await view.getByRole("button", { name: "הפעלת כלי נקודה" }).click();
  await expect(page.getByTestId("draw-panel")).toBeVisible();
  await add("0.0301, 0.0251");
  await expect(view.getByTestId("draw-answer")).toContainText("תשובה נבחרת");
  await expect(page.getByTestId("draw-panel")).toHaveCount(0); // single point → tool closes
  await confirmed();

  // 4 line
  await view.getByRole("button", { name: "הפעלת כלי קו" }).click();
  for (const p of ["0.03, 0.025", "0.04, 0.028", "0.05, 0.03"]) await add(p);
  await page.getByTestId("draw-panel").getByRole("button", { name: "סיום" }).click();
  await expect(view.getByTestId("draw-answer")).toContainText("תשובה נבחרת");
  await confirmed();

  // 5 polygon
  await view.getByRole("button", { name: "הפעלת כלי פוליגון" }).click();
  for (const p of ["0.02, 0.02", "0.02, 0.03", "0.028, 0.03"]) await add(p);
  await page.getByTestId("draw-panel").getByRole("button", { name: "סיום" }).click();
  await expect(view.getByTestId("draw-answer")).toContainText("תשובה נבחרת");
  await confirmed();

  // 6 classify predefined points – incomplete classification is rejected
  const selects6 = view.getByTestId("classify").locator("select");
  await expect(selects6).toHaveCount(3);
  await selects6.nth(0).selectOption({ label: "רכס" });
  await confirmBtn.click();
  await expect(view.getByTestId("answer-error")).toContainText("יש לסווג את כל הנקודות");
  await selects6.nth(1).selectOption({ label: "עמק" });
  await selects6.nth(2).selectOption({ label: "מדרון" });
  await confirmed();

  // 7 classify points along a line (3 predefined + 1 added by the student, snapped to the line)
  await view.getByRole("button", { name: "הוספת נקודה על הקו" }).click();
  await add("0.0267, 0.03");
  const selects7 = view.getByTestId("classify").locator("select");
  await expect(selects7).toHaveCount(4);
  await view.getByRole("button", { name: "הכלי פעיל – לחצו להפסקה" }).click();
  for (let i = 0; i < 4; i++) await selects7.nth(i).selectOption({ label: i % 2 ? "ירידה" : "עלייה" });
  await confirmed();

  // 8 numeric measurement – unit fixed by the question
  await view.getByLabel("ערך מספרי").fill("812.5");
  await confirmed();
  await expect(view.getByTestId("progress")).toHaveText("8/8 אושרו");

  // Server state: 8 confirmed answers referencing stable ids
  const attempts = (await (await request.get("/api/v1/attempts")).json()) as any[];
  const mine = attempts.find((a) => a.participant_name === "נבחן E2E")!;
  const full = await (await request.get(`/api/v1/attempts/${mine.id}`)).json();
  expect(full.confirmed).toBe(8);
  const byKey = Object.fromEntries(full.answers.map((a: any) => [a.question_key, a]));
  expect(byKey.q_dropdown.value).toEqual({ option_id: "outside_point" });
  expect(Object.keys(byKey.q_line_points.value.classifications)).toHaveLength(4);
  expect(byKey.q_numeric.value).toEqual({ value: 812.5, unit: "m" });

  expect(full.participant_number).toBe("1111111");

  // Re-entering with the same name + number resumes the open exam with all answers
  await page.reload();
  await enterExam(page, "נבחן E2E", "1111111");
  await expect(page.getByTestId("attempt-view").getByTestId("progress")).toHaveText("8/8 אושרו");
  // exam mode: no free drawing tools, no import; the map shows only the open question's objects and own answers
  await expect(page.getByRole("group", { name: "כלי שרטוט" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ייבוא נתונים" })).toHaveCount(0);
  const drawn = full.answers.find((a: any) => a.feature_ids?.length);
  const drawnIdx = full.exercise_version.questions.findIndex((q: any) => q.key === drawn.question_key);
  await page.getByRole("tablist", { name: "ניווט בין שאלות" }).getByRole("tab").nth(drawnIdx).click();
  await page.waitForTimeout(500);
  const shown = await page.evaluate(() =>
    [...new Set((window as any).__map.viewer.entities.values.map((e: any) => String(e.id).split(":")[1]).filter(Boolean))],
  );
  const feats = (await (await request.get(`/api/v1/simulation-areas/${full.exercise_version ? (await (await request.get(`/api/v1/exercises/${full.exercise_id}`)).json()).simulation_area_id : ""}/features`)).json()) as any[];
  const mineOf = (key: string | null) =>
    feats.filter((f) => f.role === "student_answer" && f.properties.attempt_id === full.id && (key === null || f.properties.question_key === key));
  const answerIds = new Set(mineOf(drawn.question_key).map((f) => f.id));
  expect(shown.some((id) => answerIds.has(id as string))).toBe(true);
  // answers to the other questions are not drawn while this one is open
  const otherQuestions = mineOf(null).filter((f) => f.properties.question_key !== drawn.question_key).map((f) => f.id);
  expect(shown.some((id) => otherQuestions.includes(id))).toBe(false);
  const others = feats.filter((f) => f.role === "student_answer" && f.properties.attempt_id !== full.id).map((f) => f.id);
  expect(shown.some((id) => others.includes(id))).toBe(false);

  expect(external).toEqual([]);
});

test("M8 grading: submit, results, manual review, reproducibility, locked answers", async ({ page, request }) => {
  const external = trackExternal(page);
  const areas = (await (await request.get("/api/v1/simulation-areas")).json()) as any[];
  let area = areas.find((a) => a.is_active);
  let exs = area ? ((await (await request.get(`/api/v1/exercises?simulation_area_id=${area.id}`)).json()) as any[]) : [];
  if (!area?.is_demo || !exs.length) {
    area = (await (await request.post("/api/v1/demo/setup")).json()).simulation_area;
    exs = (await (await request.get(`/api/v1/exercises?simulation_area_id=${area.id}`)).json()) as any[];
  }
  const token = await adminToken(request);
  expect((await request.get(`/api/v1/exercises/${exs[0].id}?include_grading=true`)).status()).toBe(401);
  const ex = await (await request.get(`/api/v1/exercises/${exs[0].id}?include_grading=true`, { headers: { "X-Admin-Token": token } })).json();
  const g = Object.fromEntries(ex.version.questions.map((q: any) => [q.key, q.grading]));
  const at = await (await request.post("/api/v1/attempts", { data: { exercise_id: ex.id, participant_name: "נבחן M8", participant_number: "2222222" } })).json();
  const q = Object.fromEntries(at.exercise_version.questions.map((x: any) => [x.key, x]));
  const put = async (key: string, value: unknown) => {
    const r = await request.put(`/api/v1/attempts/${at.id}/answers/${q[key].id}`, { data: { value, status: "CONFIRMED" } });
    expect(r.ok(), await r.text()).toBeTruthy();
  };
  const feat = async (key: string, wkt: string) =>
    (
      await (
        await request.post("/api/v1/features", {
          data: { role: "student_answer", label: `תשובה – ${key}`, wkt, simulation_area_id: area.id, properties: { attempt_id: at.id, question_key: key } },
        })
      ).json()
    ).id;
  await put("q_text", { text: "שטח הררי" });
  await put("q_dropdown", { option_id: "spring" }); // wrong on purpose
  await put("q_point", { feature_id: await feat("q_point", "POINT (0.02501 0.03001)") });
  await put("q_line", { feature_id: await feat("q_line", "LINESTRING (0.025 0.03, 0.03 0.05)") });
  const polyId = await feat("q_polygon", "POLYGON ((0.02 0.02, 0.03 0.02, 0.03 0.028, 0.02 0.028, 0.02 0.02))");
  await put("q_polygon", { feature_id: polyId });
  await put("q_classify", { classifications: g.q_classify.correct });
  await put("q_line_points", { classifications: g.q_line_points.correct });
  const elev = (await (await request.post("/api/v1/measure/elevation", { data: { point: { lon: 0.03, lat: 0.05 } } })).json()).value;
  await put("q_numeric", { value: elev + 2, unit: "m" });

  await page.goto("/");
  await enterExam(page, "נבחן M8", "2222222");
  await expect(page.getByTestId("attempt-view").getByTestId("progress")).toHaveText("8/8 אושרו");
  await page.getByRole("button", { name: "הגשת המבחן" }).click();
  await expect(page.getByTestId("submit-confirm")).toContainText("כל התשובות אושרו");
  await page.getByRole("button", { name: "אישור הגשה" }).click();

  const results = page.getByTestId("results-view");
  await expect(results).toBeVisible();
  await expect(results.getByTestId("total-score")).toHaveText("6.00 / 8");
  const card = (key: string) => results.locator(`[data-testid=question-result][data-key=${key}]`);
  await expect(card("q_dropdown").getByTestId("result-status")).toHaveText("שגוי");
  await expect(card("q_polygon").getByTestId("result-status")).toHaveText("נכון");
  await expect(card("q_numeric")).toContainText("ערך ייחוס");
  await expect(card("q_text").getByTestId("result-status")).toHaveText("ממתין לבדיקה ידנית");
  await expect(results.getByTestId("grading-status")).toContainText("ממתין לבדיקה ידנית של 1");
  // trainees cannot grade
  await expect(results.getByTestId("review-form")).toHaveCount(0);

  // manual review by the instructor completes the grading
  await goHome(page);
  await enterAdmin(page);
  const card0 = page.getByTestId("admin-exam-card").first();
  await card0.getByRole("button", { name: "תוצאות" }).click();
  const row = page.getByTestId("attempts-table").getByRole("row", { name: /נבחן M8/ });
  await expect(row).toContainText("2222222");
  await row.getByRole("button", { name: "פירוט" }).click();
  await expect(results).toBeVisible();
  const form = card("q_text").getByTestId("review-form");
  await form.getByLabel("ציון ידני").fill("1");
  await form.getByLabel("שם הבודק").fill("מדריך");
  await form.getByRole("button", { name: "שמירת ציון ידני" }).click();
  await expect(results.getByTestId("total-score")).toHaveText("7.00 / 8");
  await expect(results.getByTestId("grading-status")).toHaveText("הבדיקה הושלמה");
  await expect(card("q_text").getByTestId("result-status")).toHaveText("נבדק ידנית");

  // reproducibility check from the stored snapshot
  await results.getByText("פרטי בדיקה ואימות").click();
  await results.getByRole("button", { name: "אימות שחזור הבדיקה" }).click();
  await expect(results.getByTestId("verify-result")).toContainText("שוחזרה במלואה");

  // reference answer overlay on the map
  await card("q_polygon").getByRole("button", { name: "הצגת תשובת הייחוס על המפה" }).click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__map.viewer.entities.getById("overlay:0:0"))).toBe(true);

  // submitted answer geometry is locked
  await page.getByRole("button", { name: "אובייקטים", exact: true }).click();
  await page.getByTestId("feature-list").getByRole("button", { name: /תשובה – q_polygon/ }).click();
  await expect(page.getByTestId("feature-edit")).toContainText("נעולה לעריכה");
  await expect(page.getByTestId("feature-edit").getByRole("button", { name: "עריכת גאומטריה" })).toHaveCount(0);

  // the submitted attempt is listed with its final score
  await page.getByRole("button", { name: "מבחנים", exact: true }).click();
  await page.getByRole("button", { name: "חזרה לרשימת החניכים" }).click();
  await expect(page.getByTestId("attempts-table").getByRole("row", { name: /נבחן M8/ })).toContainText("7.0/8");

  expect(external).toEqual([]);
});

test("Instructor builds an exam in the UI; trainee answers; results hidden until released", async ({ page }) => {
  const external = trackExternal(page);
  await page.goto("/");
  await enterAdmin(page);
  await page.getByRole("button", { name: "מבחן חדש" }).click();
  const editor = page.getByTestId("exam-editor");
  await editor.getByLabel("שם המבחן").fill("מבחן אמריקאי E2E");
  await editor.getByRole("button", { name: "הוספת שאלה" }).click();
  await editor.getByRole("group", { name: "סוג השאלה החדשה" }).getByRole("button", { name: "שאלה אמריקאית" }).click();
  const q = page.getByTestId("question-editor");
  await q.getByLabel("כותרת השאלה").fill("זיהוי");
  await q.getByLabel("נוסח השאלה").fill("מה נמצא בצפון האזור?");
  await q.getByLabel("תשובה 1", { exact: true }).fill("רכס");
  await q.getByLabel("תשובה 2", { exact: true }).fill("עמק");
  // saving without a marked correct answer is refused – nothing is guessed
  await editor.getByRole("button", { name: "שמירת המבחן" }).click();
  await expect(page.getByTestId("exam-problems")).toContainText("יש לסמן את התשובה הנכונה");
  await q.getByLabel("תשובה נכונה 2").check();
  await editor.getByLabel("פתוח לחניכים לאחר השמירה").check();
  await editor.getByRole("button", { name: "שמירת המבחן" }).click();
  await expect(editor.getByRole("button", { name: "שמירת גרסה חדשה" })).toBeVisible();

  // trainee
  await goHome(page);
  await enterExam(page, "חניך UI", "3333333", "מבחן אמריקאי E2E");
  const view = page.getByTestId("attempt-view");
  await view.getByRole("radio", { name: /עמק/ }).check();
  await view.getByRole("button", { name: "אישור תשובה" }).click();
  await expect(view.getByTestId("answer-status")).toHaveText("אושרה");
  await page.getByRole("button", { name: "הגשת המבחן" }).click();
  await page.getByRole("button", { name: "אישור הגשה" }).click();
  await expect(page.getByTestId("results-hidden")).toContainText("המבחן הוגש");

  // instructor sees the score and releases the results
  await goHome(page);
  await enterAdmin(page);
  const card = page.getByTestId("admin-exam-card").filter({ hasText: "מבחן אמריקאי E2E" });
  await card.getByRole("button", { name: "תוצאות" }).click();
  await expect(page.getByTestId("attempts-table").getByRole("row", { name: /חניך UI/ })).toContainText("1.0/1");
  await page.getByRole("button", { name: "פרסום התוצאות לחניכים" }).click();
  await expect(page.getByRole("button", { name: "הסתרת התוצאות מהחניכים" })).toBeVisible();

  expect(external).toEqual([]);
});

test("Navigation: 3D default controls – right-drag look, left-drag pan, WASD/QE, terrain clearance, compass, zoom", async ({ page, request }) => {
  test.setTimeout(240_000); // many render-dependent steps; headless software WebGL is slow
  const external = trackExternal(page);
  const areas = (await (await request.get("/api/v1/simulation-areas")).json()) as any[];
  if (!areas.some((a) => a.is_active && a.is_demo)) expect((await request.post("/api/v1/demo/setup")).ok()).toBeTruthy();
  await page.goto("/");
  await openActiveArea(page, request);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await page.waitForResponse((r) => r.url().includes("/terrain/") && r.status() === 200);
  await page.waitForTimeout(1500);
  const cam = () =>
    page.evaluate(() => {
      const m = (window as any).__map;
      const c = m.viewer.camera;
      const p = c.positionCartographic;
      const lon = (p.longitude * 180) / Math.PI;
      const lat = (p.latitude * 180) / Math.PI;
      return { lon, lat, h: p.height, heading: (c.heading * 180) / Math.PI, ground: m.renderedHeight(lon, lat), nav: m.navigationMode, inputs: m.viewer.scene.screenSpaceCameraController.enableInputs };
    });

  // No separate fly mode: switching to 3D enables the navigator, default Cesium controls stay on
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("3D");
  // 3D control hints live in the status bar's tooltip (the bar itself stays compact)
  await expect(page.getByTestId("status-bar").locator("[title*='ימני+גרירה מבט']")).toHaveCount(1);
  await page.evaluate(() => {
    const C = (window as any).__map.viewer.camera;
    C.setView({ destination: C.position.constructor.fromDegrees(0.03, 0.03, 1500), orientation: { heading: 0, pitch: -0.3, roll: 0 } });
  });
  await page.waitForTimeout(1500);
  const a = await cam();
  expect(a.nav).toBe("fly");
  expect(a.inputs).toBe(true);

  // W moves forward (north, heading 0) – hold until movement is observed (headless WebGL frame rate varies)
  await page.locator("body").click({ position: { x: 5, y: 400 } }).catch(() => undefined);
  await page.keyboard.down("w");
  await expect.poll(async () => (await cam()).lat, { timeout: 15000 }).toBeGreaterThan(a.lat + 0.0001);
  await page.keyboard.up("w");
  await page.waitForTimeout(500);
  const b = await cam();

  // E climbs
  await page.keyboard.down("e");
  await expect.poll(async () => (await cam()).h, { timeout: 15000 }).toBeGreaterThan(b.h + 2);
  await page.keyboard.up("e");
  await page.waitForTimeout(500);
  const c = await cam();

  // right-button drag looks around in place (heading changes, position stays)
  const box = (await page.getByTestId("map").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(cx + 200, cy, { steps: 10 });
  await page.mouse.up({ button: "right" });
  const d = await cam();
  expect(Math.abs(((d.heading - c.heading + 540) % 360) - 180)).toBeGreaterThan(5);
  expect(Math.abs(d.lat - c.lat)).toBeLessThan(1e-4); // looking does not move the camera (only residual braking)

  // left-button drag pans (camera position changes)
  await page.mouse.move(cx, cy + 80);
  await page.mouse.down();
  await page.mouse.move(cx - 150, cy + 80, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => {
    const e = await cam();
    return Math.abs(e.lon - d.lon) + Math.abs(e.lat - d.lat);
  }, { timeout: 10000 }).toBeGreaterThan(1e-5);

  // middle-button (wheel) held + drag orbits / tilts around the point under the cursor
  const m0 = await cam();
  await page.mouse.move(cx, cy + 80);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(cx + 150, cy + 80, { steps: 10 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => {
    const d = Math.abs((await cam()).heading - m0.heading) % 360;
    return Math.min(d, 360 - d);
  }, { timeout: 10000 }).toBeGreaterThan(1);
  await page.waitForTimeout(800);

  // right button held + wheel zooms along the view direction (camera pitched down → gets lower)
  const z0 = await cam();
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "right" });
  await page.mouse.wheel(0, -300);
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => (await cam()).h, { timeout: 10000 }).toBeLessThan(z0.h - 5);
  expect(Math.abs((await cam()).heading - z0.heading)).toBeLessThan(1); // zoom, not rotation

  // Shift+Q dives – clearance is enforced every frame, also while finer terrain tiles load
  const before = await cam();
  await page.keyboard.down("Shift");
  await page.keyboard.down("q");
  await expect.poll(async () => (await cam()).h, { timeout: 15000 }).toBeLessThan(before.h - 2);
  await page.waitForTimeout(2500);
  await page.keyboard.up("q");
  await page.keyboard.up("Shift");
  await expect
    .poll(async () => {
      const x = await cam();
      return x.ground === null ? 999 : x.h - x.ground;
    }, { timeout: 15000 })
    .toBeGreaterThanOrEqual(1.5);

  // compass resets north; zoom buttons work
  await page.getByRole("button", { name: "צפון למעלה" }).click();
  await expect.poll(async () => Math.min((await cam()).heading, 360 - (await cam()).heading)).toBeLessThan(2);
  // zoom buttons move the camera along the view direction (forward = in, backward = out)
  const pose = () =>
    page.evaluate(() => {
      const c = (window as any).__map.viewer.camera;
      return { p: [c.positionWC.x, c.positionWC.y, c.positionWC.z], d: [c.direction.x, c.direction.y, c.direction.z] };
    });
  const forward = async (a: { p: number[]; d: number[] }) => {
    const b = await pose();
    return (b.p[0] - a.p[0]) * a.d[0] + (b.p[1] - a.p[1]) * a.d[1] + (b.p[2] - a.p[2]) * a.d[2];
  };
  const zp0 = await pose();
  await page.getByRole("button", { name: "התרחקות" }).click();
  await expect.poll(() => forward(zp0)).toBeLessThan(-1);
  await page.waitForTimeout(500);
  const zp1 = await pose();
  await page.getByRole("button", { name: "התקרבות" }).click();
  await expect.poll(() => forward(zp1)).toBeGreaterThan(1);

  // back to 2D → navigator off
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("2D");
  expect((await cam()).nav).toBe("orbit");

  expect(external).toEqual([]);
});

test("Phone layout: bottom bar, bottom sheet, status bar keeps the map-loading indicator", async ({ page, request }) => {
  const external = trackExternal(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await openActiveArea(page, request);
  const nav = page.getByRole("navigation", { name: "ניווט ראשי" });
  await expect(nav).toHaveAttribute("data-layout", "bottom-bar");
  // nothing wider than the screen
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // the map-loading indicator is always inside the visible status bar – in 2D and in 3D (longer flight info)
  const loadingInsideBar = () =>
    page.evaluate(() => {
      const f = document.querySelector('[data-testid="status-bar"]')!.getBoundingClientRect();
      const l = document.querySelector('[data-testid="map-loading"]')!.getBoundingClientRect();
      return l.width > 0 && l.left >= f.left - 0.5 && l.right <= f.right + 0.5 && f.right <= 375;
    });
  if (await page.getByRole("complementary").count()) await nav.getByRole("button", { name: "אובייקטים" }).click();
  await expect.poll(loadingInsideBar).toBe(true);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("3D");
  await expect.poll(loadingInsideBar).toBe(true);

  // a panel opens as a bottom sheet above the bar; it can grow and shrink; the map stays above it
  // measuring opens from the map tool dock (it is not in the bottom bar)
  await expect(nav.getByRole("button", { name: "מדידה" })).toHaveCount(0);
  await page.getByRole("toolbar", { name: "כלי מפה" }).getByRole("button", { name: "מדידה" }).click();
  const sheet = page.getByRole("complementary", { name: "מדידה" });
  await expect(sheet).toHaveAttribute("data-layout", "sheet");
  const h0 = (await sheet.boundingBox())!.height;
  await sheet.getByRole("button", { name: "הגדלת הלוח" }).click();
  await expect.poll(async () => (await sheet.boundingBox())!.height).toBeGreaterThan(h0 + 100);
  await sheet.getByRole("button", { name: "הקטנת הלוח" }).click();
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.height)).toBe(Math.round(h0));
  const navBox = (await nav.boundingBox())!;
  const sheetBox = (await sheet.boundingBox())!;
  expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(navBox.y + 1);
  await expect.poll(loadingInsideBar).toBe(true);
  await sheet.getByRole("button", { name: "סגירת הלוח" }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByTestId("view-mode")).toHaveText("2D");
  expect(external).toEqual([]);
});

test("Personal objects: a second device sees none of the first device's drawings or layers", async ({ page, request, browser }) => {
  const external = trackExternal(page);
  const areas: { id: string; is_active: boolean }[] = await (await request.get("/api/v1/simulation-areas")).json();
  const areaId = areas.find((a) => a.is_active)!.id;
  // this device: a layer and a drawing (through the app), renamed to something unique
  const layerName = "שכבה-אישית-e2e";
  expect((await request.post(`/api/v1/simulation-areas/${areaId}/layers`, { data: { name: layerName } })).ok()).toBeTruthy();
  await page.goto("/");
  await openActiveArea(page, request);
  expect(await page.evaluate(() => localStorage.getItem("ta.client"))).toBe(DEVICE);
  await page.getByRole("group", { name: "כלי שרטוט" }).getByRole("button", { name: "נקודה", exact: true }).click();
  const coord = page.getByLabel("קואורדינטות לקודקוד");
  await coord.fill("0.031, 0.032");
  await coord.press("Enter");
  const mine = async () =>
    ((await (await request.get(`/api/v1/simulation-areas/${areaId}/features`)).json()) as any[]).find(
      (f) => f.role === "annotation" && f.geometry_geojson?.coordinates?.[0] === 0.032 && f.geometry_geojson?.coordinates?.[1] === 0.031,
    );
  await expect.poll(async () => !!(await mine())).toBe(true);
  const label = "סימון-אישי-e2e";
  expect((await request.patch(`/api/v1/features/${(await mine()).id}`, { data: { label } })).ok()).toBeTruthy();
  await page.reload();
  await openActiveArea(page, request);
  const panel = page.getByRole("complementary", { name: "אובייקטים בשטח" });
  if (!(await panel.count())) await page.getByRole("button", { name: "אובייקטים", exact: true }).first().click();
  await expect(panel.getByText(label)).toBeVisible();
  await expect(panel.getByText(layerName)).toBeVisible();

  // another device (a fresh browser, e.g. the phone): its own empty set
  const phone = await browser.newContext({ extraHTTPHeaders: { "X-TA-Client": "e2e-phone-0002" } });
  const p2 = await phone.newPage();
  await p2.addInitScript(() => localStorage.setItem("ta.client", "e2e-phone-0002"));
  const ext2 = trackExternal(p2);
  await p2.goto("/");
  await openActiveArea(p2, phone.request);
  const panel2 = p2.getByRole("complementary", { name: "אובייקטים בשטח" });
  if (!(await panel2.count())) await p2.getByRole("button", { name: "אובייקטים", exact: true }).first().click();
  await expect(panel2.getByText("שכבה 1", { exact: true })).toBeVisible();
  await expect(panel2.getByText(layerName)).toHaveCount(0);
  await expect(panel2.getByText(label)).toHaveCount(0);
  expect(ext2).toEqual([]);
  await phone.close();
  expect(external).toEqual([]);
});
