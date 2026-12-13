import { getAuth } from "@/lib/auth";

const publicEndpoints = new Set([
  "get-session", "sign-in/email", "sign-up/email", "sign-out",
  "request-password-reset", "reset-password",
]);

async function handle(request: Request) {
  const path = new URL(request.url).pathname.replace(/^\/api\/auth\//, "");
  if (!publicEndpoints.has(path)) return new Response(null, { status: 404 });
  const result = await (await getAuth()).handler(request);
  const response = new Response(result.body, result);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export { handle as GET, handle as POST };
