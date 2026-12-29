import { NextResponse, type NextRequest } from "next/server";

/**
 * Where invite links from reminders land. Clerk adds the ticket and says what the
 * person needs to do, and its sign-in and sign-up pages redeem the ticket. Anyone
 * already signed in has joined by now and goes straight to the app.
 */
export function GET(request: NextRequest) {
  const url = request.nextUrl.clone();
  const status = url.searchParams.get("__clerk_status");
  if (status === "sign_up") url.pathname = "/sign-up";
  else if (status === "sign_in") url.pathname = "/sign-in";
  else {
    url.pathname = "/";
    url.searchParams.delete("__clerk_ticket");
    url.searchParams.delete("__clerk_status");
  }
  return NextResponse.redirect(url);
}
