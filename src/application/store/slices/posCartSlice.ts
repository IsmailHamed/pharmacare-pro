import {
  BatchEntity,
  CartItemEntity,
  ControlledDrugMeta,
  ProductEntity,
} from "../../../domain/entities";
import {
  InvoicePaymentMode,
  resolveInvoicePaymentBreakdown,
} from "../../../domain/entities/Invoice";
import {
  computeInvoiceReturnSummary,
  formatStripsLabel,
} from "../../../domain/utils/returnTracker";
import { formatMoney } from "../../../domain/utils/currency";
import { CompleteCheckoutUseCase } from "../../use-cases/CompleteCheckoutUseCase";
import { ClinicalDecisionUseCase } from "../../use-cases/ClinicalDecisionUseCase";
import {
  applyCartQtyDelta,
  applyCartUnitToggle,
  buildHeldInvoiceEntry,
  buildRestoredReturnItems,
  computeResumedInvoiceTransition,
  findSaleInvoiceByQuery,
  getCartStripsForProduct,
  getTotalAvailableStrips,
  inspectProductExpiry,
  parseScannedBarcode,
  upsertCartItem,
} from "../../helpers/posCartHelpers";
import { printThermalReceipt } from "../../../infrastructure/tauri/printer";
import { SoundFeedbackService } from "../../../infrastructure/audio/SoundFeedbackService";
import {
  PosState,
  PosSlice,
  productRepo,
  invoiceRepo,
  batchRepo,
} from "../storeTypes";

export type PosCartSlice = Pick<
  PosState,
  | "cart"
  | "heldInvoices"
  | "interactionAlerts"
  | "invoiceMode"
  | "returnSourceInvoiceId"
  | "paymentMode"
  | "splitCashAmount"
  | "discountPercent"
  | "customerName"
  | "selectedProductForAlternatives"
  | "pendingControlledItem"
  | "lastPrintedInvoice"
  | "setInvoiceMode"
  | "toggleReturnMode"
  | "setPaymentMode"
  | "setSplitCashAmount"
  | "setDiscountPercent"
  | "setCustomerName"
  | "setSelectedProductForAlternatives"
  | "setPendingControlledItem"
  | "setLastPrintedInvoice"
  | "requestAddToCart"
  | "addToCart"
  | "updateCartQty"
  | "toggleCartItemUnit"
  | "removeFromCart"
  | "clearCart"
  | "handleBarcodeScan"
  | "loadInvoiceForReturn"
  | "holdCurrentInvoice"
  | "resumeInvoice"
  | "completeCheckout"
>;

export const createPosCartSlice: PosSlice<PosCartSlice> = (set, get) => {
  /**
   * حساب خريطة الحد الأقصى القابل للإرجاع (بالشريط) عند ربط السلة بفاتورة مبيعات أصلية
   */
  const getActiveReturnLimitsMap = (): Map<string, number> | undefined => {
    const { invoiceMode, returnSourceInvoiceId, invoices } = get();
    if (invoiceMode !== "RETURN" || !returnSourceInvoiceId) return undefined;

    const sourceInvoice = invoices.find(
      (inv) => inv.id === returnSourceInvoiceId && inv.type === "SALE",
    );
    if (!sourceInvoice) return undefined;

    return computeInvoiceReturnSummary(sourceInvoice, invoices)
      .remainingStripsByProduct;
  };

  /**
   * تحديث تنبيهات التداخلات الدوائية عبر قاعدة البيانات (SQLite) مع حماية ضد تداخل الاستعلامات المتتابعة
   */
  const refreshInteractionAlerts = (
    updatedCart: CartItemEntity[],
    prevAlertsCount: number,
    suppressSound = false,
  ): void => {
    if (updatedCart.length < 2) {
      set({ interactionAlerts: [] });
      return;
    }

    void ClinicalDecisionUseCase.detectDrugInteractionsAsync(updatedCart).then(
      (alerts) => {
        // تجاهل النتيجة إذا تغيّرت السلة أثناء انتظار الاستعلام
        if (get().cart !== updatedCart) return;

        set({ interactionAlerts: alerts });

        if (!suppressSound && alerts.length > prevAlertsCount) {
          SoundFeedbackService.playWarningBuzzer();
        }
      },
    );
  };

  /**
   * دالة داخلية موحدة لإدراج صنف بالسلة وإطلاق النغمة الصوتية المناسبة دون تداخل
   */
  const insertCartItem = (
    product: ProductEntity,
    unit: "pack" | "strip",
    meta?: ControlledDrugMeta,
    forceWarningSound = false,
  ): void => {
    const prevState = get();
    const updatedCart = upsertCartItem(prevState.cart, product, unit, meta);

    set({
      cart: updatedCart,
      pendingControlledItem: null,
    });

    if (forceWarningSound) {
      SoundFeedbackService.playWarningBuzzer();
    } else if (unit === "strip") {
      SoundFeedbackService.playStripAdd();
    } else {
      SoundFeedbackService.playPackAdd();
    }

    refreshInteractionAlerts(
      updatedCart,
      prevState.interactionAlerts.length,
      forceWarningSound,
    );
  };

  return {
    cart: [],
    heldInvoices: [],
    interactionAlerts: [],
    invoiceMode: "SALE",
    returnSourceInvoiceId: null,
    paymentMode: "CASH",
    splitCashAmount: 0,
    discountPercent: 0,
    customerName: "",
    selectedProductForAlternatives: null,
    pendingControlledItem: null,
    lastPrintedInvoice: null,

    setInvoiceMode: (invoiceMode) => {
      // منع التحويل إلى وضع المرتجع إذا لم يمتلك المستخدم الحالي صلاحية إجراء المرتجعات
      if (
        invoiceMode === "RETURN" &&
        !get().currentUser?.permissions.canProcessReturn
      ) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message:
              "عذراً، حسابك الحالي لا يمتلك صلاحية إجراء مرتجعات المبيعات!",
          },
        });
        return;
      }

      set({
        invoiceMode,
        returnSourceInvoiceId:
          invoiceMode === "SALE" ? null : get().returnSourceInvoiceId,
      });
    },

    toggleReturnMode: () => {
      const nextMode = get().invoiceMode === "SALE" ? "RETURN" : "SALE";

      // التحقق من صلاحية المرتجع قبل السماح بالتبديل من البيع إلى المرتجع (زر الواجهة أو اختصار F6)
      if (
        nextMode === "RETURN" &&
        !get().currentUser?.permissions.canProcessReturn
      ) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message:
              "عذراً، لا تملك صلاحية تفعيل وضع مرتجع المبيعات (يتطلب صلاحية صيدلي أو مدير).",
          },
        });
        return;
      }

      set({
        invoiceMode: nextMode,
        returnSourceInvoiceId: null,
        notification: {
          type: nextMode === "RETURN" ? "warning" : "info",
          message:
            nextMode === "RETURN"
              ? "تم تفعيل وضع مرتجع المبيعات (F6) — يمكنك مسح باركود الفاتورة لاستردادها"
              : "تمت العودة لوضع البيع المباشر (SALE)",
        },
      });
    },

    setPaymentMode: (paymentMode) =>
      set((state) => ({
        paymentMode,
        splitCashAmount: paymentMode === "SPLIT" ? state.splitCashAmount : 0,
      })),

    setSplitCashAmount: (amount) =>
      set({
        splitCashAmount: Number(Math.max(0, Number(amount) || 0).toFixed(2)),
      }),

    setDiscountPercent: (discountPercent) =>
      set({ discountPercent: Math.min(100, Math.max(0, discountPercent)) }),

    setCustomerName: (customerName) => set({ customerName }),

    setSelectedProductForAlternatives: (selectedProductForAlternatives) =>
      set({ selectedProductForAlternatives }),

    setPendingControlledItem: (pendingControlledItem) =>
      set({ pendingControlledItem }),

    setLastPrintedInvoice: (lastPrintedInvoice) => set({ lastPrintedInvoice }),

    requestAddToCart: (product, unit) => {
      const { invoiceMode, returnSourceInvoiceId, invoices, cart } = get();
      let expiredWarningBatch: BatchEntity | null = null;

      // التحقق من حدود الفاتورة الأصلية في حال كانت السلة في وضع مرتجع مرتبط بفاتورة بيع
      if (invoiceMode === "RETURN" && returnSourceInvoiceId) {
        const sourceInvoice = invoices.find(
          (inv) => inv.id === returnSourceInvoiceId && inv.type === "SALE",
        );
        if (sourceInvoice) {
          const summary = computeInvoiceReturnSummary(sourceInvoice, invoices);
          const itemSummary = summary.itemsByProduct.get(product.id);

          if (!itemSummary) {
            SoundFeedbackService.playWarningBuzzer();
            set({
              notification: {
                type: "error",
                message: `الصنف (${product.name}) غير مدرج في الفاتورة الأصلية (${sourceInvoice.id}).`,
              },
            });
            return;
          }

          const neededStrips = unit === "pack" ? itemSummary.stripsPerPack : 1;
          const currentStrips = getCartStripsForProduct(cart, product.id);
          if (currentStrips + neededStrips > itemSummary.remainingStrips) {
            SoundFeedbackService.playWarningBuzzer();
            set({
              notification: {
                type: "warning",
                message: `الحد الأقصى المتاح لإرجاع (${product.name}) من الفاتورة (${sourceInvoice.id}) هو ${formatStripsLabel(itemSummary.remainingStrips, itemSummary.stripsPerPack)}.`,
              },
            });
            return;
          }
        }
      }

      // التحقق من توفر الرصيد وصلاحية التشغيلات قبل الإضافة في حالة البيع
      if (invoiceMode === "SALE") {
        const totalAvailableStrips = getTotalAvailableStrips(product);
        const neededStrips = unit === "pack" ? product.stripsPerPack : 1;
        const alreadyInCartStrips = getCartStripsForProduct(cart, product.id);

        if (alreadyInCartStrips + neededStrips > totalAvailableStrips) {
          SoundFeedbackService.playWarningBuzzer();
          set({
            notification: {
              type: "error",
              message: `عفواً، رصيد (${product.name}) غير كافٍ! المتاح: ${product.stockPacks} علبة و ${product.stockLooseStrips} شريط.`,
            },
          });
          return;
        }

        // فحص الصلاحية المنتهية وإطلاق نغمة التحذير (Buzzer)
        const expiryStatus = inspectProductExpiry(product);
        if (expiryStatus.allExpired && expiryStatus.earliestExpiredBatch) {
          SoundFeedbackService.playWarningBuzzer();
          set({
            notification: {
              type: "error",
              message: `⛔ تحذير صلاحية: جميع تشغيلات (${product.name}) منتهية الصلاحية (تشغيلة ${expiryStatus.earliestExpiredBatch.batchNumber} — انتهت في ${expiryStatus.earliestExpiredBatch.expiryDate})!`,
            },
          });
          return;
        }

        if (expiryStatus.earliestExpiredBatch) {
          expiredWarningBatch = expiryStatus.earliestExpiredBatch;
        }

        // إذا كان الدواء مراقباً، يجب فتح نافذة توثيق الوصفة الطبية إجبارياً
        if (product.isControlled) {
          set({ pendingControlledItem: { product, unit } });
          return;
        }
      }

      insertCartItem(product, unit, undefined, Boolean(expiredWarningBatch));

      if (expiredWarningBatch) {
        set({
          notification: {
            type: "warning",
            message: `⚠️ تنبيه: التشغيلة الأقدم من (${product.name}) رقم (${expiredWarningBatch.batchNumber}) منتهية الصلاحية (${expiredWarningBatch.expiryDate}) — اسحب من التشغيلة الصالحة فقط.`,
          },
        });
      }
    },

    addToCart: (product, unit, meta) => {
      insertCartItem(product, unit, meta, false);
    },

    updateCartQty: (cartKey, delta) => {
      const state = get();
      const returnLimits = getActiveReturnLimitsMap();
      const {
        updatedCart,
        stockExceeded,
        returnLimitExceeded,
        exceededProduct,
        maxReturnStrips,
      } = applyCartQtyDelta(
        state.cart,
        cartKey,
        delta,
        state.invoiceMode,
        returnLimits,
      );

      if (stockExceeded) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "warning",
            message: "تم الوصول للحد الأقصى من الرصيد المتاح لهذا الصنف.",
          },
        });
        return;
      }

      if (returnLimitExceeded && exceededProduct) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "warning",
            message: `لا يمكن تجاوز الكمية المتبقية لإرجاع (${exceededProduct.name}) — الحد الأقصى: ${formatStripsLabel(maxReturnStrips ?? 0, exceededProduct.stripsPerPack)}.`,
          },
        });
        return;
      }

      set({ cart: updatedCart });
      refreshInteractionAlerts(
        updatedCart,
        state.interactionAlerts.length,
        true,
      );
    },

    toggleCartItemUnit: (cartKey) => {
      const state = get();
      const returnLimits = getActiveReturnLimitsMap();
      const result = applyCartUnitToggle(
        state.cart,
        cartKey,
        state.invoiceMode,
        returnLimits,
      );

      if (result.status === "NOT_FOUND") return;

      if (result.status === "NOT_SPLITTABLE") {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "info",
            message: `الصنف (${result.productName}) يُباع كعلبة كاملة فقط ولا يحتوي على أشرطة مجزأة.`,
          },
        });
        return;
      }

      if (result.status === "INSUFFICIENT_STOCK") {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message: `الرصيد المتاح (${result.product.stockPacks} علبة و ${result.product.stockLooseStrips} شريط) لا يكفي للتحويل إلى (${
              result.nextUnit === "pack" ? "علبة" : "شريط"
            }).`,
          },
        });
        return;
      }

      if (result.status === "RETURN_LIMIT_EXCEEDED") {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "warning",
            message: `التحويل يتجاوز المتبقي القابل للإرجاع من (${result.product.name}) — الحد الأقصى: ${formatStripsLabel(result.maxReturnStrips, result.product.stripsPerPack)}.`,
          },
        });
        return;
      }

      set({
        cart: result.updatedCart,
        notification: {
          type: "info",
          message: `تم تبديل وحدة (${result.productName}) إلى: ${
            result.nextUnit === "pack" ? "علبة كاملة" : "شريط فرط"
          } (${formatMoney(result.nextUnitPrice, state.settings.currencySymbol)})`,
        },
      });
      refreshInteractionAlerts(
        result.updatedCart,
        state.interactionAlerts.length,
        true,
      );

      if (result.nextUnit === "strip") {
        SoundFeedbackService.playStripAdd();
      } else {
        SoundFeedbackService.playPackAdd();
      }
    },

    removeFromCart: (cartKey) => {
      const prevState = get();
      const updatedCart = prevState.cart.filter(
        (item) => item.cartKey !== cartKey,
      );
      set({ cart: updatedCart });
      refreshInteractionAlerts(
        updatedCart,
        prevState.interactionAlerts.length,
        true,
      );
    },

    clearCart: () => {
      set({
        cart: [],
        interactionAlerts: [],
        discountPercent: 0,
        customerName: "",
        invoiceMode: "SALE",
        returnSourceInvoiceId: null,
        paymentMode: "CASH",
        splitCashAmount: 0,
      });
    },

    handleBarcodeScan: (rawBarcode) => {
      const parsed = parseScannedBarcode(rawBarcode, get().products);

      if (parsed.kind === "EMPTY") return false;

      // إذا كان الباركود الممسوح يعود لفاتورة سابقة (INV-)، يتم تمريره لدالة الاسترداد المحمية بصلاحية المرتجع
      if (parsed.kind === "INVOICE") {
        return get().loadInvoiceForReturn(parsed.code);
      }

      if (parsed.kind === "NOT_FOUND") {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "warning",
            message: `لم يتم العثور على صنف مسجل بالباركود (${parsed.code})`,
          },
        });
        return false;
      }

      const prevCart = get().cart;
      const prevPending = get().pendingControlledItem;
      const prevNotification = get().notification;

      get().requestAddToCart(parsed.product, parsed.unit);

      const accepted =
        get().cart !== prevCart || get().pendingControlledItem !== prevPending;
      const notificationChanged = get().notification !== prevNotification;

      // لا نُغطّي رسائل الخطأ أو تحذيرات الصلاحية الصادرة من requestAddToCart
      if (accepted && !notificationChanged) {
        set({
          notification: {
            type: "success",
            message: `تم لقط الباركود: ${parsed.product.name} (${
              parsed.unit === "pack" ? "علبة" : "شريط فرط"
            })`,
          },
        });
      }
      return accepted;
    },

    loadInvoiceForReturn: (invoiceQuery) => {
      // التحقق من صلاحية المرتجع قبل السماح باسترداد أي فاتورة بالرقم أو الباركود
      if (!get().currentUser?.permissions.canProcessReturn) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message:
              "عذراً، لا تملك صلاحية استرداد الفواتير وإجراء مرتجعات المبيعات!",
          },
        });
        return false;
      }

      if (!invoiceQuery.trim()) return false;

      const allInvoices = get().invoices;
      const targetInvoice = findSaleInvoiceByQuery(allInvoices, invoiceQuery);

      if (!targetInvoice) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message: `لم يتم العثور على فاتورة مبيعات بالرقم (${invoiceQuery}).`,
          },
        });
        return false;
      }

      const { summary, items: restoredItems } = buildRestoredReturnItems(
        targetInvoice,
        get().products,
        allInvoices,
      );

      if (summary.status === "FULL" || restoredItems.length === 0) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message: `تم إرجاع كامل أصناف الفاتورة (${targetInvoice.id}) مسبقاً ولا يمكن تكرار المرتجع.`,
          },
        });
        return false;
      }

      const restoredSubtotal = Number(
        restoredItems
          .reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
          .toFixed(2),
      );
      const restoredDiscount = Number(
        ((restoredSubtotal * targetInvoice.discountPercent) / 100).toFixed(2),
      );
      const restoredTotal = Number(
        Math.max(0, restoredSubtotal - restoredDiscount).toFixed(2),
      );

      let restoredPaymentMode: InvoicePaymentMode = targetInvoice.paymentMode;
      let restoredSplitCash = 0;

      // احتساب توزيع الدفع المختلط نسبياً عند استرداد فاتورة مختلطة (كلياً أو جزئياً)
      if (targetInvoice.paymentMode === "SPLIT") {
        const originalBreakdown = resolveInvoicePaymentBreakdown(targetInvoice);
        const ratio =
          targetInvoice.totalAmount > 0
            ? Math.min(1, restoredTotal / targetInvoice.totalAmount)
            : 0;
        const proportionalCash = Number(
          (originalBreakdown.cashAmount * ratio).toFixed(2),
        );

        if (proportionalCash > 0 && proportionalCash < restoredTotal) {
          restoredSplitCash = proportionalCash;
        } else if (proportionalCash >= restoredTotal && restoredTotal > 0) {
          restoredPaymentMode = "CASH";
        } else {
          restoredPaymentMode = "CREDIT";
        }
      }

      set({
        invoiceMode: "RETURN",
        returnSourceInvoiceId: targetInvoice.id,
        cart: restoredItems,
        customerName: targetInvoice.customerName,
        discountPercent: targetInvoice.discountPercent,
        paymentMode: restoredPaymentMode,
        splitCashAmount: restoredSplitCash,
        interactionAlerts: [],
        notification: {
          type: "warning",
          message:
            summary.status === "PARTIAL"
              ? `تم استرداد الكميات المتبقية فقط من الفاتورة (${targetInvoice.id}) للعميل (${targetInvoice.customerName}) بعد استبعاد ما أُرجع سابقاً.`
              : `تم استرداد الفاتورة (${targetInvoice.id}) للعميل (${targetInvoice.customerName}) بكامل أسعارها لإجراء المرتجع.`,
        },
      });
      SoundFeedbackService.playPackAdd();
      return true;
    },

    holdCurrentInvoice: (customName) => {
      const { cart, customerName, heldInvoices, clearCart } = get();
      if (cart.length === 0) {
        if (heldInvoices.length > 0) {
          get().resumeInvoice(heldInvoices[0].id);
        }
        return;
      }

      // الحفاظ على ترتيب التبويبات المرقّمة (زبون 1، زبون 2...) بإضافة التبويب الجديد في النهاية
      const nextTabNumber = heldInvoices.length + 1;
      const newHeldInvoice = buildHeldInvoiceEntry(
        cart,
        customerName,
        nextTabNumber,
        customName,
      );

      set((state) => ({
        heldInvoices: [...state.heldInvoices, newHeldInvoice],
        notification: {
          type: "info",
          message: `تم تعليق فاتورة (${newHeldInvoice.customerName}) في التبويب [Alt+${nextTabNumber}] — يمكنك خدمة زبون جديد الآن.`,
        },
      }));

      clearCart();
    },

    resumeInvoice: (invoiceId) => {
      const { heldInvoices, cart, customerName } = get();
      const transition = computeResumedInvoiceTransition(
        heldInvoices,
        invoiceId,
        cart,
        customerName,
      );
      if (!transition) return;

      const { invoiceToResume, nextHeldInvoices, swappedLabel, targetIndex } =
        transition;

      set({
        cart: invoiceToResume.items,
        customerName: invoiceToResume.customerName,
        invoiceMode: "SALE",
        returnSourceInvoiceId: null,
        paymentMode: "CASH",
        splitCashAmount: 0,
        discountPercent: 0,
        interactionAlerts: [],
        heldInvoices: nextHeldInvoices,
        notification: {
          type: "success",
          message: swappedLabel
            ? `تم التبديل إلى (${invoiceToResume.customerName}) وتعليق (${swappedLabel}) تلقائياً في [Alt+${targetIndex + 1}].`
            : `تم استئناف فاتورة (${invoiceToResume.customerName}).`,
        },
      });

      refreshInteractionAlerts(invoiceToResume.items, 0, false);
    },

    completeCheckout: async () => {
      const {
        cart,
        discountPercent,
        customerName,
        invoiceMode,
        returnSourceInvoiceId,
        paymentMode,
        splitCashAmount,
        clearCart,
        loadInitialData,
        currentUser,
        shifts,
        settings,
      } = get();

      // قفل محاسبي: منع إتمام أي فاتورة بيع أو مرتجع والوردية مغلقة
      const openShift = shifts.find((s) => s.status === "OPEN");
      if (!openShift) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message:
              "لا يمكن إتمام البيع أو المرتجع والوردية مغلقة! يرجى فتح وردية أولاً لاستلام العهدة.",
          },
        });
        return null;
      }

      // طبقة حماية أخيرة: منع إتمام المرتجع إذا تم تبديل المستخدم لحساب لا يملك الصلاحية قبل الضغط على F1
      if (
        invoiceMode === "RETURN" &&
        !currentUser?.permissions.canProcessReturn
      ) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "error",
            message:
              "لا يمكن اعتماد فاتورة المرتجع: المستخدم الحالي لا يمتلك صلاحية المرتجعات!",
          },
        });
        return null;
      }

      if (cart.length === 0) {
        SoundFeedbackService.playWarningBuzzer();
        set({
          notification: {
            type: "warning",
            message: "السلة فارغة! أضف دواءً أولاً لإتمام الفاتورة.",
          },
        });
        return null;
      }

      // التحقق السريع من شروط الدفع المختلط (اسم العميل + جزء نقدي صالح أكبر من 0 وأقل من الصافي)
      if (paymentMode === "SPLIT") {
        const subtotal = Number(
          cart
            .reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
            .toFixed(2),
        );
        const discountVal = Number(
          (
            (subtotal * Math.min(100, Math.max(0, discountPercent))) /
            100
          ).toFixed(2),
        );
        const total = Number(Math.max(0, subtotal - discountVal).toFixed(2));

        if (!customerName.trim()) {
          SoundFeedbackService.playWarningBuzzer();
          set({
            notification: {
              type: "error",
              message:
                "في الدفع المختلط يجب إدخال اسم العميل لتقييد الجزء الآجل على ذمته.",
            },
          });
          return null;
        }

        const totalHalalas = Math.round(total * 100);
        const cashHalalas = Math.round(splitCashAmount * 100);
        if (cashHalalas <= 0 || cashHalalas >= totalHalalas) {
          SoundFeedbackService.playWarningBuzzer();
          set({
            notification: {
              type: "error",
              message: `أدخل مبلغاً نقدياً جزئياً أكبر من 0 وأقل من صافي الفاتورة (${formatMoney(total, settings.currencySymbol)}) أو اختر نقدي/آجل.`,
            },
          });
          return null;
        }
      }

      try {
        const useCase = new CompleteCheckoutUseCase(
          productRepo,
          invoiceRepo,
          batchRepo,
        );

        const savedInvoice = await useCase.execute(
          cart,
          discountPercent,
          customerName,
          invoiceMode,
          paymentMode,
          {
            shiftId: openShift.id,
            performedByUserId: currentUser?.id,
            performedByName: currentUser?.name,
            returnSourceInvoiceId:
              invoiceMode === "RETURN"
                ? returnSourceInvoiceId || undefined
                : undefined,
            splitCashAmount:
              paymentMode === "SPLIT" ? splitCashAmount : undefined,
            currencySymbol: settings.currencySymbol,
          },
        );

        await printThermalReceipt(savedInvoice);
        SoundFeedbackService.playCheckoutSuccess();
        clearCart();
        await loadInitialData();

        set({
          lastPrintedInvoice: savedInvoice,
          notification: {
            type: "success",
            message: `تم حفظ الفاتورة رقم ${savedInvoice.id} وخصم الدفعات (FIFO) بنجاح — الصافي: ${formatMoney(savedInvoice.totalAmount, get().settings.currencySymbol)}`,
          },
        });

        return savedInvoice;
      } catch (err: unknown) {
        SoundFeedbackService.playWarningBuzzer();
        const message =
          err instanceof Error ? err.message : "خطأ غير متوقع أثناء البيع";
        set({
          notification: {
            type: "error",
            message,
          },
        });
        return null;
      }
    },
  };
};
