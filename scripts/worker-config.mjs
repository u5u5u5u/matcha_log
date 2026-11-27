import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

export const accountIdPattern = /^[a-f\d]{32}$/i;
export const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function accountClient(account, token, fetchApi) {
  check(accountIdPattern.test(account ?? "") && token, "Set the Cloudflare account ID and CLOUDFLARE_API_TOKEN.");
  return async function request(path, body) {
    const url = "https://api.cloudflare.com/client/v4/accounts/" + account + path;
    const response = await fetchApi(url, {
      method: body ? "POST" : "GET", redirect: "error",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    });
    check(response.ok, "Cloudflare resource lookup failed (" + response.status + ") at " + path);
    const data = await response.json();
    check(data.success === true && data.result != null, "Cloudflare resource lookup failed at " + path);
    return data.result;
  };
}

export async function readLocalConfig() {
  return JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
}

export async function writeConfig(filename, config) {
  const dest = new URL("../" + filename, import.meta.url);
  const temp = new URL(dest.href + "." + randomUUID());
  try {
    await writeFile(temp, JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    await rename(temp, dest);
  } finally {
    await rm(temp, { force: true });
  }
}
