// Full-resolution screenshots of the exam UI (instructor + trainee) for a visual review.
// Usage: node scripts/ui-shots.mjs <base-url> <out-dir> <admin-password>
// Runs against a DEMO server (never the real data) – it opens an attempt as a test trainee.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const [base = "http://127.0.0.1:8768", out = "shots", pass = "demo-pass", only = "all"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const shot = async (name) => {
  const panel = page.locator("aside").first();
  await page.waitForTimeout(500);
  if (await panel.count()) await panel.screenshot({ path: path.join(out, `${name}.png`) });
  else await page.screenshot({ path: path.join(out, `${name}.png`) });
};
const scrollPanel = (y) => page.evaluate((y) => {
  const el = [...document.querySelectorAll("aside *")].find((e) => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== "visible");
  if (el) el.scrollTop = y;
}, y);

await page.goto(`${base}/?v=${Date.now()}`);
await page.getByTestId("backend-status").waitFor();
await page.waitForTimeout(1500);

// --- instructor: results ----------------------------------------------------------------------
if (only === "results") {
  await page.getByRole("button", { name: /^מצב מדריך/ }).click();
  await page.getByLabel("סיסמת מדריך").fill(pass);
  await page.getByRole("button", { name: /^כניסה$/ }).click();
  await page.getByTestId("mode-label").filter({ hasText: "מדריך" }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByTestId("admin-exam-card").filter({ hasText: "בדיקת סוגי שאלות" }).getByRole("button", { name: "תוצאות" }).click();
  await page.waitForTimeout(1000);
  await shot("results-1-table");
  await page.getByTestId("attempts-table").getByRole("button", { name: "פירוט" }).first().click();
  await page.waitForTimeout(1200);
  await shot("results-2-detail");
  await scrollPanel(100000);
  await shot("results-2-detail-bottom");
  await browser.close();
  process.exit(0);
}

// --- instructor --------------------------------------------------------------------------------
if (only !== "trainee") {
await page.getByRole("button", { name: /^מצב מדריך/ }).click();
await page.getByLabel("סיסמת מדריך").fill(pass);
await page.getByRole("button", { name: /^כניסה$/ }).click();
await page.getByTestId("mode-label").filter({ hasText: "מדריך" }).waitFor();
await page.waitForTimeout(1500);
await shot("admin-1-list");
const card = page.getByTestId("admin-exam-card").filter({ hasText: "בדיקת סוגי שאלות" });
await card.getByRole("button", { name: "עריכה" }).click();
await page.waitForTimeout(800);
await shot("admin-2-editor-top");
const items = page.locator('[aria-label="שאלות המבחן"] > li');
for (let k = 0; k < (await items.count()); k++) {
  await items.nth(k).locator("button").first().click();
  await page.waitForTimeout(600);
  await items.nth(k).scrollIntoViewIfNeeded();
  await shot(`admin-3-question-${k + 1}`);
  await scrollPanel(100000);
  await shot(`admin-3-question-${k + 1}-bottom`);
  await items.nth(k).locator("button").first().click();
}
for (const t of ["סימון נקודה", "סיווג נקודות על קו", "תשובה מספרית (מדידה)"]) {
  await page.getByRole("button", { name: "הוספת שאלה" }).click();
  await page.getByRole("group", { name: "סוג השאלה החדשה" }).getByRole("button", { name: t, exact: true }).click();
  await page.waitForTimeout(600);
  await page.getByTestId("question-editor").last().scrollIntoViewIfNeeded();
  await shot(`admin-4-new-${t.replace(/[^֐-׿A-Za-z]+/g, "_")}`);
  await scrollPanel(100000);
  await shot(`admin-4-new-${t.replace(/[^֐-׿A-Za-z]+/g, "_")}-bottom`);
}
await page.getByRole("button", { name: /חזרה לרשימת המבחנים/ }).click().catch(() => {});
await page.waitForTimeout(500);
await page.getByRole("button", { name: "השארת השינויים" }).click().catch(() => {});
await page.getByRole("button", { name: "מסך הבית" }).first().click();
}

// --- trainee -----------------------------------------------------------------------------------
await page.waitForTimeout(1500);
await page.getByRole("button", { name: /^כניסה למבחן/ }).click();
const entry = page.getByTestId("exam-entry");
await page.screenshot({ path: path.join(out, "trainee-0-entry.png") });
await entry.getByRole("radio", { name: /בדיקת סוגי שאלות/ }).check();
await entry.getByLabel("שם מלא").fill("חניך תצוגה");
await entry.getByLabel("מספר אישי").fill(String(Date.now()).slice(-6));
await entry.getByRole("button", { name: "התחלת המבחן" }).click();
await page.getByTestId("attempt-view").waitFor();
await page.waitForTimeout(1500);
const tabs = page.getByRole("tablist", { name: "ניווט בין שאלות" }).getByRole("tab");
// later questions open only after the open one is confirmed – they are captured while answering below
await shot("trainee-1-question-1");
await page.screenshot({ path: path.join(out, "trainee-2-full.png") });

// answer a little, submit, and look at the results (trainee + instructor)
const view = page.getByTestId("attempt-view");
await tabs.nth(0).click();
await view.getByRole("radio").first().check();
await view.getByRole("button", { name: "אישור תשובה" }).click();
await page.waitForTimeout(800);
await tabs.nth(1).click();
await page.waitForTimeout(700);
await shot("trainee-1-question-2");
for (const sel of await view.locator('select[aria-label^="תשובה לנקודה"]').all()) await sel.selectOption({ index: 1 });
await view.getByRole("button", { name: "אישור תשובה" }).click();
await page.waitForTimeout(800);
await tabs.nth(2).click();
await page.waitForTimeout(500);
await view.getByRole("button", { name: "+ נקודה" }).click();
const mb = (await page.getByTestId("map").boundingBox());
await page.mouse.click(mb.x + mb.width * 0.3, mb.y + mb.height * 0.5);
await page.waitForTimeout(1500);
await shot("trainee-3-last-question");
await view.getByRole("button", { name: "אישור תשובה" }).click();
await page.waitForTimeout(1200);
await shot("trainee-3b-last-confirmed");
await page.getByRole("button", { name: "הגשת המבחן" }).click();
await shot("trainee-4-submit-confirm");
await page.getByRole("button", { name: /הגשה בכל זאת|אישור הגשה/ }).click();
await page.waitForTimeout(2000);
await shot("trainee-5-results");
await scrollPanel(100000);
await shot("trainee-5-results-bottom");

await browser.close();
console.log("done");
