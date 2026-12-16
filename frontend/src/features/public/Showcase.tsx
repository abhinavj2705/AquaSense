import { useState } from 'react';

const ROLES = [
  ['Citizen', 'Report a leak or supply problem, add a photo and follow it until it is fixed.'],
  ['Field Worker', 'See your assigned jobs, record the repair and upload a photo of it.'],
  ['Region Officer', 'Watch your zones, act on leak alerts, assign workers and verify repairs.'],
  ['Admin', 'Approve accounts, register sensors and run your region.'],
  ['Super Admin', 'See every zone, manage all roles and review the audit log.'],
] as const;

/** Pick a role to see what it can do. */
export function RolePicker() {
  const [picked, setPicked] = useState(0);
  return (
    <div className="role-picker">
      <div className="row" role="group" aria-label="Roles">
        {ROLES.map(([name], i) => (
          <button key={name} aria-pressed={picked === i} onClick={() => setPicked(i)}>{name}</button>
        ))}
      </div>
      <p aria-live="polite">{ROLES[picked]![1]}</p>
    </div>
  );
}

/** A pipe with water moving through it and one point raising an alert. */
export function PipeArt() {
  return (
    <svg className="pipe-art" viewBox="0 0 400 150" aria-hidden="true">
      <path className="tube" d="M0 110H90V55H210V100H300V40H400M210 100V150" />
      <path className="water-flow" d="M0 110H90V55H210V100H300V40H400M210 100V150" />
      {[[90, 110], [210, 55], [300, 40]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="7" className="node" />)}
      <circle cx="210" cy="100" r="8" className="node leak" />
    </svg>
  );
}
