import React from "react";
import { Snowflake } from "lucide-react";

interface ColdChainBadgeProps {
  size?: "xs" | "sm";
  compact?: boolean;
  className?: string;
}

/**
 * شارة سلسلة التبريد (Cold Chain: 2–8°C)
 * تُستخدم لتنبيه الصيدلي فورياً بضرورة حفظ وصرف الدواء مبرداً
 */
export const ColdChainBadge: React.FC<ColdChainBadgeProps> = ({
  size = "xs",
  compact = false,
  className = "",
}) => {
  const sizeCls =
    size === "sm"
      ? "px-2 py-0.5 text-[11px] gap-1"
      : "px-1.5 py-0.5 text-[10px] gap-1";
  const iconCls = size === "sm" ? "w-3.5 h-3.5" : "w-3 h-3";

  return (
    <span
      title="سلسلة التبريد — يُحفظ في البراد (2–8°م) ولا يُجمّد"
      className={`inline-flex items-center rounded border bg-cyan-500/15 border-cyan-500/45 text-cyan-300 font-extrabold shrink-0 leading-none ${sizeCls} ${className}`}
    >
      <Snowflake className={`${iconCls} text-cyan-300 shrink-0`} />
      <span>{compact ? "مبرد" : "مبرد 2–8°م"}</span>
    </span>
  );
};

interface BilingualProductTitleProps {
  primaryTitle: string;
  secondaryTitle?: string;
  showSecondary?: boolean;
  isColdChain?: boolean;
  showColdChainBadge?: boolean;
  coldChainCompact?: boolean;
  primaryClassName?: string;
  secondaryClassName?: string;
  className?: string;
}

/**
 * مكوّن العرض الثنائي الموحّد لاسم الصنف (العنوان الأساسي + العنوان الثانوي العربي/الإنجليزي)
 */
export const BilingualProductTitle: React.FC<BilingualProductTitleProps> = ({
  primaryTitle,
  secondaryTitle,
  showSecondary = true,
  isColdChain = false,
  showColdChainBadge = false,
  coldChainCompact = true,
  primaryClassName = "font-bold text-slate-100",
  secondaryClassName = "text-[11px] text-sky-300/85 font-medium",
  className = "",
}) => {
  const cleanPrimary = (primaryTitle || "").trim();
  const cleanSecondary = (secondaryTitle || "").trim();
  const shouldRenderSecondary =
    showSecondary &&
    Boolean(cleanSecondary) &&
    cleanSecondary.toLowerCase() !== cleanPrimary.toLowerCase();

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className={`leading-snug truncate ${primaryClassName}`}>
          {cleanPrimary}
        </span>
        {showColdChainBadge && isColdChain && (
          <ColdChainBadge size="xs" compact={coldChainCompact} />
        )}
      </div>

      {shouldRenderSecondary && (
        <div className={`truncate mt-0.5 ${secondaryClassName}`}>
          {cleanSecondary}
        </div>
      )}
    </div>
  );
};
