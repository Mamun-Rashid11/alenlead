-- Create audit_onpage table to store SEO crawl results
-- Stores HTML metadata, SEO elements, and on-page analysis

CREATE TABLE IF NOT EXISTS public.audit_onpage (
  audit_id UUID PRIMARY KEY REFERENCES public.audits(id) ON DELETE CASCADE,
  
  -- Basic metadata
  url TEXT NOT NULL,
  title TEXT,
  meta_description TEXT,
  canonical TEXT,
  robots_meta TEXT,
  
  -- Heading structure
  h1_tags JSONB, -- Array of H1 content
  
  -- Image optimization
  images_missing_alt_count INTEGER DEFAULT 0,
  
  -- Link analysis
  internal_links_count INTEGER DEFAULT 0,
  external_links_count INTEGER DEFAULT 0,
  
  -- Schema.org structured data
  has_schema BOOLEAN DEFAULT FALSE,
  schema_types JSONB, -- Array of detected schema types (e.g., ["Organization", "WebSite"])
  
  -- Infrastructure checks
  has_sitemap BOOLEAN DEFAULT FALSE,
  has_robots_txt BOOLEAN DEFAULT FALSE,
  is_https BOOLEAN DEFAULT FALSE,
  
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Create index on audit_id (covered by primary key, but explicit for clarity)
-- No additional index needed since audit_id is the primary key

-- Enable Row Level Security
ALTER TABLE public.audit_onpage ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view onpage data for their own audits
CREATE POLICY "Users can view own onpage data"
  ON public.audit_onpage
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.audits
      WHERE audits.id = audit_onpage.audit_id
      AND audits.user_id = auth.uid()
    )
  );

-- Policy: Service role can insert/update onpage data (for worker)
CREATE POLICY "Service role can insert onpage data"
  ON public.audit_onpage
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Service role can update onpage data"
  ON public.audit_onpage
  FOR UPDATE
  USING (auth.role() = 'service_role');
