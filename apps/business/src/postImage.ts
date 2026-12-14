// The thank-you post's picture (1080 x 1080), drawn as SVG so it stays sharp. With a background from Social post template it is
// drawn over that; without one it is the plain black design. "Download image" turns it into a PNG.
import { business } from "@team6220/data";

type Sponsor = { company: string; tier: string };
const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function postSvg(sponsor: Sponsor, background = "", size = 1080): string {
  const post = business.postFor(sponsor as Parameters<typeof business.postFor>[0]);
  const name = esc(post.company.toUpperCase());
  const base = background
    ? `<image href="${background}" x="0" y="0" width="1080" height="1080"/>`
    : `<rect width="1080" height="1080" fill="#000"/><rect x="36" y="36" width="1008" height="1008" fill="none" stroke="#ffa300" stroke-width="6"/><path d="M36 860 L1044 700 L1044 1044 L36 1044 Z" fill="#ffa300" opacity=".14"/>`
      + `<text x="540" y="150" fill="#ffa300" font-size="44" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="6">LOS AL ROBOTICS · 6220</text>`
      + `<text x="540" y="290" fill="#fff" font-size="96" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="4">${post.headline}</text>`
      + `<text x="540" y="990" fill="#c5c6cd" font-size="30" font-family="Jura, Arial, sans-serif" text-anchor="middle">team6220.org</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1080 1080">${base}`
    + `<rect x="290" y="360" width="500" height="300" rx="24" fill="#fff"/><text x="540" y="535" fill="#1b1b22" font-size="${Math.max(28, Math.min(72, Math.floor(820 / Math.max(name.length, 1))))}" font-family="Arial, sans-serif" font-weight="700" text-anchor="middle">${name}</text>`
    + `<text x="540" y="770" fill="${background ? "#000" : "#fff"}" font-size="64" font-family="Jura, Arial, sans-serif" font-weight="700" text-anchor="middle">${esc(post.company)}</text>`
    + `<rect x="330" y="820" width="420" height="84" rx="42" fill="#ffa300"/><text x="540" y="876" fill="#000" font-size="40" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="3">${post.tierLabel}</text></svg>`;
}

export function downloadPng(sponsor: Sponsor, background = "") {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1080;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${sponsor.company.replace(/[^\w]+/g, "-")}-thank-you.png`;
      link.click();
    }, "image/png");
  };
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(postSvg(sponsor, background))}`;
}
