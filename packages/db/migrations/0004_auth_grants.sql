-- Auth tables hold users, password hashes, sessions and memberships: never visible to app_user.
REVOKE ALL ON "user", "session", "account", "verification", "member", "invitation" FROM app_user;
