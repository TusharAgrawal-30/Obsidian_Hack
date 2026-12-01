-- HunarPass tables. Each record is one JSON document; the server reads and writes them with the service key.
create table if not exists organisations (id text primary key, doc jsonb not null, created_at timestamptz not null default now());
create table if not exists members (id text primary key, doc jsonb not null, created_at timestamptz not null default now());
create table if not exists sessions (id text primary key, doc jsonb not null, created_at timestamptz not null default now());
create table if not exists assessments (id text primary key, doc jsonb not null, created_at timestamptz not null default now());
create table if not exists credentials (id text primary key, doc jsonb not null, created_at timestamptz not null default now());
create table if not exists requests (id text primary key, doc jsonb not null, created_at timestamptz not null default now());

create unique index if not exists members_email on members ((doc->>'email'));
create index if not exists organisations_name on organisations ((doc->>'name'));
create index if not exists assessments_sha256 on assessments ((doc->>'sha256'));
create index if not exists assessments_rubric on assessments ((doc->>'rubricId'), (doc->>'createdAt'));
create index if not exists assessments_org on assessments ((doc->>'orgId'));
create index if not exists credentials_org on credentials ((doc->>'orgId'));
create index if not exists requests_employer on requests ((doc->>'employerId'));
create index if not exists requests_agency on requests ((doc->>'agencyId'));

-- No policies: the public anon key can read or write nothing. Only the server's service key gets through.
alter table organisations enable row level security;
alter table members enable row level security;
alter table sessions enable row level security;
alter table assessments enable row level security;
alter table credentials enable row level security;
alter table requests enable row level security;

-- Private bucket for videos and frames; the server hands out short-lived signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['video/webm', 'video/mp4', 'video/quicktime', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
