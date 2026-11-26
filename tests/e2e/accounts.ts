import { expect, type Page } from "@playwright/test";

// These fixtures exist only in the suite's freshly initialized loopback Worker.
export const testAccounts = {
  author: { name: "E2E 投稿者", email: "author@example.test", password: "Local-test-only-author" },
  reader: { name: "E2E 読者", email: "reader@example.test", password: "Local-test-only-reader" },
};

export async function signIn(page: Page, account: typeof testAccounts.author) {
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(account.email);
  await page.getByLabel("パスワード", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await expect(page).toHaveURL(/\/posts$/);
}
