"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Button,
  Dialog,
  Icon,
  Receipt,
  StatusBadge,
  formatPeso,
  formatQueueNumber,
} from "@/ui";
import type { Order } from "@/contracts";
import { orderRefund, type Order as ReceiptOrder } from "@/contracts/ui";
import { useLiveQuery } from "@/owner/lib/data";
import { USE_MOCKS } from "@/owner/lib/use-mocks";
import { getOrder } from "@/owner/features/orders/api";

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const ORDER_TYPE_LABEL: Record<NonNullable<Order["orderType"]>, string> = {
  "dine-in": "Dine-in",
  "take-out": "Take-out",
  "pre-order": "Pre-order",
};

function displayDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : DATE_TIME_FORMATTER.format(date);
}

function displayLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function receiptPaymentMethod(
  value: string | null | undefined,
): ReceiptOrder["paymentMethod"] {
  switch (value) {
    case "cash":
    case "card":
    case "qr_code":
    case "other":
      return value;
    default:
      return "other";
  }
}

function groupItems(order: Order) {
  const groups: { item: Order["items"][number]; addons: Order["items"] }[] = [];
  for (const item of [...order.items].sort((a, b) => a.lineId - b.lineId)) {
    const parent = groups[groups.length - 1];
    if (item.isAddon && parent) parent.addons.push(item);
    else groups.push({ item, addons: [] });
  }
  return groups;
}

function toReceiptOrder(order: Order): ReceiptOrder {
  const items: ReceiptOrder["items"] = [];
  // Cancelled items are left out; the Refunded line makes paid = total + change + refunded.
  const active = order.items.filter((line) => line.status !== "cancelled");
  for (const line of active.sort((a, b) => a.lineId - b.lineId)) {
    const parent = items[items.length - 1];
    if (line.isAddon && parent) {
      parent.addons = [
        ...(parent.addons ?? []),
        {
          ingredientId: String(line.ingredientId ?? ""),
          label: line.name ?? "Add-on",
          quantity: parent.quantity > 0 ? line.quantity / parent.quantity : 0,
          price: line.unitPrice,
        },
      ];
      parent.subtotal =
        Math.round((parent.subtotal + line.subtotal) * 100) / 100;
      continue;
    }
    items.push({
      id: String(line.lineId),
      productId: String(line.productId ?? ""),
      productName: line.name ?? "Item",
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      subtotal: line.subtotal,
      addons: [],
      customization: line.customization ?? undefined,
      specialInstructions: line.specialInstructions ?? undefined,
    });
  }
  return {
    id: String(order.orderId),
    clientTxId: order.clientTxId,
    orderNumber: formatQueueNumber(order.orderId),
    status: order.status,
    type: order.orderType ?? "dine-in",
    items,
    totalAmount: order.total,
    taxAmount: 0,
    discountAmount: 0,
    paidAmount: order.payment?.amountPaid ?? 0,
    changeAmount: order.payment?.changeAmount ?? 0,
    refundedAmount: orderRefund(order.items).amount,
    paymentMethod: receiptPaymentMethod(order.payment?.paymentMethod ?? "cash"),
    createdAt: order.orderDate,
    createdBy: String(order.cashierId ?? ""),
    cashierName: order.cashierName ?? undefined,
  };
}

// Read-only for the Owner: order status changes and cancels are done by the staff on the POS.
export default function OrderDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const validId = Number.isSafeInteger(orderId) && orderId > 0;
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [showSlip, setShowSlip] = useState(false);
  const orderQuery = useLiveQuery(["order", orderId], () => getOrder(orderId), {
    enabled: !USE_MOCKS && validId,
  });
  const order = orderQuery.data;
  const items = useMemo(() => (order ? groupItems(order) : []), [order]);
  const receiptOrder = useMemo(
    () => (order ? toReceiptOrder(order) : null),
    [order],
  );
  const refund = useMemo(
    () => (order ? orderRefund(order.items) : { amount: 0, reason: null }),
    [order],
  );

  if (USE_MOCKS) {
    return (
      <div className="order-detail-page">
        <p className="muted" role="status">
          Order details are available when the Admin app is connected to the
          API.
        </p>
        <Link href="/admin/orders" className="btn btn-sm">
          Back to orders
        </Link>
      </div>
    );
  }

  if (!validId) {
    return (
      <p className="recipe-message error" role="alert">
        Invalid order number.
      </p>
    );
  }

  if (orderQuery.isPending) {
    return <p role="status">Loading order details…</p>;
  }

  if (orderQuery.error || !order) {
    return (
      <div className="order-detail-page">
        <p className="recipe-message error" role="alert">
          {orderQuery.error instanceof Error
            ? orderQuery.error.message
            : "Order not found."}
        </p>
        <Link href="/admin/orders" className="btn btn-sm">
          Back to orders
        </Link>
      </div>
    );
  }

  return (
    <div className="order-detail-page">
      <header className="order-detail-header">
        <div>
          <p className="product-page-kicker">Gunita · Order</p>
          <h1>Order {String(order.orderId).padStart(3, "0")}</h1>
        </div>
        <div className="order-detail-actions">
          <Link href="/admin/orders" className="btn btn-sm">
            <Icon name="back" />
            Back
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setShowSlip(false);
              setReceiptOpen(true);
            }}
          >
            <Icon name="printer" />
            Receipt
          </Button>
        </div>
      </header>

      <div className="order-detail-layout">
        <section
          className="card order-detail-card"
          aria-labelledby="order-items-title"
        >
          <h2 id="order-items-title">Items</h2>
          <div className="order-detail-items">
            {items.map(({ item, addons }) => {
              const amount =
                item.subtotal +
                addons.reduce((sum, addon) => sum + addon.subtotal, 0);
              return (
                <div className="order-detail-item" key={item.lineId}>
                  <div className="order-detail-item-description">
                    <strong>
                      {item.quantity}× {item.name ?? "Item"}
                    </strong>
                    {item.status === "cancelled" ? (
                      // Wrapped so the item-note style (direct child spans) does not restyle the badge.
                      <div>
                        <StatusBadge status="cancelled" />
                      </div>
                    ) : null}
                    <span>
                      Unit price {formatPeso(item.unitPrice)} · Subtotal{" "}
                      {formatPeso(item.subtotal)}
                    </span>
                    {item.customization ? (
                      <span>{item.customization}</span>
                    ) : null}
                    {item.specialInstructions ? (
                      <span>Note: {item.specialInstructions}</span>
                    ) : null}
                    {addons.map((addon) => (
                      <span key={addon.lineId}>
                        + {addon.quantity}× {addon.name ?? "Add-on"} · Unit
                        price {formatPeso(addon.unitPrice)} · Subtotal{" "}
                        {formatPeso(addon.subtotal)}
                      </span>
                    ))}
                  </div>
                  <span className="num">{formatPeso(amount)}</span>
                </div>
              );
            })}
            <div className="order-detail-total">
              <strong>Total</strong>
              <strong className="num">{formatPeso(order.total)}</strong>
            </div>
          </div>
        </section>

        <aside className="card order-detail-card order-detail-meta">
          <h2>Details</h2>
          <dl>
            <div>
              <dt>Order ID</dt>
              <dd>{order.orderId}</dd>
            </div>
            <div>
              <dt>Queue number</dt>
              <dd>{formatQueueNumber(order.orderId)}</dd>
            </div>
            <div>
              <dt>Date &amp; time</dt>
              <dd>{displayDateTime(order.orderDate)}</dd>
            </div>
            <div>
              <dt>Order type</dt>
              <dd>
                {order.orderType ? ORDER_TYPE_LABEL[order.orderType] : "—"}
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <StatusBadge status={order.status} />
              </dd>
            </div>
            <div>
              <dt>Cashier</dt>
              <dd>{order.cashierName ?? "—"}</dd>
            </div>
          </dl>

          <h2>Payment</h2>
          {order.payment ? (
            <dl>
              <div>
                <dt>Method</dt>
                <dd>{displayLabel(order.payment.paymentMethod)}</dd>
              </div>
              <div>
                <dt>Amount paid</dt>
                <dd className="num">{formatPeso(order.payment.amountPaid)}</dd>
              </div>
              <div>
                <dt>Change</dt>
                <dd className="num">
                  {formatPeso(order.payment.changeAmount)}
                </dd>
              </div>
              {refund.amount > 0 ? (
                <div>
                  <dt>Refunded</dt>
                  <dd className="num">{formatPeso(refund.amount)}</dd>
                </div>
              ) : null}
              {refund.amount > 0 && refund.reason ? (
                <div>
                  <dt>Refund reason</dt>
                  <dd>{refund.reason}</dd>
                </div>
              ) : null}
              <div>
                <dt>Date</dt>
                <dd>{displayDateTime(order.payment.dateTime)}</dd>
              </div>
              <div>
                <dt>Received by</dt>
                <dd>
                  {order.payment.receivedBy === order.cashierId
                    ? (order.cashierName ?? "—")
                    : "—"}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="muted">No payment record.</p>
          )}
        </aside>
      </div>

      {receiptOrder ? (
        <Dialog
          isOpen={receiptOpen}
          onClose={() => setReceiptOpen(false)}
          title={showSlip ? "Order slip" : "Receipt"}
          wide
        >
          <Receipt
            order={receiptOrder}
            shopName="Gunita Kopi"
            footer="Salamat po! Come again."
            cashierName={order.cashierName ?? "—"}
            slip={showSlip}
          />
          <div className="modal-actions">
            <Button
              variant="outline"
              onClick={() => setShowSlip((current) => !current)}
            >
              {showSlip ? "Show receipt" : "Order slip"}
            </Button>
            <Button onClick={() => window.print()}>
              <Icon name="printer" />
              Print
            </Button>
            <Button variant="primary" onClick={() => setReceiptOpen(false)}>
              Close
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
