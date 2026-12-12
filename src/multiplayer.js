import Peer from 'peerjs';

const ROOM_PREFIX = 'frutiger-aero-3d-room-';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class AeroMultiplayerManager {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.peer = null;
    this.isHost = false;
    this.roomCode = '';
    this.serverId = '';
    this.connections = new Map();
    this.mediaCalls = new Map();
    this.audioElements = new Map();
    this.mutedPeers = new Set();
    this.soloPeerId = null;
    this.localStream = null;
    this.lastLocalPayload = null;
  }

  getPlayerCount() {
    if (!this.peer) return 0;
    return this.connections.size + 1;
  }

  getPeerIds() {
    return Array.from(this.connections.keys());
  }

  createRoom(customCode = '', serverId = '') {
    this.destroy();
    this.isHost = true;
    this.serverId = serverId || '';
    const cleaned = String(customCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    this.roomCode = cleaned || generateRoomCode();
    const hostPeerId = ROOM_PREFIX + this.roomCode;

    this.callbacks.onStatus?.(`Creando sala ${this.roomCode}...`);
    this.peer = new Peer(hostPeerId);

    this.peer.on('open', () => {
      const count = this.getPlayerCount();
      this.callbacks.onStatus?.(`Sala activa: ${this.roomCode} (${count} jugadores)`);
      this.callbacks.onRoomReady?.(this.roomCode, count, this.serverId);
    });

    this.peer.on('connection', (conn) => {
      this.setupDataConnection(conn);
    });

    this.peer.on('call', (call) => {
      call.answer(this.localStream || undefined);
      this.setupMediaCall(call);
    });

    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && !cleaned) {
        this.createRoom('', this.serverId);
      } else {
        this.callbacks.onStatus?.(`Error de red: ${err.type}`);
      }
    });

    return this.roomCode;
  }

  joinRoom(rawCode, serverId = '') {
    const cleanCode = String(rawCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) return;

    this.destroy();
    this.isHost = false;
    this.serverId = serverId || '';
    this.roomCode = cleanCode;
    const hostPeerId = ROOM_PREFIX + cleanCode;

    this.callbacks.onStatus?.(`Conectando a sala ${cleanCode}...`);
    this.peer = new Peer();

    this.peer.on('open', () => {
      const conn = this.peer.connect(hostPeerId, { reliable: true });
      this.setupDataConnection(conn);

      if (this.localStream) {
        const call = this.peer.call(hostPeerId, this.localStream);
        this.setupMediaCall(call);
      }
    });

    this.peer.on('call', (call) => {
      call.answer(this.localStream || undefined);
      this.setupMediaCall(call);
    });

    this.peer.on('error', (err) => {
      this.callbacks.onStatus?.(`No se encontró la sala ${cleanCode} (${err.type})`);
    });
  }

  applyAudioFiltersToPeers() {
    this.audioElements.forEach((el, peerId) => {
      const isMuted = this.mutedPeers.has(peerId);
      const isNotSolo = this.soloPeerId !== null && this.soloPeerId !== peerId;
      el.muted = isMuted || isNotSolo;
    });
  }

  setPeerMuted(peerId, muted) {
    if (muted) this.mutedPeers.add(peerId);
    else this.mutedPeers.delete(peerId);
    this.applyAudioFiltersToPeers();
    this.callbacks.onRosterChange?.(this.getPlayerCount(), this.getPeerIds());
  }

  togglePeerMute(peerId) {
    this.setPeerMuted(peerId, !this.mutedPeers.has(peerId));
  }

  isPeerMuted(peerId) {
    return this.mutedPeers.has(peerId);
  }

  setSoloPeer(peerIdOrNull) {
    this.soloPeerId = this.soloPeerId === peerIdOrNull ? null : peerIdOrNull;
    this.applyAudioFiltersToPeers();
    this.callbacks.onRosterChange?.(this.getPlayerCount(), this.getPeerIds());
  }

  setupDataConnection(conn) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      const count = this.getPlayerCount();
      this.callbacks.onStatus?.(`Conectado (${count} jugadores en sala ${this.roomCode})`);
      this.callbacks.onRosterChange?.(count, this.getPeerIds());

      if (this.isHost) {
        this.callbacks.onPeerConnected?.(conn);
      }

      if (this.lastLocalPayload) {
        conn.send({ type: 'state', senderId: this.peer.id, data: this.lastLocalPayload });
      }
      if (this.localStream && this.peer) {
        const call = this.peer.call(conn.peer, this.localStream);
        this.setupMediaCall(call);
      }
    });

    conn.on('data', (packet) => {
      if (!packet || !packet.type) return;
      const originId = packet.senderId || conn.peer;

      if (this.isHost) {
        this.connections.forEach((otherConn, peerId) => {
          if (peerId !== conn.peer && otherConn.open) {
            otherConn.send(packet);
          }
        });
      }

      switch (packet.type) {
        case 'state':
          this.callbacks.onRemoteState?.(originId, packet.data);
          break;
        case 'chat':
          this.callbacks.onRemoteChat?.(originId, packet.data);
          break;
        case 'fire':
          this.callbacks.onRemoteFire?.(originId, packet.data);
          break;
        case 'explosion':
          this.callbacks.onRemoteExplosion?.(originId, packet.data);
          break;
        case 'emote':
          this.callbacks.onRemoteEmote?.(originId, packet.data);
          break;
        case 'voice':
          this.callbacks.onRemoteVoice?.(originId, packet.data);
          break;
        case 'hostSync':
          this.callbacks.onHostSync?.(packet.data);
          break;
        default:
          break;
      }
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      if (this.soloPeerId === conn.peer) this.soloPeerId = null;
      this.callbacks.onRemoteLeave?.(conn.peer);
      const count = this.getPlayerCount();
      this.callbacks.onStatus?.(`Sala ${this.roomCode} (${count} jugadores)`);
      this.callbacks.onRosterChange?.(count, this.getPeerIds());
    });
  }

  setupMediaCall(call) {
    this.mediaCalls.set(call.peer, call);
    call.on('stream', (remoteStream) => {
      let audioEl = this.audioElements.get(call.peer);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.playsInline = true;
        audioEl.dataset.peerAudio = call.peer;
        document.body.appendChild(audioEl);
        this.audioElements.set(call.peer, audioEl);
      }
      audioEl.srcObject = remoteStream;
      this.applyAudioFiltersToPeers();
    });

    call.on('close', () => {
      const el = this.audioElements.get(call.peer);
      if (el) el.remove();
      this.audioElements.delete(call.peer);
      this.mediaCalls.delete(call.peer);
    });
  }

  setLocalVoiceStream(stream) {
    this.localStream = stream;
    if (!this.peer || !stream) return;
    this.connections.forEach((_, peerId) => {
      const call = this.peer.call(peerId, stream);
      this.setupMediaCall(call);
    });
  }

  broadcast(type, data) {
    if (!this.peer) return;
    if (type === 'state') this.lastLocalPayload = data;
    const packet = { type, senderId: this.peer.id, data };
    this.connections.forEach((conn) => {
      if (conn.open) conn.send(packet);
    });
  }

  destroy() {
    this.connections.forEach((conn) => conn.close());
    this.connections.clear();
    this.mediaCalls.forEach((call) => call.close());
    this.mediaCalls.clear();
    this.audioElements.forEach((el) => el.remove());
    this.audioElements.clear();
    document.querySelectorAll('audio[data-peer-audio]').forEach((el) => el.remove());
    this.mutedPeers.clear();
    this.soloPeerId = null;
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
  }
}