const icon = (path: string) => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d={path} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const FEATURES = [
  ['Water pipeline monitoring', 'Organise the network into zones, each with its expected flow and pressure ranges.', 'M3 8h7v8h11M3 5v6M21 13v6'],
  ['Sensor-based monitoring', 'Register devices and follow the flow and pressure they report over time.', 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10'],
  ['Leak detection and alerts', 'Unusual readings raise a suspected-leak alert for staff to acknowledge and resolve.', 'M12 4 3 20h18L12 4ZM12 10v4M12 17v.01'],
  ['Complaint reporting', 'Residents report leaks or supply problems and follow each one to resolution.', 'M4 5h16v11H9l-5 4V5ZM8 9h8M8 12h5'],
  ['Field-worker coordination', 'Assign repairs, record progress and notes, and verify completed work.', 'M9 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 20a7 7 0 0 1 14 0M16 13l2 2 3-3'],
  ['Regional administration', 'Approve accounts and give each officer access to their own zones only.', 'M4 21V7l8-4 8 4v14M9 21v-6h6v6'],
] as const;

const STEPS = [
  ['Measure', 'Sensors report flow and pressure for a pipeline zone.'],
  ['Detect', 'Readings are compared with the zone limits and the sensor’s recent pattern.'],
  ['Respond', 'Officers assign field workers to alerts and citizen reports.'],
  ['Verify', 'Completed repairs are checked before a report is closed.'],
] as const;

export function Landing() {
  return (
    <main className="landing">
      <section className="hero">
        <p className="eyebrow">Urban water monitoring</p>
        <h1>Find water leaks sooner and follow every repair through</h1>
        <p>
          AquaSense brings sensor monitoring, suspected-leak alerts, citizen complaints and field work
          together for municipal water teams and the residents they serve.
        </p>
        <div className="actions">
          <a className="cta" href="#/register">Create Account</a>
          <a className="cta secondary" href="#/signin">Sign In</a>
        </div>
      </section>

      <section id="capabilities" className="band">
        <h2>Platform capabilities</h2>
        <div className="features">
          {FEATURES.map(([title, text, path]) => (
            <article key={title}>
              {icon(path)}
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="how" className="band tinted">
        <h2>How it works</h2>
        <ol className="steps">
          {STEPS.map(([title, text]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
