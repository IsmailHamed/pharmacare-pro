import {
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  DosageLabelDraft,
  DosageLabelPresetId,
  DosageLabelPrintOptions,
  DosageLabelPrintResult,
  DosageLabelSize,
} from "../../domain/entities";
import { SettingsService } from "../config/SettingsService";
import { isTauriDesktop } from "../db/connection";

export interface LabelSizeSpec {
  code: DosageLabelSize;
  labelAr: string;
  widthMm: number;
  heightMm: number;
  paddingMm: number;
  headerPt: number;
  drugPt: number;
  secondaryPt: number;
  dosagePt: number;
  metaPt: number;
  coldPt: number;
}

export const DOSAGE_LABEL_SPECS: Record<DosageLabelSize, LabelSizeSpec> = {
  "50x30": {
    code: "50x30",
    labelAr: "50 × 30 مم (قياسي)",
    widthMm: 50,
    heightMm: 30,
    paddingMm: 1.8,
    headerPt: 6.5,
    drugPt: 8.2,
    secondaryPt: 6.5,
    dosagePt: 8.8,
    metaPt: 6.2,
    coldPt: 6.4,
  },
  "50x25": {
    code: "50x25",
    labelAr: "50 × 25 مم (رفيع)",
    widthMm: 50,
    heightMm: 25,
    paddingMm: 1.5,
    headerPt: 6.0,
    drugPt: 7.6,
    secondaryPt: 6.0,
    dosagePt: 8.0,
    metaPt: 5.8,
    coldPt: 6.0,
  },
  "40x25": {
    code: "40x25",
    labelAr: "40 × 25 مم (مدمج)",
    widthMm: 40,
    heightMm: 25,
    paddingMm: 1.4,
    headerPt: 5.8,
    drugPt: 7.2,
    secondaryPt: 5.8,
    dosagePt: 7.6,
    metaPt: 5.6,
    coldPt: 5.8,
  },
  "60x40": {
    code: "60x40",
    labelAr: "60 × 40 مم (كبير)",
    widthMm: 60,
    heightMm: 40,
    paddingMm: 2.2,
    headerPt: 7.5,
    drugPt: 9.8,
    secondaryPt: 7.5,
    dosagePt: 10.5,
    metaPt: 7.2,
    coldPt: 7.4,
  },
};

const THERMAL_DPI = 203.2; // 8 dots/mm
const PX_PER_MM = THERMAL_DPI / 25.4;
const PT_TO_PX = THERMAL_DPI / 72;

const escapeHtml = (raw?: string): string =>
  (raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const clampNum = (
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number => {
  const num = Number(val);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, num)) : fallback;
};

const expandLabelCopies = (labels: DosageLabelDraft[]): DosageLabelDraft[] => {
  const expanded: DosageLabelDraft[] = [];
  for (const lbl of labels) {
    const copies = Math.max(0, Math.min(50, Math.floor(lbl.copies || 0)));
    for (let i = 0; i < copies; i++) {
      expanded.push(lbl);
    }
  }
  return expanded;
};

const resolvePrintContext = (options?: DosageLabelPrintOptions) => {
  const settings = SettingsService.getSettings();
  const saved =
    settings.printTemplates?.dosage ?? DEFAULT_UNIFIED_PRINT_SETTINGS.dosage;

  const preset: DosageLabelPresetId = options?.size ?? saved.preset;
  const presetSpec =
    preset !== "custom" && DOSAGE_LABEL_SPECS[preset]
      ? DOSAGE_LABEL_SPECS[preset]
      : null;

  const widthMm = clampNum(
    options?.widthMm ?? (presetSpec ? presetSpec.widthMm : saved.widthMm),
    20,
    100,
    50,
  );
  const heightMm = clampNum(
    options?.heightMm ?? (presetSpec ? presetSpec.heightMm : saved.heightMm),
    15,
    80,
    30,
  );
  const marginMm = clampNum(
    options?.marginMm ?? saved.marginMm,
    0.8,
    4,
    presetSpec?.paddingMm ?? 1.8,
  );
  const fontScale = clampNum(
    options?.fontScale ?? saved.fontScale,
    0.85,
    1.25,
    1,
  );
  const offsetXMm = clampNum(options?.offsetXMm ?? saved.offsetXMm, -10, 10, 0);
  const offsetYMm = clampNum(options?.offsetYMm ?? saved.offsetYMm, -10, 10, 0);

  // حساب أحجام الخطوط بدقة لأي مقاس قياسي أو مخصص مع معامل fontScale
  const baseSpec = presetSpec ?? DOSAGE_LABEL_SPECS["50x30"];
  const dimFactor = presetSpec
    ? 1
    : clampNum(Math.min(widthMm / 50, heightMm / 30), 0.78, 1.32, 1);
  const scaleFactor = dimFactor * fontScale;

  const metrics = {
    widthMm,
    heightMm,
    paddingMm: marginMm,
    headerPt: Number((baseSpec.headerPt * scaleFactor).toFixed(2)),
    drugPt: Number((baseSpec.drugPt * scaleFactor).toFixed(2)),
    secondaryPt: Number((baseSpec.secondaryPt * scaleFactor).toFixed(2)),
    dosagePt: Number((baseSpec.dosagePt * scaleFactor).toFixed(2)),
    metaPt: Number((baseSpec.metaPt * scaleFactor).toFixed(2)),
    coldPt: Number((baseSpec.coldPt * scaleFactor).toFixed(2)),
  };

  return {
    preset,
    metrics,
    fontScale,
    offsetXMm,
    offsetYMm,
    showPharmacyName: options?.showPharmacyName ?? saved.showPharmacyName,
    showPharmacyPhone: options?.showPharmacyPhone ?? saved.showPharmacyPhone,
    showDispensedDate: options?.showDispensedDate ?? saved.showDispensedDate,
    showSecondary: options?.showSecondaryTitle ?? saved.showSecondaryTitle,
    showScientific: options?.showScientificName ?? saved.showScientificName,
    showExpiryDate: options?.showExpiryDate ?? saved.showExpiryDate,
    showColdChainBanner:
      options?.showColdChainBanner ?? saved.showColdChainBanner,
    pharmacyName: (
      options?.pharmacyName ||
      settings.pharmacyName ||
      "صيدلية فارماكير"
    ).trim(),
    pharmacyPhone: (options?.pharmacyPhone || settings.phone || "").trim(),
    calibrationBorder: Boolean(options?.calibrationBorder),
  };
};

const buildFooterLeftText = (
  ctx: ReturnType<typeof resolvePrintContext>,
  item: DosageLabelDraft,
): string => {
  const parts: string[] = [];
  if (ctx.showExpiryDate && item.expiryDate?.trim()) {
    parts.push(`EXP:${item.expiryDate.trim()}`);
  }
  if (ctx.showPharmacyPhone && ctx.pharmacyPhone) {
    parts.push(ctx.pharmacyPhone);
  }
  return parts.join(" | ");
};

/**
 * توليد مستند HTML/CSS مضبوط بالمليمتر (@page) مع دعم المقاس المخصص وحجم الخط والإزاحة
 */
export const buildDosageLabelsHtml = (
  labels: DosageLabelDraft[],
  options?: DosageLabelPrintOptions,
): string => {
  const ctx = resolvePrintContext(options);
  const { metrics } = ctx;
  const expanded = expandLabelCopies(labels);

  const labelPagesHtml = expanded
    .map((item) => {
      const subParts: string[] = [];
      if (item.timingNote?.trim()) subParts.push(item.timingNote.trim());
      if (item.durationText?.trim()) subParts.push(item.durationText.trim());
      const timingDurationLine = subParts.join(" • ");

      const showSecLine =
        ctx.showSecondary &&
        item.secondaryTitle?.trim() &&
        item.secondaryTitle.trim().toLowerCase() !==
          item.primaryTitle.trim().toLowerCase();

      const showHeader =
        ctx.showPharmacyName ||
        (ctx.showDispensedDate && Boolean(item.dispensedDate?.trim()));

      const footerLeft = buildFooterLeftText(ctx, item);
      const showCold = item.isColdChain && ctx.showColdChainBanner;

      return `
      <section class="label-page ${ctx.calibrationBorder ? "calibration-frame" : ""}">
        ${
          showHeader
            ? `<header class="lbl-header">
          <span class="lbl-pharmacy">${ctx.showPharmacyName ? escapeHtml(ctx.pharmacyName) : ""}</span>
          <span class="lbl-date">${ctx.showDispensedDate ? escapeHtml(item.dispensedDate || "") : ""}</span>
        </header>`
            : ""
        }

        <div class="lbl-drug-block">
          <div class="lbl-drug-primary">${escapeHtml(item.primaryTitle)}</div>
          ${
            showSecLine
              ? `<div class="lbl-drug-secondary">${escapeHtml(item.secondaryTitle)}</div>`
              : ""
          }
          ${
            ctx.showScientific && item.scientificName?.trim()
              ? `<div class="lbl-sci">${escapeHtml(item.scientificName)}</div>`
              : ""
          }
        </div>

        <div class="lbl-dosage-box">
          <div class="lbl-dosage-main">${escapeHtml(item.dosageText || "حسب إرشادات الطبيب")}</div>
          ${
            timingDurationLine
              ? `<div class="lbl-dosage-sub">${escapeHtml(timingDurationLine)}</div>`
              : ""
          }
          ${
            item.extraInstructions?.trim()
              ? `<div class="lbl-extra">${escapeHtml(item.extraInstructions)}</div>`
              : ""
          }
        </div>

        ${
          showCold
            ? `<div class="lbl-cold-banner">❄ يُحفظ بالبراد (2–8°م) — لا يُجمّد</div>`
            : ""
        }

        <footer class="lbl-footer">
          <span class="lbl-patient">${
            item.patientName?.trim()
              ? `المريض: ${escapeHtml(item.patientName.trim())}`
              : "يُحفظ بعيداً عن متناول الأطفال"
          }</span>
          ${
            footerLeft
              ? `<span class="lbl-phone">${escapeHtml(footerLeft)}</span>`
              : ""
          }
        </footer>
      </section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>ملصقات الجرعات - PharmaCare Pro</title>
  <style>
    @page {
      size: ${metrics.widthMm}mm ${metrics.heightMm}mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: ${metrics.widthMm}mm;
      background: #ffffff;
      color: #000000;
      font-family: "Tahoma", "Segoe UI", "Arial", sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label-page {
      width: ${metrics.widthMm}mm;
      height: ${metrics.heightMm}mm;
      padding: ${metrics.paddingMm}mm;
      transform: translate(${ctx.offsetXMm}mm, ${ctx.offsetYMm}mm);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .label-page.calibration-frame {
      outline: 0.45mm solid #000000;
      outline-offset: -0.45mm;
    }
    .label-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .lbl-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 0.35mm solid #000;
      padding-bottom: 0.45mm;
      font-size: ${metrics.headerPt}pt;
      font-weight: 700;
      line-height: 1.1;
    }
    .lbl-pharmacy {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 72%;
    }
    .lbl-date {
      font-size: ${Math.max(5, metrics.headerPt - 0.5)}pt;
      direction: ltr;
    }
    .lbl-drug-block {
      margin-top: 0.4mm;
      line-height: 1.15;
    }
    .lbl-drug-primary {
      font-size: ${metrics.drugPt}pt;
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-drug-secondary {
      font-size: ${metrics.secondaryPt}pt;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-sci {
      font-size: ${Math.max(4.8, metrics.secondaryPt - 0.7)}pt;
      direction: ltr;
      text-align: right;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-dosage-box {
      border: 0.4mm solid #000;
      border-radius: 1mm;
      padding: 0.6mm 1mm;
      margin: 0.45mm 0;
      text-align: center;
      line-height: 1.18;
    }
    .lbl-dosage-main {
      font-size: ${metrics.dosagePt}pt;
      font-weight: 800;
    }
    .lbl-dosage-sub {
      font-size: ${metrics.metaPt}pt;
      font-weight: 700;
      margin-top: 0.2mm;
    }
    .lbl-extra {
      font-size: ${Math.max(5, metrics.metaPt - 0.4)}pt;
      font-weight: 600;
      margin-top: 0.15mm;
    }
    .lbl-cold-banner {
      background: #000000;
      color: #ffffff;
      font-size: ${metrics.coldPt}pt;
      font-weight: 800;
      text-align: center;
      padding: 0.4mm 0.8mm;
      border-radius: 0.6mm;
      line-height: 1.15;
    }
    .lbl-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1mm;
      font-size: ${Math.max(4.8, metrics.metaPt - 0.5)}pt;
      font-weight: 600;
      line-height: 1.1;
      border-top: 0.25mm solid #000;
      padding-top: 0.4mm;
    }
    .lbl-patient {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .lbl-phone {
      direction: ltr;
      white-space: nowrap;
    }
  </style>
</head>
<body>
${labelPagesHtml}
</body>
</html>`;
};

const truncateCanvasText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string => {
  const clean = text.trim();
  if (!clean || ctx.measureText(clean).width <= maxWidth) return clean;
  let end = clean.length;
  while (
    end > 1 &&
    ctx.measureText(`${clean.slice(0, end)}…`).width > maxWidth
  ) {
    end -= 1;
  }
  return `${clean.slice(0, end).trimEnd()}…`;
};

const wrapCanvasText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(" ");
        lines.push(truncateCanvasText(ctx, rest, maxWidth));
        return lines;
      }
    }
  }
  lines.push(truncateCanvasText(ctx, current, maxWidth));
  return lines.slice(0, maxLines);
};

const binarizeCanvasToMonochrome = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  threshold = 185,
): void => {
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < threshold ? 0 : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
};

/**
 * تصيير ملصق جرعة واحد بدقة 203 DPI أحادية اللون (1-bit)
 */
export const renderDosageLabelToPngBase64 = (
  item: DosageLabelDraft,
  options?: DosageLabelPrintOptions,
): string => {
  if (typeof document === "undefined") {
    throw new Error("Canvas rendering is unavailable outside browser/WebView.");
  }

  const resolved = resolvePrintContext(options);
  const { metrics } = resolved;
  const widthPx = Math.round(metrics.widthMm * PX_PER_MM);
  const heightPx = Math.round(metrics.heightMm * PX_PER_MM);
  const padPx = Math.round(metrics.paddingMm * PX_PER_MM);
  const contentW = widthPx - padPx * 2;

  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = "#000000";
  ctx.strokeStyle = "#000000";
  ctx.textBaseline = "top";

  if (resolved.calibrationBorder) {
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, widthPx - 4, heightPx - 4);
  }

  const fontStack = '"Tahoma", "Segoe UI", "Arial", sans-serif';
  const headerPx = Math.max(12, Math.round(metrics.headerPt * PT_TO_PX));
  const drugPx = Math.max(14, Math.round(metrics.drugPt * PT_TO_PX));
  const secPx = Math.max(12, Math.round(metrics.secondaryPt * PT_TO_PX));
  const dosagePx = Math.max(14, Math.round(metrics.dosagePt * PT_TO_PX));
  const metaPx = Math.max(11, Math.round(metrics.metaPt * PT_TO_PX));
  const coldPx = Math.max(12, Math.round(metrics.coldPt * PT_TO_PX));
  const footerPx = Math.max(11, Math.round((metrics.metaPt - 0.5) * PT_TO_PX));
  const centerX = Math.round(widthPx / 2);

  let y = padPx;

  // 1. الترويسة (عند تفعيل اسم الصيدلية أو التاريخ)
  const dateText = resolved.showDispensedDate
    ? (item.dispensedDate || "").trim()
    : "";
  if (resolved.showPharmacyName || dateText) {
    ctx.font = `700 ${headerPx}px ${fontStack}`;
    let dateW = 0;
    if (dateText) {
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      dateW = ctx.measureText(dateText).width + 6;
      ctx.fillText(dateText, padPx, y);
    }

    if (resolved.showPharmacyName) {
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.fillText(
        truncateCanvasText(
          ctx,
          resolved.pharmacyName,
          Math.max(40, contentW - dateW),
        ),
        widthPx - padPx,
        y,
      );
    }

    y += headerPx + 4;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padPx, y);
    ctx.lineTo(widthPx - padPx, y);
    ctx.stroke();
    y += 4;
  }

  // حجز المساحة السفلية للتذييل وشريط التبريد
  const footerLineH = footerPx + 6;
  const footerTopY = heightPx - padPx - footerLineH;
  const showCold = item.isColdChain && resolved.showColdChainBanner;
  const coldBannerH = showCold ? coldPx + 10 : 0;
  const coldTopY = footerTopY - (showCold ? coldBannerH + 4 : 0);

  // 2. اسم الدواء (الرئيسي + الثانوي + العلمي)
  ctx.font = `800 ${drugPx}px ${fontStack}`;
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillText(
    truncateCanvasText(ctx, item.primaryTitle, contentW),
    widthPx - padPx,
    y,
  );
  y += drugPx + 3;

  const hasDistinctSecondary = Boolean(
    resolved.showSecondary &&
    item.secondaryTitle?.trim() &&
    item.secondaryTitle.trim().toLowerCase() !==
      item.primaryTitle.trim().toLowerCase(),
  );

  if (hasDistinctSecondary && y + secPx + 4 < coldTopY - dosagePx - 12) {
    ctx.font = `700 ${secPx}px ${fontStack}`;
    ctx.fillText(
      truncateCanvasText(ctx, item.secondaryTitle || "", contentW),
      widthPx - padPx,
      y,
    );
    y += secPx + 2;
  }

  if (
    resolved.showScientific &&
    item.scientificName?.trim() &&
    y + secPx + 4 < coldTopY - dosagePx - 12
  ) {
    const sciPx = Math.max(10, secPx - 2);
    ctx.font = `600 ${sciPx}px ${fontStack}`;
    ctx.direction = "ltr";
    ctx.textAlign = "right";
    ctx.fillText(
      truncateCanvasText(ctx, item.scientificName, contentW),
      widthPx - padPx,
      y,
    );
    y += sciPx + 2;
  }

  // 3. صندوق الجرعة
  const boxTop = y + 2;
  const boxBottom = Math.max(boxTop + dosagePx + 10, coldTopY - 4);
  const boxH = boxBottom - boxTop;

  ctx.lineWidth = 2;
  ctx.strokeRect(padPx, boxTop, contentW, boxH);

  const maxBoxTextW = contentW - 10;
  const dosageStr = (item.dosageText || "حسب إرشادات الطبيب").trim();
  const timingLine = [item.timingNote?.trim(), item.durationText?.trim()]
    .filter(Boolean)
    .join(" • ");
  const extraStr = (item.extraInstructions || "").trim();

  ctx.font = `800 ${dosagePx}px ${fontStack}`;
  const dosageLines = wrapCanvasText(
    ctx,
    dosageStr,
    maxBoxTextW,
    timingLine || extraStr ? 1 : 2,
  );

  const subLines: { text: string; size: number; weight: number }[] = [];
  if (timingLine) {
    subLines.push({ text: timingLine, size: metaPx, weight: 700 });
  }
  if (extraStr) {
    subLines.push({
      text: extraStr,
      size: Math.max(10, metaPx - 1),
      weight: 600,
    });
  }

  const totalTextH =
    dosageLines.length * (dosagePx + 2) +
    subLines.reduce((acc, s) => acc + s.size + 2, 0);

  let textY = boxTop + Math.max(2, Math.floor((boxH - totalTextH) / 2));
  ctx.direction = "rtl";
  ctx.textAlign = "center";

  ctx.font = `800 ${dosagePx}px ${fontStack}`;
  for (const line of dosageLines) {
    if (textY + dosagePx <= boxBottom - 2) {
      ctx.fillText(line, centerX, textY);
      textY += dosagePx + 2;
    }
  }

  for (const sub of subLines) {
    if (textY + sub.size <= boxBottom - 2) {
      ctx.font = `${sub.weight} ${sub.size}px ${fontStack}`;
      ctx.fillText(
        truncateCanvasText(ctx, sub.text, maxBoxTextW),
        centerX,
        textY,
      );
      textY += sub.size + 2;
    }
  }

  // 4. شريط سلسلة التبريد المعكوس
  if (showCold) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(padPx, coldTopY, contentW, coldBannerH);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${coldPx}px ${fontStack}`;
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.fillText(
      truncateCanvasText(
        ctx,
        "❄ يُحفظ بالبراد (2–8°م) — لا يُجمّد",
        contentW - 8,
      ),
      centerX,
      coldTopY + Math.max(2, Math.floor((coldBannerH - coldPx) / 2)),
    );
    ctx.fillStyle = "#000000";
  }

  // 5. التذييل (اسم المريض يميناً + الصلاحية والهاتف يساراً)
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padPx, footerTopY);
  ctx.lineTo(widthPx - padPx, footerTopY);
  ctx.stroke();

  const footerTextY = footerTopY + 3;
  ctx.font = `700 ${footerPx}px ${fontStack}`;

  const footerLeft = buildFooterLeftText(resolved, item);
  let leftW = 0;
  if (footerLeft) {
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    leftW = ctx.measureText(footerLeft).width + 6;
    ctx.fillText(footerLeft, padPx, footerTextY);
  }

  ctx.direction = "rtl";
  ctx.textAlign = "right";
  const patientStr = item.patientName?.trim()
    ? `المريض: ${item.patientName.trim()}`
    : "يُحفظ بعيداً عن متناول الأطفال";
  ctx.fillText(
    truncateCanvasText(ctx, patientStr, Math.max(40, contentW - leftW)),
    widthPx - padPx,
    footerTextY,
  );

  binarizeCanvasToMonochrome(ctx, widthPx, heightPx);
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
};

/**
 * طباعة ملصقات الجرعات عبر حوار الطباعة
 */
export const printDosageLabels = async (
  labels: DosageLabelDraft[],
  options?: DosageLabelPrintOptions,
): Promise<DosageLabelPrintResult> => {
  const expanded = expandLabelCopies(labels);
  if (expanded.length === 0) {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: "لا توجد ملصقات محددة للطباعة.",
    };
  }

  if (typeof document === "undefined") {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: "بيئة الطباعة غير متاحة حالياً.",
    };
  }

  const html = buildDosageLabelsHtml(labels, options);

  return new Promise<DosageLabelPrintResult>((resolve) => {
    try {
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "-9999px";
      iframe.style.bottom = "-9999px";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.setAttribute("aria-hidden", "true");

      const cleanup = () => {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      };

      iframe.onload = () => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            cleanup();
            resolve({
              ok: false,
              printedLabelsCount: 0,
              mode: "ERROR",
              message: "تعذر تهيئة نافذة الطباعة الحرارية.",
            });
            return;
          }
          win.focus();
          win.print();
          cleanup();
          resolve({
            ok: true,
            printedLabelsCount: expanded.length,
            mode: "THERMAL_HTML_PRINT",
            message: `تم إرسال ${expanded.length} ملصق جرعة للطباعة.`,
          });
        } catch (err) {
          cleanup();
          resolve({
            ok: false,
            printedLabelsCount: 0,
            mode: "ERROR",
            message:
              err instanceof Error
                ? `خطأ أثناء الطباعة: ${err.message}`
                : "حدث خطأ غير متوقع أثناء طباعة الملصقات.",
          });
        }
      };

      document.body.appendChild(iframe);
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        cleanup();
        resolve({
          ok: false,
          printedLabelsCount: 0,
          mode: "ERROR",
          message: "تعذر فتح مستند الطباعة.",
        });
        return;
      }
      doc.open();
      doc.write(html);
      doc.close();
    } catch (err) {
      resolve({
        ok: false,
        printedLabelsCount: 0,
        mode: "ERROR",
        message:
          err instanceof Error
            ? `تعذر طباعة الملصقات: ${err.message}`
            : "تعذر طباعة ملصقات الجرعات.",
      });
    }
  });
};

export const formatDosageLabelsPlainText = (
  labels: DosageLabelDraft[],
  options?: DosageLabelPrintOptions,
): string => {
  const resolved = resolvePrintContext(options);
  const expanded = expandLabelCopies(labels);
  const sep = "--------------------------------";

  const blocks = expanded.map((item) => {
    const lines: string[] = [sep];
    if (resolved.showPharmacyName) lines.push(resolved.pharmacyName);
    lines.push(item.primaryTitle);
    if (
      resolved.showSecondary &&
      item.secondaryTitle?.trim() &&
      item.secondaryTitle.trim().toLowerCase() !==
        item.primaryTitle.trim().toLowerCase()
    ) {
      lines.push(item.secondaryTitle.trim());
    }
    if (resolved.showScientific && item.scientificName?.trim()) {
      lines.push(item.scientificName.trim());
    }
    lines.push(`الجرعة: ${item.dosageText || "حسب إرشادات الطبيب"}`);
    const sub = [item.timingNote?.trim(), item.durationText?.trim()]
      .filter(Boolean)
      .join(" | ");
    if (sub) lines.push(sub);
    if (item.extraInstructions?.trim())
      lines.push(item.extraInstructions.trim());
    if (item.isColdChain && resolved.showColdChainBanner) {
      lines.push("*** يُحفظ بالبراد (2-8°م) — لا يُجمّد ***");
    }
    if (item.patientName?.trim())
      lines.push(`المريض: ${item.patientName.trim()}`);
    if (resolved.showExpiryDate && item.expiryDate?.trim()) {
      lines.push(`EXP: ${item.expiryDate.trim()}`);
    }
    if (resolved.showDispensedDate)
      lines.push(`التاريخ: ${item.dispensedDate}`);
    lines.push(sep, "");
    return lines.join("\n");
  });

  return blocks.join("\n");
};

/**
 * الطباعة الصامتة المباشرة لملصقات الجرعات عبر Rust (صور PNG 203 DPI متعددة الصفحات)
 */
export const printDosageLabelsSilent = async (
  labels: DosageLabelDraft[],
  printerName: string,
  options?: DosageLabelPrintOptions,
): Promise<DosageLabelPrintResult> => {
  const expanded = expandLabelCopies(labels);
  const cleanPrinter = printerName.trim();
  if (expanded.length === 0 || !cleanPrinter) {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: "يرجى التأكد من وجود ملصقات واسم طابعة ملصقات صالح.",
    };
  }

  if (/PDF|XPS|OneNote|Fax/i.test(cleanPrinter)) {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: `الطابعة (${cleanPrinter}) افتراضية وليست طابعة ملصقات حرارية فعلية.`,
    };
  }

  const resolved = resolvePrintContext(options);

  if (isTauriDesktop()) {
    try {
      const labelImagesBase64 = expanded.map((item) =>
        renderDosageLabelToPngBase64(item, options),
      );
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("print_dosage_labels_silent", {
        printerName: cleanPrinter,
        labelImagesBase64,
        widthMm: resolved.metrics.widthMm,
        heightMm: resolved.metrics.heightMm,
        offsetXMm: resolved.offsetXMm,
        offsetYMm: resolved.offsetYMm,
      });
      return {
        ok: true,
        printedLabelsCount: expanded.length,
        mode: "DESKTOP_SILENT_IMAGE",
        message: `تمت الطباعة الصامتة لـ ${expanded.length} ملصق (${resolved.metrics.widthMm} × ${resolved.metrics.heightMm} مم) عبر (${cleanPrinter}).`,
      };
    } catch (err) {
      return {
        ok: false,
        printedLabelsCount: 0,
        mode: "ERROR",
        message:
          err instanceof Error
            ? `تعذر الطباعة الصامتة: ${err.message}`
            : String(err || "تعذر إرسال الملصقات للطابعة."),
      };
    }
  }

  console.info(
    `🏷️ [Browser Simulated Silent Dosage Labels -> ${cleanPrinter} (${resolved.metrics.widthMm}x${resolved.metrics.heightMm}mm, scale=${resolved.fontScale})]:\n${formatDosageLabelsPlainText(labels, options)}`,
  );
  return {
    ok: true,
    printedLabelsCount: expanded.length,
    mode: "BROWSER_SIMULATED",
    message: `تمت محاكاة الطباعة الصامتة لـ ${expanded.length} ملصق في وضع المتصفح.`,
  };
};

/**
 * طباعة ملصق معايرة تجريبي بإطار حدودي للتحقق من توسيط الرول وحساس الفجوة
 */
export const printDosageCalibrationLabel = async (
  options?: DosageLabelPrintOptions,
  silentPrinterName?: string,
): Promise<DosageLabelPrintResult> => {
  const resolved = resolvePrintContext(options);
  const today = new Date().toISOString().slice(0, 10);

  const sampleDraft: DosageLabelDraft = {
    id: "CALIBRATION-LABEL",
    productId: "CALIBRATION",
    primaryTitle: "Augmentin 1g Tab",
    secondaryTitle: "أوجمنتين 1غ مضغوطات",
    scientificName: "AMOXICILLIN + CLAVULANIC ACID",
    dosageText: "قرص واحد كل 12 ساعة",
    timingNote: "بعد الطعام",
    durationText: "لمدة 7 أيام",
    extraInstructions: "معايرة الإطار الأسود على حواف الرول",
    patientName: "اختبار معايرة",
    isColdChain: true,
    copies: 1,
    dispensedDate: today,
    expiryDate: "2028-06",
  };

  const mergedOptions: DosageLabelPrintOptions = {
    ...options,
    widthMm: resolved.metrics.widthMm,
    heightMm: resolved.metrics.heightMm,
    marginMm: resolved.metrics.paddingMm,
    fontScale: resolved.fontScale,
    offsetXMm: resolved.offsetXMm,
    offsetYMm: resolved.offsetYMm,
    calibrationBorder: true,
  };

  if (silentPrinterName?.trim()) {
    return printDosageLabelsSilent(
      [sampleDraft],
      silentPrinterName.trim(),
      mergedOptions,
    );
  }

  return printDosageLabels([sampleDraft], mergedOptions);
};
