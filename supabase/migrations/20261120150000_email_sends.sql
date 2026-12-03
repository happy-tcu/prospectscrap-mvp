-- Audit log of outbound emails sent to contacts via Resend
create table if not exists public.email_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  to_address text not null,
  subject text not null,
  resend_id text,
  created_at timestamptz not null default now()
);

create index if not exists email_sends_user_idx on public.email_sends(user_id, created_at desc);
create index if not exists email_sends_contact_idx on public.email_sends(contact_id, created_at desc);

alter table public.email_sends enable row level security;

drop policy if exists "email_sends_select_own" on public.email_sends;
create policy "email_sends_select_own" on public.email_sends
  for select using (auth.uid() = user_id);

-- Inserts only via service role from the edge function; no client insert policy needed.
