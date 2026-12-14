-- =============================================================================
-- SpecLock: Custom Manufacturing Revision & Approval Control Schema
-- Shared source of truth for Next.js Web App & Streamable HTTP MCP Server
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Safe sequential order code generator (BR-101, BR-102, ...)
CREATE SEQUENCE IF NOT EXISTS public.order_code_seq START WITH 101 INCREMENT BY 1;

-- -----------------------------------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL UNIQUE,
  customer_name text NOT NULL CHECK (char_length(trim(customer_name)) BETWEEN 2 AND 120),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 160),
  status text NOT NULL CHECK (
    status IN ('Draft', 'Awaiting Approval', 'Approved', 'Ready for Production')
  ),
  width_mm numeric(10, 2) NULL CHECK (width_mm IS NULL OR (width_mm > 0 AND width_mm <= 100000)),
  height_mm numeric(10, 2) NULL CHECK (height_mm IS NULL OR (height_mm > 0 AND height_mm <= 100000)),
  depth_mm numeric(10, 2) NULL CHECK (depth_mm IS NULL OR (depth_mm > 0 AND depth_mm <= 100000)),
  material text NOT NULL CHECK (char_length(trim(material)) BETWEEN 1 AND 100),
  color text NOT NULL DEFAULT '' CHECK (char_length(color) <= 80),
  finish text NOT NULL DEFAULT '' CHECK (char_length(finish) <= 80),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  active_revision_number integer NOT NULL DEFAULT 1 CHECK (active_revision_number >= 1),
  approved_revision_number integer NULL CHECK (approved_revision_number IS NULL OR approved_revision_number >= 1),
  approval_token_hash text NULL,
  approval_token_revision integer NULL CHECK (approval_token_revision IS NULL OR approval_token_revision >= 1),
  approval_token_created_at timestamptz NULL,
  is_demo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  proposed_by text NOT NULL CHECK (char_length(trim(proposed_by)) BETWEEN 1 AND 120),
  change_summary text NOT NULL CHECK (char_length(change_summary) <= 500),
  spec_snapshot_json jsonb NOT NULL,
  diff_json jsonb NOT NULL,
  status text NOT NULL CHECK (
    status IN ('Draft', 'Proposed', 'Superseded', 'Approved', 'Rejected')
  ),
  review_note text NULL CHECK (review_note IS NULL OR char_length(review_note) <= 1000),
  reviewed_by text NULL CHECK (reviewed_by IS NULL OR char_length(reviewed_by) <= 120),
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, revision_number)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) on DELETE CASCADE,
  actor text NOT NULL CHECK (char_length(trim(actor)) BETWEEN 1 AND 120),
  action text NOT NULL CHECK (char_length(trim(action)) BETWEEN 1 AND 80),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. INDEXES & CONSTRAINTS
-- -----------------------------------------------------------------------------

-- Enforce at most ONE pending proposal per order at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_one_pending_proposal
  ON public.order_revisions(order_id)
  WHERE status = 'Proposed';

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_approval_token_hash
  ON public.orders(approval_token_hash)
  WHERE approval_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_revisions_order_rev ON public.order_revisions(order_id, revision_number DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_order_created ON public.audit_logs(order_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. IMMUTABILITY & TIMESTAMP TRIGGERS
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.tg_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_set_updated_at();

CREATE OR REPLACE FUNCTION public.tg_enforce_revision_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.order_id IS DISTINCT FROM OLD.order_id
    OR NEW.revision_number IS DISTINCT FROM OLD.revision_number
    OR NEW.proposed_by IS DISTINCT FROM OLD.proposed_by
    OR NEW.change_summary IS DISTINCT FROM OLD.change_summary
    OR NEW.spec_snapshot_json IS DISTINCT FROM OLD.spec_snapshot_json
    OR NEW.diff_json IS DISTINCT FROM OLD.diff_json
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'REVISION_IMMUTABLE: Stored revision snapshots and metadata cannot be modified.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'Draft' AND NEW.status = 'Superseded' THEN
      NULL;
    ELSIF OLD.status = 'Proposed' AND NEW.status IN ('Superseded', 'Approved', 'Rejected') THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'INVALID_REVISION_TRANSITION: Cannot transition revision from % to %.', OLD.status, NEW.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_revisions_immutable ON public.order_revisions;
CREATE TRIGGER trg_order_revisions_immutable
  BEFORE UPDATE ON public.order_revisions
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_enforce_revision_immutability();

CREATE OR REPLACE FUNCTION public.tg_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: Audit log entries cannot be modified or deleted.'
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_update
  BEFORE UPDATE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_audit_logs_append_only();

-- -----------------------------------------------------------------------------
-- 4. DETERMINISTIC SPEC & DIFF HELPERS
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_build_spec_json(
  p_title text,
  p_customer_name text,
  p_width_mm numeric,
  p_height_mm numeric,
  p_depth_mm numeric,
  p_material text,
  p_color text,
  p_finish text,
  p_quantity integer,
  p_notes text
)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'title', trim(p_title),
    'customer_name', trim(p_customer_name),
    'width_mm', CASE WHEN p_width_mm IS NULL THEN NULL ELSE to_jsonb(round(p_width_mm, 2)::double precision) END,
    'height_mm', CASE WHEN p_height_mm IS NULL THEN NULL ELSE to_jsonb(round(p_height_mm, 2)::double precision) END,
    'depth_mm', CASE WHEN p_depth_mm IS NULL THEN NULL ELSE to_jsonb(round(p_depth_mm, 2)::double precision) END,
    'material', trim(p_material),
    'color', coalesce(trim(p_color), ''),
    'finish', coalesce(trim(p_finish), ''),
    'quantity', p_quantity,
    'notes', coalesce(trim(p_notes), '')
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_compute_spec_diff(
  p_before jsonb,
  p_after jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_fields constant text[] := ARRAY[
    'title', 'customer_name', 'width_mm', 'height_mm', 'depth_mm',
    'material', 'color', 'finish', 'quantity', 'notes'
  ];
  v_labels constant text[] := ARRAY[
    'Part / Order Title', 'Customer Name', 'Width', 'Height', 'Depth',
    'Material', 'Color', 'Surface Finish', 'Quantity', 'Manufacturing Notes'
  ];
  v_units constant text[] := ARRAY[
    '', '', 'mm', 'mm', 'mm',
    '', '', '', 'pcs', ''
  ];
  v_result jsonb := '[]'::jsonb;
  v_i integer;
  v_field text;
  v_before_val jsonb;
  v_after_val jsonb;
  v_changed boolean;
BEGIN
  FOR v_i IN 1 .. array_length(v_fields, 1) LOOP
    v_field := v_fields[v_i];
    v_before_val := CASE WHEN p_before IS NULL THEN 'null'::jsonb ELSE coalesce(p_before -> v_field, 'null'::jsonb) END;
    v_after_val := CASE WHEN p_after IS NULL THEN 'null'::jsonb ELSE coalesce(p_after -> v_field, 'null'::jsonb) END;

    IF v_field IN ('width_mm', 'height_mm', 'depth_mm', 'quantity') THEN
      v_changed := (
        (v_before_val = 'null'::jsonb) IS DISTINCT FROM (v_after_val = 'null'::jsonb)
      ) OR (
        v_before_val <> 'null'::jsonb
        AND v_after_val <> 'null'::jsonb
        AND (v_before_val #>> '{}')::numeric IS DISTINCT FROM (v_after_val #>> '{}')::numeric
      );
    ELSE
      v_changed := coalesce(v_before_val #>> '{}', '') IS DISTINCT FROM coalesce(v_after_val #>> '{}', '')
                   OR (v_before_val = 'null'::jsonb) IS DISTINCT FROM (v_after_val = 'null'::jsonb);
    END IF;

    v_result := v_result || jsonb_build_array(
      jsonb_build_object(
        'field', v_field,
        'label', v_labels[v_i],
        'unit', nullif(v_units[v_i], ''),
        'before', v_before_val,
        'after', v_after_val,
        'changed', v_changed
      )
    );
  END LOOP;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_generate_order_code()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_code text;
BEGIN
  LOOP
    v_code := 'BR-' || nextval('public.order_code_seq')::text;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders WHERE order_code = v_code);
  END LOOP;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_validate_spec_inputs(
  p_title text,
  p_customer_name text,
  p_width_mm numeric,
  p_height_mm numeric,
  p_depth_mm numeric,
  p_material text,
  p_color text,
  p_finish text,
  p_quantity integer,
  p_notes text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_title IS NULL OR char_length(trim(p_title)) < 2 OR char_length(trim(p_title)) > 160 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Title must be between 2 and 160 characters.' USING ERRCODE = 'P0001';
  END IF;
  IF p_customer_name IS NULL OR char_length(trim(p_customer_name)) < 2 OR char_length(trim(p_customer_name)) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Customer name must be between 2 and 120 characters.' USING ERRCODE = 'P0001';
  END IF;
  IF p_material IS NULL OR char_length(trim(p_material)) < 1 OR char_length(trim(p_material)) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Material must be between 1 and 100 characters.' USING ERRCODE = 'P0001';
  END IF;
  IF p_width_mm IS NOT NULL AND (p_width_mm <= 0 OR p_width_mm > 100000) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Width (mm) must be a positive number up to 100000.' USING ERRCODE = 'P0001';
  END IF;
  IF p_height_mm IS NOT NULL AND (p_height_mm <= 0 OR p_height_mm > 100000) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Height (mm) must be a positive number up to 100000.' USING ERRCODE = 'P0001';
  END IF;
  IF p_depth_mm IS NOT NULL AND (p_depth_mm <= 0 OR p_depth_mm > 100000) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Depth (mm) must be a positive number up to 100000.' USING ERRCODE = 'P0001';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 1000000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Quantity must be a positive integer between 1 and 1000000.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(p_color, '')) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Color must be 80 characters or fewer.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(p_finish, '')) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Finish must be 80 characters or fewer.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(p_notes, '')) > 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Notes must be 2000 characters or fewer.' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- Helper to resolve an order row by UUID or order_code with FOR UPDATE lock
CREATE OR REPLACE FUNCTION public.fn_lock_order(p_identifier text)
RETURNS public.orders
LANGUAGE plpgsql
AS $$
DECLARE
  v_trimmed text := trim(coalesce(p_identifier, ''));
  v_order public.orders;
BEGIN
  IF v_trimmed = '' THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Order identifier is required.' USING ERRCODE = 'P0001';
  END IF;

  IF v_trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO v_order FROM public.orders WHERE id = v_trimmed::uuid FOR UPDATE;
  ELSE
    SELECT * INTO v_order FROM public.orders WHERE upper(order_code) = upper(v_trimmed) FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: No work order found matching "%".', v_trimmed USING ERRCODE = 'P0001';
  END IF;

  RETURN v_order;
END;
$$;

-- Sanitized order jsonb (never returns approval_token_hash)
CREATE OR REPLACE FUNCTION public.fn_sanitize_order(p_order public.orders)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', p_order.id,
    'order_code', p_order.order_code,
    'customer_name', p_order.customer_name,
    'title', p_order.title,
    'status', p_order.status,
    'width_mm', CASE WHEN p_order.width_mm IS NULL THEN NULL ELSE round(p_order.width_mm, 2)::double precision END,
    'height_mm', CASE WHEN p_order.height_mm IS NULL THEN NULL ELSE round(p_order.height_mm, 2)::double precision END,
    'depth_mm', CASE WHEN p_order.depth_mm IS NULL THEN NULL ELSE round(p_order.depth_mm, 2)::double precision END,
    'material', p_order.material,
    'color', p_order.color,
    'finish', p_order.finish,
    'quantity', p_order.quantity,
    'notes', p_order.notes,
    'active_revision_number', p_order.active_revision_number,
    'approved_revision_number', p_order.approved_revision_number,
    'has_approval_link', (p_order.approval_token_hash IS NOT NULL),
    'approval_token_revision', p_order.approval_token_revision,
    'approval_token_created_at', p_order.approval_token_created_at,
    'is_demo', p_order.is_demo,
    'created_at', p_order.created_at,
    'updated_at', p_order.updated_at
  );
$$;

-- -----------------------------------------------------------------------------
-- 5. TRANSACTIONAL WORKFLOW RPCs
-- -----------------------------------------------------------------------------

-- A. Create Work Order (order + Rev 1 Draft + audit log)
CREATE OR REPLACE FUNCTION public.rpc_create_work_order(
  p_customer_name text,
  p_title text,
  p_width_mm numeric,
  p_height_mm numeric,
  p_depth_mm numeric,
  p_material text,
  p_color text DEFAULT '',
  p_finish text DEFAULT '',
  p_quantity integer DEFAULT 1,
  p_notes text DEFAULT '',
  p_actor text DEFAULT 'operator',
  p_change_summary text DEFAULT 'Initial work order created'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_order public.orders;
  v_revision public.order_revisions;
  v_audit public.audit_logs;
  v_snapshot jsonb;
  v_diff jsonb;
  v_actor text := coalesce(nullif(trim(p_actor), ''), 'operator');
  v_summary text := coalesce(nullif(trim(p_change_summary), ''), 'Initial work order created');
BEGIN
  PERFORM public.fn_validate_spec_inputs(
    p_title, p_customer_name, p_width_mm, p_height_mm, p_depth_mm,
    p_material, p_color, p_finish, p_quantity, p_notes
  );

  v_code := public.fn_generate_order_code();
  v_snapshot := public.fn_build_spec_json(
    p_title, p_customer_name, p_width_mm, p_height_mm, p_depth_mm,
    p_material, p_color, p_finish, p_quantity, p_notes
  );
  v_diff := public.fn_compute_spec_diff(NULL, v_snapshot);

  INSERT INTO public.orders (
    order_code, customer_name, title, status,
    width_mm, height_mm, depth_mm,
    material, color, finish, quantity, notes,
    active_revision_number, approved_revision_number, is_demo
  )
  VALUES (
    v_code,
    trim(p_customer_name),
    trim(p_title),
    'Draft',
    CASE WHEN p_width_mm IS NULL THEN NULL ELSE round(p_width_mm, 2) END,
    CASE WHEN p_height_mm IS NULL THEN NULL ELSE round(p_height_mm, 2) END,
    CASE WHEN p_depth_mm IS NULL THEN NULL ELSE round(p_depth_mm, 2) END,
    trim(p_material),
    coalesce(trim(p_color), ''),
    coalesce(trim(p_finish), ''),
    p_quantity,
    coalesce(trim(p_notes), ''),
    1,
    NULL,
    true
  )
  RETURNING * INTO v_order;

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status
  )
  VALUES (
    v_order.id, 1, v_actor, v_summary, v_snapshot, v_diff, 'Draft'
  )
  RETURNING * INTO v_revision;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_actor,
    'order_created',
    jsonb_build_object(
      'order_code', v_order.order_code,
      'revision_number', 1,
      'status', 'Draft',
      'summary', v_summary
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'revision', to_jsonb(v_revision),
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- B. Propose Revision (creates immutable Proposed snapshot, supersedes prior Proposed, sets Awaiting Approval)
CREATE OR REPLACE FUNCTION public.rpc_propose_revision(
  p_order_identifier text,
  p_patch jsonb,
  p_actor text DEFAULT 'Claude (MCP)',
  p_change_summary text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_current_spec jsonb;
  v_title text;
  v_customer_name text;
  v_width_mm numeric;
  v_height_mm numeric;
  v_depth_mm numeric;
  v_material text;
  v_color text;
  v_finish text;
  v_quantity integer;
  v_notes text;
  v_new_spec jsonb;
  v_diff jsonb;
  v_changed_fields text[];
  v_next_rev integer;
  v_superseded_rev integer := NULL;
  v_revision public.order_revisions;
  v_audit public.audit_logs;
  v_actor text := coalesce(nullif(trim(p_actor), ''), 'Claude (MCP)');
  v_summary text;
BEGIN
  v_order := public.fn_lock_order(p_order_identifier);

  v_current_spec := public.fn_build_spec_json(
    v_order.title, v_order.customer_name,
    v_order.width_mm, v_order.height_mm, v_order.depth_mm,
    v_order.material, v_order.color, v_order.finish,
    v_order.quantity, v_order.notes
  );

  v_title := CASE WHEN p_patch ? 'title' THEN p_patch ->> 'title' ELSE v_order.title END;
  v_customer_name := CASE WHEN p_patch ? 'customer_name' THEN p_patch ->> 'customer_name' ELSE v_order.customer_name END;
  v_width_mm := CASE
    WHEN p_patch ? 'width_mm' THEN
      CASE WHEN p_patch -> 'width_mm' = 'null'::jsonb THEN NULL ELSE (p_patch ->> 'width_mm')::numeric END
    ELSE v_order.width_mm
  END;
  v_height_mm := CASE
    WHEN p_patch ? 'height_mm' THEN
      CASE WHEN p_patch -> 'height_mm' = 'null'::jsonb THEN NULL ELSE (p_patch ->> 'height_mm')::numeric END
    ELSE v_order.height_mm
  END;
  v_depth_mm := CASE
    WHEN p_patch ? 'depth_mm' THEN
      CASE WHEN p_patch -> 'depth_mm' = 'null'::jsonb THEN NULL ELSE (p_patch ->> 'depth_mm')::numeric END
    ELSE v_order.depth_mm
  END;
  v_material := CASE WHEN p_patch ? 'material' THEN p_patch ->> 'material' ELSE v_order.material END;
  v_color := CASE WHEN p_patch ? 'color' THEN coalesce(p_patch ->> 'color', '') ELSE v_order.color END;
  v_finish := CASE WHEN p_patch ? 'finish' THEN coalesce(p_patch ->> 'finish', '') ELSE v_order.finish END;
  v_quantity := CASE WHEN p_patch ? 'quantity' THEN (p_patch ->> 'quantity')::integer ELSE v_order.quantity END;
  v_notes := CASE WHEN p_patch ? 'notes' THEN coalesce(p_patch ->> 'notes', '') ELSE v_order.notes END;

  PERFORM public.fn_validate_spec_inputs(
    v_title, v_customer_name, v_width_mm, v_height_mm, v_depth_mm,
    v_material, v_color, v_finish, v_quantity, v_notes
  );

  v_new_spec := public.fn_build_spec_json(
    v_title, v_customer_name, v_width_mm, v_height_mm, v_depth_mm,
    v_material, v_color, v_finish, v_quantity, v_notes
  );

  v_diff := public.fn_compute_spec_diff(v_current_spec, v_new_spec);

  SELECT coalesce(array_agg(elem ->> 'field'), ARRAY[]::text[])
  INTO v_changed_fields
  FROM jsonb_array_elements(v_diff) AS elem
  WHERE (elem ->> 'changed')::boolean = true;

  IF coalesce(array_length(v_changed_fields, 1), 0) = 0 THEN
    RAISE EXCEPTION 'NO_CHANGES_DETECTED: Proposed specification is identical to the currently applied specification (Revision %).',
      v_order.active_revision_number
      USING ERRCODE = 'P0001';
  END IF;

  -- Supersede any existing pending proposal (never overwrite it)
  SELECT revision_number INTO v_superseded_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id AND status = 'Proposed'
  LIMIT 1;

  IF v_superseded_rev IS NOT NULL THEN
    UPDATE public.order_revisions
    SET status = 'Superseded'
    WHERE order_id = v_order.id AND status = 'Proposed';
  END IF;

  SELECT coalesce(max(revision_number), 0) + 1
  INTO v_next_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id;

  v_summary := coalesce(
    nullif(trim(p_change_summary), ''),
    'Proposed changes to: ' || array_to_string(v_changed_fields, ', ')
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status
  )
  VALUES (
    v_order.id, v_next_rev, v_actor, v_summary, v_new_spec, v_diff, 'Proposed'
  )
  RETURNING * INTO v_revision;

  -- Move order to Awaiting Approval WITHOUT altering active spec columns or active_revision_number
  UPDATE public.orders
  SET status = 'Awaiting Approval'
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_actor,
    'revision_proposed',
    jsonb_build_object(
      'revision_number', v_next_rev,
      'superseded_revision_number', v_superseded_rev,
      'changed_fields', to_jsonb(v_changed_fields),
      'summary', v_summary
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'revision', to_jsonb(v_revision),
    'superseded_revision_number', v_superseded_rev,
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- C. Save Human Edit in App
--    - If order is Draft: creates new Draft revision, supersedes old Draft, updates active spec.
--    - If order is Approved / Ready for Production / Awaiting Approval: creates new Proposed revision,
--      supersedes any prior Proposed revision, sets status Awaiting Approval, preserves active spec.
CREATE OR REPLACE FUNCTION public.rpc_save_order_edit(
  p_order_id uuid,
  p_spec jsonb,
  p_actor text DEFAULT 'operator',
  p_change_summary text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_current_spec jsonb;
  v_title text;
  v_customer_name text;
  v_width_mm numeric;
  v_height_mm numeric;
  v_depth_mm numeric;
  v_material text;
  v_color text;
  v_finish text;
  v_quantity integer;
  v_notes text;
  v_new_spec jsonb;
  v_diff jsonb;
  v_changed_fields text[];
  v_next_rev integer;
  v_superseded_rev integer := NULL;
  v_revision public.order_revisions;
  v_audit public.audit_logs;
  v_actor text := coalesce(nullif(trim(p_actor), ''), 'operator');
  v_summary text;
  v_mode text;
BEGIN
  v_order := public.fn_lock_order(p_order_id::text);

  IF v_order.status <> 'Draft' THEN
    -- Non-draft orders always route edits through a Pending Proposal (never mutate active spec)
    RETURN public.rpc_propose_revision(
      v_order.id::text,
      p_spec,
      v_actor,
      coalesce(nullif(trim(p_change_summary), ''), 'Operator proposed specification update')
    );
  END IF;

  -- Draft order editing: create a new immutable Draft snapshot and supersede prior Draft
  v_current_spec := public.fn_build_spec_json(
    v_order.title, v_order.customer_name,
    v_order.width_mm, v_order.height_mm, v_order.depth_mm,
    v_order.material, v_order.color, v_order.finish,
    v_order.quantity, v_order.notes
  );

  v_title := coalesce(p_spec ->> 'title', v_order.title);
  v_customer_name := coalesce(p_spec ->> 'customer_name', v_order.customer_name);
  v_width_mm := CASE
    WHEN p_spec ? 'width_mm' THEN
      CASE WHEN p_spec -> 'width_mm' = 'null'::jsonb THEN NULL ELSE (p_spec ->> 'width_mm')::numeric END
    ELSE v_order.width_mm
  END;
  v_height_mm := CASE
    WHEN p_spec ? 'height_mm' THEN
      CASE WHEN p_spec -> 'height_mm' = 'null'::jsonb THEN NULL ELSE (p_spec ->> 'height_mm')::numeric END
    ELSE v_order.height_mm
  END;
  v_depth_mm := CASE
    WHEN p_spec ? 'depth_mm' THEN
      CASE WHEN p_spec -> 'depth_mm' = 'null'::jsonb THEN NULL ELSE (p_spec ->> 'depth_mm')::numeric END
    ELSE v_order.depth_mm
  END;
  v_material := coalesce(p_spec ->> 'material', v_order.material);
  v_color := coalesce(p_spec ->> 'color', v_order.color);
  v_finish := coalesce(p_spec ->> 'finish', v_order.finish);
  v_quantity := CASE WHEN p_spec ? 'quantity' THEN (p_spec ->> 'quantity')::integer ELSE v_order.quantity END;
  v_notes := coalesce(p_spec ->> 'notes', v_order.notes);

  PERFORM public.fn_validate_spec_inputs(
    v_title, v_customer_name, v_width_mm, v_height_mm, v_depth_mm,
    v_material, v_color, v_finish, v_quantity, v_notes
  );

  v_new_spec := public.fn_build_spec_json(
    v_title, v_customer_name, v_width_mm, v_height_mm, v_depth_mm,
    v_material, v_color, v_finish, v_quantity, v_notes
  );

  v_diff := public.fn_compute_spec_diff(v_current_spec, v_new_spec);

  SELECT coalesce(array_agg(elem ->> 'field'), ARRAY[]::text[])
  INTO v_changed_fields
  FROM jsonb_array_elements(v_diff) AS elem
  WHERE (elem ->> 'changed')::boolean = true;

  IF coalesce(array_length(v_changed_fields, 1), 0) = 0 THEN
    RAISE EXCEPTION 'NO_CHANGES_DETECTED: No specification fields were modified.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT revision_number INTO v_superseded_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id AND status = 'Draft'
  ORDER BY revision_number DESC
  LIMIT 1;

  IF v_superseded_rev IS NOT NULL THEN
    UPDATE public.order_revisions
    SET status = 'Superseded'
    WHERE order_id = v_order.id AND status = 'Draft';
  END IF;

  SELECT coalesce(max(revision_number), 0) + 1
  INTO v_next_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id;

  v_summary := coalesce(
    nullif(trim(p_change_summary), ''),
    'Draft updated: ' || array_to_string(v_changed_fields, ', ')
  );

  INSERT INTO public.order_revisions (
    order_id, revision_number, proposed_by, change_summary,
    spec_snapshot_json, diff_json, status
  )
  VALUES (
    v_order.id, v_next_rev, v_actor, v_summary, v_new_spec, v_diff, 'Draft'
  )
  RETURNING * INTO v_revision;

  UPDATE public.orders
  SET
    title = trim(v_title),
    customer_name = trim(v_customer_name),
    width_mm = CASE WHEN v_width_mm IS NULL THEN NULL ELSE round(v_width_mm, 2) END,
    height_mm = CASE WHEN v_height_mm IS NULL THEN NULL ELSE round(v_height_mm, 2) END,
    depth_mm = CASE WHEN v_depth_mm IS NULL THEN NULL ELSE round(v_depth_mm, 2) END,
    material = trim(v_material),
    color = coalesce(trim(v_color), ''),
    finish = coalesce(trim(v_finish), ''),
    quantity = v_quantity,
    notes = coalesce(trim(v_notes), ''),
    active_revision_number = v_next_rev
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_actor,
    'draft_updated',
    jsonb_build_object(
      'revision_number', v_next_rev,
      'superseded_revision_number', v_superseded_rev,
      'changed_fields', to_jsonb(v_changed_fields),
      'summary', v_summary
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'revision', to_jsonb(v_revision),
    'superseded_revision_number', v_superseded_rev,
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- D. Manage Customer Approval Token Hash (create / regenerate / revoke)
CREATE OR REPLACE FUNCTION public.rpc_set_approval_token(
  p_order_id uuid,
  p_token_hash text,
  p_revision_number integer,
  p_actor text DEFAULT 'operator',
  p_action text DEFAULT 'create'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_pending_rev integer;
  v_audit public.audit_logs;
  v_actor text := coalesce(nullif(trim(p_actor), ''), 'operator');
  v_audit_action text;
BEGIN
  v_order := public.fn_lock_order(p_order_id::text);

  IF p_action = 'revoke' THEN
    UPDATE public.orders
    SET
      approval_token_hash = NULL,
      approval_token_revision = NULL,
      approval_token_created_at = NULL
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    INSERT INTO public.audit_logs (order_id, actor, action, details_json)
    VALUES (
      v_order.id,
      v_actor,
      'approval_link_revoked',
      jsonb_build_object('order_code', v_order.order_code)
    )
    RETURNING * INTO v_audit;

    RETURN jsonb_build_object(
      'order', public.fn_sanitize_order(v_order),
      'audit_log', to_jsonb(v_audit)
    );
  END IF;

  IF p_token_hash IS NULL OR char_length(trim(p_token_hash)) < 32 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid token hash is required.' USING ERRCODE = 'P0001';
  END IF;

  SELECT revision_number INTO v_pending_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id AND status = 'Proposed'
  ORDER BY revision_number DESC
  LIMIT 1;

  IF v_pending_rev IS NULL THEN
    RAISE EXCEPTION 'NO_PENDING_PROPOSAL: An approval link can only be issued when a pending revision proposal exists.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_revision_number IS NOT NULL AND p_revision_number <> v_pending_rev THEN
    RAISE EXCEPTION 'STALE_REVISION: Approval link must target the latest pending revision (%).', v_pending_rev
      USING ERRCODE = 'P0001';
  END IF;

  v_audit_action := CASE
    WHEN v_order.approval_token_hash IS NOT NULL OR p_action = 'regenerate' THEN 'approval_link_regenerated'
    ELSE 'approval_link_generated'
  END;

  UPDATE public.orders
  SET
    approval_token_hash = trim(p_token_hash),
    approval_token_revision = v_pending_rev,
    approval_token_created_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_actor,
    v_audit_action,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'revision_number', v_pending_rev
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- E. Approve Revision (Atomic validation of token hash, order, and latest pending revision)
CREATE OR REPLACE FUNCTION public.rpc_approve_revision(
  p_order_identifier text,
  p_revision_number integer,
  p_token_hash text,
  p_reviewer_name text DEFAULT NULL,
  p_review_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_target_rev public.order_revisions;
  v_latest_pending public.order_revisions;
  v_spec jsonb;
  v_reviewer text := coalesce(nullif(trim(p_reviewer_name), ''), 'Customer Reviewer');
  v_note text := nullif(trim(p_review_note), '');
  v_audit public.audit_logs;
BEGIN
  v_order := public.fn_lock_order(p_order_identifier);

  IF p_token_hash IS NULL OR v_order.approval_token_hash IS NULL
     OR trim(p_token_hash) <> v_order.approval_token_hash THEN
    RAISE EXCEPTION 'INVALID_TOKEN: Approval token is invalid or has been revoked.' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.approval_token_revision IS NOT NULL AND v_order.approval_token_revision <> p_revision_number THEN
    RAISE EXCEPTION 'STALE_TOKEN: This approval token was issued for Revision %, not Revision %.',
      v_order.approval_token_revision, p_revision_number
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_target_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id AND revision_number = p_revision_number;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REVISION_NOT_FOUND: Revision % does not exist on order %.', p_revision_number, v_order.order_code
      USING ERRCODE = 'P0001';
  END IF;

  IF v_target_rev.status <> 'Proposed' THEN
    RAISE EXCEPTION 'REVISION_NOT_PENDING: Revision % has status "%" and cannot be approved.',
      p_revision_number, v_target_rev.status
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_latest_pending
  FROM public.order_revisions
  WHERE order_id = v_order.id AND status = 'Proposed'
  ORDER BY revision_number DESC
  LIMIT 1;

  IF v_latest_pending.revision_number <> p_revision_number THEN
    RAISE EXCEPTION 'STALE_REVISION: Only the latest pending revision (%) can be approved.',
      v_latest_pending.revision_number
      USING ERRCODE = 'P0001';
  END IF;

  v_spec := v_target_rev.spec_snapshot_json;

  UPDATE public.order_revisions
  SET
    status = 'Approved',
    reviewed_by = v_reviewer,
    review_note = v_note,
    reviewed_at = now()
  WHERE id = v_target_rev.id
  RETURNING * INTO v_target_rev;

  UPDATE public.orders
  SET
    title = v_spec ->> 'title',
    customer_name = v_spec ->> 'customer_name',
    width_mm = CASE WHEN v_spec -> 'width_mm' = 'null'::jsonb THEN NULL ELSE (v_spec ->> 'width_mm')::numeric END,
    height_mm = CASE WHEN v_spec -> 'height_mm' = 'null'::jsonb THEN NULL ELSE (v_spec ->> 'height_mm')::numeric END,
    depth_mm = CASE WHEN v_spec -> 'depth_mm' = 'null'::jsonb THEN NULL ELSE (v_spec ->> 'depth_mm')::numeric END,
    material = v_spec ->> 'material',
    color = coalesce(v_spec ->> 'color', ''),
    finish = coalesce(v_spec ->> 'finish', ''),
    quantity = (v_spec ->> 'quantity')::integer,
    notes = coalesce(v_spec ->> 'notes', ''),
    active_revision_number = p_revision_number,
    approved_revision_number = p_revision_number,
    status = 'Approved'
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_reviewer,
    'revision_approved',
    jsonb_build_object(
      'order_code', v_order.order_code,
      'revision_number', p_revision_number,
      'reviewer_name', v_reviewer,
      'review_note', v_note
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'revision', to_jsonb(v_target_rev),
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- F. Request Changes (Rejects pending proposal, returns order to Approved if prior approved rev exists else Draft)
CREATE OR REPLACE FUNCTION public.rpc_request_changes(
  p_order_identifier text,
  p_revision_number integer,
  p_token_hash text,
  p_reviewer_name text DEFAULT NULL,
  p_review_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_target_rev public.order_revisions;
  v_next_status text;
  v_reviewer text := coalesce(nullif(trim(p_reviewer_name), ''), 'Customer Reviewer');
  v_note text := nullif(trim(p_review_note), '');
  v_audit public.audit_logs;
BEGIN
  v_order := public.fn_lock_order(p_order_identifier);

  IF p_token_hash IS NULL OR v_order.approval_token_hash IS NULL
     OR trim(p_token_hash) <> v_order.approval_token_hash THEN
    RAISE EXCEPTION 'INVALID_TOKEN: Approval token is invalid or has been revoked.' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.approval_token_revision IS NOT NULL AND v_order.approval_token_revision <> p_revision_number THEN
    RAISE EXCEPTION 'STALE_TOKEN: This approval token was issued for Revision %, not Revision %.',
      v_order.approval_token_revision, p_revision_number
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_target_rev
  FROM public.order_revisions
  WHERE order_id = v_order.id AND revision_number = p_revision_number;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REVISION_NOT_FOUND: Revision % does not exist on order %.', p_revision_number, v_order.order_code
      USING ERRCODE = 'P0001';
  END IF;

  IF v_target_rev.status <> 'Proposed' THEN
    RAISE EXCEPTION 'REVISION_NOT_PENDING: Revision % has status "%" and cannot be rejected.',
      p_revision_number, v_target_rev.status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.order_revisions
  SET
    status = 'Rejected',
    reviewed_by = v_reviewer,
    review_note = v_note,
    reviewed_at = now()
  WHERE id = v_target_rev.id
  RETURNING * INTO v_target_rev;

  v_next_status := CASE
    WHEN v_order.approved_revision_number IS NOT NULL THEN 'Approved'
    ELSE 'Draft'
  END;

  UPDATE public.orders
  SET status = v_next_status
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_reviewer,
    'changes_requested',
    jsonb_build_object(
      'order_code', v_order.order_code,
      'revision_number', p_revision_number,
      'returned_to_status', v_next_status,
      'reviewer_name', v_reviewer,
      'review_note', v_note
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'revision', to_jsonb(v_target_rev),
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- G. Mark Ready for Production (Strict server/DB-enforced production gating)
CREATE OR REPLACE FUNCTION public.rpc_mark_ready_for_production(
  p_order_id uuid,
  p_actor text DEFAULT 'operator'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_pending_count integer;
  v_actor text := coalesce(nullif(trim(p_actor), ''), 'operator');
  v_audit public.audit_logs;
BEGIN
  v_order := public.fn_lock_order(p_order_id::text);

  IF v_order.status = 'Ready for Production' THEN
    RAISE EXCEPTION 'ALREADY_IN_PRODUCTION: Order % is already marked Ready for Production.', v_order.order_code
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_pending_count
  FROM public.order_revisions
  WHERE order_id = v_order.id AND status = 'Proposed';

  IF v_pending_count > 0 THEN
    RAISE EXCEPTION 'PRODUCTION_BLOCKED: Cannot mark Ready for Production while a pending revision proposal exists.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.status <> 'Approved' THEN
    RAISE EXCEPTION 'PRODUCTION_BLOCKED: Order status is "%". Only an Approved order can enter production.', v_order.status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.approved_revision_number IS NULL OR v_order.approved_revision_number <> v_order.active_revision_number THEN
    RAISE EXCEPTION 'PRODUCTION_BLOCKED: Active revision (%) does not match approved revision (%).',
      v_order.active_revision_number, coalesce(v_order.approved_revision_number::text, 'none')
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.orders
  SET status = 'Ready for Production'
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (order_id, actor, action, details_json)
  VALUES (
    v_order.id,
    v_actor,
    'marked_ready_for_production',
    jsonb_build_object(
      'order_code', v_order.order_code,
      'approved_revision_number', v_order.approved_revision_number
    )
  )
  RETURNING * INTO v_audit;

  RETURN jsonb_build_object(
    'order', public.fn_sanitize_order(v_order),
    'audit_log', to_jsonb(v_audit)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY & PERMISSIONS
-- -----------------------------------------------------------------------------

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Block direct anonymous access to all tables
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_revisions FROM anon;
REVOKE ALL ON public.audit_logs FROM anon;

-- Authenticated operators may only SELECT demo orders (never raw token hashes or direct writes)
REVOKE ALL ON public.orders FROM authenticated;
REVOKE ALL ON public.order_revisions FROM authenticated;
REVOKE ALL ON public.audit_logs FROM authenticated;

GRANT SELECT (
  id, order_code, customer_name, title, status,
  width_mm, height_mm, depth_mm, material, color, finish,
  quantity, notes, active_revision_number, approved_revision_number,
  approval_token_revision, approval_token_created_at,
  is_demo, created_at, updated_at
) ON public.orders TO authenticated;
GRANT SELECT ON public.order_revisions TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

DROP POLICY IF EXISTS orders_auth_select_demo ON public.orders;
CREATE POLICY orders_auth_select_demo
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (is_demo = true);

DROP POLICY IF EXISTS revisions_auth_select_demo ON public.order_revisions;
CREATE POLICY revisions_auth_select_demo
  ON public.order_revisions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_revisions.order_id AND o.is_demo = true
    )
  );

DROP POLICY IF EXISTS audit_auth_select_demo ON public.audit_logs;
CREATE POLICY audit_auth_select_demo
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = audit_logs.order_id AND o.is_demo = true
    )
  );

-- Restrict state-changing RPC execution to server-side service_role only
REVOKE ALL ON FUNCTION public.rpc_create_work_order(text, text, numeric, numeric, numeric, text, text, text, integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_propose_revision(text, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_save_order_edit(uuid, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_set_approval_token(uuid, text, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_approve_revision(text, integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_request_changes(text, integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_mark_ready_for_production(uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_create_work_order(text, text, numeric, numeric, numeric, text, text, text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_propose_revision(text, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_save_order_edit(uuid, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_set_approval_token(uuid, text, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_approve_revision(text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_request_changes(text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_mark_ready_for_production(uuid, text) TO service_role;
