// The PayEven metallic card on the second screen, drawn in code onto a transparent 16:9 canvas.

export type ProductSpec = {
  from: string;
  to: string;
  mid?: string;
  ink: string;
  chip: [string, string];
  line: string;
};

const W = 2880;
const H = 1620;
const CARD = { w: 842, h: 524, r: 34, cx: 1440, cy: 838, turn: -30 };

export async function drawProduct(spec: ProductSpec, brand: string): Promise<string> {
  try {
    await Promise.all([
      document.fonts.load('400 1em "GeistLocal"').catch(() => []),
      document.fonts.load('500 1em "GeistLocal"').catch(() => []),
    ]);
  } catch {
    // Continue with system fallback if font loading fails
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");

  const { w, h, r } = CARD;
  const x = -w / 2;
  const y = -h / 2;
  ctx.translate(CARD.cx, CARD.cy);
  ctx.rotate((CARD.turn * Math.PI) / 180);

  // Card body with soft elevation shadow
  const body = ctx.createLinearGradient(x, -y, -x, y);
  body.addColorStop(0, spec.from);
  if (spec.mid) body.addColorStop(0.55, spec.mid);
  body.addColorStop(1, spec.to);
  ctx.save();
  ctx.shadowColor = "rgba(38, 16, 6, 0.22)";
  ctx.shadowBlur = 72;
  ctx.shadowOffsetY = 36;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();

  // Diagonal metallic sheen + subtle tactile grain
  const sheen = ctx.createLinearGradient(x, y, -x * 0.4, -y);
  sheen.addColorStop(0.18, "rgba(255,255,255,0)");
  sheen.addColorStop(0.42, "rgba(255,228,210,0.22)");
  sheen.addColorStop(0.6, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);

  // Deterministic tactile noise
  let seed = 4291;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 8000; i++) {
    ctx.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.036)" : "rgba(0,0,0,0.032)";
    ctx.fillRect(x + rand() * w, y + rand() * h, 1.6, 1.6);
  }
  ctx.restore();

  ctx.strokeStyle = "rgba(255,232,216,0.42)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, w - 2, h - 2, r - 1);
  ctx.stroke();

  // Metallic EMV chip
  const cw = 112;
  const ch = 90;
  const cx = x + 96;
  const cy = -ch / 2 + 22;
  const chip = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  chip.addColorStop(0, spec.chip[0]);
  chip.addColorStop(1, spec.chip[1]);
  ctx.fillStyle = chip;
  ctx.beginPath();
  ctx.roundRect(cx, cy, cw, ch, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.24)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cx + 34, cy + 22, cw - 68, ch - 44, 8);
  ctx.moveTo(cx, cy + 30); ctx.lineTo(cx + 34, cy + 30);
  ctx.moveTo(cx, cy + ch - 30); ctx.lineTo(cx + 34, cy + ch - 30);
  ctx.moveTo(cx + cw - 34, cy + 30); ctx.lineTo(cx + cw, cy + 30);
  ctx.moveTo(cx + cw - 34, cy + ch - 30); ctx.lineTo(cx + cw, cy + ch - 30);
  ctx.moveTo(cx + cw / 2, cy); ctx.lineTo(cx + cw / 2, cy + 22);
  ctx.moveTo(cx + cw / 2, cy + ch - 22); ctx.lineTo(cx + cw / 2, cy + ch);
  ctx.stroke();

  // Brand name top-right with PayEven dot-ring emblem + small print bottom-left
  ctx.fillStyle = spec.ink;
  ctx.strokeStyle = spec.ink;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "right";
  ctx.font = '500 46px "GeistLocal", "Geist", sans-serif';
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "9px";
  const name = brand.toUpperCase();
  const right = -x - 66;
  const base = y + 100;
  ctx.fillText(name, right + 9, base);
  const tw = ctx.measureText(name).width;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(right - tw - 34, base - 16, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#f2542d";
  ctx.beginPath();
  ctx.arc(right - tw - 34, base - 16, 5.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = spec.ink;
  ctx.textAlign = "left";
  ctx.font = '400 25px "GeistLocal", "Geist", sans-serif';
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "3px";
  ctx.globalAlpha = 0.8;
  ctx.fillText(spec.line, x + 96, -y - 64);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.94));
  if (!blob) throw new Error("Card could not be encoded");
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return url;
}
