"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { OrderRecord } from "@/lib/database/types";

export function NewOrderModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (order: OrderRecord) => void;
}) {
  const [title, setTitle] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [widthMm, setWidthMm] = useState("");
  const [heightMm, setHeightMm] = useState("");
  const [depthMm, setDepthMm] = useState("");
  const [material, setMaterial] = useState("");
  const [color, setColor] = useState("");
  const [finish, setFinish] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parseOptDim = (raw: string, label: string): number | null => {
      const t = raw.trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`${label} must be a positive finite number.`);
      }
      return n;
    };

    try {
      const qtyNum = Number(quantity);
      if (!Number.isInteger(qtyNum) || qtyNum < 1) {
        throw new Error("Quantity must be a positive whole integer.");
      }

      const payload = {
        title: title.trim(),
        customer_name: customerName.trim(),
        width_mm: parseOptDim(widthMm, "Width (mm)"),
        height_mm: parseOptDim(heightMm, "Height (mm)"),
        depth_mm: parseOptDim(depthMm, "Depth (mm)"),
        material: material.trim(),
        color: color.trim(),
        finish: finish.trim(),
        quantity: qtyNum,
        notes: notes.trim(),
      };

      setSubmitting(true);
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create work order.");
      }

      onCreated(data.order as OrderRecord);
      setTitle("");
      setCustomerName("");
      setWidthMm("");
      setHeightMm("");
      setDepthMm("");
      setMaterial("");
      setColor("");
      setFinish("");
      setQuantity("1");
      setNotes("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create order.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-order-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2
              id="new-order-title"
              className="text-base font-semibold text-slate-900"
            >
              Create New Work Order
            </h2>
            <p className="text-xs text-slate-500">
              Creates a persistent Draft order with immutable Revision 1 snapshot
              and audit log.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="new-title"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Part / Work Order Title *
              </label>
              <input
                id="new-title"
                type="text"
                required
                placeholder="e.g. Mounting Brackets"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-customer"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Customer Name *
              </label>
              <input
                id="new-customer"
                type="text"
                required
                placeholder="e.g. Northstar"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-quantity"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Quantity (pcs) *
              </label>
              <input
                id="new-quantity"
                type="number"
                min={1}
                step={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-width"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Width (mm)
              </label>
              <input
                id="new-width"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="40"
                value={widthMm}
                onChange={(e) => setWidthMm(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-height"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Height (mm)
              </label>
              <input
                id="new-height"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Optional"
                value={heightMm}
                onChange={(e) => setHeightMm(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-depth"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Depth (mm)
              </label>
              <input
                id="new-depth"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Optional"
                value={depthMm}
                onChange={(e) => setDepthMm(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-material"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Material *
              </label>
              <input
                id="new-material"
                type="text"
                required
                placeholder="e.g. PETG, 6061-T6 Aluminum"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-color"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Color
              </label>
              <input
                id="new-color"
                type="text"
                placeholder="e.g. Black"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="new-finish"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Surface Finish
              </label>
              <input
                id="new-finish"
                type="text"
                placeholder="e.g. Matte, Anodized"
                value={finish}
                onChange={(e) => setFinish(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="new-notes"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Manufacturing Notes
              </label>
              <textarea
                id="new-notes"
                rows={3}
                placeholder="Tolerances, fastener callouts, packaging instructions..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Create Work Order"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
