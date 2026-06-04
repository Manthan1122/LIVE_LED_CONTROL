/* ══════════════════════════════════════════════
   Live LED Control Panel — Application Logic
   ══════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  // ─── DOM References ───
  const wsUrlInput = document.getElementById('ws-url');
  const connectBtn = document.getElementById('connect-btn');
  const wsStatusBadge = document.getElementById('ws-status-badge');
  const wsStatusDot = document.getElementById('ws-status-dot');
  const wsStatusText = document.getElementById('ws-status-text');

  // Logs & Console
  const terminalLogs = document.getElementById('terminal-logs');
  const clearLogsBtn = document.getElementById('clear-logs-btn');

  // Control elements
  const ledHardwareNode = document.getElementById('led-hardware-node');
  const ledHardwareStatus = document.getElementById('led-hardware-status');
  const ledOnBtn = document.getElementById('led-on-btn');
  const ledOffBtn = document.getElementById('led-off-btn');
  const controlLockWarning = document.getElementById('control-lock-warning');

  // Toasts
  const toastContainer = document.getElementById('toast-container');

  // ─── App State Variables ───
  let socket = null;
  let isConnecting = false;
  let autoReconnectTimer = null;
  let reconnectInterval = 5000; // 5 seconds
  let intentionallyClosed = false;

  // LocalStorage keys
  const STORAGE_KEY_WS_URL = 'live_led_ws_url';

  // ─── Initialize ───
  const savedUrl = localStorage.getItem(STORAGE_KEY_WS_URL);
  if (savedUrl) {
    wsUrlInput.value = savedUrl;
  }

  // ─── Logging Engine ───
  function log(message, type = 'system') {
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0]; // HH:MM:SS
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    const fullTime = `${timeStr}.${ms}`;

    const logLine = document.createElement('div');
    logLine.className = `log-line ${type}-msg`;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.textContent = `[${fullTime}]`;

    const textSpan = document.createElement('span');
    textSpan.className = 'log-text';
    textSpan.textContent = message;

    logLine.appendChild(timeSpan);
    logLine.appendChild(textSpan);
    terminalLogs.appendChild(logLine);

    // Auto Scroll to bottom
    terminalLogs.scrollTop = terminalLogs.scrollHeight;
  }

  // ─── Toast Notifications ───
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-circle-xmark';
    if (type === 'warning') iconClass = 'fa-triangle-exclamation';

    toast.innerHTML = `
      <i class="fa-solid ${iconClass} toast-icon"></i>
      <span>${message}</span>
    `;

    toastContainer.appendChild(toast);

    // Auto dismiss after 3.5 seconds
    setTimeout(() => {
      toast.classList.add('removing');
      toast.addEventListener('animationend', () => {
        toast.remove();
      });
    }, 3500);
  }

  // ─── UI State Control ───
  function updateUIState(state) {
    if (state === 'connected') {
      // Connect Button state
      connectBtn.className = 'btn btn-disconnect';
      connectBtn.innerHTML = '<i class="fa-solid fa-power-off btn-icon"></i> <span>Disconnect Link</span>';
      connectBtn.disabled = false;

      // Status Indicator
      wsStatusDot.className = 'ws-dot connected';
      wsStatusText.className = 'ws-text connected';
      wsStatusText.textContent = 'Connected';

      // Controls Lock
      ledOnBtn.disabled = false;
      ledOffBtn.disabled = false;
      controlLockWarning.classList.add('hidden');

    } else if (state === 'disconnected') {
      // Connect Button state
      connectBtn.className = 'btn btn-primary btn-glow';
      connectBtn.innerHTML = '<i class="fa-solid fa-plug btn-icon"></i> <span>Connect Link</span>';
      connectBtn.disabled = false;

      // Status Indicator
      wsStatusDot.className = 'ws-dot disconnected';
      wsStatusText.className = 'ws-text disconnected';
      wsStatusText.textContent = 'Disconnected';

      // Controls Lock
      ledOnBtn.disabled = true;
      ledOffBtn.disabled = true;
      controlLockWarning.classList.remove('hidden');

    } else if (state === 'connecting') {
      // Connect Button state
      connectBtn.className = 'btn btn-primary';
      connectBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin btn-icon"></i> <span>Connecting...</span>';
      connectBtn.disabled = true;

      // Status Indicator
      wsStatusDot.className = 'ws-dot disconnected';
      wsStatusText.className = 'ws-text disconnected';
      wsStatusText.textContent = 'Connecting';
    }
  }

  // ─── WebSocket Logic ───
  function connectWebSocket() {
    const rawUrl = wsUrlInput.value.trim();
    if (!rawUrl) {
      showToast('WebSocket URL cannot be empty!', 'error');
      log('Connection failed: URL is empty.', 'err');
      return;
    }

    // Basic URL pattern check (ws:// or wss://)
    if (!/^wss?:\/\//i.test(rawUrl)) {
      showToast('Invalid protocol! Must start with ws:// or wss://', 'warning');
      log(`Connection warning: Invalid URL scheme "${rawUrl}"`, 'err');
      return;
    }

    // Save URL to storage
    localStorage.setItem(STORAGE_KEY_WS_URL, rawUrl);

    isConnecting = true;
    intentionallyClosed = false;
    updateUIState('connecting');
    log(`Connecting to WebSocket server: ${rawUrl}...`, 'system');

    // Create the Socket instance
    try {
      socket = new WebSocket(rawUrl);
    } catch (e) {
      log(`Socket creation error: ${e.message}`, 'err');
      showToast('Could not initialize WebSocket connection', 'error');
      updateUIState('disconnected');
      return;
    }

    // ── WebSocket: Connection Open ──
    socket.onopen = (event) => {
      isConnecting = false;
      log(`Successfully connected to ${rawUrl}`, 'rx');
      showToast('Connected to ESP8266 server!', 'success');
      updateUIState('connected');

      // Clear any reconnect attempts
      if (autoReconnectTimer) {
        clearTimeout(autoReconnectTimer);
        autoReconnectTimer = null;
      }
    };

    // ── WebSocket: Message Received ──
    socket.onmessage = (event) => {
      const data = event.data.trim();
      log(`Received: "${data}"`, 'rx');

      // Check if message updates LED status
      if (data === 'LED_ON') {
        updateLedUI(true);
        showToast('LED Hardware: ON', 'info');
      } else if (data === 'LED_OFF') {
        updateLedUI(false);
        showToast('LED Hardware: OFF', 'info');
      }
    };

    // ── WebSocket: Socket Error ──
    socket.onerror = (error) => {
      log(`WebSocket error detected.`, 'err');
    };

    // ── WebSocket: Connection Close ──
    socket.onclose = (event) => {
      isConnecting = false;
      const cleanDisconnect = event.wasClean;
      const code = event.code;
      const reason = event.reason || 'No details provided';

      log(`WebSocket closed (Code: ${code}, Reason: ${reason})`, 'system');
      updateUIState('disconnected');

      // Don't update the hardware display to off right away, just show last state or log lock.
      // But if we want to show it's unknown/disabled, we can keep it as is.

      socket = null;

      // Handle Reconnection
      if (!intentionallyClosed) {
        log(`Unexpected disconnection. Auto-reconnecting in ${reconnectInterval / 1000}s...`, 'system');
        showToast('Connection lost! Auto-reconnecting...', 'warning');
        
        if (autoReconnectTimer) clearTimeout(autoReconnectTimer);
        autoReconnectTimer = setTimeout(() => {
          connectWebSocket();
        }, reconnectInterval);
      }
    };
  }

  function disconnectWebSocket() {
    intentionallyClosed = true;
    if (autoReconnectTimer) {
      clearTimeout(autoReconnectTimer);
      autoReconnectTimer = null;
    }

    if (socket) {
      log('Disconnecting from WebSocket server...', 'system');
      socket.close(1000, 'User requested disconnection');
    }
  }

  // ─── Send WebSocket Commands ───
  function sendCommand(cmd) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      showToast('Cannot send: WebSocket is not connected!', 'error');
      log(`Send failed: socket not open (trying to send "${cmd}")`, 'err');
      return;
    }

    try {
      socket.send(cmd);
      log(`Sent: "${cmd}"`, 'tx');
      showToast(`Command sent: ${cmd}`, 'success');

      // Speculative updates: to make UI ultra responsive, 
      // we update the UI local visual state immediately on transmission.
      // If the ESP8266 broadcasts back, the message handler will confirm it anyway.
      if (cmd === 'LED_ON') {
        updateLedUI(true);
      } else if (cmd === 'LED_OFF') {
        updateLedUI(false);
      }
    } catch (e) {
      log(`Error sending command: ${e.message}`, 'err');
      showToast('Failed to transmit message', 'error');
    }
  }

  // ─── LED Node State UI Updater ───
  function updateLedUI(isOn) {
    if (isOn) {
      ledHardwareNode.setAttribute('data-state', 'on');
      ledHardwareStatus.textContent = 'ON';
    } else {
      ledHardwareNode.setAttribute('data-state', 'off');
      ledHardwareStatus.textContent = 'OFF';
    }
  }

  // ─── Event Handlers ───
  connectBtn.addEventListener('click', () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      disconnectWebSocket();
    } else if (!isConnecting) {
      connectWebSocket();
    }
  });

  ledOnBtn.addEventListener('click', () => {
    sendCommand('LED_ON');
  });

  ledOffBtn.addEventListener('click', () => {
    sendCommand('LED_OFF');
  });

  clearLogsBtn.addEventListener('click', () => {
    terminalLogs.innerHTML = '';
    log('Logs cleared by user.', 'system');
    showToast('Logs cleared', 'info');
  });

  // Enable Enter key on connection URL input
  wsUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        connectWebSocket();
      }
    }
  });
});
