import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const out = "/opt/cursor/artifacts";
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
page.setDefaultTimeout(20000);

async function shot(name) {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("shot", name);
}

const errors = [];
page.on("pageerror", (err) => errors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});

await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
await shot("01-login");
await page.click("[data-testid=login-submit]");
await page.waitForSelector("[data-testid=screen-inicio]", { timeout: 20000 });
await page.waitForSelector(".cover", { timeout: 10000 });
await new Promise((r) => setTimeout(r, 4500));
await shot("02-inicio");

await page.goto(`${base}/biblioteca`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-testid=episode-row]");
await shot("03-biblioteca");

const episode = await page.$("[data-testid=episode-row] a.tx");
const href = await episode.evaluate((el) => el.getAttribute("href"));
await page.goto(`${base}${href}`, { waitUntil: "domcontentloaded" });
await page.waitForSelector(".md");
await shot("04-episodio");

await page.click(".play");
await new Promise((r) => setTimeout(r, 800));

await page.goto(`${base}/en-vivo`, { waitUntil: "domcontentloaded" });
await shot("05-envivo");
await page.click("[data-testid=power-station]");
await page.waitForSelector("[data-testid=youtube-dock]", { timeout: 12000 }).catch(() => undefined);
await new Promise((r) => setTimeout(r, 500));
await shot("06-envivo-prendida");

await page.goto(`${base}/que-suena`, { waitUntil: "domcontentloaded" });
await shot("07-que-suena");
await page.click("[data-testid=demo-listen]");
const consent = await page.waitForSelector("[data-testid=consent]", { timeout: 2500 }).catch(() => null);
if (consent) {
  await shot("08-consentimiento");
  await page.click("[data-testid=consent-accept]");
}
await page.waitForSelector("[data-testid=listening]");
await shot("09-escuchando");
await page.waitForSelector("[data-testid=waiting]", { timeout: 15000 });
await shot("10-espera");
await page.waitForSelector("[data-testid=response]", { timeout: 20000 });
await shot("11-respuesta");

await page.goto(`${base}/perfil`, { waitUntil: "domcontentloaded" });
await shot("12-perfil");
await page.click("[data-testid=link-generate]");
await page.waitForSelector("[data-testid=fresh-token]");
await shot("13-token");
await page.click("[data-testid=yt-connect]");
await new Promise((r) => setTimeout(r, 500));
await shot("14-youtube");

await page.goto(`${base}/admin`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.body.innerText.includes("Presupuesto de voz"), { timeout: 10000 });
await shot("15-admin");

await page.goto(`${base}/notificaciones`, { waitUntil: "domcontentloaded" });
await shot("16-avisos");

console.log("errors", errors.filter((line) => !line.includes("Failed to load resource")).slice(0, 20));
await browser.close();
