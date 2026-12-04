import {
  DosageLabelDraft,
  DosageLabelPrintOptions,
  DosageLabelPrintResult,
  DosageLabelSize,
} from "../../domain/entities/DosageLabel";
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

const escapeHtml = (raw?: string): string => {
  return (raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

/**
 * توليد مستند HTML/CSS مضبوط بالمليمتر (@page) لطباعة ملصقات الجرعات الحرارية
 * مصمم بتباين أسود/أبيض عالٍ لضمان وضوح مثالي على الطابعات الحرارية المباشرة (Direct Thermal)
 */
export const buildDosageLabelsHtml = (
  labels: DosageLabelDraft[],
  options?: DosageLabelPrintOptions,
): string => {
  const settings = SettingsService.getSettings();
  const sizeCode: DosageLabelSize = options?.size ?? "50x30";
  const spec = DOSAGE_LABEL_SPECS[sizeCode];
  const showSecondary = options?.showSecondaryTitle ?? true;
  const showScientific = options?.showScientificName ?? false;
  const pharmacyName = (
    options?.pharmacyName ||
    settings.pharmacyName ||
    "صيدلية فارماكير"
  ).trim();
  const pharmacyPhone = (options?.pharmacyPhone || settings.phone || "").trim();

  const expanded = expandLabelCopies(labels);

  const labelPagesHtml = expanded
    .map((item) => {
      const subParts: string[] = [];
      if (item.timingNote?.trim()) subParts.push(item.timingNote.trim());
      if (item.durationText?.trim()) subParts.push(item.durationText.trim());
      const timingDurationLine = subParts.join(" • ");

      const showSecLine =
        showSecondary &&
        item.secondaryTitle?.trim() &&
        item.secondaryTitle.trim().toLowerCase() !==
          item.primaryTitle.trim().toLowerCase();

      return `
      <section class="label-page">
        <header class="lbl-header">
          <span class="lbl-pharmacy">${escapeHtml(pharmacyName)}</span>
          <span class="lbl-date">${escapeHtml(item.dispensedDate || "")}</span>
        </header>

        <div class="lbl-drug-block">
          <div class="lbl-drug-primary">${escapeHtml(item.primaryTitle)}</div>
          ${
            showSecLine
              ? `<div class="lbl-drug-secondary">${escapeHtml(item.secondaryTitle)}</div>`
              : ""
          }
          ${
            showScientific && item.scientificName?.trim()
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
          item.isColdChain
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
            pharmacyPhone
              ? `<span class="lbl-phone">${escapeHtml(pharmacyPhone)}</span>`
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
      size: ${spec.widthMm}mm ${spec.heightMm}mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: ${spec.widthMm}mm;
      background: #ffffff;
      color: #000000;
      font-family: "Tahoma", "Segoe UI", "Arial", sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label-page {
      width: ${spec.widthMm}mm;
      height: ${spec.heightMm}mm;
      padding: ${spec.paddingMm}mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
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
      padding-bottom: 0.6mm;
      font-size: ${spec.headerPt}pt;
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
      font-size: ${Math.max(5.2, spec.headerPt - 0.6)}pt;
      direction: ltr;
    }
    .lbl-drug-block {
      margin-top: 0.6mm;
      line-height: 1.15;
    }
    .lbl-drug-primary {
      font-size: ${spec.drugPt}pt;
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-drug-secondary {
      font-size: ${spec.secondaryPt}pt;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-sci {
      font-size: ${Math.max(5, spec.secondaryPt - 0.8)}pt;
      direction: ltr;
      text-align: right;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lbl-dosage-box {
      border: 0.4mm solid #000;
      border-radius: 1mm;
      padding: 0.8mm 1.2mm;
      margin: 0.6mm 0;
      text-align: center;
      line-height: 1.2;
    }
    .lbl-dosage-main {
      font-size: ${spec.dosagePt}pt;
      font-weight: 800;
    }
    .lbl-dosage-sub {
      font-size: ${spec.metaPt}pt;
      font-weight: 700;
      margin-top: 0.3mm;
    }
    .lbl-extra {
      font-size: ${Math.max(5.2, spec.metaPt - 0.4)}pt;
      font-weight: 600;
      margin-top: 0.2mm;
    }
    .lbl-cold-banner {
      background: #000000;
      color: #ffffff;
      font-size: ${spec.coldPt}pt;
      font-weight: 800;
      text-align: center;
      padding: 0.5mm 1mm;
      border-radius: 0.7mm;
      line-height: 1.15;
    }
    .lbl-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: ${Math.max(5.2, spec.metaPt - 0.5)}pt;
      font-weight: 600;
      line-height: 1.1;
      border-top: 0.25mm solid #000;
      padding-top: 0.5mm;
    }
    .lbl-patient {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 68%;
    }
    .lbl-phone {
      direction: ltr;
    }
  </style>
</head>
<body>
${labelPagesHtml}
</body>
</html>`;
};

/**
 * طباعة ملصقات الجرعات الحرارية عبر إطار طباعة مخفي (يعمل على Tauri WebView2 والمتصفح بدقة المليمتر)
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
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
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

/**
 * تنسيق نصي بديل للطباعة الصامتة المباشرة عبر طابعة حرارية (ESC/POS) في نواة Rust
 */
export const formatDosageLabelsPlainText = (
  labels: DosageLabelDraft[],
  options?: DosageLabelPrintOptions,
): string => {
  const settings = SettingsService.getSettings();
  const pharmacyName = (
    options?.pharmacyName ||
    settings.pharmacyName ||
    "صيدلية فارماكير"
  ).trim();
  const showSecondary = options?.showSecondaryTitle ?? true;
  const expanded = expandLabelCopies(labels);
  const sep = "--------------------------------";

  const blocks = expanded.map((item) => {
    const lines: string[] = [sep, pharmacyName, item.primaryTitle];
    if (
      showSecondary &&
      item.secondaryTitle?.trim() &&
      item.secondaryTitle.trim().toLowerCase() !==
        item.primaryTitle.trim().toLowerCase()
    ) {
      lines.push(item.secondaryTitle.trim());
    }
    lines.push(`الجرعة: ${item.dosageText || "حسب إرشادات الطبيب"}`);
    const sub = [item.timingNote?.trim(), item.durationText?.trim()]
      .filter(Boolean)
      .join(" | ");
    if (sub) lines.push(sub);
    if (item.extraInstructions?.trim()) {
      lines.push(item.extraInstructions.trim());
    }
    if (item.isColdChain) {
      lines.push("*** يُحفظ بالبراد (2-8°م) — لا يُجمّد ***");
    }
    if (item.patientName?.trim()) {
      lines.push(`المريض: ${item.patientName.trim()}`);
    }
    lines.push(`التاريخ: ${item.dispensedDate}`, sep, "");
    return lines.join("");
  });

  return blocks.join("");
};

/**
 * خيار الطباعة الصامتة المباشرة عبر أمر Rust القائم (للطابعات الحرارية النصية المخصصة)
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
      message: "يرجى التأكد من وجود ملصقات واسم طابعة صالح.",
    };
  }

  const receiptText = formatDosageLabelsPlainText(labels, options);

  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("print_thermal_receipt_silent", {
        printerName: cleanPrinter,
        receiptText,
      });
      return {
        ok: true,
        printedLabelsCount: expanded.length,
        mode: "DESKTOP_SILENT_TEXT",
        message: `تمت الطباعة الصامتة لـ ${expanded.length} ملصق عبر (${cleanPrinter}).`,
      };
    } catch (err) {
      return {
        ok: false,
        printedLabelsCount: 0,
        mode: "ERROR",
        message:
          err instanceof Error
            ? `تعذر الطباعة الصامتة: ${err.message}`
            : "تعذر إرسال الملصقات للطابعة.",
      };
    }
  }

  console.info(
    `🏷️ [Browser Simulated Silent Dosage Labels -> ${cleanPrinter}]:
${receiptText}`,
  );
  return {
    ok: true,
    printedLabelsCount: expanded.length,
    mode: "BROWSER_SIMULATED",
    message: `تمت محاكاة الطباعة الصامتة لـ ${expanded.length} ملصق في وضع المتصفح.`,
  };
};
