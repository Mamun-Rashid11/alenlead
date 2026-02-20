-- Create the 'leads' table to store actual lead data
create table public.leads (
  id uuid default gen_random_uuid() primary key,
  created_at timestamptz default now(),
  search_id uuid references public.search_history(id) on delete cascade,
  company_name text,
  phone_number text,
  email text,
  job_title text,
  city text,
  state text,
  full_address text,
  country text,
  domain text,
  url text,
  business_profile text,
  google_rate numeric,
  rating_count int,
  latitude numeric,
  longitude numeric,
  place_id text
);

-- Enable RLS
alter table public.leads enable row level security;

-- Policy to allow public access (for this tool)
create policy "Allow public access leads"
  on public.leads
  for all
  using (true)
  with check (true);
