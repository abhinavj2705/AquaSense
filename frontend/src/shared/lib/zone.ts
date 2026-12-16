/** What a zone filter means for accounts and records. An empty id means every zone. */
export const inZone = (zoneId: string, record: { zoneId: string }) => !zoneId || record.zoneId === zoneId;

/** Accounts carry assigned zones; citizens, Super Admins and applicants have none. */
export const accountsIn = <T extends { zoneIds: string[] }>(zoneId: string, users: T[]) =>
  zoneId ? users.filter((u) => u.zoneIds.includes(zoneId)) : users;
