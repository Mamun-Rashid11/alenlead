-- Create audit_pagespeed table to store PageSpeed Insights results
-- Stores both mobile and desktop performance data

CREATE TABLE IF NOT EXISTS public.audit_pagespeed (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  audit_id UUID NOT NULL REFERENCES public.audits(id) ON DELETE CASCADE,
  strategy TEXT NOT NULL CHECK (strategy IN ('mobile', 'desktop')),
  
  -- Lighthouse scores (0-100)
  performance_score INTEGER CHECK (performance_score >= 0 AND performance_score <= 100),
  accessibility_score INTEGER CHECK (accessibility_score >= 0 AND accessibility_score <= 100),
  best_practices_score INTEGER CHECK (best_practices_score >= 0 AND best_practices_score <= 100),
  seo_score INTEGER CHECK (seo_score >= 0 AND seo_score <= 100),
  
  -- Core Web Vitals
  lcp_ms FLOAT, -- Largest Contentful Paint (milliseconds)
  cls FLOAT,    -- Cumulative Layout Shift (dimensionless)
  inp_ms FLOAT, -- Interaction to Next Paint (milliseconds)
  
  -- Store full API response for future analysis
  raw_json JSONB,
  
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  
  -- Ensure only one record per audit per strategy
  UNIQUE(audit_id, strategy)
);

-- Create index on audit_id for faster joins
CREATE INDEX IF NOT EXISTS idx_audit_pagespeed_audit_id ON public.audit_pagespeed(audit_id);

-- Enable Row Level Security
ALTER TABLE public.audit_pagespeed ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view pagespeed data for their own audits
CREATE POLICY "Users can view own pagespeed data"
  ON public.audit_pagespeed
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.audits
      WHERE audits.id = audit_pagespeed.audit_id
      AND audits.user_id = auth.uid()
    )
  );

-- Policy: Service role can insert pagespeed data (for worker)
CREATE POLICY "Service role can insert pagespeed data"
  ON public.audit_pagespeed
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');
