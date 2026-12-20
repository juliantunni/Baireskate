import { net, type VoiceHooks } from "./net";
import { crew } from "./crew";

/**
 * Voice chat: each pair of players with voice on talks directly (WebRTC, peer
 * to peer; the live server only passes the handshake along). Everyone hears
 * everyone, wherever they are in the park (watching included).
 *
 * Muting someone is only for you (by their public tag, so it holds the next
 * time they come); everyone else still hears them.
 *
 * Who calls whom: whoever turns voice on calls everyone who already has it on.
 * If two turn it on at the same moment, the "polite" one (the later id) gives
 * way (WebRTC's perfect negotiation).
 */

const ICE_SERVERS: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const VOLUME_MS = 150;
const MUTED_KEY = "sesh-muted-voices";

export interface VoiceView {
  on: boolean;
  /** Asking for the microphone. */
  starting: boolean;
  error: string | null;
  /** Tags of the players you muted. */
  muted: readonly string[];
}

interface Peer {
  pc: RTCPeerConnection;
  gain: GainNode | null;
  source: MediaStreamAudioSourceNode | null;
  el: HTMLAudioElement | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  sending: boolean;
}

const order = (id: string) => Number(id.replace(/\D/g, "")) || 0;

function loadMuted(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(MUTED_KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? saved.filter((t): t is string => typeof t === "string").slice(0, 200) : [];
  } catch {
    return [];
  }
}

class Voice implements VoiceHooks {
  private view: VoiceView = { on: false, starting: false, error: null, muted: [] };
  private listeners = new Set<() => void>();
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private peers = new Map<string, Peer>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private loaded = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): VoiceView => {
    if (!this.loaded && typeof window !== "undefined") {
      this.loaded = true;
      this.view = { ...this.view, muted: loadMuted() };
    }
    return this.view;
  };
  private set(patch: Partial<VoiceView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  toggle(): void {
    if (this.view.on) this.disable();
    else void this.enable();
  }

  async enable(): Promise<void> {
    this.get();
    if (this.view.on || this.view.starting) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      this.set({ error: "Este navegador no permite el chat de voz" });
      return;
    }
    this.set({ starting: true, error: null });
    // (made inside the tap: browsers only let sound start from one)
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => undefined);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      this.set({
        starting: false,
        error: name === "NotFoundError" ? "No se encontró un micrófono" : "Sin permiso para el micrófono (revisá los permisos del navegador)",
      });
      return;
    }
    this.set({ on: true, starting: false });
    this.timer = setInterval(() => this.updateVolumes(), VOLUME_MS);
    this.welcome();
  }

  disable(): void {
    if (!this.view.on) return;
    for (const id of [...this.peers.keys()]) this.close(id);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    net.sendVoice(false);
    this.set({ on: false });
  }

  isMuted(tag: string): boolean {
    return this.view.muted.includes(tag);
  }

  /** Mutes or unmutes someone, for you only. */
  toggleMute(tag: string): void {
    if (!tag) return;
    const muted = this.isMuted(tag) ? this.view.muted.filter((t) => t !== tag) : [...this.view.muted, tag];
    this.set({ muted });
    try {
      localStorage.setItem(MUTED_KEY, JSON.stringify(muted));
    } catch {
      // Muted for this visit only.
    }
    this.updateVolumes();
  }

  // --- From the live connection --------------------------------------------------

  /** Only your crew (the park muted). */
  private get crewOnly(): boolean {
    return net.parkMuted;
  }
  private allowed(id: string): boolean {
    const player = net.players.get(id);
    return !!player?.voice && (!this.crewOnly || crew.isMate(player.tag));
  }

  welcome(): void {
    if (!this.view.on) return;
    net.sendVoice(true, this.crewOnly);
    // (the crew or the park muting changed: calls that aren't allowed any more end)
    for (const id of [...this.peers.keys()]) if (!this.allowed(id)) this.close(id);
    for (const player of net.players.values()) if (this.allowed(player.id)) this.call(player.id);
  }

  voice(id: string, on: boolean): void {
    // (when they turn it on, they call us)
    if (!on) this.close(id);
  }

  leave(id: string): void {
    this.close(id);
  }

  drop(): void {
    for (const id of [...this.peers.keys()]) this.close(id);
  }

  async signal(from: string, data: Record<string, unknown>): Promise<void> {
    if (!this.view.on || !this.allowed(from)) return;
    const peer = this.peers.get(from) ?? this.open(from);
    const { pc } = peer;
    try {
      if (data.sdp && typeof data.sdp === "object") {
        const desc = data.sdp as RTCSessionDescriptionInit;
        const collision = desc.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
        peer.ignoreOffer = collision && order(net.id) < order(from);
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(desc);
        if (desc.type === "offer") {
          this.addMic(peer);
          await pc.setLocalDescription();
          net.sendRtc(from, { sdp: pc.localDescription?.toJSON() });
        }
      } else if (data.candidate && typeof data.candidate === "object") {
        await pc.addIceCandidate(data.candidate as RTCIceCandidateInit).catch((error: unknown) => {
          if (!peer.ignoreOffer) throw error;
        });
      }
    } catch {
      // A broken handshake: drop the call (they can turn voice off and on again).
      this.close(from);
    }
  }

  // --- Calls ---------------------------------------------------------------------

  private call(id: string): void {
    if (this.peers.has(id)) return;
    // Adding the microphone starts the offer (negotiationneeded).
    this.addMic(this.open(id));
  }

  private open(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer: Peer = { pc, gain: null, source: null, el: null, makingOffer: false, ignoreOffer: false, sending: false };
    this.peers.set(id, peer);
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        net.sendRtc(id, { sdp: pc.localDescription?.toJSON() });
      } catch {
        this.close(id);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) net.sendRtc(id, { candidate: candidate.toJSON() });
    };
    pc.ontrack = (event) => this.play(peer, event.streams[0] ?? new MediaStream([event.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this.close(id);
    };
    return peer;
  }

  private addMic(peer: Peer): void {
    if (peer.sending || !this.stream) return;
    peer.sending = true;
    for (const track of this.stream.getAudioTracks()) peer.pc.addTrack(track, this.stream);
  }

  private play(peer: Peer, stream: MediaStream): void {
    if (peer.source || !this.ctx) return;
    // Chrome only feeds a remote call's sound into Web Audio while a media element plays it too (muted here).
    const el = new Audio();
    el.muted = true;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
    peer.el = el;
    peer.source = this.ctx.createMediaStreamSource(stream);
    peer.gain = this.ctx.createGain();
    peer.gain.gain.value = 0;
    peer.source.connect(peer.gain).connect(this.ctx.destination);
    this.updateVolumes();
  }

  private close(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.source?.disconnect();
    peer.gain?.disconnect();
    if (peer.el) {
      peer.el.pause();
      peer.el.srcObject = null;
    }
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
  }

  /** Everyone at full volume, wherever they are; silent only if you muted them. */
  private updateVolumes(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    for (const [id, peer] of this.peers) {
      if (!peer.gain) continue;
      const player = net.players.get(id);
      const volume = player && !this.isMuted(player.tag) ? 1 : 0;
      peer.gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.08);
    }
  }
}

export const voice = new Voice();
if (typeof window !== "undefined") net.voiceHooks = voice;
