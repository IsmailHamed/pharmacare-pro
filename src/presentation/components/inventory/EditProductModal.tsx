import React, { useEffect, useState } from "react";
import { ProductEntity } from "../../../domain/entities";
import { Snowflake, X } from "lucide-react";
import { inferIsColdChain } from "../../../domain/utils/catalogDisplayFormatter";
interface Props {
  product: ProductEntity | null;
  canViewCost: boolean;
  onClose: () => void;
  onSave: (
    productId: string,
    patch: Partial<
      Pick<
        ProductEntity,
        | "barcode"
        | "name"
        | "secondaryName"
        | "scientificName"
        | "category"
        | "packPrice"
        | "weightedCostPrice"
        | "stripsPerPack"
        | "minLimit"
        | "isControlled"
        | "isColdChain"
        | "defaultDosage"
      >
    >,
  ) => Promise<void>;
}

export const EditProductModal: React.FC<Props> = ({
  product,
  canViewCost,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState("");
  const [scientificName, setScientificName] = useState("");
  const [barcode, setBarcode] = useState("");
  const [category, setCategory] = useState("عام");
  const [packPrice, setPackPrice] = useState("0");
  const [weightedCostPrice, setWeightedCostPrice] = useState("0");
  const [stripsPerPack, setStripsPerPack] = useState("1");
  const [minLimit, setMinLimit] = useState("5");
  const [isControlled, setIsControlled] = useState(false);
  const [secondaryName, setSecondaryName] = useState("");
  const [defaultDosage, setDefaultDosage] = useState("");
  const [isColdChain, setIsColdChain] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!product) return;
    setName(product.name);
    setScientificName(product.scientificName);
    setBarcode(product.barcode);
    setCategory(product.category || "عام");
    setPackPrice(String(product.packPrice));
    setWeightedCostPrice(String(product.weightedCostPrice));
    setStripsPerPack(String(Math.max(1, product.stripsPerPack || 1)));
    setMinLimit(String(product.minLimit));
    setIsControlled(Boolean(product.isControlled));
    setSecondaryName(product.secondaryName || "");
    setDefaultDosage(product.defaultDosage || "");
    setIsColdChain(
      product.isColdChain !== undefined
        ? Boolean(product.isColdChain)
        : inferIsColdChain(
            product.scientificName,
            `${product.name} ${product.secondaryName || ""}`,
          ),
    );
    setErrorMsg(null);
  }, [product]);

  if (!product) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("الاسم التجاري للدواء مطلوب.");
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSave(product.id, {
        name: name.trim(),
        secondaryName: secondaryName.trim() || undefined,
        scientificName: scientificName.trim(),
        barcode: barcode.trim(),
        category: category.trim() || "عام",
        packPrice: Math.max(0.5, Number(packPrice) || 0.5),
        ...(canViewCost
          ? { weightedCostPrice: Math.max(0, Number(weightedCostPrice) || 0) }
          : {}),
        stripsPerPack: Math.max(1, Math.floor(Number(stripsPerPack) || 1)),
        minLimit: Math.max(0, Math.floor(Number(minLimit) || 0)),
        isControlled,
        isColdChain,
        defaultDosage: defaultDosage.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "تعذر حفظ تعديلات الصنف.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const inputCls =
    "w-full bg-slate-800 border border-slate-700 focus:border-amber-500 rounded-lg p-2 text-white outline-none";

  return (
    <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4 text-xs">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <h3 className="font-bold text-sm text-white">
              تعديل بيانات الصنف الدوائي
            </h3>
            <p className="text-[10.5px] text-slate-400 mt-0.5">
              الرصيد الحالي:{" "}
              <b className="font-mono text-slate-200">{product.stockPacks}</b>{" "}
              علبة ({product.batches.length} تشغيلة) — لتغيير الرصيد أو الدفعات
              استخدم الجرد أو فواتير الشراء.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="bg-rose-950/70 border border-rose-700 text-rose-200 rounded-lg px-3 py-2 font-bold">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-400 mb-1">
              الاسم التجاري للدواء *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              المادة الفعالة (الاسم العلمي)
            </label>
            <input
              type="text"
              value={scientificName}
              onChange={(e) => setScientificName(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">الباركود *</label>
            <input
              type="text"
              required
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">التصنيف</label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">سعر بيع العلبة</label>
            <input
              type="number"
              step="0.5"
              min={0.5}
              value={packPrice}
              onChange={(e) => setPackPrice(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>

          {canViewCost ? (
            <div>
              <label className="block text-slate-400 mb-1">
                التكلفة المرجحة للعلبة
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={weightedCostPrice}
                onChange={(e) => setWeightedCostPrice(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </div>
          ) : (
            <div>
              <label className="block text-slate-400 mb-1">الرصيد الحالي</label>
              <input
                type="text"
                readOnly
                value={`${product.stockPacks} علبة`}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-slate-400 font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-slate-400 mb-1">
              عدد الأشرطة بالعلبة
            </label>
            <input
              type="number"
              min={1}
              value={stripsPerPack}
              onChange={(e) => setStripsPerPack(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              حد الطلب الأدنى (Min Limit)
            </label>
            <input
              type="number"
              min={0}
              value={minLimit}
              onChange={(e) => setMinLimit(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              الاسم الثانوي (عربي / إنجليزي)
            </label>
            <input
              type="text"
              value={secondaryName}
              onChange={(e) => setSecondaryName(e.target.value)}
              placeholder="اختياري — للعرض الثنائي والملصقات"
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              الجرعة الافتراضية للملصق
            </label>
            <input
              type="text"
              value={defaultDosage}
              onChange={(e) => setDefaultDosage(e.target.value)}
              placeholder="مثال: قرص واحد كل 8 ساعات"
              className={inputCls}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 pt-1 cursor-pointer text-rose-300 font-bold">
          <input
            type="checkbox"
            checked={isControlled}
            onChange={(e) => setIsControlled(e.target.checked)}
          />
          هذا الصنف دواء مراقب / نفسي (يتطلب توثيق وصفة طبية عند البيع)
        </label>
        <label className="flex items-center gap-2 pt-1 cursor-pointer text-cyan-300 font-bold">
          <input
            type="checkbox"
            checked={isColdChain}
            onChange={(e) => setIsColdChain(e.target.checked)}
          />
          <Snowflake className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
          هذا الصنف يتبع سلسلة التبريد (يُحفظ بالبراد 2–8°م ويُطبع تنبيه تلقائي
          على الملصق)
        </label>
        <div className="flex gap-2 pt-3">
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold py-2.5 rounded-lg transition"
          >
            {isSaving ? "جاري الحفظ..." : "حفظ التعديلات"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg font-bold transition"
          >
            إلغاء
          </button>
        </div>
      </form>
    </div>
  );
};
