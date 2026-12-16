import { randomUUID } from "node:crypto";
import { expect, test as base } from "@playwright/test";
import { signIn, testAccounts } from "./accounts";

// Report the failing path/status without recording cookies, credentials or query strings.
const test = base.extend<{ watchClient: void }>({
  watchClient: [async ({ page, baseURL }, use) => {
    const errors: string[] = [];
    const origin = new URL(baseURL!).origin;
    page.on("pageerror", error => errors.push("Uncaught " + error.name));
    page.on("response", response => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 500) {
        errors.push(response.status() + " " + url.pathname);
      }
    });
    page.on("requestfailed", request => {
      const url = new URL(request.url());
      if (url.origin === origin && request.failure()?.errorText !== "net::ERR_ABORTED") {
        errors.push("Request failed " + url.pathname);
      }
    });
    page.on("console", entry => {
      if (entry.type() === "error") errors.push("Browser console error");
    });
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

test("guest entry, protected pages and empty filtered search", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/posts$/);
  await expect(page.getByRole("heading", { name: "抹茶の投稿" })).toBeVisible();
  await expect(page.getByRole("link", { name: "抹茶を探す" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "投稿の切り替え" });
  await tabs.getByText("フォロー中").click();
  await expect(page.getByText("ログインすると、フォロー中の人の投稿を見られます。")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await tabs.getByText("すべて").click();
  await expect(page).toHaveURL(/\/posts$/);
  const nav = page.getByRole("navigation", { name: "メインメニュー" });
  const highlight = () => nav.evaluate(element => {
    const style = getComputedStyle(element, "::before");
    return {
      round: style.borderRadius === "50%" && style.width === style.height,
      slides: style.transitionProperty.includes("left"),
      left: Number.parseFloat(style.left),
    };
  });
  const homeHighlight = await highlight();
  expect(homeHighlight).toMatchObject({ round: true, slides: true });
  await nav.getByRole("link", { name: "探す", exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect.poll(async () => (await highlight()).left).toBeGreaterThan(homeHighlight.left);
  for (const path of ["/me", "/me/edit", "/post/new", "/post/test-only/edit"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
    await expect(page.getByLabel("パスワード", { exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "パスワードをお忘れですか？" }).click();
  await expect(page.getByRole("button", { name: "リセットメールを送信" })).toBeVisible();
  await page.getByRole("link", { name: "探す", exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await page.getByRole("searchbox", { name: "品名で検索" }).fill("存在しない投稿-" + randomUUID());
  await page.getByRole("radio", { name: "ドリンク" }).check();
  await page.getByText("店舗・味で絞り込む", { exact: true }).click();
  await page.getByLabel("濃さの下限").fill("1");
  await page.locator("details").getByRole("button", { name: "検索する" }).click();
  await expect(page.getByText("該当する投稿がありません。")).toBeVisible();
  await expect(page.getByText("検索結果 0 件")).toBeVisible();
});

test("feed and filtered search append their next page and restore the position after opening a post", async ({ page }) => {
  await page.goto("/posts");
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(10);
  await cards.nth(9).evaluate(card => card.scrollIntoView({ block: "end" }));
  await expect(cards).toHaveCount(20);

  const laterPost = cards.nth(13).getByRole("link", { name: /ページ送り用抹茶/ });
  await laterPost.evaluate(link => link.scrollIntoView({ block: "center" }));
  const feedY = await page.evaluate(() => window.scrollY);
  const feedTitle = await laterPost.innerText();
  await laterPost.click();
  await expect(page).toHaveURL(/\/post\/pagination-\d+$/);
  await expect(page.getByRole("heading", { name: feedTitle })).toBeVisible();
  await page.getByRole("button", { name: "戻る" }).click();
  await expect(page).toHaveURL(/\/posts$/);
  await expect(cards).toHaveCount(20);
  await expect.poll(() => page.evaluate(y => Math.abs(window.scrollY - y), feedY)).toBeLessThan(24);

  const params = new URLSearchParams({
    q: "ページ送り用", cat: "DRINK", shop: "ページ送り茶房", rMin: "4", pref: "福岡県", city: "飯塚市",
  });
  await page.goto("/search?" + params);
  const results = page.getByRole("link", { name: /ページ送り用抹茶/ });
  await expect(page.getByText("検索結果 25 件（20 件を表示中）")).toBeVisible();
  await expect(results).toHaveCount(20);
  await results.nth(19).evaluate(result => result.scrollIntoView({ block: "end" }));
  await expect(results).toHaveCount(25);
  await expect(page.getByText("検索結果 25 件", { exact: true })).toBeVisible();
  await expect(page.getByText("すべての投稿を表示しました。")).toBeVisible();
  const ids = await results.evaluateAll(links => links.map(link => link.getAttribute("href")));
  expect(ids).toEqual(Array.from({ length: 27 }, (_, i) => i + 1)
    .filter(n => n !== 4 && n !== 22)
    .map(n => "/post/pagination-" + String(n).padStart(2, "0")));

  const lastResult = results.last();
  await lastResult.evaluate(result => result.scrollIntoView({ block: "center" }));
  const searchY = await page.evaluate(() => window.scrollY);
  await lastResult.click();
  await expect(page).toHaveURL(/\/post\/pagination-27$/);
  await expect(page.getByRole("heading", { name: "ページ送り用抹茶 27" })).toBeVisible();
  await page.getByRole("button", { name: "戻る" }).click();
  await expect(page).toHaveURL(/\/search\?/);
  await expect(results).toHaveCount(25);
  await expect.poll(() => page.evaluate(y => Math.abs(window.scrollY - y), searchY)).toBeLessThan(24);
});

test("small-screen results and reversed range feedback", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/search");
  const first = page.locator('main a[href^="/post/"]').first();
  await expect(first).toBeVisible();
  const top = (await first.boundingBox())!.y;
  expect(top).toBeLessThan((await page.locator("footer nav").boundingBox())!.y - 30);
  await page.getByText("店舗・味で絞り込む", { exact: true }).click();
  await page.getByLabel("濃さの下限").fill("5");
  await page.getByLabel("濃さの上限").fill("1");
  await page.locator("details").getByRole("button", { name: "検索する" }).click();
  await expect(page.getByText("濃さの下限と上限を入れ替えて検索しました。")).toBeVisible();
  await expect(page.getByLabel("濃さの下限")).toHaveValue("1");
  await expect(page.getByLabel("濃さの上限")).toHaveValue("5");
  expect(await page.locator("main input:not([type=radio]), main select").evaluateAll(
    els => els.every(el => parseFloat(getComputedStyle(el).fontSize) >= 16))).toBe(true);
});

test("feed photo navigation preserves position in both directions", async ({ page }, info) => {
  await page.goto("/posts");
  const card = page.getByRole("article", { name: info.project.name === "mobile" ? "旧ギャラリースマホ" : "旧ギャラリーPC" });
  const photo = card.getByRole("link", { name: /写真から詳細を開く/ });
  await card.getByRole("button", { name: "画像 2に移動" }).click();
  await expect(photo.locator("img")).toHaveAttribute("alt", /2枚目$/);
  await photo.click();
  await expect(page).toHaveURL(/post\/legacy-gallery-/);
  await expect(page.getByRole("button", { name: "画像 2に移動" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "画像 3に移動" }).click();
  await page.getByRole("button", { name: "戻る" }).click();
  await expect(card.getByRole("button", { name: "画像 3に移動" })).toHaveAttribute("aria-pressed", "true");
});

test("direct post returns to the feed and gallery targets are separate", async ({ page }, testInfo) => {
  let resume!: () => void;
  const delayed = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/media/imported/**", async route => {
    await delayed;
    await route.continue();
  });
  await page.goto("/post/legacy-gallery-" + testInfo.project.name, { waitUntil: "domcontentloaded" });
  const frame = page.locator("main span[aria-busy]");
  const taste = page.getByRole("list", { name: "味指数" });
  await expect(frame).toHaveAttribute("aria-busy", "true");
  const before = await taste.boundingBox();
  resume();
  await expect(frame).toHaveAttribute("aria-busy", "false");
  expect((await taste.boundingBox())!.y).toBe(before!.y);
  const dots = page.getByRole("button", { name: /^画像 [0-9]+に移動$/ });
  await expect(dots).toHaveCount(5);
  const boxes = await dots.evaluateAll(items => items.map(el => el.getBoundingClientRect().toJSON()));
  const photo = await frame.boundingBox();
  expect(boxes[0].top).toBeGreaterThanOrEqual(photo!.y + photo!.height);
  for (let i = 0; i < boxes.length; i++) {
    expect(boxes[i].width).toBeGreaterThanOrEqual(44);
    if (i > 0) expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right);
  }
  await dots.nth(1).click();
  await expect(dots.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "戻る" }).click();
  await expect(page).toHaveURL(/\/posts$/);
});

test("synthetic account, image post lifecycle and session revocation", async ({ page, context, browser, baseURL }, testInfo) => {
  const { name } = testAccounts.author;
  await signIn(page, testAccounts.author);
  const id = randomUUID();
  const title = "抹茶ラテ-" + id.replaceAll("-", "") + "A".repeat(12);
  const shop = "テスト茶房-" + id.slice(0, 6);
  await page.goto("/me");
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "プロフィールを編集" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
  const pencil = await page.getByRole("link", { name: "プロフィールを編集" }).boundingBox();
  expect(Math.min(pencil!.width, pencil!.height)).toBeGreaterThanOrEqual(44);
  const logout = page.getByRole("banner").getByRole("button", { name: "ログアウト" });
  await logout.click();
  const dialog = page.getByRole("dialog", { name: "ログアウト確認" });
  await expect(dialog.getByRole("button", { name: "閉じる" })).toBeFocused();
  await dialog.getByRole("button", { name: "キャンセル" }).press("Tab");
  await expect(dialog.getByRole("button", { name: "閉じる" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(logout).toBeFocused();
  await page.getByRole("link", { name: "プロフィールを編集" }).click();
  const icon = page.getByRole("button", { name: "プロフィール画像を選択" });
  await icon.focus();
  const chooser = page.waitForEvent("filechooser");
  await icon.press("Enter");
  await (await chooser).setFiles([]);
  const previousCookies = await context.cookies();

  await page.goto("/post/new");
  await expect(page.getByLabel("品名")).toBeEnabled();
  await expect(page.getByRole("button", { name: "投稿する" })).toBeVisible();
  const originalSize = page.viewportSize()!;
  for (const [width, height] of [[320, 568], [360, 800], [390, 844], [430, 932]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "投稿する" }).click();
    await expect(page.getByText("写真を1枚以上追加してください。")).toBeVisible();
    await expect(page.getByText("品名を入力してください。")).toBeVisible();
    await expect(page.getByLabel("品名", { exact: true })).toBeFocused();
    await expect.poll(() => page.locator('label[for="title"]').evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThan(80);
    for (const category of ["スイーツ", "ドリンク"]) {
      const label = page.getByRole("button", { name: category, exact: true }).locator("span");
      expect(await label.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      })).toBe(1);
    }
    for (const name of ["濃さ", "甘さ", "苦さ"]) {
      const buttons = page.getByRole("group", { name, exact: true }).getByRole("button");
      const rows = await buttons.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
      expect(rows).toHaveLength(5);
      expect(new Set(rows).size).toBe(1);
    }
  }
  await page.setViewportSize(originalSize);
  await page.locator('input[type="file"]').setInputFiles({
    name: "matcha.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGN0SFBiwAaYsIoOWgkAnTIA0mW3x+0AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await page.getByLabel("品名").fill(title);
  await expect(page.getByText("下書きを端末に保存しました。")).toBeVisible();
  await page.goto("/posts");
  await page.goto("/post/new");
  await page.getByRole("button", { name: "下書きから再開" }).click();
  await expect(page.getByLabel("品名")).toHaveValue(title);
  await expect.poll(() => page.getByAltText("preview").evaluate(
    image => (image as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);
  await page.getByRole("button", { name: "ドリンク", exact: true }).click();
  await page.context().grantPermissions([]);
  await page.getByRole("button", { name: /場所を追加/ }).click();
  await expect(page.getByRole("dialog", { name: "場所を追加" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "場所を追加" })).toHaveCount(0);
  await expect(page.getByLabel("品名")).toHaveValue(title);
  await page.getByRole("button", { name: /場所を追加/ }).click();
  await expect(page.getByText(/現在地を取得できませんでした/)).toBeVisible();
  await page.getByRole("searchbox", { name: "場所を検索" }).fill("ページ送り茶房");
  await expect(page.getByRole("button", { name: /ページ送り茶房.*東京都/ })).toBeVisible();
  await page.getByRole("searchbox", { name: "場所を検索" }).clear();
  await page.getByRole("button", { name: "店名だけで記録" }).click();
  await page.getByLabel("店舗名").fill(shop);
  await page.getByLabel("都道府県（任意）").selectOption("福岡県");
  await page.getByLabel("市区町村（任意）").fill("飯塚市");
  await page.getByRole("button", { name: "この店名を使う" }).click();
  await expect(page.getByRole("button", { name: "濃さ 3", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "濃さ 5", exact: true }).click();
  await page.getByLabel("感想").fill("ローカル画像の検証");
  await page.getByRole("button", { name: "投稿する" }).click();
  await expect(page).toHaveURL(/\/posts$/);
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  const card = page.getByRole("article", { name: title, exact: true });
  const like = card.getByRole("button", { name: /^いいね/ });
  await expect(like).toBeVisible();
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const label = await card.getByRole("link", { name: title, exact: true }).boundingBox();
    const target = await like.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44);
    expect(target!.height).toBeGreaterThanOrEqual(44);
    expect(label!.x + label!.width).toBeLessThanOrEqual(target!.x);
  }
  await page.setViewportSize(originalSize);
  await page.goto("/post/new");
  await expect(page.getByLabel("品名")).toBeEnabled();
  await expect(page.getByRole("button", { name: "下書きから再開" })).toHaveCount(0);

  const params = new URLSearchParams({ q: title, cat: "DRINK", shop, rMin: "5", rMax: "5" });
  await page.goto("/search?" + params);
  await page.locator('select[name="pref"]').selectOption("福岡県");
  await page.locator('select[name="city"]').selectOption("飯塚市");
  await page.locator("details").getByRole("button", { name: "検索する" }).click();
  await expect(page).toHaveURL(/city=/);
  await expect(page.getByText("検索結果 1 件")).toBeVisible();
  const result = page.getByRole("link", { name: title, exact: true });
  await expect(result.getByText(shop, { exact: true })).toBeVisible();
  await expect(result.getByText("福岡県 飯塚市", { exact: true })).toBeVisible();
  await expect(result.getByText("濃さ 5", { exact: true })).toBeVisible();
  await result.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const mapLink = page.getByRole("link", { name: "Google マップで店舗を探す" });
  const mapUrl = new URL((await mapLink.getAttribute("href"))!);
  expect(mapUrl.searchParams.get("query")).toBe("福岡県 飯塚市 " + shop);
  await expect(page.getByRole("list", { name: "味指数" }).getByText("濃さ 5", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "味指数" }).getByText("苦さ 未評価", { exact: true })).toBeVisible();
  await expect.poll(() => page.getByAltText(title, { exact: true }).evaluate(
    image => (image as HTMLImageElement).naturalWidth,
  )).toBeGreaterThan(0);
  await expect.poll(() => page.getByAltText(title, { exact: true }).evaluate(img => img.clientWidth)).toBeGreaterThan(250);
  expect(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const detailURL = page.url();
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", title + " | まちゃろぐ");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /^https?:\/\//);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
    Object.defineProperty(navigator, "share", { configurable: true, value: async (data: ShareData) => {
      document.body.dataset.shared = data.url;
    } });
  });
  await page.getByRole("button", { name: "共有", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "投稿を共有" });
  const line = new URL((await sheet.getByRole("link", { name: "LINEで送る" }).getAttribute("href"))!);
  expect(line.origin).toBe("https://line.me");
  expect(line.searchParams.get("text")).toBe(title + "\n" + detailURL);
  await sheet.getByRole("button", { name: "リンクをコピー" }).click();
  await expect(sheet.getByRole("status")).toHaveText("リンクをコピーしました");
  await expect(page.locator("body")).toHaveAttribute("data-copied", detailURL);
  await sheet.getByRole("button", { name: "その他の共有" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-shared", detailURL);
  await expect(sheet).toBeHidden();
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    await signIn(reader, testAccounts.reader);
    const authorLink = reader.getByRole("article", { name: title, exact: true })
      .getByRole("link", { name: new RegExp(name) });
    await authorLink.click();
    await reader.getByRole("button", { name: "フォロー", exact: true }).click();
    await expect(reader.getByRole("button", { name: "フォロー解除", exact: true })).toBeVisible();
    const profileUrl = reader.url();
    await reader.goto("/posts");
    await reader.getByRole("link", { name: "フォロー中", exact: true }).click();
    await expect(reader.getByRole("article", { name: title, exact: true })).toBeVisible();
    await expect(reader.getByRole("article", { name: /ページ送り用抹茶/ })).toHaveCount(0);
    await reader.reload();
    await expect(reader.getByRole("link", { name: "フォロー中", exact: true })).toHaveAttribute("aria-current", "page");
    await reader.goto(profileUrl);
    await reader.getByRole("button", { name: "フォロー解除", exact: true }).click();
    await expect(reader.getByRole("button", { name: "フォロー", exact: true })).toBeVisible();

    await reader.goto("/posts?feed=following");
    await expect(reader.getByText("フォロー中の投稿はまだありません。")).toBeVisible();
    await reader.goto("/me");
    const metrics = reader.locator('[aria-label="味指数の平均"]');
    await expect(metrics.locator("svg")).toHaveCount(3);
    const initialViewport = reader.viewportSize()!;
    for (const width of [320, 360, 390, 430]) {
      await reader.setViewportSize({ width, height: 800 });
      expect(await metrics.evaluate(row => {
        const bounds = row.getBoundingClientRect();
        return Array.from(row.querySelectorAll("svg")).every(svg => {
          const circle = svg.getBoundingClientRect();
          const value = svg.parentElement!.querySelector("span")!.getBoundingClientRect();
          return circle.left >= bounds.left && circle.right <= bounds.right &&
            Math.abs(circle.top + circle.height / 2 - value.top - value.height / 2) < 1;
        });
      })).toBe(true);
    }
    await reader.setViewportSize(initialViewport);
    const galleryEdit = "/post/legacy-gallery-" + testInfo.project.name + "/edit";
    await reader.goto(galleryEdit);
    await expect(reader.getByRole("button", { name: "濃さ 3", exact: true })).toHaveAttribute("aria-pressed", "true");
    const previews = reader.getByAltText("preview", { exact: true });
    await expect(previews).toHaveCount(5);
    const urls = () => previews.evaluateAll(images => images.map(image => image.getAttribute("src")));
    const originals = await urls();
    await reader.context().grantPermissions(["geolocation"]);
    await reader.context().setGeolocation({ latitude: 33.64, longitude: 130.68 });
    await reader.getByRole("button", { name: /場所を追加/ }).click();
    await expect(reader.getByRole("button", { name: /ページ送り茶房.*約110m/ })).toBeVisible();
    await expect(reader.getByRole("button", { name: /ページ送り茶房.*東京都/ })).toHaveCount(0);
    await reader.getByRole("searchbox", { name: "場所を検索" }).fill("ページ送り茶房");
    await expect(reader.getByRole("button", { name: /ページ送り茶房.*福岡県飯塚市/ })).toBeVisible();
    await reader.getByRole("button", { name: /ページ送り茶房.*東京都新宿区/ }).click();
    await reader.getByLabel("感想").fill("画像を保持して本文だけ変更");
    await reader.getByRole("button", { name: "保存", exact: true }).click();
    await expect(reader).toHaveURL(/\/posts$/);
    await reader.goto(galleryEdit);
    await expect(reader.getByLabel("感想")).toHaveValue("画像を保持して本文だけ変更");
    await expect(reader.getByRole("button", { name: /ページ送り茶房.*東京都新宿区/ })).toBeVisible();
    await expect.poll(urls).toEqual(originals);
    await reader.getByRole("button", { name: "画像を削除" }).nth(1).click();
    await reader.getByRole("button", { name: "保存", exact: true }).click();
    await expect(reader).toHaveURL(/\/posts$/);
    await reader.goto(galleryEdit);
    await expect.poll(urls).toEqual(originals.filter((_, index) => index !== 1));

    await reader.goto(detailURL);
    await expect(reader.getByRole("link", { name: "編集", exact: true })).toHaveCount(0);
    await reader.getByRole("button", { name: "いいね 0件" }).click();
    await expect(reader.getByRole("button", { name: "いいね 1件" })).toBeVisible();
    await reader.reload();
    await reader.getByRole("button", { name: "いいね 1件" }).click();
    await expect(reader.getByRole("button", { name: "いいね 0件" })).toBeVisible();
  } finally {
    await readerContext.close();
  }
  await page.getByRole("link", { name: "編集", exact: true }).click();
  const editURL = page.url();
  await page.getByLabel("品名").fill(title + "-更新");
  await expect(page.getByText("下書きを端末に保存しました。")).toBeVisible();
  await page.goto("/posts");
  await page.goto(editURL);
  await page.getByRole("button", { name: "下書きから再開" }).click();
  await expect(page.getByLabel("品名")).toHaveValue(title + "-更新");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/posts$/);
  await expect(page.getByText(title + "-更新", { exact: true })).toBeVisible();
  const editedCard = page.getByRole("article", { name: title + "-更新", exact: true });
  await editedCard.getByRole("button", { name: "メニューを開く" }).click();
  await editedCard.getByRole("button", { name: "削除", exact: true }).click();
  await expect(page.getByText("この投稿を削除しますか？")).toBeVisible();
  await page.getByRole("button", { name: "削除", exact: true }).click();
  await expect(page.getByText(title + "-更新", { exact: true })).toHaveCount(0);
  const deleted = await context.request.get(detailURL);
  expect(deleted.status()).toBe(404);

  await page.goto("/posts");
  await page.locator("header button").filter({ has: page.locator("svg.lucide-log-out") }).click();
  await page.getByRole("dialog", { name: "ログアウト確認" }).getByRole("button", { name: "ログアウト", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await context.addCookies(previousCookies);
  await page.goto("/me");
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
});
