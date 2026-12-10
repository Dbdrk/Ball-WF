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
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.peer = null;
    this.isHost = false;
    this.roomCode = '';
    this.connections = new Map();
    this.mediaCalls = new Map();
    this.localStream = null;
    this.lastLocalPayload = null;
  }

  createRoom() {
    this.destroy();
    this.isHost = true;
    this.roomCode = generateRoomCode();
    const hostPeerId = ROOM_PREFIX + this.roomCode;

    this.callbacks.onStatus?.(`Creando sala ${this.roomCode}...`);
    this.peer = new Peer(hostPeerId);

    this.peer.on('open', () => {
      this.callbacks.onStatus?.(`Sala activa: ${this.roomCode} (Comparte este código)`);
    });

    this.peer.on('connection', (conn) => {
      this.setupDataConnection(conn);
    });

    this.peer.on('call', (call) => {
      call.answer(this.localStream || undefined);
      this.setupMediaCall(call);
    });

    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        this.createRoom();
      } else {
        this.callbacks.onStatus?.(`Error de red: ${err.type}`);
      }
    });

    return this.roomCode;
  }

  joinRoom(rawCode) {
    const cleanCode = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) return;

    this.destroy();
    this.isHost = false;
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

  setupDataConnection(conn) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      this.callbacks.onStatus?.(`Conectado (${this.connections.size + 1} jugadores en sala ${this.roomCode})`);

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

      if (this.isHost) {
        this.connections.forEach((otherConn, peerId) => {
          if (peerId !== conn.peer && otherConn.open) {
            otherConn.send(packet);
          }
        });
      }

      if (packet.type === 'state') {
        this.callbacks.onRemoteState?.(packet.senderId, packet.data);
      } else if (packet.type === 'chat') {
        this.callbacks.onRemoteChat?.(packet.senderId, packet.data);
      } else if (packet.type === 'fire') {
        this.callbacks.onRemoteFire?.(packet.senderId, packet.data);
      } else if (packet.type === 'explosion') {
        this.callbacks.onRemoteExplosion?.(packet.senderId, packet.data);
      } else if (packet.type === 'emote') {
        this.callbacks.onRemoteEmote?.(packet.senderId, packet.data);
      } else if (packet.type === 'hostSync') {
        this.callbacks.onHostSync?.(packet.data);
      }
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      this.callbacks.onRemoteLeave?.(conn.peer);
      this.callbacks.onStatus?.(`Sala ${this.roomCode} (${this.connections.size + 1} jugadores)`);
    });
  }

  setupMediaCall(call) {
    this.mediaCalls.set(call.peer, call);
    call.on('stream', (remoteStream) => {
      const audioEl = document.createElement('audio');
      audioEl.srcObject = remoteStream;
      audioEl.autoplay = true;
      audioEl.playsInline = true;
      audioEl.dataset.peerAudio = call.peer;
      document.body.appendChild(audioEl);
    });
    call.on('close', () => {
      const el = document.querySelector(`audio[data-peer-audio="${call.peer}"]`);
      if (el) el.remove();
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
    document.querySelectorAll('audio[data-peer-audio]').forEach((el) => el.remove());
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
  }
}