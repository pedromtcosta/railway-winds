import { RTCPeerConnection, type RTCDataChannel, type RTCPeerConnectionConfig } from "werift";

/** ICE servers can include an application-provided TURN service for remote tables. */
export type PeerOptions = Pick<RTCPeerConnectionConfig, "iceServers" | "iceTransportPolicy" | "iceAdditionalHostAddresses" | "iceInterfaceAddresses">;
export const channelLabel = "railway-winds/1";
export const connectTimeout = 30_000;

/** Create a WebRTC endpoint whose offer or answer includes all local ICE candidates. */
export function createPeer(options?: Partial<PeerOptions>) {
  return new RTCPeerConnection({ ...options, iceUseDefaultStunServer: false, iceGatheringCompletion: "blocking" });
}

/** Serialize a single message over the ordered game channel. */
export function send(channel: RTCDataChannel, message: unknown): void {
  channel.send(JSON.stringify(message));
}

/** Normalize an engine or transport failure for the wire. */
export function reason(error: unknown): string {
  return error instanceof Error ? error.message : "Connection failed.";
}
