export default function Home() {
  return <main>
    <h1>CreditOS staff access</h1>
    <p>Local replay environment</p>
    <nav aria-label="Staff access">
      <ul>
        <li><a href="/api/staff/admin">Admin access</a></li>
        <li><a href="/api/staff/analyst">Analyst access</a></li>
      </ul>
    </nav>
  </main>;
}
