import { WALLET_META, type WalletMethod } from '../types/payment';
import { formatBanglaDateTime } from './money';
import {
  buildPaymentSlipFileName,
  CHECKOUT_METHOD_BRANDS,
  formatBanglaTaka,
  maskSenderPhone,
  resolvePrimaryOrderId,
} from './checkoutFlow';

export interface PaymentSlipData {
  storeName: string;
  titleBn: string;
  orderId: string;
  amountFormatted: string;
  methodLabel: string;
  methodColor: string;
  trxId: string;
  maskedSender: string;
  paidAtLabel: string;
  statusLabel: string;
  footerText: string;
  isTest: boolean;
  fileName: string;
}

export interface BuildPaymentSlipInput {
  storeName?: string | null;
  displayOrderId?: string | null;
  orderId?: string | null;
  sessionId?: string | null;
  payablePaisa: number;
  method?: WalletMethod | null;
  trxId?: string | null;
  sender?: string | null;
  paidAtMs?: number | null;
  isTest?: boolean;
}

/**
 * Pure builder for payment slip content.
 * Security invariant: strictly whitelists public receipt fields and ALWAYS masks sender middle digits.
 * Never includes store key, webhook secret, full sender number, or worker URL.
 */
export function buildPaymentSlipData(input: BuildPaymentSlipInput): PaymentSlipData {
  const storeName = (input.storeName || '').trim() || 'স্টোর';
  const orderId =
    resolvePrimaryOrderId({
      displayOrderId: input.displayOrderId,
      orderId: input.orderId,
      sessionId: input.sessionId,
    }) || '—';

  const methodKey = input.method && WALLET_META[input.method] ? input.method : null;
  const methodLabel = methodKey
    ? CHECKOUT_METHOD_BRANDS[methodKey]?.nameBn || WALLET_META[methodKey].name
    : 'নির্বাচিত নয়';
  const methodColor = methodKey ? WALLET_META[methodKey].color : '#0F766E';

  const trxId = (input.trxId || '').trim() || '—';
  const maskedSender = maskSenderPhone(input.sender);
  const paidAtMs =
    typeof input.paidAtMs === 'number' && Number.isFinite(input.paidAtMs) && input.paidAtMs > 0
      ? input.paidAtMs
      : Date.now();

  return {
    storeName,
    titleBn: 'পেমেন্ট স্লিপ',
    orderId,
    amountFormatted: formatBanglaTaka(input.payablePaisa),
    methodLabel,
    methodColor,
    trxId,
    maskedSender,
    paidAtLabel: formatBanglaDateTime(paidAtMs),
    statusLabel: 'সফল',
    footerText: 'PayVerify দ্বারা যাচাইকৃত',
    isTest: Boolean(input.isTest),
    fileName: buildPaymentSlipFileName(orderId === '—' ? null : orderId),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * Generates a crisp high-DPI PNG payment slip entirely in the browser via HTML5 Canvas.
 * Zero server calls, zero external rendering libraries.
 */
export async function renderPaymentSlipToBlob(data: PaymentSlipData): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('ব্রাউজার ক্যানভাস পাওয়া যায়নি।');
  }

  const rows: Array<{ label: string; value: string; mono?: boolean; accentColor?: string; isStatus?: boolean }> = [
    { label: 'Order ID', value: data.orderId, mono: true },
    { label: 'পরিশোধিত পরিমাণ', value: data.amountFormatted },
    { label: 'মাধ্যম', value: data.methodLabel, accentColor: data.methodColor },
    { label: 'Transaction ID', value: data.trxId, mono: true },
  ];
  if (data.maskedSender) {
    rows.push({ label: 'প্রেরক নম্বর', value: data.maskedSender, mono: true });
  }
  rows.push({ label: 'পেমেন্টের সময়', value: data.paidAtLabel });
  rows.push({ label: 'অবস্থা', value: data.statusLabel, isStatus: true });

  const scale = 2;
  const width = 460;
  const outerPad = 24;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = width - outerPad * 2;
  const rowH = 44;
  const testBannerH = data.isTest ? 38 : 0;
  const headerBlockH = 196 + testBannerH;
  const footerBlockH = 74;
  const cardH = headerBlockH + rows.length * rowH + footerBlockH;
  const height = cardH + outerPad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('পেমেন্ট স্লিপ তৈরি করা যায়নি।');
  }

  ctx.scale(scale, scale);

  const fontSans =
    '"Hind Siliguri", "Noto Sans Bengali", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const fontMono =
    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';

  // Canvas background
  ctx.fillStyle = '#F2F6F5';
  ctx.fillRect(0, 0, width, height);

  // Card shadow + white surface
  ctx.save();
  ctx.shadowColor = 'rgba(16, 36, 34, 0.08)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Card border
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.strokeStyle = '#DCE6E4';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Clip inside card for top accent bar & watermark
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 18);
  ctx.clip();

  // Top teal brand bar
  ctx.fillStyle = data.isTest ? '#D97706' : '#0F766E';
  ctx.fillRect(cardX, cardY, cardW, 7);

  // Diagonal subtle TEST watermark if test session
  if (data.isTest) {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.font = `800 54px ${fontSans}`;
    ctx.fillStyle = 'rgba(217, 119, 6, 0.09)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TEST · টেস্ট', 0, 0);
    ctx.restore();
  }

  let cursorY = cardY + 26;

  // TEST banner if applicable
  if (data.isTest) {
    const bannerW = cardW - 44;
    const bannerX = cardX + 22;
    drawRoundedRect(ctx, bannerX, cursorY, bannerW, 28, 8);
    ctx.fillStyle = '#FEF3C7';
    ctx.fill();
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `700 12px ${fontSans}`;
    ctx.fillStyle = '#92400E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TEST · টেস্ট পেমেন্ট স্লিপ', width / 2, cursorY + 14.5);
    cursorY += 38;
  }

  // Success check circle
  const cx = width / 2;
  const cy = cursorY + 22;
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fillStyle = '#0F766E';
  ctx.fill();

  // Crisp checkmark stroke
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy + 0.5);
  ctx.lineTo(cx - 2, cy + 5.5);
  ctx.lineTo(cx + 8, cy - 5.5);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  cursorY += 60;

  // Title: পেমেন্ট স্লিপ
  ctx.font = `700 19px ${fontSans}`;
  ctx.fillStyle = '#102422';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(data.titleBn, cx, cursorY);
  cursorY += 27;

  // Store name
  ctx.font = `600 14px ${fontSans}`;
  ctx.fillStyle = '#4F6360';
  ctx.fillText(fitText(ctx, data.storeName, cardW - 48), cx, cursorY);
  cursorY += 28;

  // Prominent Amount Box
  const amtBoxX = cardX + 22;
  const amtBoxW = cardW - 44;
  drawRoundedRect(ctx, amtBoxX, cursorY, amtBoxW, 56, 12);
  ctx.fillStyle = '#F0FDFA';
  ctx.fill();
  ctx.strokeStyle = '#CCFBF1';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = `800 26px ${fontSans}`;
  ctx.fillStyle = '#0F766E';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(data.amountFormatted, cx, cursorY + 29);

  cursorY = cardY + headerBlockH;

  // Detail rows
  const leftX = cardX + 24;
  const rightX = cardX + cardW - 24;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(leftX, cursorY);
      ctx.lineTo(rightX, cursorY);
      ctx.strokeStyle = '#EDF2F1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const midY = cursorY + rowH / 2;
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillStyle = '#556B68';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(row.label, leftX, midY);

    if (row.isStatus) {
      const pillW = 62;
      const pillH = 24;
      drawRoundedRect(ctx, rightX - pillW, midY - pillH / 2, pillW, pillH, 12);
      ctx.fillStyle = '#ECFDF5';
      ctx.fill();
      ctx.strokeStyle = '#A7F3D0';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = `700 12px ${fontSans}`;
      ctx.fillStyle = '#047857';
      ctx.textAlign = 'center';
      ctx.fillText(row.value, rightX - pillW / 2, midY + 0.5);
    } else {
      ctx.font = row.mono ? `700 13px ${fontMono}` : `700 13.5px ${fontSans}`;
      ctx.fillStyle = '#102422';
      ctx.textAlign = 'right';
      const fittedVal = fitText(ctx, row.value, cardW * 0.56);
      ctx.fillText(fittedVal, rightX, midY);

      if (row.accentColor) {
        const valWidth = ctx.measureText(fittedVal).width;
        ctx.beginPath();
        ctx.arc(rightX - valWidth - 10, midY, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = row.accentColor;
        ctx.fill();
      }
    }

    cursorY += rowH;
  }

  // Dashed divider above footer
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(leftX, cursorY + 12);
  ctx.lineTo(rightX, cursorY + 12);
  ctx.strokeStyle = '#CBDAD7';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // Footer verification line
  ctx.font = `700 12.5px ${fontSans}`;
  ctx.fillStyle = '#0F766E';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`✓  ${data.footerText}`, cx, cursorY + 42);

  ctx.restore();

  return await new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const binary = atob(dataUrl.split(',')[1] || '');
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          resolve(new Blob([bytes], { type: 'image/png' }));
        } catch {
          reject(new Error('স্লিপ ইমেজ তৈরি করা যায়নি।'));
        }
      }, 'image/png');
    } else {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const binary = atob(dataUrl.split(',')[1] || '');
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        resolve(new Blob([bytes], { type: 'image/png' }));
      } catch {
        reject(new Error('স্লিপ ইমেজ তৈরি করা যায়নি।'));
      }
    }
  });
}

export function canSharePaymentSlipFile(): boolean {
  if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File([''], 'probe.png', { type: 'image/png' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

function isMobileViewportOrAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

function triggerDirectBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Downloads or shares the generated payment slip PNG.
 * - `mode === 'share'`: invokes Web Share API with the PNG File, falling back cleanly to download if unsupported.
 * - `mode === 'download'`: uses Web Share with file on mobile when available so iOS/Android save/share works reliably,
 *   and always falls back to a standard `<a download="payment-slip-<displayOrderId>.png">` download.
 */
export async function downloadOrSharePaymentSlip(
  data: PaymentSlipData,
  mode: 'download' | 'share'
): Promise<{ outcome: 'shared' | 'downloaded' | 'cancelled' }> {
  const blob = await renderPaymentSlipToBlob(data);
  const canShare = canSharePaymentSlipFile();

  const shouldTryShare = mode === 'share' || (mode === 'download' && isMobileViewportOrAgent() && canShare);
  if (shouldTryShare && canShare) {
    try {
      const file = new File([blob], data.fileName, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: `${data.storeName} — ${data.titleBn}`,
        text: `Order ID: ${data.orderId} · ${data.amountFormatted}`,
      });
      return { outcome: 'shared' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { outcome: 'cancelled' };
      }
      // Fall back cleanly to direct file download if Web Share fails
    }
  }

  triggerDirectBlobDownload(blob, data.fileName);
  return { outcome: 'downloaded' };
}
