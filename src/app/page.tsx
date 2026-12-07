import { readUploadDiagnostics } from "../server/upload-diagnostics";
import { AppShell } from "../components/app-shell";
import { Layers3, ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket, staffTicket, verifyPassword } from "../server/staff";

async function signIn(form: FormData) {
  "use server";
  const subject = String(form.get("subject"));
  const actor=await verifyPassword(subject, String(form.get("password")));
  if (!actor) redirect("/?error=credentials");
  (await cookies()).set("staff", staffTicket(subject), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 1800,
    secure: process.env.APP_BASE_URL?.startsWith("https://"),
  });
  redirect(actor.role==="ANALYST"?"/analyst":"/");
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
  const diagnostics=staff?.role==="ADMIN"?await readUploadDiagnostics(staff.tenantId):[];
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
          {staff.role==="ADMIN" && <section aria-label="Upload diagnostics">
            <h2>Upload diagnostics</h2>
            <p>Recent failed admin uploads. Match the request reference shown beside the upload form. Document content, filenames, credentials and raw exception messages are excluded.</p>
            <a href="/">Refresh upload diagnostics</a>
            {diagnostics.length?<div className="record-table"><table><thead><tr><th>Time</th><th>Reference</th><th>HTTP</th><th>Stage</th><th>Error</th></tr></thead><tbody>{diagnostics.map((d,i)=><tr key={d.requestId+i}><td>{new Date(d.time).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</td><td>{d.requestId}</td><td>{d.status}</td><td>{d.stage}</td><td>{d.errorType} · {d.errorCode}{d.causeCode?" / "+d.causeCode:""}</td></tr>)}</tbody></table></div>:<p>No upload failures have been recorded by the new diagnostics yet. Earlier generic failures were not retained.</p>}
          </section>}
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
