import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/app/page.tsx");
const account = read("../src/app/AccountWorkspace.tsx");
const css = read("../src/app/globals.css");
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(page.includes('className={"sd-store-availability is-"+(data.availability || "available")}'), "public Store status must expose the live availability state as a CSS class");
check(account.includes('style={{ "--availability-color": availabilityColor }'), "customer Account status must expose its live availability colour");
for (const state of ["available", "limited", "unavailable"]) {
  check(css.includes(`.sd-store-availability.is-${state}`), `public Store must style the ${state} status`);
  check(css.includes(`--availability-color`) && css.includes(`.sd-account-compact .sd-availability`), "customer Account must use the matching availability colour");
}
check(css.includes("background:#e8f6ef") && css.includes("background:#fff3d7") && css.includes("background:#ffeded"), "public Store statuses must each have a distinct tinted background");
check(css.includes("border-color:#9bcfb8") && css.includes("border-color:#e5bd69") && css.includes("border-color:#e8aaa5"), "public Store statuses must each have a matching distinct border");
if (failures.length) {
  console.error("Prospec availability colour verification failed:");
  failures.forEach(item => console.error(" - " + item));
  process.exit(1);
}
console.log("Prospec Store and customer Account availability colour checks passed.");
