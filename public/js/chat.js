const chatLog = document.getElementById('chatLog');
const chatInput = document.getElementById('chatInput');
const chatSend = document.getElementById('chatSend');
const chatTarget = document.getElementById('chatTarget');

let sendCallback = null;

export function initChat(onSend) {
  sendCallback = onSend;

  chatSend.addEventListener('click', send);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') send();
  });
}

function send() {
  const content = chatInput.value.trim();
  if (!content) return;

  const to = chatTarget.value;

  // Add user message to log immediately
  addMessage({
    from: 'user',
    fromName: 'You',
    to,
    content,
    type: 'chat',
    timestamp: Date.now(),
  });

  if (sendCallback) {
    sendCallback({ type: 'chat', content, to });
  }

  chatInput.value = '';
  chatInput.focus();
}

export function addMessage(msg) {
  const el = document.createElement('div');
  el.className = `chat-message type-${msg.type} from-${msg.from === 'user' ? 'user' : 'agent'}`;

  const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const senderName = msg.fromName || msg.from;

  // Color code the sender
  let senderColor = '#5bc0eb';
  if (msg.from !== 'user') {
    // Try to get color from agent data if available
    senderColor = msg.senderColor || '#c8ccd0';
  }

  el.innerHTML = `<span class="time">${time}</span><span class="sender" style="color:${senderColor}">${senderName}</span>${escapeHtml(msg.content)}`;

  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;
}

export function updateAgentTargets(agents) {
  // Keep "all" option, add agent-specific options
  const currentValue = chatTarget.value;
  chatTarget.innerHTML = '<option value="all">@everyone</option>';

  for (const agent of agents) {
    const opt = document.createElement('option');
    opt.value = agent.id;
    opt.textContent = `@${agent.identity.name}`;
    chatTarget.appendChild(opt);
  }

  chatTarget.value = currentValue;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
