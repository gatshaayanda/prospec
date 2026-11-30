import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const ignoredDirs = new Set([".git","node_modules",".next","coverage"]);
const failures = [];
const read = (file) => fs.readFileSync(path.join(root,file),"utf8");
const manifest = JSON.parse(read("public/manifest.webmanifest"));
const appManifest = read("src/app/manifest.ts");
const iconSvg = read("public/prospec-icon.svg");
const layout = read("src/app/layout.tsx");
const pwaRegister = read("src/app/pwa-register.tsx");
const sw = read("public/sw.js");
const installCss = read("src/app/install-card.css");
const page = read("src/app/page.tsx");

if (manifest.name !== "Prospec Group | Pitbulls of Branding") failures.push("manifest: wrong Prospec application name");
if (manifest.short_name !== "Prospec") failures.push("manifest: wrong short name");
if (manifest.theme_color !== "#00B9C7") failures.push("manifest: wrong theme colour");
if (!manifest.icons?.some((icon) => icon.src === "/prospec-icon-192.png" && icon.sizes === "192x192" && icon.type === "image/png")) failures.push("manifest: 192px Prospec Group PNG icon missing");
if (!manifest.icons?.some((icon) => icon.src === "/prospec-icon-512.png" && icon.sizes === "512x512" && icon.type === "image/png")) failures.push("manifest: 512px Prospec Group PNG icon missing");
if (!manifest.icons?.some((icon) => icon.src === "/prospec-icon.svg" && icon.sizes === "any" && icon.type === "image/svg+xml")) failures.push("manifest: Prospec Group SVG fallback missing");
for (const iconPath of ["public/prospec-icon-180.png","public/prospec-icon-192.png","public/prospec-icon-512.png"]) if (!fs.existsSync(path.join(root,iconPath))) failures.push("Prospec icon asset missing: "+iconPath);
if (!iconSvg.includes('href="data:image/png;base64,')) failures.push("Prospec SVG icon must embed the approved master logo artwork");
if (!appManifest.includes('name: "Prospec Group | Pitbulls of Branding"')) failures.push("app manifest: wrong application name");
if (!layout.includes('applicationName:"Prospec Group"')) failures.push("layout: wrong application name");
if (!layout.includes('title:{default:"Prospec Group | Pitbulls of Branding"')) failures.push("layout: wrong default title");
if (!layout.includes('appleWebApp:{capable:true,title:"Prospec"')) failures.push("layout: Apple web app title missing");
if (!fs.existsSync(path.join(root,"public/prospec-icon.svg"))) failures.push("Prospec icon asset missing");
if (!fs.existsSync(path.join(root,"public/prospec-wordmark.svg"))) failures.push("Prospec wordmark asset missing");
if (!sw.includes('const CACHE_VERSION = "prospec-shell-v2"')) failures.push("service worker: Prospec shell cache namespace missing");
if (!sw.includes('const MEDIA_CACHE = "prospec-media-v1"')) failures.push("service worker: Prospec media cache namespace missing");
if (!sw.includes("/prospec-icon.svg") || !sw.includes("/prospec-icon-192.png") || !sw.includes("/prospec-icon-512.png")) failures.push("service worker: Prospec icon assets missing from app shell");
if (!sw.includes("/iphone-install") || !sw.includes("/iphone-install.svg")) failures.push("service worker: iPhone installation guide missing from app shell");
if (!layout.includes("__iteration13InstallPrompt") || !layout.includes("beforeinstallprompt")) failures.push("PWA layout: early native install-prompt capture missing");
if (!layout.includes('<PwaRegister initialEmbedded={embedded} initialAndroid={android}/>{children}')) failures.push("PWA layout: install card must remain mounted before page content");
if (!/\.i13-install-card\s*\{[^}]*position:\s*fixed[^}]*left:\s*16px[^}]*right:\s*16px[^}]*bottom:\s*16px/s.test(installCss)) failures.push("PWA install card: protected bottom-fixed mobile placement changed");
if (!/@media\s*\(min-width:\s*700px\)\s*\{\.i13-install-card\s*\{[^}]*left:\s*auto[^}]*right:\s*18px[^}]*bottom:\s*18px[^}]*width:\s*350px/s.test(installCss)) failures.push("PWA install card: protected bottom-right desktop placement changed");
if (!pwaRegister.includes("void prompt.prompt()") || !pwaRegister.includes("prompt.userChoice") || !pwaRegister.includes("setCanInstall(true)") || !pwaRegister.includes("installPromptRef.current") || !pwaRegister.includes("onClick={install}") || !pwaRegister.includes("if (!prompt)")) failures.push("PWA install: retained browser-owned prompt is not called directly by the explicit Install action");
if (!pwaRegister.includes("(canInstall || canShowManualInstall)") || !pwaRegister.includes("isIosSafari()")) failures.push("PWA install: native prompt / iOS Safari visibility gate changed");
if (!pwaRegister.includes('className={`i13-install-card') || !pwaRegister.includes('className="i13-install-close"') || !pwaRegister.includes("setInstallCardDismissed(true)")) failures.push("PWA install: dismissible branded card missing");
if (!pwaRegister.includes("PROSPEC GROUP")) failures.push("PWA install: Prospec branding missing");
if (!pwaRegister.includes('src="/prospec-icon.svg"') || !pwaRegister.includes("plugInstallMarkImage") || !pwaRegister.includes("i13-install-mark-image")) failures.push("PWA install: approved Prospec logo missing from both install brand marks");
if (!pwaRegister.includes("installCardCollapsed") || !pwaRegister.includes("aria-expanded={!installCardCollapsed}")) failures.push("PWA install: accessible collapsible card state missing");
if (!pwaRegister.includes("onClick={dismissInstall}") || !pwaRegister.includes("setInstallCardDismissed(true)")) failures.push("PWA install: cancellable user dismissal missing");
if (pwaRegister.includes("INSTALL_VISIT_THRESHOLD") || pwaRegister.includes("visitCount")) failures.push("PWA install: invitation must not require repeat visits");
if (!pwaRegister.includes("setCanShowManualInstall(!env.standalone && !embedded && isIosSafari())") || pwaRegister.includes("function isChromeBrowser()") || pwaRegister.includes("isChromeBrowser()")) failures.push("PWA install: manual invitation must be iOS Safari only; Chromium requires a retained native event");
if (!pwaRegister.includes("installPromptRef.current = prompt;") || !pwaRegister.includes("setCanInstall(true)") || pwaRegister.indexOf("installPromptRef.current = prompt;") > pwaRegister.indexOf("setCanInstall(true)")) failures.push("PWA install: Chrome card must only become visible after the native event is retained");
if (/INSTALL_VISIT|INSTALL_RELEASE|INSTALL_DISMISS_MS|dismissedRecently|rememberDismissal/.test(pwaRegister)) failures.push("PWA install: obsolete visit or persistent dismissal cooldown remains");
if (!installCss.includes(".i13-install-card.is-collapsed")) failures.push("PWA install: collapsed compact presentation styles missing");
if (!page.includes('const STORAGE_KEY = "prospec:service-preview:v1"')) failures.push("application storage namespace not isolated for Prospec");
if (!page.includes("prospecCatalogue") || !page.includes("Quote on request")) failures.push("Prospec catalogue and unpriced enquiry labels missing");
if (!page.includes('fetch("/api/admin/session"')) failures.push("owner login is not server validated");
function walk(dir) {
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    if (ignoredDirs.has(entry.name)) continue;
    const full = path.join(dir,entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(?:ts|tsx|js|mjs|css|json|webmanifest|md|yml|yaml|txt|html|svg)$/i.test(entry.name)) {
      const relative = path.relative(root,full);
      if (relative === "scripts/verify-identity.mjs") continue;
      const content = fs.readFileSync(full,"utf8");
      if (/boemo-joos-food-deals|namane-tyres\.vercel\.app|yusuf-clothing-line\.vercel\.app|BOEMO_REMINDER_CRON_SECRET|boemoMedia|the-plug-pearl\.vercel\.app|plug-icon\.svg|THE_PLUG_PUBLIC_URL/i.test(content)) failures.push(path.relative(root,full)+": inherited client identity, credential, storage path or production URL remains");
    }
  }
}
walk(root);
if (failures.length) {
  console.error("Prospec identity verification failed:");
  failures.forEach(item=>console.error(" - "+item));
  process.exit(1);
}
console.log("Prospec identity and protected PWA checks passed.");
