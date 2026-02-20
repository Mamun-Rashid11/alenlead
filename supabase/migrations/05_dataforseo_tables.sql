-- Create audit_offpage table
CREATE TABLE IF NOT EXISTS public.audit_offpage (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    audit_id UUID NOT NULL REFERENCES public.audits(id) ON DELETE CASCADE,
    domain_rank INTEGER,
    backlinks_count INTEGER,
    referring_domains_count INTEGER,
    organic_traffic INTEGER,
    top_keywords JSONB, -- Array of { keyword, rank, volume }
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    UNIQUE(audit_id)
);

-- Create audit_ai table
CREATE TABLE IF NOT EXISTS public.audit_ai (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    audit_id UUID NOT NULL REFERENCES public.audits(id) ON DELETE CASCADE,
    analysis_result TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    UNIQUE(audit_id)
);

-- Add options to audits table
ALTER TABLE public.audits 
ADD COLUMN IF NOT EXISTS options JSONB DEFAULT '{}'::jsonb;

-- Enable RLS
ALTER TABLE public.audit_offpage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_ai ENABLE ROW LEVEL SECURITY;

-- RLS Policies for audit_offpage
CREATE POLICY "Users can view own offpage data"
  ON public.audit_offpage FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.audits WHERE audits.id = audit_offpage.audit_id AND audits.user_id = auth.uid()));

CREATE POLICY "Service role can insert offpage data"
  ON public.audit_offpage FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

-- RLS Policies for audit_ai
CREATE POLICY "Users can view own ai data"
  ON public.audit_ai FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.audits WHERE audits.id = audit_ai.audit_id AND audits.user_id = auth.uid()));

CREATE POLICY "Service role can insert ai data"
  ON public.audit_ai FOR INSERT
  WITH CHECK (auth.role() = 'service_role');
