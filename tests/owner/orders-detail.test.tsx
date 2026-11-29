import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen, within } from "@testing-library/react";
import type { Order } from "@/contracts";
import { renderWithProviders } from "@/owner/test/render";

vi.mock("@/owner/lib/use-mocks", () => ({ USE_MOCKS: false }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useParams: () => ({ id: "12" }),
}));

const ordersApi = vi.hoisted(() => ({ getOrder: vi.fn() }));
vi.mock("@/owner/features/orders/api", () => ordersApi);

import OrderDetailsPage from "@/app/(owner)/admin/(app)/orders/[id]/page";

const order: Order = {
  orderId: 12,
  clientTxId: "a1b2c3d4-e5f6-4789-a123-456789012345",
  status: "pending",
  orderType: "take-out",
  orderDate: "2026-11-02T18:22:00.000Z",
  cashierId: 1,
  cashierName: "Juan Dela Cruz",
  items: [
    {
      lineId: 101,
      productId: 4,
      ingredientId: null,
      isAddon: false,
      name: "Longsilog",
      quantity: 2,
      unitPrice: 140,
      subtotal: 280,
      customization: "Scrambled egg",
      specialInstructions: "Extra rice",
      status: "pending",
      cancelReason: null,
    },
    {
      lineId: 102,
      productId: null,
      ingredientId: 8,
      isAddon: true,
      name: "Oreo Biscuits",
      quantity: 2,
      unitPrice: 25,
      subtotal: 50,
      customization: null,
      specialInstructions: null,
      status: "pending",
      cancelReason: null,
    },
  ],
  total: 330,
  payment: {
    amountPaid: 400,
    changeAmount: 70,
    paymentMethod: "cash",
    receivedBy: 1,
    dateTime: "2026-11-02T18:23:00.000Z",
  },
};

const detail = (label: string) => screen.getByText(label).nextElementSibling;

describe("Order details page", () => {
  beforeEach(() => {
    ordersApi.getOrder.mockReset().mockResolvedValue(order);
  });

  it("shows the complete order: details, items with prices and add-ons, and payment", async () => {
    renderWithProviders(<OrderDetailsPage />);

    expect(
      await screen.findByRole("heading", { name: "Order 012" }),
    ).toBeInTheDocument();
    expect(detail("Order ID")).toHaveTextContent("12");
    expect(detail("Queue number")).toHaveTextContent("012");
    expect(detail("Cashier")).toHaveTextContent("Juan Dela Cruz");
    expect(detail("Date & time")).toHaveTextContent(/Nov 3, 2026, 2:22\sAM/);
    expect(detail("Order type")).toHaveTextContent("Take-out");
    expect(detail("Status")).toHaveTextContent("Pending");

    const product = screen.getByText("2× Longsilog")
      .parentElement as HTMLElement;
    expect(
      within(product).getByText("Unit price ₱140.00 · Subtotal ₱280.00"),
    ).toBeInTheDocument();
    expect(within(product).getByText("Scrambled egg")).toBeInTheDocument();
    expect(within(product).getByText("Note: Extra rice")).toBeInTheDocument();
    // The add-on sits under its product, with its own unit price and subtotal.
    expect(
      within(product).getByText(
        "+ 2× Oreo Biscuits · Unit price ₱25.00 · Subtotal ₱50.00",
      ),
    ).toBeInTheDocument();
    expect(product.nextElementSibling).toHaveTextContent("₱330.00");

    expect(detail("Method")).toHaveTextContent("Cash");
    expect(detail("Amount paid")).toHaveTextContent("₱400.00");
    expect(detail("Total")).toHaveTextContent("₱330.00");
  });

  // Order processing stays on the POS: the Owner can only view and print (2026-11-29).
  it.each(["pending", "preparing", "completed"] as const)(
    "offers no status change, edit, or cancel on a %s order",
    async (status) => {
      ordersApi.getOrder.mockResolvedValue({
        ...order,
        status,
        items: order.items.map((i) => ({ ...i, status })),
      });
      renderWithProviders(<OrderDetailsPage />);
      await screen.findByRole("heading", { name: "Order 012" });

      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
        "Receipt",
      ]);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("combobox")).toBeNull();
    },
  );

  it("opens a printable receipt from the order details", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OrderDetailsPage />);
    await screen.findByRole("heading", { name: "Order 012" });

    await user.click(screen.getByRole("button", { name: "Receipt" }));

    expect(screen.getByRole("dialog", { name: "Receipt" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeInTheDocument();
  });

  // Paid 400 = total 330 + change 10 + refunded 60.
  it("shows the refund of cancelled items to the Owner", async () => {
    const user = userEvent.setup();
    ordersApi.getOrder.mockResolvedValue({
      ...order,
      items: [
        ...order.items,
        {
          ...order.items[0]!,
          lineId: 103,
          productId: 5,
          name: "Ensaymada",
          quantity: 1,
          unitPrice: 60,
          subtotal: 60,
          customization: null,
          status: "cancelled",
          cancelReason: "Wrong order",
        },
      ],
      payment: { ...order.payment!, changeAmount: 10 },
    });
    renderWithProviders(<OrderDetailsPage />);
    await screen.findByRole("heading", { name: "Order 012" });

    // Like the POS: the cancelled item carries a Cancelled badge, the others do not.
    const cancelled = screen.getByText("1× Ensaymada")
      .parentElement as HTMLElement;
    expect(within(cancelled).getByText("Cancelled")).toBeInTheDocument();
    const kept = screen.getByText("2× Longsilog").parentElement as HTMLElement;
    expect(within(kept).queryByText("Cancelled")).toBeNull();

    const payment = screen.getByRole("heading", { name: "Payment" }).nextElementSibling as HTMLElement;
    expect(within(payment).getByText("Refunded").nextElementSibling).toHaveTextContent("₱60.00");
    expect(within(payment).getByText("Refund reason").nextElementSibling).toHaveTextContent("Wrong order");

    await user.click(screen.getByRole("button", { name: "Receipt" }));
    const receipt = screen.getByRole("dialog", { name: "Receipt" });
    expect(within(receipt).queryByText(/Ensaymada/)).toBeNull();
    expect(within(receipt).getByText("Total").closest("tr")).toHaveTextContent("₱330.00");
    expect(within(receipt).getByText("Refunded").closest("tr")).toHaveTextContent("₱60.00");
  });
});
