CREATE OR REPLACE FUNCTION tenant_user_names(ids text[]) RETURNS TABLE (id text, name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ select u.id::text, u.name from "user" u join "member" m on m.user_id = u.id where m.organization_id = nullif(current_setting('app.tenant_id', true), '')::uuid and u.id::text = any(ids) $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tenant_user_names(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tenant_user_names(text[]) TO app_user;
