-- Create audits table to track website audit jobs
-- This table stores the lifecycle of each audit request

CREATE TABLE IF NOT EXISTS public.audits (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'success', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

-- Create index on lead_id for faster lookups
CREATE INDEX IF NOT EXISTS idx_audits_lead_id ON public.audits(lead_id);

-- Create index on user_id for rate limiting queries
CREATE INDEX IF NOT EXISTS idx_audits_user_id ON public.audits(user_id);

-- Create index on status for worker queries
CREATE INDEX IF NOT EXISTS idx_audits_status ON public.audits(status);

-- Create composite index for deduplication queries (domain + recent audits)
CREATE INDEX IF NOT EXISTS idx_audits_finished_at ON public.audits(finished_at DESC) WHERE status = 'success';

-- Enable Row Level Security
ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;

-- Policy: Users can only see their own audits
CREATE POLICY "Users can view own audits"
  ON public.audits
  FOR SELECT
  USING (auth.uid() = user_id);

-- Policy: Users can only create audits for their own leads
CREATE POLICY "Users can create own audits"
  ON public.audits
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id AND
    EXISTS (
      SELECT 1 FROM public.leads
      WHERE leads.id = audits.lead_id
      AND leads.user_id = auth.uid()
    )
  );

-- Policy: System (service_role) can update any audit (for worker)
CREATE POLICY "Service role can update audits"
  ON public.audits
  FOR UPDATE
  USING (auth.role() = 'service_role');

-- Add user_id column to leads table if it doesn't exist
-- This is required for the audit ownership checks
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
    AND table_name = 'leads'
    AND column_name = 'user_id'
  ) THEN
    ALTER TABLE public.leads ADD COLUMN user_id UUID REFERENCES auth.users(id);
    
    -- Create index for performance
    CREATE INDEX idx_leads_user_id ON public.leads(user_id);
  END IF;
END $$;
