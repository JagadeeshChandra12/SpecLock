import { z } from "zod";
import type { ManufacturingSpec } from "../database/types";

const optionalPositiveDimensionSchema = z
  .union([
    z.number().finite().positive("Dimension must be greater than 0 mm").max(100000, "Dimension cannot exceed 100,000 mm"),
    z.null(),
  ])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    return Math.round(val * 100) / 100;
  });

export const createWorkOrderSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(160, "Title must be 160 characters or fewer"),
  customer_name: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters")
    .max(120, "Customer name must be 120 characters or fewer"),
  width_mm: optionalPositiveDimensionSchema,
  height_mm: optionalPositiveDimensionSchema,
  depth_mm: optionalPositiveDimensionSchema,
  material: z
    .string()
    .trim()
    .min(1, "Material is required")
    .max(100, "Material must be 100 characters or fewer"),
  color: z
    .string()
    .trim()
    .max(80, "Color must be 80 characters or fewer")
    .optional()
    .default(""),
  finish: z
    .string()
    .trim()
    .max(80, "Finish must be 80 characters or fewer")
    .optional()
    .default(""),
  quantity: z
    .number({ message: "Quantity must be a number" })
    .int("Quantity must be a whole integer")
    .min(1, "Quantity must be at least 1")
    .max(1000000, "Quantity cannot exceed 1,000,000"),
  notes: z
    .string()
    .trim()
    .max(2000, "Notes must be 2000 characters or fewer")
    .optional()
    .default(""),
  change_summary: z
    .string()
    .trim()
    .max(500, "Change summary must be 500 characters or fewer")
    .optional(),
});

export type CreateWorkOrderInput = z.infer<typeof createWorkOrderSchema>;

export const patchSpecSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, "Title must be at least 2 characters")
      .max(160, "Title must be 160 characters or fewer")
      .optional(),
    customer_name: z
      .string()
      .trim()
      .min(2, "Customer name must be at least 2 characters")
      .max(120, "Customer name must be 120 characters or fewer")
      .optional(),
    width_mm: z
      .union([
        z.number().finite().positive("Width must be greater than 0 mm").max(100000, "Width cannot exceed 100,000 mm"),
        z.null(),
      ])
      .transform((val) => (val === null ? null : Math.round(val * 100) / 100))
      .optional(),
    height_mm: z
      .union([
        z.number().finite().positive("Height must be greater than 0 mm").max(100000, "Height cannot exceed 100,000 mm"),
        z.null(),
      ])
      .transform((val) => (val === null ? null : Math.round(val * 100) / 100))
      .optional(),
    depth_mm: z
      .union([
        z.number().finite().positive("Depth must be greater than 0 mm").max(100000, "Depth cannot exceed 100,000 mm"),
        z.null(),
      ])
      .transform((val) => (val === null ? null : Math.round(val * 100) / 100))
      .optional(),
    material: z
      .string()
      .trim()
      .min(1, "Material cannot be empty")
      .max(100, "Material must be 100 characters or fewer")
      .optional(),
    color: z
      .string()
      .trim()
      .max(80, "Color must be 80 characters or fewer")
      .optional(),
    finish: z
      .string()
      .trim()
      .max(80, "Finish must be 80 characters or fewer")
      .optional(),
    quantity: z
      .number({ message: "Quantity must be a number" })
      .int("Quantity must be a whole integer")
      .min(1, "Quantity must be at least 1")
      .max(1000000, "Quantity cannot exceed 1,000,000")
      .optional(),
    notes: z
      .string()
      .trim()
      .max(2000, "Notes must be 2000 characters or fewer")
      .optional(),
  })
  .strict();

export type PatchSpecInput = z.infer<typeof patchSpecSchema>;

export const proposeRevisionInputSchema = z.object({
  order_identifier: z.string().trim().min(1, "Order ID or order code is required").max(80),
  changes: patchSpecSchema.refine(
    (obj) => Object.keys(obj).length > 0,
    "At least one specification field must be provided in changes"
  ),
  change_summary: z.string().trim().max(500).optional(),
});

export const orderIdentifierSchema = z
  .string()
  .trim()
  .min(1, "Order ID or order code is required")
  .max(80);

export const customerDecisionSchema = z.object({
  revision_number: z.number().int().min(1),
  reviewer_name: z
    .string()
    .trim()
    .max(120, "Reviewer name must be 120 characters or fewer")
    .optional()
    .default(""),
  review_note: z
    .string()
    .trim()
    .max(1000, "Review note must be 1000 characters or fewer")
    .optional()
    .default(""),
});

export const approveRevisionMcpSchema = z.object({
  order_identifier: orderIdentifierSchema,
  revision_number: z.number().int().min(1),
  approval_token: z
    .string()
    .trim()
    .min(16, "A valid customer approval token is required")
    .max(256),
  reviewer_name: z.string().trim().max(120).optional(),
  review_note: z.string().trim().max(1000).optional(),
});

export function normalizeSpec(spec: Partial<ManufacturingSpec> & {
  title: string;
  customer_name: string;
  material: string;
  quantity: number;
}): ManufacturingSpec {
  const normNum = (v: number | null | undefined): number | null => {
    if (v === null || v === undefined) return null;
    return Math.round(v * 100) / 100;
  };
  return {
    title: spec.title.trim(),
    customer_name: spec.customer_name.trim(),
    width_mm: normNum(spec.width_mm),
    height_mm: normNum(spec.height_mm),
    depth_mm: normNum(spec.depth_mm),
    material: spec.material.trim(),
    color: (spec.color ?? "").trim(),
    finish: (spec.finish ?? "").trim(),
    quantity: spec.quantity,
    notes: (spec.notes ?? "").trim(),
  };
}

export function extractSpecFromOrder(order: {
  title: string;
  customer_name: string;
  width_mm: number | null;
  height_mm: number | null;
  depth_mm: number | null;
  material: string;
  color: string;
  finish: string;
  quantity: number;
  notes: string;
}): ManufacturingSpec {
  return normalizeSpec({
    title: order.title,
    customer_name: order.customer_name,
    width_mm: order.width_mm,
    height_mm: order.height_mm,
    depth_mm: order.depth_mm,
    material: order.material,
    color: order.color,
    finish: order.finish,
    quantity: order.quantity,
    notes: order.notes,
  });
}
