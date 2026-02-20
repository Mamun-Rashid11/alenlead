-- Create a table to store search history
create table public.search_history (
  id uuid default gen_random_uuid() primary key,
  created_at timestamptz default now(),
  keyword text not null,
  location text not null,
  result_count int default 0
);

-- Enable Row Level Security (RLS) is good practice, 
-- but for this simple internal tool we can allow public insert/select for now 
-- or restrict if you have authentication setup. 
-- Assuming "service_role" or public anon access is okay for this demo tool.
alter table public.search_history enable row level security;

-- Policy to allow anyone (anon) to insert and select for this "local tool" usage
create policy "Allow public access"
  on public.search_history
  for all
  using (true)
  with check (true);
