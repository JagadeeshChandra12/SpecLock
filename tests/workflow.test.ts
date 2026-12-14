import { describe, expect, it } from "vitest";
import { computeSpecDiff, summarizeSpecDiff } from "../lib/revisions/diff";
import {
  createWorkOrderSchema,
  normalizeSpec,
  patchSpecSchema,
} from "../lib/validation/spec";
import { evaluateProductionReadiness } from "../lib/workflow/rules";
import { generateApprovalToken, hashApprovalToken } from "../lib/workflow/tokens";
import { mapDatabaseError } from "../lib/workflow/errors";

describe("Spec validation", () => {
  it("accepts valid manufacturing work order inputs", () => {
    const parsed = createWorkOrderSchema.safeParse({
      title: "Mounting Brackets",
      customer_name: "Northstar",
      width_mm: 40,
      material: "PETG",
      color: "Black",
      quantity: 20,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.height_mm).toBeNull();
      expect(parsed.data.depth_mm).toBeNull();
      expect(parsed.data.finish).toBe("");
    }
  });

  it("rejects zero, negative, or non-finite dimensions and non-integer quantities", () => {
    expect(
      createWorkOrderSchema.safeParse({
        title: "Bracket",
        customer_name: "Northstar",
        width_mm: 0,
        material: "PETG",
        quantity: 10,
      }).success
    ).toBe(false);

    expect(
      createWorkOrderSchema.safeParse({
        title: "Bracket",
        customer_name: "Northstar",
        width_mm: -5,
        material: "PETG",
        quantity: 10,
      }).success
    ).toBe(false);

    expect(
      createWorkOrderSchema.safeParse({
        title: "Bracket",
        customer_name: "Northstar",
        material: "PETG",
        quantity: 2.5,
      }).success
    ).toBe(false);

    expect(
      patchSpecSchema.safeParse({
        width_mm: Number.NaN,
      }).success
    ).toBe(false);
  });
});

describe("Deterministic revision diff engine", () => {
  const baseSpec = normalizeSpec({
    title: "Mounting Brackets",
    customer_name: "Northstar",
    width_mm: 40,
    height_mm: null,
    depth_mm: 12.5,
    material: "PETG",
    color: "Black",
    finish: "",
    quantity: 20,
    notes: "Standard tolerances",
  });

  it("identifies exact field-level before/after differences", () => {
    const proposed = normalizeSpec({
      ...baseSpec,
      width_mm: 45,
      quantity: 25,
    });

    const diff = computeSpecDiff(baseSpec, proposed);
    const changed = diff.filter((d) => d.changed);
    expect(changed.map((c) => c.field)).toEqual(["width_mm", "quantity"]);
    expect(changed[0]).toMatchObject({
      field: "width_mm",
      before: 40,
      after: 45,
      unit: "mm",
      changed: true,
    });

    const summary = summarizeSpecDiff(diff);
    expect(summary.changedCount).toBe(2);
    expect(summary.summaryText).toContain("Width: 40 mm -> 45 mm");
    expect(summary.summaryText).toContain("Quantity: 20 pcs -> 25 pcs");
  });

  it("treats numerically equivalent values and trimmed strings as unchanged", () => {
    const equivalent = normalizeSpec({
      ...baseSpec,
      width_mm: 40.0,
      title: "  Mounting Brackets  ",
    });

    const diff = computeSpecDiff(baseSpec, equivalent);
    expect(diff.some((d) => d.changed)).toBe(false);
    expect(summarizeSpecDiff(diff).changedCount).toBe(0);
  });
});

describe("Production gating rules", () => {
  it("blocks Draft, Awaiting Approval, and Approved orders with pending proposals", () => {
    const draftCheck = evaluateProductionReadiness(
      { status: "Draft", active_revision_number: 1, approved_revision_number: null },
      [{ revision_number: 1, status: "Draft" }]
    );
    expect(draftCheck.permitted).toBe(false);

    const pendingCheck = evaluateProductionReadiness(
      { status: "Awaiting Approval", active_revision_number: 1, approved_revision_number: 1 },
      [
        { revision_number: 1, status: "Approved" },
        { revision_number: 2, status: "Proposed" },
      ]
    );
    expect(pendingCheck.permitted).toBe(false);
    expect(pendingCheck.has_pending_proposal).toBe(true);
    expect(pendingCheck.pending_revision_number).toBe(2);

    const mismatchCheck = evaluateProductionReadiness(
      { status: "Approved", active_revision_number: 2, approved_revision_number: 1 },
      [
        { revision_number: 1, status: "Approved" },
        { revision_number: 2, status: "Draft" },
      ]
    );
    expect(mismatchCheck.permitted).toBe(false);
  });

  it("permits Ready for Production only when Approved, revisions match, and no pending proposal exists", () => {
    const okCheck = evaluateProductionReadiness(
      { status: "Approved", active_revision_number: 2, approved_revision_number: 2 },
      [
        { revision_number: 1, status: "Superseded" },
        { revision_number: 2, status: "Approved" },
      ]
    );
    expect(okCheck.permitted).toBe(true);
    expect(okCheck.reasons).toEqual([]);
  });
});

describe("Approval token hashing & database error mapping", () => {
  it("generates unique 256-bit tokens and deterministic SHA-256 digests", () => {
    const t1 = generateApprovalToken();
    const t2 = generateApprovalToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(hashApprovalToken(t1)).toBe(hashApprovalToken(`  ${t1}  `));
    expect(hashApprovalToken(t1)).toHaveLength(64);
  });

  it("maps PostgreSQL workflow exception codes to accurate HTTP status codes", () => {
    expect(mapDatabaseError({ message: "ORDER_NOT_FOUND: Missing" }).httpStatus).toBe(404);
    expect(mapDatabaseError({ message: "INVALID_TOKEN: Revoked" }).httpStatus).toBe(403);
    expect(mapDatabaseError({ message: "PRODUCTION_BLOCKED: Pending" }).httpStatus).toBe(409);
    expect(mapDatabaseError({ message: "VALIDATION_ERROR: Bad width" }).httpStatus).toBe(400);
  });
});
