/** Public identity and presence for one reserved seat. The invite determines its ID. */
export interface RoomMember {
  /** Stable engine seat used for invitations, turns and ownership. */
  id: string;
  /** Public profile text, or an empty string to display the seat label. */
  displayName: string;
  /** Whether this seat currently has a live connection to the room. */
  connected: boolean;
  /** Counts arrivals, including a return after disconnecting. */
  joins: number;
}

/** Presence changes have their own revision so they cannot invalidate game moves. */
export interface RoomState {
  /** Increases whenever the host publishes a roster update. */
  revision: number;
  /** All reserved seats in turn order. */
  members: RoomMember[];
}

/** An empty profile uses the seat label. Names are a single line and may be shared by several seats. */
export function profileName(value: unknown): string {
  if (typeof value !== "string" || value.trim().length > 32 || /[\u0000-\u001f\u007f\u2028\u2029]/.test(value)) {
    throw new Error("Use a single line of up to 32 characters for your name.");
  }
  return value.trim();
}
