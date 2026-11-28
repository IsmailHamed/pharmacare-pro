import {
  BatchEntity,
  ControlledDrugMeta,
  ProductEntity,
} from "../../../domain/entities";
import {
  computeInvoiceReturnSummary,
  formatStripsLabel,
} from "../../../domain/utils/returnTracker";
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
  | "discountPercent"
  | "customerName"
  | "selectedProductForAlternatives"
  | "pendingControlledItem"
  | "lastPrintedInvoice"
  | "setInvoiceMode"
  | "toggleReturnMode"
  | "setPaymentMode"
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

    const interactionAlerts =
      ClinicalDecisionUseCase.detectDrugInteractions(updatedCart);
    const hasNewInteraction =
      interactionAlerts.length > prevState.interactionAlerts.length;

    set({
      cart: updatedCart,
      interactionAlerts,
      pendingControlledItem: null,
    });

    if (forceWarningSound || hasNewInteraction) {
      SoundFeedbackService.playWarningBuzzer();
    } else if (unit === "strip") {
      SoundFeedbackService.playStripAdd();
    } else {
      SoundFeedbackService.playPackAdd();
    }
  };

  return {
    cart: [],
    heldInvoices: [],
    interactionAlerts: [],
    invoiceMode: "SALE",
    returnSourceInvoiceId: null,
    paymentMode: "CASH",
    discountPercent: 0,
    customerName: "",
    selectedProductForAlternatives: null,
    pendingControlledItem: null,
    lastPrintedInvoice: null,

    setInvoiceMode: (invoiceMode) => {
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

    setPaymentMode: (paymentMode) => set({ paymentMode }),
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

      set({
        cart: updatedCart,
        interactionAlerts:
          ClinicalDecisionUseCase.detectDrugInteractions(updatedCart),
      });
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
        interactionAlerts: ClinicalDecisionUseCase.detectDrugInteractions(
          result.updatedCart,
        ),
        notification: {
          type: "info",
          message: `تم تبديل وحدة (${result.productName}) إلى: ${
            result.nextUnit === "pack" ? "علبة كاملة" : "شريط فرط"
          } (${result.nextUnitPrice.toFixed(2)} ر.س)`,
        },
      });

      if (result.nextUnit === "strip") {
        SoundFeedbackService.playStripAdd();
      } else {
        SoundFeedbackService.playPackAdd();
      }
    },

    removeFromCart: (cartKey) => {
      set((state) => {
        const updatedCart = state.cart.filter(
          (item) => item.cartKey !== cartKey,
        );
        return {
          cart: updatedCart,
          interactionAlerts:
            ClinicalDecisionUseCase.detectDrugInteractions(updatedCart),
        };
      });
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
      });
    },

    handleBarcodeScan: (rawBarcode) => {
      const parsed = parseScannedBarcode(rawBarcode, get().products);

      if (parsed.kind === "EMPTY") return false;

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

      set({
        invoiceMode: "RETURN",
        returnSourceInvoiceId: targetInvoice.id,
        cart: restoredItems,
        customerName: targetInvoice.customerName,
        discountPercent: targetInvoice.discountPercent,
        paymentMode: targetInvoice.paymentMode,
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
      const interactionAlerts = ClinicalDecisionUseCase.detectDrugInteractions(
        invoiceToResume.items,
      );

      set({
        cart: invoiceToResume.items,
        customerName: invoiceToResume.customerName,
        invoiceMode: "SALE",
        returnSourceInvoiceId: null,
        discountPercent: 0,
        interactionAlerts,
        heldInvoices: nextHeldInvoices,
        notification: {
          type: "success",
          message: swappedLabel
            ? `تم التبديل إلى (${invoiceToResume.customerName}) وتعليق (${swappedLabel}) تلقائياً في [Alt+${targetIndex + 1}].`
            : `تم استئناف فاتورة (${invoiceToResume.customerName}).`,
        },
      });
    },

    completeCheckout: async () => {
      const {
        cart,
        discountPercent,
        customerName,
        invoiceMode,
        returnSourceInvoiceId,
        paymentMode,
        clearCart,
        loadInitialData,
        currentUser,
        shifts,
      } = get();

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
            message: `تم حفظ الفاتورة رقم ${savedInvoice.id} وخصم الدفعات (FIFO) بنجاح — الصافي: ${savedInvoice.totalAmount.toFixed(2)} ر.س`,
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
