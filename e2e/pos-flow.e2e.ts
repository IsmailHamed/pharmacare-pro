import { test, expect } from "@playwright/test";

test("يتنقل بين جميع الشاشات الست في التطبيق بدون أي أخطاء", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/");
  await expect(page.getByText("PharmaCare Pro")).toBeVisible();

  const tabs = [
    "المشتريات والبونص",
    "المخزون والصلاحيات",
    "الصندوق",
    "دفتر المراقبة",
    "الإعدادات والنسخ الاحتياطي",
    "نقطة البيع (POS)",
  ];

  for (const tabLabel of tabs) {
    await page.getByRole("button", { name: tabLabel }).first().click();
    await page.waitForTimeout(250);
  }

  expect(errors).toEqual([]);
});

test("يبحث عن دواء في شاشة نقطة البيع ويعرض النتائج بنجاح", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/");
  const searchInput = page.locator("input").first();
  await expect(searchInput).toBeVisible();
  await searchInput.fill("Panadol");
  await page.waitForTimeout(300);

  await expect(page.getByText(/Panadol|بانادول/i).first()).toBeVisible();
  expect(errors).toEqual([]);
});
