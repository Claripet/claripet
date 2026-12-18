# Supabase Migrations

Run every file in this folder in your Supabase project's **SQL Editor**, in
number order. There is no migration table: the header of each file says what it
does and whether it has to run before or after the code is deployed.

## After seeding: create an admin

1. Supabase Dashboard → **Authentication → Users → Add user**
2. Copy the user's UUID
3. Run in SQL Editor:

```sql
UPDATE profiles SET role = 'admin' WHERE id = '<paste-uuid-here>';
```

See `../../BACKEND_SETUP.md` for the full guide.
