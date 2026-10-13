import { createPepiniereAuthClient } from "@workspace/auth/client"

/** Same-origin client: talks to /api/auth on the current host. */
export const authClient = createPepiniereAuthClient()
