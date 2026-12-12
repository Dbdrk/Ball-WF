import Peer from 'peerjs';
export class AeroMultiplayerManager {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.peer = null;
    this.peerId = null;
    this.roomCode = '';
    this.serverId = '';
    this.isHost = false;
    this.connections = new Map(); // peerId -> DataConnection
    this.calls = new Map(); // peerId -> MediaConnection
    this.remoteAudios = new Map(); // peerId -> HTMLAudioElement
    this.mutedPeers = new Set();
    this.soloPeerId = null;
    this.localVoiceStream = null;
    this.destroyed = false;
  }

  normalizeCode(code = '') {
    return String(code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
  }

  buildPeerIdForRoom(roomCode, suffix = '') {
    const clean = this.normalizeCode(roomCode) || 'AERO1';
    return suffix ? `aero-${clean.toLowerCase()}-${suffix}` : `aero-${clean.toLowerCase()}-host`;
  }

  emitStatus(msg) {
    if (typeof this.handlers.onStatus === 'function') {
      this.handlers.onStatus(msg);
    }
  }

  emitRoster() {
    if (typeof this.handlers.onRosterChange === 'function') {
      this.handlers.onRosterChange(this.getPlayerCount());
    }
  }

  getPlayerCount() {
    return 1 + this.connections.size;
  }

  isPeerMuted(peerId) {
    if (this.mutedPeers.has(peerId)) return true;
    if (this.soloPeerId && this.soloPeerId !== peerId) return true;
    return false;
  }

  togglePeerMute(peerId) {
    if (this.mutedPeers.has(peerId)) {
      this.mutedPeers.delete(peerId);
    } else {
      this.mutedPeers.add(peerId);
    }
    this.applyAudioFilters();
  }

  setSoloPeer(peerId) {
    this.soloPeerId = this.soloPeerId === peerId ? null : peerId;
    this.applyAudioFilters();
  }

  applyAudioFilters() {
    this.remoteAudios.forEach((audioEl, peerId) => {
      audioEl.muted = this.isPeerMuted(peerId);
    });
  }

  setLocalVoiceStream(stream) {
    this.localVoiceStream = stream || null;
    if (!this.peer || this.destroyed) return;

    if (!this.localVoiceStream) {
      this.calls.forEach((call) => {
        try { call.close(); } catch {}
      });
      this.calls.clear();
      return;
    }

    this.connections.forEach((_, remoteId) => {
      this.callPeer(remoteId);
    });
  }

  callPeer(remoteId) {
    if (!this.peer || !this.localVoiceStream || remoteId === this.peerId) return;
    if (this.calls.has(remoteId)) return;
    try {
      const call = this.peer.call(remoteId, this.localVoiceStream);
      if (call) {
        this.setupCall(call);
      }
    } catch {}
  }

  setupCall(call) {
    const remoteId = call.peer;
    this.calls.set(remoteId, call);

    call.on('stream', (remoteStream) => {
      let audioEl = this.remoteAudios.get(remoteId);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.playsInline = true;
        document.body.appendChild(audioEl);
        this.remoteAudios.set(remoteId, audioEl);
      }
      audioEl.srcObject = remoteStream;
      audioEl.muted = this.isPeerMuted(remoteId);
      audioEl.play().catch(() => {});
    });

    call.on('close', () => {
      this.calls.delete(remoteId);
      const audioEl = this.remoteAudios.get(remoteId);
      if (audioEl) {
        audioEl.srcObject = null;
        audioEl.remove();
        this.remoteAudios.delete(remoteId);
      }
    });
  }

  createPeerInstance(desiredId = '') {
  const PeerCtor = Peer || window.Peer;
    if (!PeerCtor) {
      this.emitStatus('PeerJS no cargado: modo local activo.');
      return null;
    }

    const peerOptions = {
      debug: 0,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:global.stun.twilio.com:3478' }
        ]
      }
    };

    try {
      return desiredId ? new PeerCtor(desiredId, peerOptions) : new PeerCtor(peerOptions);
    } catch {
      return null;
    }
  }

  connectToPublicServer(roomCode, serverId = '') {
    this.destroy({ keepCallbacks: true });
    this.destroyed = false;
    this.roomCode = this.normalizeCode(roomCode) || 'AERO1';
    this.serverId = serverId;

    const hostId = this.buildPeerIdForRoom(this.roomCode, '');
    const guestId = this.buildPeerIdForRoom(
      this.roomCode,
      `u${Math.random().toString(36).slice(2, 7)}`
    );

    const hostPeer = this.createPeerInstance(hostId);
    if (!hostPeer) return;

    this.peer = hostPeer;

    hostPeer.on('open', (id) => {
      if (this.destroyed) return;
      this.peerId = id;
      this.isHost = true;
      this.emitStatus(`Servidor <strong>${this.roomCode}</strong> listo (Host).`);
      this.emitRoster();
      if (typeof this.handlers.onHostChange === 'function') {
        this.handlers.onHostChange(true);
      }
    });

    hostPeer.on('connection', (conn) => {
      this.registerConnection(conn);
    });

    hostPeer.on('call', (call) => {
      if (this.localVoiceStream) {
        call.answer(this.localVoiceStream);
      } else {
        call.answer();
      }
      this.setupCall(call);
    });

    hostPeer.on('error', (err) => {
      if (this.destroyed) return;
      if (err?.type === 'unavailable-id') {
        try { hostPeer.destroy(); } catch {}
        this.joinAsGuest(hostId, guestId);
      } else {
        this.emitStatus(`Aviso de red (${err?.type || 'conexión'}). Reintentando...`);
      }
    });
  }

  joinAsGuest(hostId, guestId) {
    if (this.destroyed) return;
    this.isHost = false;
    if (typeof this.handlers.onHostChange === 'function') {
      this.handlers.onHostChange(false);
    }

    const clientPeer = this.createPeerInstance(guestId);
    if (!clientPeer) return;
    this.peer = clientPeer;

    clientPeer.on('open', (id) => {
      if (this.destroyed) return;
      this.peerId = id;
      this.emitStatus(`Conectando al servidor <strong>${this.roomCode}</strong>...`);
      const conn = clientPeer.connect(hostId, {
        reliable: true,
        serialization: 'json'
      });
      this.registerConnection(conn);
      if (this.localVoiceStream) {
        this.callPeer(hostId);
      }
    });

    clientPeer.on('call', (call) => {
      if (this.localVoiceStream) {
        call.answer(this.localVoiceStream);
      } else {
        call.answer();
      }
      this.setupCall(call);
    });

    clientPeer.on('error', (err) => {
      if (this.destroyed) return;
      this.emitStatus(`Error al conectar al servidor (${err?.type || 'red'}).`);
    });
  }

  registerConnection(conn) {
    const remoteId = conn.peer;

    conn.on('open', () => {
      if (this.destroyed) return;
      this.connections.set(remoteId, conn);
      this.emitRoster();
      this.emitStatus(`Jugador conectado a <strong>${this.roomCode}</strong>.`);

      if (this.localVoiceStream) {
        this.callPeer(remoteId);
      }

      if (typeof this.handlers.onPeerJoined === 'function') {
        this.handlers.onPeerJoined(remoteId);
      }
    });

    conn.on('data', (payload) => {
      if (this.destroyed || !payload || !payload.type) return;
      const sender = payload.senderId || remoteId;

      switch (payload.type) {
        case 'state':
          this.handlers.onRemoteState?.(sender, payload.data || {});
          break;
        case 'chat':
          this.handlers.onRemoteChat?.(sender, payload.data || {});
          break;
        case 'emote':
          this.handlers.onRemoteEmote?.(sender, payload.data || {});
          break;
        case 'voice':
          this.handlers.onRemoteVoice?.(sender, payload.data || {});
          break;
        case 'monster_state':
          this.handlers.onMonsterState?.(sender, payload.data || {});
          break;
        case 'fire':
          this.handlers.onRemoteFire?.(sender, payload.data || {});
          break;
        default:
          break;
      }
    });

    const handleDisconnect = () => {
      if (this.connections.has(remoteId)) {
        this.connections.delete(remoteId);
        this.emitRoster();
        this.handlers.onRemoteLeave?.(remoteId);
      }
    };

    conn.on('close', handleDisconnect);
    conn.on('error', handleDisconnect);
  }

  broadcast(type, data) {
    if (this.destroyed || this.connections.size === 0) return;
    const packet = {
      type,
      senderId: this.peerId,
      data
    };
    this.connections.forEach((conn) => {
      if (conn.open) {
        try {
          conn.send(packet);
        } catch {}
      }
    });
  }

  destroy({ keepCallbacks = false } = {}) {
    this.destroyed = true;
    this.connections.forEach((conn) => {
      try { conn.close(); } catch {}
    });
    this.connections.clear();

    this.calls.forEach((call) => {
      try { call.close(); } catch {}
    });
    this.calls.clear();

    this.remoteAudios.forEach((audioEl) => {
      try {
        audioEl.srcObject = null;
        audioEl.remove();
      } catch {}
    });
    this.remoteAudios.clear();

    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.peerId = null;
    this.isHost = false;
    if (!keepCallbacks) {
      this.handlers = {};
    }
  }
}