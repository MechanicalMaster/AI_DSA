import { release02Features } from "../domain/release02/features";
import { AppShell } from "../components/app-shell";
import { Layers3, ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket, staffTicket, verifyPassword } from "../server/staff";

async function signIn(form: FormData) {
  "use server";
  const subject = String(form.get("subject"));
  const actor=await verifyPassword(subject, String(form.get("password")), true);
  if (!actor) redirect("/?error=credentials");
  (await cookies()).set("staff", staffTicket(subject), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
    secure: process.env.APP_BASE_URL?.startsWith("https://"),
  });
  redirect(actor.role === "FIELD_EXECUTIVE" ? "/appointments" : actor.role === "ANALYST" ? "/analyst" : "/applications");
}

async function signOut() {
  "use server";
  (await cookies()).delete("staff");
  redirect("/");
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  const content = (
    <main className={staff ? "account-page" : "auth-card"}>
      <p className="eyebrow">CreditOS · Synthetic demo</p>
      {staff ? (
        <>
          <h1>Staff access confirmed</h1>
          <p>Signed in as {staff.role === "ADMIN" ? "Admin" : "Analyst"}.</p>
          <p><a href="/analyst">Open analyst work queue</a></p>
          <p>
            <a href="/applications">View applications</a>
          </p>
          {staff.role === "ADMIN" && (
            <p>
              <a href="/leads">Import and review leads</a>
            </p>
          )}
          <form action={signOut}>
            <button>Sign out</button>
          </form>
        </>
      ) : (
        <>
          <h1>Staff sign-in</h1>
          {(await searchParams).error === "credentials" && (
            <p role="alert">
              Sign-in failed. Check the account and its password.
            </p>
          )}
          <form action={signIn}>
            <p>
              <label>
                Account{" "}
                <select name="subject">
                  <option value="demo-admin">Admin</option>
                  <option value="demo-analyst">Analyst</option>
                  {release02Features().FIELD_COPILOT && process.env.FIELD_PASSWORD && <option value="demo-field">Field executive</option>}
                </select>
              </label>
            </p>
            <p>
              <label>
                Password{" "}
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
            </p>
            <button>Sign in</button>
          </form>
        </>
      )}
    </main>
  );
  return staff ? (
    <AppShell>{content}</AppShell>
  ) : (
    <div className="auth-screen">
      <div className="auth-brand">
        <Layers3 size={25} aria-hidden="true" />
        CreditOS
      </div>
      {content}
      <p className="auth-footer">
        Credit operations, with evidence at every step.
      </p>
    </div>
  );
}
