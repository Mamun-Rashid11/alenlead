-- Create audit_onpage_advanced table
CREATE TABLE IF NOT EXISTS public.audit_onpage_advanced (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    audit_id UUID NOT NULL REFERENCES public.audits(id) ON DELETE CASCADE,
    duplicate_title INTEGER,
    duplicate_description INTEGER,
    duplicate_content INTEGER,
    broken_links INTEGER,
    broken_resources INTEGER,
    non_indexable INTEGER,
    size_issues INTEGER,
    raw_json JSONB, -- Store full result for detailed reporting if needed
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    UNIQUE(audit_id)
);

-- Enable RLS
ALTER TABLE public.audit_onpage_advanced ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Users can view own advanced onpage data"
  ON public.audit_onpage_advanced FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.audits WHERE audits.id = audit_onpage_advanced.audit_id AND audits.user_id = auth.uid()));

CREATE POLICY "Service role can insert advanced onpage data"
  ON public.audit_onpage_advanced FOR INSERT
  WITH CHECK (auth.role() = 'service_role');
