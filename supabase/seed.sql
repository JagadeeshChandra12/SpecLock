-- =============================================================================
-- SpecLock: Deterministic Demo Seed Data (Idempotent)
-- Creates 4 realistic manufacturing work orders across all lifecycle states:
--   BR-101: Awaiting Approval (Approved Rev 1 active + Pending Rev 2 proposal)
--   BR-102: Approved (Rev 1 approved, eligible for Ready for Production)
--   BR-103: Ready for Production (Rev 2 approved & released)
--   BR-104: Draft (Rev 1 initial draft)
-- =============================================================================

DO $$
DECLARE
  v_id_101 uuid := '11111111-1111-4111-8111-111111110101';
  v_id_102 uuid := '11111111-1111-4111-8111-111111110102';
  v_id_103 uuid := '11111111-1111-4111-8111-111111110103';
  v_id_104 uuid := '11111111-1111-4111-8111-111111110104';

  v_spec_101_r1 jsonb;
  v_spec_101_r2 jsonb;
  v_spec_102_r1 jsonb;
  v_spec_103_r1 jsonb;
  v_spec_103_r2 jsonb;
  v_spec_104_r1 jsonb;
BEGIN
  -- Skip seeding if demo orders already exist
  IF EXISTS (SELECT 1 FROM public.orders WHERE order_code IN ('BR-101', 'BR-102', 'BR-103', 'BR-104')) THEN
    RAISE NOTICE 'Seed orders already exist; skipping seed insertion.';
    RETURN;
  END IF;

  -- 1. BR-101: Awaiting Approval (Active Rev 1 Approved, Proposed Rev 2 Pending)
  v_spec_101_r1 := public.fn_build_spec_json(
    'CNC Sensor Housing Enclosure', 'Kestrel Robotics',
    120, 85, 42, '6061-T6 Aluminum', 'Clear', 'Bead-blasted Anodize', 25,
    'M4 mounting bosses on underside; deburr all internal edges.'
  );
  v_spec_101_r2 := public.fn_build_spec_json(
    'CNC Sensor Housing Enclosure', 'Kestrel Robotics',
    124, 85, 42, '6061-T6 Aluminum', 'Matte Black', 'Type III Hard Anodize', 30,
    'M4 mounting bosses on underside; deburr all internal edges. Widened 4 mm for LiDAR ribbon clearance.'
  );

  INSERT INTO public.orders (
    id, order_code, customer_name, title, status,
    width_mm, height_mm, depth_mm, material, color, finish, quantity, notes,
    active_revision_number, approved_revision_number, is_demo, created_at, updated_at
  ) VALUES (
    v_id_101, 'BR-101', 'Kestrel Robotics', 'CNC Sensor Housing Enclosure', 'Awaiting Approval',
    120, 85, 42, '6061-T6 Aluminum', 'Clear', 'Bead-blasted Anodize', 25,
    'M4 mounting bosses on underside; deburr all internal edges.',
    1, 1, true, now() - interval '3 days', now() - interval '4 hours'
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status, reviewed_by, review_note, reviewed_at, created_at
  ) VALUES
  (
    v_id_101, 1, 'operator (demo@speclock.app)', 'Initial approved baseline',
    v_spec_101_r1, public.fn_compute_spec_diff(NULL, v_spec_101_r1),
    'Approved', 'Elena Vance (Kestrel)', 'Baseline tolerances verified on CMM.', now() - interval '2 days', now() - interval '3 days'
  ),
  (
    v_id_101, 2, 'Claude (MCP)', 'Widened housing to 124 mm, switched to Type III Hard Anodize matte black, qty 30',
    v_spec_101_r2, public.fn_compute_spec_diff(v_spec_101_r1, v_spec_101_r2),
    'Proposed', NULL, NULL, NULL, now() - interval '4 hours'
  );

  INSERT INTO public.audit_logs (order_id, actor, action, details_json, created_at) VALUES
  (v_id_101, 'operator (demo@speclock.app)', 'order_created', '{"order_code":"BR-101","revision_number":1}'::jsonb, now() - interval '3 days'),
  (v_id_101, 'Elena Vance (Kestrel)', 'revision_approved', '{"order_code":"BR-101","revision_number":1}'::jsonb, now() - interval '2 days'),
  (v_id_101, 'Claude (MCP)', 'revision_proposed', '{"order_code":"BR-101","revision_number":2,"changed_fields":["width_mm","color","finish","quantity","notes"]}'::jsonb, now() - interval '4 hours');

  -- 2. BR-102: Approved (Ready for release to production)
  v_spec_102_r1 := public.fn_build_spec_json(
    'DIN Rail DIN-35 Adapter Bracket', 'Meridian Automation',
    68, 45, 18, 'PA12 Nylon (SLS)', 'Graphite', 'Dyed + Vapor Smoothed', 150,
    'Verify snap-fit clip retention force >= 25N.'
  );

  INSERT INTO public.orders (
    id, order_code, customer_name, title, status,
    width_mm, height_mm, depth_mm, material, color, finish, quantity, notes,
    active_revision_number, approved_revision_number, is_demo, created_at, updated_at
  ) VALUES (
    v_id_102, 'BR-102', 'Meridian Automation', 'DIN Rail DIN-35 Adapter Bracket', 'Approved',
    68, 45, 18, 'PA12 Nylon (SLS)', 'Graphite', 'Dyed + Vapor Smoothed', 150,
    'Verify snap-fit clip retention force >= 25N.',
    1, 1, true, now() - interval '2 days', now() - interval '6 hours'
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status, reviewed_by, review_note, reviewed_at, created_at
  ) VALUES (
    v_id_102, 1, 'Claude (MCP)', 'Initial work order created via Claude',
    v_spec_102_r1, public.fn_compute_spec_diff(NULL, v_spec_102_r1),
    'Approved', 'Marcus Chen (Meridian)', 'First-article clip fit approved.', now() - interval '6 hours', now() - interval '2 days'
  );

  INSERT INTO public.audit_logs (order_id, actor, action, details_json, created_at) VALUES
  (v_id_102, 'Claude (MCP)', 'order_created', '{"order_code":"BR-102","revision_number":1}'::jsonb, now() - interval '2 days'),
  (v_id_102, 'Marcus Chen (Meridian)', 'revision_approved', '{"order_code":"BR-102","revision_number":1}'::jsonb, now() - interval '6 hours');

  -- 3. BR-103: Ready for Production
  v_spec_103_r1 := public.fn_build_spec_json(
    'Optical Bench Alignment Plate', 'Helios Photonics',
    200, 150, 12, '304 Stainless Steel', 'Natural', 'Precision Ground Ra 0.4', 10,
    'Flatness +/- 0.02 mm across entire top datum.'
  );
  v_spec_103_r2 := public.fn_build_spec_json(
    'Optical Bench Alignment Plate', 'Helios Photonics',
    200, 150, 14, '304 Stainless Steel', 'Natural', 'Precision Ground Ra 0.4', 12,
    'Thickness increased to 14 mm for M6 counterbore depth; flatness +/- 0.02 mm.'
  );

  INSERT INTO public.orders (
    id, order_code, customer_name, title, status,
    width_mm, height_mm, depth_mm, material, color, finish, quantity, notes,
    active_revision_number, approved_revision_number, is_demo, created_at, updated_at
  ) VALUES (
    v_id_103, 'BR-103', 'Helios Photonics', 'Optical Bench Alignment Plate', 'Ready for Production',
    200, 150, 14, '304 Stainless Steel', 'Natural', 'Precision Ground Ra 0.4', 12,
    'Thickness increased to 14 mm for M6 counterbore depth; flatness +/- 0.02 mm.',
    2, 2, true, now() - interval '5 days', now() - interval '1 day'
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status, reviewed_by, review_note, reviewed_at, created_at
  ) VALUES
  (
    v_id_103, 1, 'operator (demo@speclock.app)', 'Initial draft',
    v_spec_103_r1, public.fn_compute_spec_diff(NULL, v_spec_103_r1),
    'Superseded', NULL, NULL, NULL, now() - interval '5 days'
  ),
  (
    v_id_103, 2, 'operator (demo@speclock.app)', 'Depth 12 mm -> 14 mm, qty 10 -> 12',
    v_spec_103_r2, public.fn_compute_spec_diff(v_spec_103_r1, v_spec_103_r2),
    'Approved', 'Dr. Priya Nair (Helios)', 'Approved for CNC batch #44.', now() - interval '2 days', now() - interval '4 days'
  );

  INSERT INTO public.audit_logs (order_id, actor, action, details_json, created_at) VALUES
  (v_id_103, 'operator (demo@speclock.app)', 'order_created', '{"order_code":"BR-103","revision_number":1}'::jsonb, now() - interval '5 days'),
  (v_id_103, 'operator (demo@speclock.app)', 'draft_updated', '{"order_code":"BR-103","revision_number":2}'::jsonb, now() - interval '4 days'),
  (v_id_103, 'Dr. Priya Nair (Helios)', 'revision_approved', '{"order_code":"BR-103","revision_number":2}'::jsonb, now() - interval '2 days'),
  (v_id_103, 'operator (demo@speclock.app)', 'marked_ready_for_production', '{"order_code":"BR-103","approved_revision_number":2}'::jsonb, now() - interval '1 day');

  -- 4. BR-104: Draft
  v_spec_104_r1 := public.fn_build_spec_json(
    'Battery Pack Thermal Spacer', 'VoltGrid Mobility',
    95, 62, 6.5, 'FR-4 Fiberglass', 'Amber', 'CNC Routed', 500,
    'UL94 V-0 certified sheet stock required.'
  );

  INSERT INTO public.orders (
    id, order_code, customer_name, title, status,
    width_mm, height_mm, depth_mm, material, color, finish, quantity, notes,
    active_revision_number, approved_revision_number, is_demo, created_at, updated_at
  ) VALUES (
    v_id_104, 'BR-104', 'VoltGrid Mobility', 'Battery Pack Thermal Spacer', 'Draft',
    95, 62, 6.5, 'FR-4 Fiberglass', 'Amber', 'CNC Routed', 500,
    'UL94 V-0 certified sheet stock required.',
    1, NULL, true, now() - interval '12 hours', now() - interval '12 hours'
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status, created_at
  ) VALUES (
    v_id_104, 1, 'operator (demo@speclock.app)', 'Initial work order created',
    v_spec_104_r1, public.fn_compute_spec_diff(NULL, v_spec_104_r1),
    'Draft', now() - interval '12 hours'
  );

  INSERT INTO public.audit_logs (order_id, actor, action, details_json, created_at) VALUES
  (v_id_104, 'operator (demo@speclock.app)', 'order_created', '{"order_code":"BR-104","revision_number":1}'::jsonb, now() - interval '12 hours');

  -- Advance sequence past seeded codes
  PERFORM setval('public.order_code_seq', 105, false);
END;
$$;
