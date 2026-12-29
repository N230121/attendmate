# AttendMate — Supabase Setup Guide

Follow these steps to configure your Supabase project for AttendMate.

---

## 1. Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in.
2. Click **New Project**.
3. Choose an organization, set a project name (e.g., `attendmate`), set a database password, and select a region.
4. Wait for the project to finish provisioning.

---

## 2. Get Your API Keys

1. Go to **Settings → API** in your Supabase dashboard.
2. Copy:
   - **Project URL** → this is your `VITE_SUPABASE_URL`
   - **anon / public key** → this is your `VITE_SUPABASE_ANON_KEY`
3. Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
```

---

## 3. Run the Database Schema

Go to **SQL Editor** in Supabase dashboard and run the following:

### 3a. Create Tables

```sql
-- Faculty profile (auto-created on first login via trigger)
create table faculty (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text,
  onboarded boolean default false,
  created_at timestamptz default now()
);

-- Master list of sections
create table sections (
  id uuid primary key default gen_random_uuid(),
  year text not null check (year in ('E1','E2','E3','E4')),
  semester int not null check (semester in (1,2)),
  section_name text not null,
  unique (year, semester, section_name)
);

-- Faculty-to-section-subject assignments (many-to-many)
create table faculty_assignments (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid references faculty(id) on delete cascade,
  section_id uuid references sections(id) on delete cascade,
  subject_name text not null,
  created_at timestamptz default now(),
  unique (faculty_id, section_id, subject_name)
);

-- Student roster per section (uploaded via Excel)
create table students (
  id uuid primary key default gen_random_uuid(),
  section_id uuid references sections(id) on delete cascade,
  roll_number text not null,
  student_id text not null,
  full_name text not null,
  unique (section_id, roll_number)
);

-- One attendance session = one faculty + subject + section + date + type
create table attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid references faculty(id) on delete cascade,
  section_id uuid references sections(id) on delete cascade,
  subject_name text not null,
  session_date date not null,
  session_type text default 'class' check (session_type in ('class','lab')),
  created_at timestamptz default now(),
  unique (faculty_id, section_id, subject_name, session_date, session_type)
);

-- Per-student attendance record within a session (hours: 0=absent, 1 for class, 1..3 for lab)
create table attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references attendance_sessions(id) on delete cascade,
  student_id uuid references students(id) on delete cascade,
  status text not null default 'absent' check (status in ('present','absent')),
  hours int not null default 1 check (hours in (0, 1, 2, 3)),
  unique (session_id, student_id)
);
```

*(If your `attendance_records` table already exists, run this one-time migration in Supabase SQL Editor to store variable Lab hours `1 / 2 / 3`:)*

```sql
alter table attendance_records
  add column if not exists hours int not null default 1
  check (hours in (0, 1, 2, 3));
```

### 3b. Create Auto-Profile Trigger (Locked to Authorized Users)

This automatically creates a `faculty` row when `vasuch9959@rguktn.ac.in` or `n230121@rguktn.ac.in` signs up and blocks any other email at the database level:

```sql
-- Function to handle new user signup (restricted to authorized users)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) not in ('vasuch9959@rguktn.ac.in', 'n230121@rguktn.ac.in') then
    raise exception 'Unauthorized email: %', new.email;
  end if;

  insert into public.faculty (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Trigger on auth.users insert
create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
```

### 3c. Enable Row Level Security

```sql
-- Enable RLS on all tables
alter table faculty enable row level security;
alter table sections enable row level security;
alter table faculty_assignments enable row level security;
alter table students enable row level security;
alter table attendance_sessions enable row level security;
alter table attendance_records enable row level security;

-- ============================================
-- FACULTY: users can only read/insert/update their own row
-- ============================================
create policy "Faculty can view own profile"
  on faculty for select
  using (id = auth.uid());

drop policy if exists "Faculty can insert own profile" on faculty;
create policy "Faculty can insert own profile"
  on faculty for insert
  with check (id = auth.uid() and lower(email) in ('vasuch9959@rguktn.ac.in', 'n230121@rguktn.ac.in'));

create policy "Faculty can update own profile"
  on faculty for update
  using (id = auth.uid());

-- ============================================
-- SECTIONS: any authenticated user can read; insert allowed for creating new sections
-- ============================================
create policy "Authenticated users can view sections"
  on sections for select
  to authenticated
  using (true);

create policy "Authenticated users can insert sections"
  on sections for insert
  to authenticated
  with check (true);

-- ============================================
-- FACULTY_ASSIGNMENTS: faculty can manage their own assignments
-- ============================================
create policy "Faculty can view own assignments"
  on faculty_assignments for select
  using (faculty_id = auth.uid());

create policy "Faculty can insert own assignments"
  on faculty_assignments for insert
  with check (faculty_id = auth.uid());

create policy "Faculty can delete own assignments"
  on faculty_assignments for delete
  using (faculty_id = auth.uid());

-- ============================================
-- STUDENTS: any authenticated user can read; assigned faculty can write
-- ============================================
create policy "Authenticated users can view students"
  on students for select
  to authenticated
  using (true);

create policy "Assigned faculty can insert students"
  on students for insert
  to authenticated
  with check (
    exists (
      select 1 from faculty_assignments
      where faculty_assignments.section_id = students.section_id
        and faculty_assignments.faculty_id = auth.uid()
    )
  );

create policy "Assigned faculty can update students"
  on students for update
  to authenticated
  using (
    exists (
      select 1 from faculty_assignments
      where faculty_assignments.section_id = students.section_id
        and faculty_assignments.faculty_id = auth.uid()
    )
  );

create policy "Assigned faculty can delete students"
  on students for delete
  to authenticated
  using (
    exists (
      select 1 from faculty_assignments
      where faculty_assignments.section_id = students.section_id
        and faculty_assignments.faculty_id = auth.uid()
    )
  );

-- ============================================
-- ATTENDANCE_SESSIONS: faculty can manage their own sessions
-- ============================================
create policy "Faculty can view own sessions"
  on attendance_sessions for select
  using (faculty_id = auth.uid());

create policy "Faculty can insert own sessions"
  on attendance_sessions for insert
  with check (faculty_id = auth.uid());

create policy "Faculty can update own sessions"
  on attendance_sessions for update
  using (faculty_id = auth.uid());

-- ============================================
-- ATTENDANCE_RECORDS: faculty can manage records in their sessions
-- ============================================
create policy "Faculty can view own session records"
  on attendance_records for select
  using (
    exists (
      select 1 from attendance_sessions
      where attendance_sessions.id = attendance_records.session_id
        and attendance_sessions.faculty_id = auth.uid()
    )
  );

create policy "Faculty can insert records in own sessions"
  on attendance_records for insert
  with check (
    exists (
      select 1 from attendance_sessions
      where attendance_sessions.id = attendance_records.session_id
        and attendance_sessions.faculty_id = auth.uid()
    )
  );

create policy "Faculty can update records in own sessions"
  on attendance_records for update
  using (
    exists (
      select 1 from attendance_sessions
      where attendance_sessions.id = attendance_records.session_id
        and attendance_sessions.faculty_id = auth.uid()
    )
  );
```

---

## 4. Configure Google OAuth

1. Go to **Authentication → Providers** in Supabase dashboard.
2. Enable **Google** provider.
3. Set up Google OAuth credentials:
   - Go to [Google Cloud Console](https://console.cloud.google.com/)
   - Create a new project (or use existing)
   - Go to **APIs & Services → Credentials**
   - Create **OAuth 2.0 Client ID** (Web application)
   - Add authorized redirect URI: `https://your-project-id.supabase.co/auth/v1/callback`
   - Copy the **Client ID** and **Client Secret** back into Supabase Google provider settings.
4. **Restrict email domain** (optional but recommended):
   - In Supabase **Authentication → Settings**, you can add allowed email domains to restrict signups.
   - Alternatively, the trigger function can be modified to reject non-matching domains.

---

## 5. Set the Site URL

1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to your deployed app URL:
   - Local dev: `http://localhost:5173`
   - Production: `https://vasu-rguktn.github.io/attendmate`
3. Add both URLs to **Redirect URLs** list.

---

## 6. GitHub Secrets & Optional Google Sheets Env Vars

In your GitHub repo settings (**Settings → Secrets and variables → Actions**), add:

- `VITE_SUPABASE_URL` — your Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — your Supabase anon/public key
- `VITE_GOOGLE_SHEET_ID` — *(optional)* default Google Spreadsheet ID for attendance logs
- `VITE_GOOGLE_SHEETS_WEBHOOK_URL` — *(optional)* Google Apps Script Web App URL fallback

These are injected at build time by the GitHub Actions workflow.

---

## 7. Google Sheets Auto-Sync Setup (OAuth + Apps Script Fallback)

AttendMate automatically uploads daily date-wise row logs (`Date | Subject | Section | Year | Semester | Session Type | Roll No | Student ID | Student Name | Status | Marked At`) whenever attendance is submitted:

### Option A: Direct Google Sheets API (Primary via Google OAuth)
1. In [Google Cloud Console](https://console.cloud.google.com/), select your OAuth project and enable:
   - **Google Sheets API**
   - **Google Drive API**
2. Under **OAuth consent screen → Scopes**, add:
   - `https://www.googleapis.com/auth/spreadsheets`
   - `https://www.googleapis.com/auth/drive.file`
3. Add both `vasuch9959@rguktn.ac.in` and `n230121@rguktn.ac.in` under **Test Users** if the OAuth consent screen is in Testing mode.
4. On sign-in, AttendMate automatically creates `"AttendMate — Daily Attendance Log"` in Google Drive (or writes to the Spreadsheet ID configured in **Google Sheets Sync** settings).

### Option B: Google Apps Script Webhook (Fallback / Token-Free)
1. Open your target Google Sheet → **Extensions → Apps Script**.
2. Paste the Web App code from AttendMate's **Google Sheets Sync** modal (`APPS_SCRIPT_TEMPLATE` in `src/lib/googleSheets.js`).
3. Click **Deploy → New deployment → Web app**, execute as **Me**, access **Anyone**, and paste the `/exec` URL into AttendMate's **Google Sheets Sync** settings (or `VITE_GOOGLE_SHEETS_WEBHOOK_URL`).

---

## 8. Role-Play Marks Table (Optional for Database Sync)

To enable persistent database synchronization across multiple devices for Role-Play evaluation marks:

```sql
create table if not exists roleplay_marks (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid references faculty(id) on delete cascade,
  section_id uuid references sections(id) on delete cascade,
  student_id uuid references students(id) on delete cascade,
  roll_number text not null,
  activity_title text not null,
  marks_obtained numeric(5,2),
  max_marks numeric(5,2) default 20,
  remarks text default '',
  evaluation_date date default current_date,
  created_at timestamptz default now(),
  unique (section_id, student_id, activity_title)
);

alter table roleplay_marks enable row level security;

create policy "Faculty can view own roleplay marks"
  on roleplay_marks for select
  using (faculty_id = auth.uid());

create policy "Faculty can insert or update own roleplay marks"
  on roleplay_marks for insert
  with check (faculty_id = auth.uid());

create policy "Faculty can update own roleplay marks"
  on roleplay_marks for update
  using (faculty_id = auth.uid());
```