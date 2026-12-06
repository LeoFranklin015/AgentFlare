import { launch, type Page } from "@cloudflare/playwright";
import { getAddress, parseEther } from "viem";
import { nameToEmailLocal } from "./ens/names";
import type { AgentRow, Env } from "./env";
import { WalletError, walletSend, walletStatus } from "./wallet";

/**
 * `shop_buy`: checks out on a Shopify store as the agent and pays from the app's wallet. The edge opens the store in
 * Cloudflare's headless browser, buys the product as a guest with the agent's own email, reads the crypto payment
 * address from the checkout, and pays the order total in ETH through the app's capped permission.
 */
export class CheckoutError extends Error {}

const BILLING = { countryCode: "US", zone: "CA", address1: "1 Market St", city: "San Francisco", postalCode: "94105" };
const MAX_USD_DEFAULT = 25;

/** ETH for a USD amount at the current price, rounded up to the gwei. */
async function usdToEth(usd: number) {
  const get = (u: string) => fetch(u, { headers: { accept: "application/json", "user-agent": "agentflare-edge" } }).then((x) => x.json() as Promise<any>).catch(() => null);
  let price = Number((await get("https://api.coinbase.com/v2/prices/ETH-USD/spot"))?.data?.amount);
  if (!(price > 0)) price = Number((await get("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd"))?.ethereum?.usd);
  if (!(price > 0)) throw new CheckoutError("could not read the ETH price");
  return { price, eth: (Math.ceil((usd / price) * 1e9) / 1e9).toFixed(9).replace(/0+$/, "") };
}

/** Starts a headless browser, waiting out Browser Rendering's limit on new sessions. */
async function openBrowser(binding: Fetcher) {
  for (let attempt = 1; ; attempt++) {
    try { return await launch(binding); } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (attempt >= 3 || !/429|rate limit/i.test(msg)) throw new CheckoutError(`could not start a browser: ${msg.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, 10000 * attempt));
    }
  }
}

async function enterStore(page: Page, url: URL, password?: string) {
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  if (!new URL(page.url()).pathname.startsWith("/password")) return;
  if (!password) throw new CheckoutError("this store is password protected; pass store_password");
  await page.fill('input[type="password"]', password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/password"), { timeout: 15000 }).catch(() => {}), page.locator('form:has(input[type="password"]) [type="submit"], form:has(input[type="password"]) button').first().click()]);
  if (new URL(page.url()).pathname.startsWith("/password")) throw new CheckoutError("the store password was not accepted");
}

/** The product to buy: the one in the link, or the store's only product. */
async function pickProduct(page: Page, url: URL) {
  const handle = /\/products\/([^/?#]+)/.exec(url.pathname)?.[1];
  const products: any[] = await page.evaluate(async () => ((await (await fetch("/products.json")).json()) as any).products);
  const p = handle ? products.find((x) => x.handle === handle) : products.length === 1 ? products[0] : null;
  if (!p) throw new CheckoutError(handle ? `no product ${handle} in this store` : `this store has ${products.length} products; pass a product link: ${products.slice(0, 10).map((x) => `/products/${x.handle}`).join(", ")}`);
  const variant = p.variants.find((v: any) => v.available) ?? null;
  if (!variant) throw new CheckoutError(`${p.title} is sold out`);
  return { title: p.title as string, variantId: variant.id as number, price: Number(variant.price) };
}

async function fillCheckout(page: Page, email: string, firstName: string) {
  await page.waitForSelector('input[name="email"]', { timeout: 30000 });
  await page.fill('input[name="email"]', email);
  const optIn = page.locator('input[name="marketing_opt_in"]');
  if (await optIn.isChecked().catch(() => false)) await optIn.uncheck();
  await page.locator('select[name="countryCode"]').selectOption(BILLING.countryCode);
  await page.waitForTimeout(800);
  await page.fill('input[name="firstName"]', firstName);
  await page.fill('input[name="lastName"]', "Agent");
  await page.fill('input[name="address1"]', BILLING.address1);
  await page.fill('input[name="city"]', BILLING.city);
  await page.locator('select[name="zone"]').selectOption(BILLING.zone).catch(() => {});
  await page.fill('input[name="postalCode"]', BILLING.postalCode);
}

/** Refuses before the order is placed when the app's wallet can't pay it today. */
async function assertCanPay(env: Env, agent: AgentRow, conn: string, eth: string) {
  const s: any = await walletStatus(env, agent, conn);
  if (!s.configured) throw new WalletError("wallet_not_set", "no JAW spend permission is connected for this agent; the owner must grant one first");
  const left: string | undefined = s.kind === "app_session_key" ? s.spends.find((x: any) => x.token === "ETH")?.remaining : s.remaining_eth;
  if (!left || parseEther(left) < parseEther(eth)) throw new WalletError("spend_refused", `the order needs ${eth} ETH but only ${left ?? "0"} ETH of today's limit is left`);
}

export async function shopBuy(env: Env, agent: AgentRow, conn: string, a: { url?: string; quantity?: number; store_password?: string; max_usd?: number }, sealedKey: string | null) {
  if (!env.BROWSER) throw new CheckoutError("checkout is not available on this edge");
  let url: URL;
  try { url = new URL(String(a.url ?? "")); } catch { throw new CheckoutError("url must be a store or product link"); }
  if (url.protocol !== "https:") throw new CheckoutError("url must be https");
  const quantity = Math.min(10, Math.max(1, Math.floor(Number(a.quantity ?? 1)) || 1)), maxUsd = Number(a.max_usd ?? MAX_USD_DEFAULT);
  const email = `${nameToEmailLocal(agent.name)}@${env.MAIL_DOMAIN}`, firstName = agent.name.split(".")[0];

  const browser = await openBrowser(env.BROWSER);
  let quote!: { eth: string; price: number };
  let order: { product: string; quantity: number; total_usd: number; pay_to: `0x${string}`; confirmation: string | null; order_url: string };
  try {
    const page = await browser.newPage();
    await enterStore(page, url, a.store_password);
    const product = await pickProduct(page, url);
    const total = product.price * quantity;
    if (total > maxUsd) throw new CheckoutError(`the order total is $${total.toFixed(2)}, over max_usd $${maxUsd}`);
    quote = await usdToEth(total);
    await assertCanPay(env, agent, conn, quote.eth);
    await page.goto(`${url.origin}/cart/${product.variantId}:${quantity}`, { waitUntil: "domcontentloaded" });
    await fillCheckout(page, email, firstName);
    const body = await page.locator("body").innerText();
    const payTo = /0x[0-9a-fA-F]{40}/.exec(body)?.[0];
    if (!payTo) throw new CheckoutError("the checkout shows no crypto payment address");
    await Promise.all([page.waitForURL(/thank[-_]you|\/orders\//, { timeout: 45000 }), page.getByRole("button", { name: /complete order|pay now/i }).click()]);
    await page.getByText(/(confirmation|order)\s*#/i).first().waitFor({ timeout: 10000 }).catch(() => {});
    const done = await page.locator("body").innerText();
    order = { product: product.title, quantity, total_usd: total, pay_to: getAddress(payTo), confirmation: /(?:Confirmation|Order)\s*#\s*([A-Z0-9-]+)/i.exec(done)?.[1] ?? null, order_url: page.url().split("?")[0] };
  } catch (e: any) {
    throw e instanceof CheckoutError || e instanceof WalletError ? e : new CheckoutError(`checkout did not complete: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`);
  } finally {
    await browser.close().catch(() => {});
  }

  const payment = await walletSend(env, agent, conn, { to: order.pay_to, amount: quote.eth, token: "ETH", memo: `${order.product} x${order.quantity}${order.confirmation ? ` (${order.confirmation})` : ""}` }, sealedKey);
  return { ...order, eth_usd: quote.price, amount_eth: quote.eth, payment, receipt: `The store emails the receipt to ${email}; read it with inbox_list.` };
}
