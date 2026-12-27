import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Propagate token refresh to both the page render and the next request.
// Page and API authorization independently verify the user with Auth.
export async function proxy(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const login = () => NextResponse.redirect(new URL("/login", req.url));
  if (
    !url ||
    !key ||
    !req.cookies.getAll().some((c) => c.name.startsWith("sb-"))
  )
    return login();
  let response = NextResponse.next({ request: req });
  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(cookies) {
        for (const c of cookies) req.cookies.set(c.name, c.value);
        response = NextResponse.next({ request: req });
        for (const c of cookies)
          response.cookies.set(c.name, c.value, {
            ...c.options,
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.APP_URL?.startsWith("https"),
          });
      },
    },
  });
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user || user.id !== process.env.ADMIN_USER_ID) return login();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = { matcher: ["/", "/master", "/history/:path*"] };
