import React, { useEffect, useRef, useState } from "react";
import { usePosStore } from "../../../application/store/usePosStore";
import { Delete, KeyRound, Lock, ShieldCheck } from "lucide-react";

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

export const StartupPinLockModal: React.FC = () => {
  const { settings, users, loginWithPinOrBarcode, notification } =
    usePosStore();

  const [pinInput, setPinInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // تركيز حقل الرمز السري تلقائياً عند فتح شاشة القفل
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // مزامنة رسالة الخطأ إن أعاد المتجر إشعار خطأ عند إدخال PIN غير صحيح
  useEffect(() => {
    if (notification?.type === "error" && !isSubmitting) {
      setLocalError(notification.message);
    }
  }, [notification, isSubmitting]);

  const handleSubmitPin = async (rawPin?: string) => {
    const cleanPin = (rawPin ?? pinInput).trim();
    if (!cleanPin) {
      setLocalError("يرجى إدخال الرمز السري (PIN) للمتابعة.");
      return;
    }

    setIsSubmitting(true);
    setLocalError(null);
    try {
      const ok = await loginWithPinOrBarcode(cleanPin);
      if (!ok) {
        setPinInput("");
        setLocalError("الرمز السري (PIN) غير صحيح أو الحساب مجمد!");
        inputRef.current?.focus();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDigitClick = (digit: string) => {
    if (isSubmitting) return;
    setLocalError(null);
    setPinInput((prev) => (prev.length >= 12 ? prev : `${prev}${digit}`));
    inputRef.current?.focus();
  };

  const handleBackspace = () => {
    if (isSubmitting) return;
    setLocalError(null);
    setPinInput((prev) => prev.slice(0, -1));
    inputRef.current?.focus();
  };

  const handleClear = () => {
    if (isSubmitting) return;
    setLocalError(null);
    setPinInput("");
    inputRef.current?.focus();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSubmitPin();
  };

  const activeUsersCount = users.filter((u) => u.isActive).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="قفل التطبيق برمز PIN"
      className="fixed inset-0 z-[110] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
        {/* ترويسة شاشة القفل */}
        <div className="bg-slate-950 border-b border-slate-800 px-6 py-5 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              قفل الدخول — PharmaCare Pro
            </h2>
            {settings.pharmacyName?.trim() && (
              <p className="text-[11px] text-emerald-300 font-semibold mt-0.5">
                {settings.pharmacyName}
              </p>
            )}
            <p className="text-[11px] text-slate-400 mt-1">
              أدخل الرمز السري (PIN) الخاص بحسابك قبل تنفيذ أي عملية داخل النظام
            </p>
          </div>
        </div>

        {/* نموذج إدخال الرمز السري */}
        <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-slate-400 font-bold mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
              الرمز السري (PIN)
            </label>
            <input
              ref={inputRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              disabled={isSubmitting}
              value={pinInput}
              onChange={(e) => {
                setLocalError(null);
                setPinInput(e.target.value);
              }}
              placeholder="••••"
              className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl px-4 py-3 text-center text-lg tracking-[0.35em] text-white font-mono outline-none transition"
            />
          </div>

          {localError && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 font-bold text-center">
              {localError}
            </div>
          )}

          {/* لوحة أرقام سريعة لتسهيل الإدخال على الكاشير */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            {KEYPAD_DIGITS.slice(0, 9).map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleDigitClick(digit)}
                className="py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-white font-mono font-bold text-sm transition"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              disabled={isSubmitting || !pinInput}
              onClick={handleClear}
              className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-400 hover:text-white font-bold transition"
            >
              مسح
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleDigitClick("0")}
              className="py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-white font-mono font-bold text-sm transition"
            >
              0
            </button>

            <button
              type="button"
              disabled={isSubmitting || !pinInput}
              onClick={handleBackspace}
              aria-label="حذف خانة"
              className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !pinInput.trim()}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition"
          >
            <ShieldCheck className="w-4 h-4" />
            {isSubmitting ? "جاري التحقق..." : "فتح النظام"}
          </button>

          <div className="pt-1 text-center text-[10px] text-slate-500">
            الحسابات النشطة في النظام:{" "}
            <b className="font-mono">{activeUsersCount}</b>
          </div>
        </form>
      </div>
    </div>
  );
};
