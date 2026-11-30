import fs from "node:fs/promises";
import sharp from "sharp";

const source = "public/ProspecLogo.png";
try {
  await fs.access(source);
} catch {
  throw new Error("The approved Prospec Group master logo is missing at public/ProspecLogo.png");
}

for (const size of [180, 192, 512]) {
  const logo = await sharp(source)
    .rotate()
    .resize({ width: Math.round(size * 0.9), height: Math.round(size * 0.9), fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: "#20272D"
    }
  })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(`public/prospec-icon-${size}.png`);
}

console.log("Generated square Prospec app icons from public/ProspecLogo.png.");
