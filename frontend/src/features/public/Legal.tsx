// DRAFT: neither document has had legal review. Get one before any public
// production launch, and fill in the contact placeholders.
type Section = readonly [title: string, paragraphs: readonly string[]];

const TERMS: Section[] = [
  ['Acceptance of terms', ['By creating an account or using AquaSense you agree to these terms. If you do not agree, do not use the platform.']],
  ['Platform purpose', ['AquaSense is a prototype for monitoring water networks, raising suspected-leak alerts, recording complaints and coordinating repairs. It is not an official service of any government department or water authority.']],
  ['Account registration and access', ['Accounts are created with a sign-in and start as pending. An authorised administrator decides whether to approve an account and which role and area it receives. Access can be changed or refused at any time.']],
  ['User responsibilities', ['Keep your sign-in secure, give accurate information, and tell an administrator if you believe your account has been misused.']],
  ['Acceptable use', ['Do not submit false reports, upload unlawful or harmful files, attempt to reach data outside your role or area, interfere with the platform, or use it to harass others.']],
  ['Accuracy and availability', ['The platform may be unavailable, incomplete or wrong, and data may be lost. No level of service is promised.']],
  ['Water-monitoring information', ['Alerts indicate a suspected leak, not a confirmed one. Water-loss figures are estimates. Do not rely on AquaSense for safety or emergency decisions. In an emergency, contact your water authority or emergency services directly.']],
  ['Intellectual property', ['The platform and its design belong to its developers. You keep the rights to what you submit and allow it to be used to handle your report.']],
  ['Limitation of liability', ['To the extent the law allows, the developers are not liable for loss or damage arising from use of, or inability to use, this prototype.']],
  ['Changes to terms', ['These terms may change. Continuing to use the platform after a change means you accept it.']],
  ['Contact', ['[Contact email and address to be added]']],
];

const PRIVACY: Section[] = [
  ['Information collected at registration', ['An account record with your name, email address, approval status and creation time.']],
  ['Google account information', ['If Google sign-in is enabled, Google tells us your account identifier, email address, whether it is verified, and your display name. We do not receive your Google password.']],
  ['Profile and role information', ['The role and water zones an administrator assigns to you, and a log of changes to them.']],
  ['Sign-in records', ['Each time you sign in, the time and your email address are recorded for administrators to review. Passwords and sign-in tokens are not recorded.']],
  ['Complaints and reports', ['The type of problem, your description, the location you type, the area you choose, and the history of how it was handled.']],
  ['Photographs and files', ['Files you or staff attach to a complaint, with their type, size, upload time and uploader. Photographs can contain hidden details such as where they were taken; these are not removed, so check files before uploading.']],
  ['Location information', ['The platform does not request your device location. It holds only the location text you type.']],
  ['Why it is collected', ['To check who may do what, handle reports and repairs, and keep a record of administrative changes.']],
  ['Who can see it', ['Citizens see their own reports. Workers see work assigned to them. Officers and administrators see their own zones, and administrators also see accounts awaiting approval. A Super Admin can see everything. Staff names and internal notes are not shown to citizens.']],
  ['Retention and deletion', ['There is currently no automatic deletion and no self-service way to delete your account or reports. In the local demonstration, data is held in memory and lost when the server restarts.']],
  ['Third-party services', ['Where configured, Google Firebase is used for sign-in and the database, and Cloudflare R2 for attached files. Their own terms and privacy policies apply. In the local demonstration neither is used.']],
  ['Security limitations', ['The server checks every request against your role and area, but this prototype has not had an independent security review. No system is completely secure.']],
  ['Contact', ['[Privacy contact email and address to be added]']],
];

function Document({ title, sections }: { title: string; sections: Section[] }) {
  return (
    <main className="legal">
      <p><a href="#/">← Back to home</a></p>
      <h1>{title}</h1>
      <p className="muted">Last updated 16 December 2026</p>
      {sections.map(([heading, paragraphs], index) => (
        <section key={heading}>
          <h2>{index + 1}. {heading}</h2>
          {paragraphs.map((p) => <p key={p}>{p}</p>)}
        </section>
      ))}
    </main>
  );
}

export const Terms = () => <Document title="Terms of Service" sections={TERMS} />;
export const Privacy = () => <Document title="Privacy Policy" sections={PRIVACY} />;
