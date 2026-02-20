-- Create lead_scores table to store computed opportunity scores
-- One score per lead, updated with each successful audit

CREATE TABLE IF NOT EXISTS public.lead_scores (
  lead_id UUID PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  last_audit_id UUID REFERENCES public.audits(id) ON DELETE SET NULL,
  
  -- Computed score (0-100)
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  
  -- Opportunity level derived from score
  -- Low score = High opportunity (poor website needs work)
  -- High score = Low opportunity (great website, less to improve)
  opportunity_level TEXT NOT NULL CHECK (opportunity_level IN ('high', 'medium', 'low')),
  
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Create index on lead_id (covered by primary key)
-- Create index on opportunity_level for filtering
CREATE INDEX IF NOT EXISTS idx_lead_scores_opportunity ON public.lead_scores(opportunity_level);

-- Create index on score for sorting
CREATE INDEX IF NOT EXISTS idx_lead_scores_score ON public.lead_scores(score);

-- Enable Row Level Security
ALTER TABLE public.lead_scores ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view scores for their own leads
CREATE POLICY "Users can view own lead scores"
  ON public.lead_scores
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.leads
      WHERE leads.id = lead_scores.lead_id
      AND leads.user_id = auth.uid()
    )
  );

-- Policy: Service role can insert/update scores (for worker)
CREATE POLICY "Service role can insert lead scores"
  ON public.lead_scores
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Service role can update lead scores"
  ON public.lead_scores
  FOR UPDATE
  USING (auth.role() = 'service_role');
