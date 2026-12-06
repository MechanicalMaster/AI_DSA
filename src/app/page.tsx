import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket, staffTicket, verifyPassword } from "../server/staff";

async function signIn(form: FormData) {
  "use server";
  const subject = String(form.get("subject"));
  if (!await verifyPassword(subject, String(form.get("password")))) redirect("/?error=credentials");
  (await cookies()).set("staff", staffTicket(subject), {
    httpOnly: true, sameSite: "strict", path: "/", maxAge: 1800,
    secure: process.env.APP_BASE_URL?.startsWith("https://"),
  });
  redirect("/");
}

async function signOut() {
  "use server";
  (await cookies()).delete("staff");
  redirect("/");
}

export default async function Home({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  return <main style={{maxWidth: 460, margin: "12vh auto", padding: 24, fontFamily: "system-ui"}}>
    <p>CreditOS · Synthetic demo</p>
    {staff ? <>
      <h1>Staff access confirmed</h1>
      <p>Signed in as {staff.role === "ADMIN" ? "Admin" : "Analyst"}.</p>
      <p><a href="/applications">View applications</a></p>
      {staff.role==="ADMIN"&&<p><a href="/leads">Import and review leads</a></p>}
      <form action={signOut}><button>Sign out</button></form>
    </> : <>
      <h1>Staff sign-in</h1>
      {(await searchParams).error === "credentials" && <p role="alert">Sign-in failed. Check the account and its password.</p>}
      <form action={signIn}>
        <p><label>Account <select name="subject"><option value="demo-admin">Admin</option><option value="demo-analyst">Analyst</option></select></label></p>
        <p><label>Password <input type="password" name="password" autoComplete="current-password" required /></label></p>
        <button>Sign in</button>
      </form>
    </>}
  </main>;
}
