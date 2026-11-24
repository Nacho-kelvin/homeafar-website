-- Make the FIRST administrator. There is deliberately no public sign-up.
--
-- 1. Supabase Dashboard > Authentication > Users > "Add user" > "Create new user".
--    Enter their email and a strong password, tick "Auto Confirm User".
-- 2. Replace the email below with that address and run this in the SQL Editor.
--
-- Roles: 'super_admin' (everything, manages admin accounts), 'admin', 'editor' (content only).

insert into public.profiles (id, email, full_name, role)
select id, email, 'First administrator', 'super_admin'
from auth.users
where email = 'REPLACE-WITH-ADMIN-EMAIL@example.com'
on conflict (id) do update set role = 'super_admin', is_active = true;

-- Later, to add another person: create their Auth user the same way, then run the
-- same insert with their email and role 'admin' or 'editor'.
-- To remove access without deleting their account:
--   update public.profiles set is_active = false where email = 'person@example.com';
