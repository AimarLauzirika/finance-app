-- Run once in the Supabase SQL Editor.
-- Creates private invoice storage, its metadata table, and account links.

CREATE TABLE IF NOT EXISTS public.purchase_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_path text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.purchase_invoices ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.purchase_invoices TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read purchase invoices"
  ON public.purchase_invoices;
CREATE POLICY "Authenticated users can read purchase invoices"
  ON public.purchase_invoices
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can create purchase invoices"
  ON public.purchase_invoices;
CREATE POLICY "Authenticated users can create purchase invoices"
  ON public.purchase_invoices
  FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update purchase invoices"
  ON public.purchase_invoices;
CREATE POLICY "Authenticated users can update purchase invoices"
  ON public.purchase_invoices
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can delete purchase invoices"
  ON public.purchase_invoices;
CREATE POLICY "Authenticated users can delete purchase invoices"
  ON public.purchase_invoices
  FOR DELETE TO authenticated
  USING (true);

INSERT INTO storage.buckets (id, name, public)
VALUES ('purchase-invoices', 'purchase-invoices', false)
ON CONFLICT (id) DO UPDATE
SET public = false;

DROP POLICY IF EXISTS "Authenticated users can read purchase invoice files"
  ON storage.objects;
CREATE POLICY "Authenticated users can read purchase invoice files"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'purchase-invoices');

DROP POLICY IF EXISTS "Authenticated users can upload purchase invoice files"
  ON storage.objects;
CREATE POLICY "Authenticated users can upload purchase invoice files"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'purchase-invoices');

DROP POLICY IF EXISTS "Authenticated users can update purchase invoice files"
  ON storage.objects;
CREATE POLICY "Authenticated users can update purchase invoice files"
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'purchase-invoices')
  WITH CHECK (bucket_id = 'purchase-invoices');

DROP POLICY IF EXISTS "Authenticated users can delete purchase invoice files"
  ON storage.objects;
CREATE POLICY "Authenticated users can delete purchase invoice files"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'purchase-invoices');

ALTER TABLE public.my_accounts
  ADD COLUMN IF NOT EXISTS invoice_id uuid
    REFERENCES public.purchase_invoices(id) ON DELETE SET NULL;

-- Existing accounts remain exempt. New account records are tracked by default.
ALTER TABLE public.my_accounts
  ADD COLUMN IF NOT EXISTS receipt_required boolean NOT NULL DEFAULT false;

ALTER TABLE public.my_accounts
  ALTER COLUMN receipt_required SET DEFAULT true;
