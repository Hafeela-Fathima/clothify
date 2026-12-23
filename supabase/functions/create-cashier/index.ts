// Clothify - Edge Function: create-cashier
//
// Lets the shop OWNER create a cashier login from inside Clothify.
// It runs on Supabase's servers. The service-role key is supplied by Supabase
// to this function (SUPABASE_SERVICE_ROLE_KEY) and never reaches the browser.
//
// What it does, in order:
//   1. Checks that the caller is signed in (their token is verified by Supabase Auth).
//   2. Checks in the database that the caller is an ACTIVE OWNER.
//   3. Checks the name, email and temporary password.
//   4. Creates the login (already confirmed, so no email is sent).
//   5. Makes sure the profile exists with role "cashier" (the role is NEVER taken
//      from the request, so this function can only create cashiers).
//   6. If step 5 fails, deletes the new login again so nothing half-made is left.
//
// The password is never logged or stored by this function.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string): Response {
  return reply(status, { code, error });
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return fail(405, "method_not_allowed", "Use POST.");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    console.error("[create-cashier] missing Supabase environment values");
    return fail(500, "server_error", "The server is not set up correctly.");
  }

  // 1. Who is calling?
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return fail(401, "unauthorized", "Please sign in again.");
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller?.user) {
    return fail(401, "unauthorized", "Please sign in again.");
  }

  // 2. Is the caller an active owner? (checked in the database, not trusted from the browser)
  const { data: callerProfile, error: profileError } = await admin
    .from("profiles")
    .select("role, is_active")
    .eq("id", caller.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("[create-cashier] owner check failed", profileError.code);
    return fail(500, "server_error", "Something went wrong. Please try again.");
  }
  if (
    !callerProfile ||
    callerProfile.role !== "owner" ||
    callerProfile.is_active !== true
  ) {
    return fail(
      403,
      "forbidden",
      "Only the shop owner can create cashier accounts.",
    );
  }

  // 3. Check the request
  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return fail(400, "invalid_input", "The request was not valid.");
  }

  const fullName = String(input?.full_name ?? "").trim();
  const email = String(input?.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(input?.password ?? "");

  if (!fullName || fullName.length > 100) {
    return fail(
      400,
      "invalid_input",
      "Name is required (maximum 100 characters).",
    );
  }
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return fail(400, "invalid_input", "Enter a valid email address.");
  }
  if (password.length < 8 || password.length > 72) {
    return fail(
      400,
      "invalid_input",
      "The temporary password must have 8 to 72 characters.",
    );
  }

  // 4. Create the login (confirmed, so the cashier can sign in straight away)
  const { data: created, error: createError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

  if (createError || !created?.user) {
    const code = createError?.code ?? "";
    const message = (createError?.message ?? "").toLowerCase();

    if (
      code === "email_exists" ||
      code === "user_already_exists" ||
      message.includes("already been registered") ||
      message.includes("already registered")
    ) {
      return fail(
        409,
        "email_exists",
        "A login with this email already exists.",
      );
    }
    if (code === "weak_password" || message.includes("password")) {
      return fail(
        400,
        "weak_password",
        "That password is too weak. Use at least 8 characters with a mix of letters and numbers.",
      );
    }
    if (code === "email_address_invalid" || message.includes("email")) {
      return fail(400, "invalid_input", "Enter a valid email address.");
    }
    console.error(
      "[create-cashier] createUser failed",
      code,
      createError?.status,
    );
    return fail(500, "server_error", "Something went wrong. Please try again.");
  }

  // 5. Make sure the profile exists and is a cashier. The role is fixed here.
  const newId = created.user.id;
  const { error: upsertError } = await admin.from("profiles").upsert(
    {
      id: newId,
      full_name: fullName,
      role: "cashier",
      is_active: true,
    },
    { onConflict: "id" },
  );

  // 6. If the profile could not be saved, remove the new login again
  if (upsertError) {
    console.error("[create-cashier] profile failed", upsertError.code);
    const { error: deleteError } = await admin.auth.admin.deleteUser(newId);
    if (deleteError) {
      console.error("[create-cashier] cleanup failed", deleteError.status);
    }
    return fail(
      500,
      "server_error",
      "The account could not be set up, so it was not created. Please try again.",
    );
  }

  return reply(200, { id: newId, email, full_name: fullName });
});
