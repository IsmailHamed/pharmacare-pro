// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TopNavBar } from "../src/presentation/components/layout/TopNavBar";
import { ShiftLockOverlay } from "../src/presentation/components/pos/ShiftLockOverlay";
import {
  ROLE_DEFAULT_PERMISSIONS,
  UserEntity,
} from "../src/domain/entities/User";
import { ShiftSummaryEntity } from "../src/domain/entities";

afterEach(() => {
  cleanup();
});

const makeUser = (role: "ADMIN" | "CASHIER", name: string): UserEntity => ({
  id: `u-${role}`,
  name,
  role,
  pinCode: role === "ADMIN" ? "1234" : "5678",
  isActive: true,
  permissions: { ...ROLE_DEFAULT_PERMISSIONS[role] },
  createdAt: "2026-01-01T00:00:00.000Z",
});

const baseNavProps = {
  activeTab: "pos" as const,
  onSelectTab: vi.fn(),
  onOpenUserModal: vi.fn(),
  purchasesSubTab: "entry" as const,
  onSelectPurchasesSubTab: vi.fn(),
  onTriggerOpenSuppliersModal: vi.fn(),
  inventorySubTab: "stock" as const,
  onSelectInventorySubTab: vi.fn(),
  shortageCount: 2,
  purchaseInvoicesCount: 5,
  activeSuppliersCount: 3,
  productsCount: 14,
  inventoryLossCount: 0,
};

describe("TopNavBar — الصلاحيات والتنقل بين التبويبات", () => {
  it("يخفي تبويب المشتريات عن الكاشير الذي لا يملك صلاحية إدارتها", () => {
    render(
      <TopNavBar
        {...baseNavProps}
        currentUser={makeUser("CASHIER", "أحمد كاشير")}
      />,
    );

    expect(screen.getByText("نقطة البيع (POS)")).toBeTruthy();
    expect(screen.queryByText("المشتريات والبونص")).toBeNull();
  });

  it("يظهر تبويب المشتريات للمدير ويستجيب للنقر عليه", () => {
    const onSelectTab = vi.fn();
    render(
      <TopNavBar
        {...baseNavProps}
        onSelectTab={onSelectTab}
        currentUser={makeUser("ADMIN", "د. عمر")}
      />,
    );

    const purchasesBtn = screen.getByText("المشتريات والبونص");
    expect(purchasesBtn).toBeTruthy();
    fireEvent.click(purchasesBtn);
    expect(onSelectTab).toHaveBeenCalledWith("purchases");
  });
});

describe("ShiftLockOverlay — قفل الوردية واستلام العهدة", () => {
  it("يعبّئ العهدة المرحلة تلقائياً ويستدعي onOpenShift بالقيمة المدخلة", () => {
    const onOpenShift = vi.fn().mockResolvedValue(undefined);
    const lastClosedShift = {
      id: "SHIFT-001",
      nextShiftFloat: 750,
    } as ShiftSummaryEntity;

    render(
      <ShiftLockOverlay
        currentUser={makeUser("ADMIN", "د. عمر")}
        lastClosedShift={lastClosedShift}
        onOpenShift={onOpenShift}
      />,
    );

    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    expect(input.value).toBe("750");

    fireEvent.change(input, { target: { value: "1000" } });
    fireEvent.click(screen.getByText("فتح الوردية واستلام العهدة وبدء البيع"));

    expect(onOpenShift).toHaveBeenCalledWith("د. عمر", 1000);
  });
});