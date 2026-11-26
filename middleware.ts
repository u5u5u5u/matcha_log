import { NextResponse, type NextRequest } from "next/server";

// Early redirect only. The server layouts validate the signed cookie against D1.
export function middleware(request: NextRequest) {
  if (request.cookies.has("better-auth.session_token") ||
      request.cookies.has("__Secure-better-auth.session_token")) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/me/:path*", "/post/new", "/post/:id/edit"],
};
