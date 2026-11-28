export type PurchaseReturnSettlementMode = "CREDIT_NOTE" | "CASH_REFUND";

export type PurchaseReturnReason =
  | "NEAR_EXPIRY"
  | "EXPIRED"
  | "DAMAGED"
  | "EXCESS_STOCK"
  | "WRONG_ITEM"
  | "OTHER";

export interface PurchaseReturnItemEntity {
  id: string;
  productId: string;
  productName: string;
  scientificName: string;
  barcode: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  qtyPacks: number;
  unitCost: number;
  lineTotal: number;
  reason: PurchaseReturnReason;
}

export interface PurchaseReturnEntity {
  id: string;
  supplierId?: string;
  supplierName: string;
  sourcePurchaseInvoiceId?: string;
  settlementMode: PurchaseReturnSettlementMode;
  totalAmount: number;
  items: PurchaseReturnItemEntity[];
  notes?: string;
  shiftId?: string;
  performedByUserId?: string;
  performedByName?: string;
  createdAt: string;
  branchId: string;
}

export const PURCHASE_RETURN_REASON_LABELS: Record<
  PurchaseReturnReason,
  string
> = {
  NEAR_EXPIRY: "قريب الانتهاء",
  EXPIRED: "منتهي الصلاحية",
  DAMAGED: "تالف / كسر عند التوريد",
  EXCESS_STOCK: "فائض مخزون",
  WRONG_ITEM: "صنف خاطئ من المستودع",
  OTHER: "سبب آخر",
};

export const PURCHASE_RETURN_SETTLEMENT_LABELS: Record<
  PurchaseReturnSettlementMode,
  string
> = {
  CREDIT_NOTE: "إشعار دائن (خصم من ذمة المستودع)",
  CASH_REFUND: "استرداد نقدي مباشر للدرج",
};
