import {
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  UnifiedBarcodeTemplateSettings,
} from "../../domain/entities";
import { generateBarcodePattern } from "../../domain/utils/printTemplates";
import { SettingsService } from "../config/SettingsService";
import { isTauriDesktop } from "../db/connection";

export interface BarcodeLabelSilentPayload {
  pharmacyName?: string;
  productName: string;
  unitLabel?: string;
  barcodeValue: string;
  barcodePatternSource?: string;
  priceText?: string;
  expiryDate?: string;
  dosageText?: string;
  copies?: number;
}

export interface BarcodeLabelSilentOptions {
  config?: Partial<UnifiedBarcodeTemplateSettings>;
  calibrationBorder?: boolean;
}

export interface BarcodeLabelPrintResult {
  ok: boolean;
  printedLabelsCount: number;
  mode: "DESKTOP_SILENT_IMAGE" | "BROWSER_SIMULATED" | "ERROR";
  message: string;
}

const THERMAL_DPI = 203.2; // 8 dots/mm
const PX_PER_MM = THERMAL_DPI / 25.4;

const truncateText = (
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

const binarizeToMonochrome = (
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

const resolveBarcodeConfig = (
  override?: Partial<UnifiedBarcodeTemplateSettings>,
): UnifiedBarcodeTemplateSettings => {
  const saved =
    SettingsService.getSettings().printTemplates?.barcode ??
    DEFAULT_UNIFIED_PRINT_SETTINGS.barcode;
  return { ...saved, ...(override ?? {}) };
};

export const renderBarcodeLabelToPngBase64 = (
  payload: BarcodeLabelSilentPayload,
  options?: BarcodeLabelSilentOptions,
): string => {
  if (typeof document === "undefined") {
    throw new Error("Canvas rendering is unavailable outside browser/WebView.");
  }

  const settings = SettingsService.getSettings();
  const cfg = resolveBarcodeConfig(options?.config);
  const widthMm = Math.max(20, Math.min(100, Number(cfg.widthMm) || 38));
  const heightMm = Math.max(15, Math.min(80, Number(cfg.heightMm) || 25));
  const marginMm = Math.max(0.8, Math.min(4, Number(cfg.marginMm) || 1.4));
  const scale = Math.max(0.85, Math.min(1.25, Number(cfg.fontScale) || 1));

  const widthPx = Math.round(widthMm * PX_PER_MM);
  const heightPx = Math.round(heightMm * PX_PER_MM);
  const padPx = Math.round(marginMm * PX_PER_MM);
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

  if (options?.calibrationBorder) {
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, widthPx - 4, heightPx - 4);
  }

  const fontStack = '"Tahoma", "Segoe UI", "Arial", sans-serif';
  const monoStack = '"Consolas", "Courier New", monospace';

  const headerPx = Math.max(11, Math.round(14 * scale));
  const namePx = Math.max(13, Math.round(17 * scale));
  const codePx = Math.max(11, Math.round(13 * scale));
  const dosagePx = Math.max(11, Math.round(12.5 * scale));
  const footerPx = Math.max(11, Math.round(13 * scale));
  const centerX = Math.round(widthPx / 2);

  let topY = padPx;

  if (cfg.showPharmacyName) {
    const pharmName = (
      payload.pharmacyName ||
      settings.pharmacyName ||
      "صيدلية فارماكير"
    ).trim();
    const unitLabel = (payload.unitLabel || "").trim();

    ctx.font = `700 ${headerPx}px ${fontStack}`;
    let unitW = 0;
    if (unitLabel) {
      ctx.direction = "rtl";
      ctx.textAlign = "left";
      unitW = ctx.measureText(unitLabel).width + 6;
      ctx.fillText(unitLabel, padPx, topY);
    }

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillText(
      truncateText(ctx, pharmName, Math.max(40, contentW - unitW)),
      widthPx - padPx,
      topY,
    );

    topY += headerPx + 3;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padPx, topY);
    ctx.lineTo(widthPx - padPx, topY);
    ctx.stroke();
    topY += 4;
  }

  ctx.font = `800 ${namePx}px ${fontStack}`;
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.fillText(
    truncateText(ctx, payload.productName || "صنف دوائي", contentW),
    centerX,
    topY,
  );
  topY += namePx + 4;

  let bottomY = heightPx - padPx;

  const hasFooter =
    (cfg.showPrice && Boolean(payload.priceText?.trim())) ||
    (cfg.showExpiry && Boolean(payload.expiryDate?.trim()));

  if (hasFooter) {
    const footerTop = bottomY - footerPx - 4;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padPx, footerTop);
    ctx.lineTo(widthPx - padPx, footerTop);
    ctx.stroke();

    const textY = footerTop + 3;
    let expW = 0;
    if (cfg.showExpiry && payload.expiryDate?.trim()) {
      const expText = `EXP:${payload.expiryDate.trim()}`;
      ctx.font = `700 ${footerPx}px ${monoStack}`;
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      expW = ctx.measureText(expText).width + 6;
      ctx.fillText(expText, padPx, textY);
    }

    if (cfg.showPrice && payload.priceText?.trim()) {
      ctx.font = `700 ${footerPx}px ${fontStack}`;
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.fillText(
        truncateText(ctx, payload.priceText, Math.max(40, contentW - expW)),
        widthPx - padPx,
        textY,
      );
    }

    bottomY = footerTop - 3;
  }

  if (cfg.showDosageLine && payload.dosageText?.trim()) {
    const dosageY = bottomY - dosagePx - 2;
    ctx.font = `700 ${dosagePx}px ${fontStack}`;
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.fillText(
      truncateText(ctx, payload.dosageText, contentW),
      centerX,
      dosageY,
    );
    bottomY = dosageY - 3;
  }

  if (cfg.showBarcodeNumber && payload.barcodeValue.trim()) {
    const codeY = bottomY - codePx;
    ctx.font = `700 ${codePx}px ${monoStack}`;
    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.fillText(
      truncateText(ctx, payload.barcodeValue.trim(), contentW),
      centerX,
      codeY,
    );
    bottomY = codeY - 2;
  }

  // رسم أعمدة الباركود بمحاذاة بكسلات صحيحة لضمان قراءة فورية بالماسح
  const barAreaTop = topY;
  const barAreaHeight = Math.max(18, bottomY - barAreaTop);
  const pattern = generateBarcodePattern(
    payload.barcodePatternSource || payload.barcodeValue,
  );
  const totalModules = pattern.reduce((sum, w) => sum + w, 0);

  if (totalModules > 0) {
    const quietZonePx = Math.max(10, Math.round(1.5 * PX_PER_MM));
    const maxBarW = Math.max(40, contentW - quietZonePx * 2);
    const intModulePx = Math.floor(maxBarW / totalModules);

    if (intModulePx >= 1) {
      const drawnW = totalModules * intModulePx;
      let cursorX = Math.round((widthPx - drawnW) / 2);
      pattern.forEach((modW, idx) => {
        const pxW = modW * intModulePx;
        if (idx % 2 === 0) {
          ctx.fillRect(cursorX, barAreaTop, pxW, barAreaHeight);
        }
        cursorX += pxW;
      });
    } else {
      const unitScale = maxBarW / totalModules;
      const startX = Math.round((widthPx - maxBarW) / 2);
      let modCursor = 0;
      pattern.forEach((modW, idx) => {
        const x0 = startX + Math.round(modCursor * unitScale);
        const x1 = startX + Math.round((modCursor + modW) * unitScale);
        if (idx % 2 === 0) {
          ctx.fillRect(x0, barAreaTop, Math.max(1, x1 - x0), barAreaHeight);
        }
        modCursor += modW;
      });
    }
  }

  binarizeToMonochrome(ctx, widthPx, heightPx);
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
};

export const printBarcodeLabelsSilent = async (
  payload: BarcodeLabelSilentPayload,
  printerName?: string,
  options?: BarcodeLabelSilentOptions,
): Promise<BarcodeLabelPrintResult> => {
  const cfg = resolveBarcodeConfig(options?.config);
  const cleanPrinter = (printerName ?? cfg.printerName).trim();
  const copies = Math.max(1, Math.min(100, Math.floor(payload.copies || 1)));

  if (!cleanPrinter) {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: "يرجى اختيار طابعة ملصقات الباركود أولاً.",
    };
  }

  if (/PDF|XPS|OneNote|Fax/i.test(cleanPrinter)) {
    return {
      ok: false,
      printedLabelsCount: 0,
      mode: "ERROR",
      message: `الطابعة (${cleanPrinter}) افتراضية وليست طابعة باركود حرارية فعلية.`,
    };
  }

  if (isTauriDesktop()) {
    try {
      const singleImage = renderBarcodeLabelToPngBase64(payload, {
        ...options,
        config: cfg,
      });
      const labelImagesBase64 = Array.from(
        { length: copies },
        () => singleImage,
      );

      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("print_dosage_labels_silent", {
        printerName: cleanPrinter,
        labelImagesBase64,
        widthMm: cfg.widthMm,
        heightMm: cfg.heightMm,
        offsetXMm: cfg.offsetXMm,
        offsetYMm: cfg.offsetYMm,
      });

      return {
        ok: true,
        printedLabelsCount: copies,
        mode: "DESKTOP_SILENT_IMAGE",
        message: `تمت الطباعة الصامتة لـ ${copies} ملصق باركود (${cfg.widthMm} × ${cfg.heightMm} مم) عبر (${cleanPrinter}).`,
      };
    } catch (err) {
      return {
        ok: false,
        printedLabelsCount: 0,
        mode: "ERROR",
        message:
          err instanceof Error
            ? `تعذر طباعة الباركود الصامتة: ${err.message}`
            : String(err || "تعذر إرسال ملصق الباركود للطابعة."),
      };
    }
  }

  console.info(
    `🏷️ [Browser Simulated Silent Barcode -> ${cleanPrinter} (${cfg.widthMm}x${cfg.heightMm}mm, scale=${cfg.fontScale}, copies=${copies})]: ${payload.productName}`,
  );
  return {
    ok: true,
    printedLabelsCount: copies,
    mode: "BROWSER_SIMULATED",
    message: `تمت محاكاة الطباعة الصامتة لـ ${copies} ملصق باركود في وضع المتصفح.`,
  };
};

export const printBarcodeCalibrationLabel = async (
  printerName: string,
  params: {
    pharmacyName?: string;
    priceText?: string;
    config: UnifiedBarcodeTemplateSettings;
  },
): Promise<BarcodeLabelPrintResult> => {
  return printBarcodeLabelsSilent(
    {
      pharmacyName: params.pharmacyName,
      productName: "Panadol Extra 500mg",
      unitLabel: "علبة",
      barcodeValue: "628100000501",
      barcodePatternSource: "628100000501",
      priceText: params.priceText,
      expiryDate: "2028-06",
      dosageText: "قرصان عند اللزوم كل 6 ساعات",
      copies: 1,
    },
    printerName,
    {
      config: params.config,
      calibrationBorder: true,
    },
  );
};
