import { expect, test } from "@playwright/test";
import { testAccounts } from "./accounts";

test("register the two synthetic accounts in the isolated Worker", async ({ page }) => {
  for (const account of Object.values(testAccounts)) {
    await page.goto("/signup");
    await page.getByLabel("お名前").fill(account.name);
    await page.getByLabel("メールアドレス").fill(account.email);
    await page.getByLabel("パスワード", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "新規登録", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  }
});
