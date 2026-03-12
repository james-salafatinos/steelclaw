import { createScene } from './scene.js';
import { createAgentMesh, updateAgentMesh, showSpeechBubble } from './agents.js';
import { initChat, addMessage, updateAgentTargets } from './chat.js';

// State
const agents = new Map();
let ws = null;
let sceneCtx = null;
let currentModalAgentId = null;

// Boot
window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('scene');
  sceneCtx = createScene(canvas);

  initChat(onSendMessage);
  connectWebSocket();
  initGoalsPanel();
  animate();
});

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${protocol}://${location.host}`);

  const statusEl = document.getElementById('connectionStatus');

  ws.onopen = () => {
    statusEl.textContent = 'ONLINE';
    statusEl.className = 'status connected';
  };

  ws.onclose = () => {
    statusEl.textContent = 'DISCONNECTED';
    statusEl.className = 'status';
    // Reconnect after delay
    setTimeout(connectWebSocket, 3000);
  };

  ws.onerror = () => {
    statusEl.textContent = 'ERROR';
    statusEl.className = 'status';
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      handleEvent(data);
    } catch (err) {
      console.error('Bad WS message:', err);
    }
  };
}

function handleEvent(event) {
  switch (event.type) {
    case 'init':
      handleInit(event.payload);
      break;
    case 'agent_update':
      handleAgentUpdate(event.payload);
      break;
    case 'agent_message':
      handleAgentMessage(event.payload);
      break;
    case 'agent_action':
      handleAgentAction(event.payload);
      break;
    case 'entity_added':
      // New agent joined
      if (event.payload.components?.identity) {
        handleInit({ agents: [event.payload] });
      }
      break;
  }
}

function handleInit(payload) {
  const agentList = payload.agents || [];
  const agentListEl = document.getElementById('agentList');

  for (const agentData of agentList) {
    // Transform serialized entity data to expected format
    const data = {
      id: agentData.id,
      identity: agentData.identity || agentData.components?.identity,
      state: agentData.state || agentData.components?.agentState,
      position: agentData.position || agentData.components?.position,
    };

    if (!data.identity) continue;

    agents.set(data.id, data);

    // Create 3D mesh
    createAgentMesh(sceneCtx.scene, data);

    // Create agent card in sidebar
    const card = document.createElement('div');
    card.className = 'agent-card';
    card.id = `agent-card-${data.id}`;
    card.innerHTML = `
      <div class="agent-header">
        <div class="agent-avatar" style="background:${data.identity.avatarColor}">${data.identity.name[0]}</div>
        <div>
          <div class="agent-name">${data.identity.name}</div>
          <div class="agent-title">${data.identity.title || ''}</div>
        </div>
      </div>
      <div class="agent-status">
        <span class="status-dot ${data.state?.status || 'idle'}"></span>
        <span class="status-text">${data.state?.status || 'idle'}</span>
      </div>
      <div class="agent-energy">
        <div class="agent-energy-fill" style="width:${(data.state?.energy || 1) * 100}%"></div>
      </div>
    `;
    card.addEventListener('click', () => {
      openAgentModal(data.id);
    });
    agentListEl.appendChild(card);
  }

  // Update chat targets
  updateAgentTargets(Array.from(agents.values()));
}

function handleAgentUpdate(payload) {
  const agent = agents.get(payload.id);
  if (!agent) return;

  if (payload.state) agent.state = payload.state;
  if (payload.position) agent.position = payload.position;

  // Update 3D mesh
  updateAgentMesh(payload.id, payload.state, payload.position);

  // Update sidebar card
  const card = document.getElementById(`agent-card-${payload.id}`);
  if (card) {
    const statusDot = card.querySelector('.status-dot');
    const statusText = card.querySelector('.status-text');
    const energyFill = card.querySelector('.agent-energy-fill');

    if (statusDot && payload.state) {
      statusDot.className = `status-dot ${payload.state.status}`;
    }
    if (statusText && payload.state) {
      statusText.textContent = payload.state.currentAction || payload.state.status;
    }
    if (energyFill && payload.state) {
      energyFill.style.width = `${(payload.state.energy || 0) * 100}%`;
    }
  }
}

function handleAgentMessage(payload) {
  const agent = agents.get(payload.from);
  const senderColor = agent?.identity?.avatarColor || '#c8ccd0';

  addMessage({
    ...payload,
    senderColor,
  });

  // Show speech bubble in 3D
  if (payload.from !== 'user' && sceneCtx) {
    showSpeechBubble(payload.from, payload.content, sceneCtx.camera, sceneCtx.renderer);
  }
}

function handleAgentAction(payload) {
  // Could add visual effects for actions here
  console.log(`[${payload.name}] ${payload.action}: ${payload.detail || ''}`);
}

function onSendMessage(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

// ─── Agent Detail Modal ───

async function openAgentModal(agentId) {
  currentModalAgentId = agentId;
  const modal = document.getElementById('agentModal');
  modal.classList.remove('hidden');

  // Fetch full agent data
  try {
    const res = await fetch(`/api/agents/${agentId}`);
    const data = await res.json();
    renderModalHeader(data);
    renderGoalsTab(data);
    renderPersonalityTab(data);
    renderMemoryTab(data);
    renderSkillsTab(data);
  } catch (err) {
    console.error('Failed to load agent details:', err);
  }

  // Wire up close
  document.getElementById('modalClose').onclick = closeModal;
  document.querySelector('.modal-overlay').onclick = closeModal;

  // Wire up tabs
  document.querySelectorAll('.modal-tabs .tab').forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll('.modal-tabs .tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    };
  });

  // Wire up goal add
  document.getElementById('goalAdd').onclick = () => addGoal(agentId);
  document.getElementById('goalInput').onkeydown = (e) => {
    if (e.key === 'Enter') addGoal(agentId);
  };
}

function closeModal() {
  document.getElementById('agentModal').classList.add('hidden');
  currentModalAgentId = null;
}

function renderModalHeader(data) {
  const avatar = document.getElementById('modalAvatar');
  avatar.textContent = data.identity?.name?.[0] || '?';
  avatar.style.background = data.identity?.avatarColor || '#5bc0eb';
  document.getElementById('modalName').textContent = data.identity?.name || 'Unknown';
  document.getElementById('modalTitle').textContent = data.identity?.title || '';
}

function renderGoalsTab(data) {
  const list = document.getElementById('goalList');
  const goals = data.goals?.queue || [];
  if (goals.length === 0) {
    list.innerHTML = '<div style="color:#555;font-size:13px">No goals assigned yet.</div>';
    return;
  }
  list.innerHTML = goals.map(g => `
    <div class="goal-item" data-goal-id="${g.id}">
      <div class="goal-priority ${g.priority}">${g.priority}</div>
      <div class="goal-info">
        <div class="goal-desc">${escapeHtml(g.description)}</div>
        <div class="goal-status">${g.status} ${g.progress > 0 ? `— ${Math.round(g.progress * 100)}%` : ''}</div>
        ${g.progress > 0 ? `<div class="goal-progress"><div class="goal-progress-fill" style="width:${g.progress * 100}%"></div></div>` : ''}
      </div>
      <div class="goal-actions">
        <button onclick="deleteGoal('${data.id}','${g.id}')" title="Delete">&times;</button>
      </div>
    </div>
  `).join('');
}

function renderPersonalityTab(data) {
  const el = document.getElementById('personalityContent');
  if (!data.personality) {
    el.innerHTML = '<div style="color:#555">No personality data.</div>';
    return;
  }
  const traits = data.personality.traits || {};
  let html = '';
  for (const [name, val] of Object.entries(traits)) {
    html += `
      <div class="trait-bar">
        <div class="trait-label">${name}</div>
        <div class="trait-track"><div class="trait-fill" style="width:${val * 100}%"></div></div>
        <div class="trait-val">${Math.round(val * 100)}%</div>
      </div>`;
  }
  html += '<div class="personality-meta">';
  html += `<label>Tone</label><p>${escapeHtml(data.personality.tone || 'N/A')}</p>`;
  if (data.personality.quirks?.length) {
    html += `<label>Quirks</label><p>${data.personality.quirks.map(q => escapeHtml(q)).join(' · ')}</p>`;
  }
  html += '</div>';
  el.innerHTML = html;
}

function renderMemoryTab(data) {
  const el = document.getElementById('memoryContent');
  const entries = data.memory?.entries || [];
  if (entries.length === 0) {
    el.innerHTML = '<div style="color:#555">No memories yet.</div>';
    return;
  }
  el.innerHTML = entries.slice().reverse().map(m => {
    const time = new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `
      <div class="memory-entry">
        <span class="mem-type">${m.type}</span>
        <span class="mem-time">${time}</span>
        <div class="mem-content">${escapeHtml(m.content)}</div>
      </div>`;
  }).join('');
}

function renderSkillsTab(data) {
  const el = document.getElementById('skillsContent');
  const skills = data.skills?.available || [];
  if (skills.length === 0) {
    el.innerHTML = '<div style="color:#555">No skills data.</div>';
    return;
  }
  el.innerHTML = skills.map(s => `
    <div class="skill-item">
      <div class="skill-name">${escapeHtml(s.name)}</div>
      <div class="skill-cat">${s.category}</div>
      <div class="skill-bar"><div class="skill-fill" style="width:${s.proficiency * 100}%"></div></div>
    </div>
  `).join('');
}

async function addGoal(agentId) {
  const input = document.getElementById('goalInput');
  const priority = document.getElementById('goalPriority').value;
  const description = input.value.trim();
  if (!description) return;

  try {
    await fetch(`/api/agents/${agentId}/goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description, priority }),
    });
    input.value = '';
    // Refresh modal
    openAgentModal(agentId);
  } catch (err) {
    console.error('Failed to add goal:', err);
  }
}

// Expose deleteGoal globally for inline onclick
window.deleteGoal = async function(agentId, goalId) {
  try {
    await fetch(`/api/agents/${agentId}/goals/${goalId}`, { method: 'DELETE' });
    openAgentModal(agentId);
  } catch (err) {
    console.error('Failed to delete goal:', err);
  }
};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ─── Group Goals Panel ───

function initGoalsPanel() {
  const addBtn = document.getElementById('goalsAddBtn');
  const addForm = document.getElementById('goalsAddForm');
  const input = document.getElementById('goalsInput');
  const submitBtn = document.getElementById('goalsSubmit');

  addBtn.addEventListener('click', () => {
    addForm.classList.toggle('hidden');
    if (!addForm.classList.contains('hidden')) input.focus();
  });

  submitBtn.addEventListener('click', submitGroupGoal);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitGroupGoal();
  });

  // Refresh goals every 5 seconds
  refreshGroupGoals();
  setInterval(refreshGroupGoals, 5000);
}

async function submitGroupGoal() {
  const input = document.getElementById('goalsInput');
  const description = input.value.trim();
  if (!description) return;

  try {
    await fetch('/api/group-goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description }),
    });
    input.value = '';
    document.getElementById('goalsAddForm').classList.add('hidden');
    refreshGroupGoals();
  } catch (err) {
    console.error('Failed to add group goal:', err);
  }
}

async function refreshGroupGoals() {
  try {
    const res = await fetch('/api/group-goals');
    const goals = await res.json();
    renderGroupGoals(goals);
  } catch (err) {
    console.error('Failed to fetch group goals:', err);
  }
}

function renderGroupGoals(goals) {
  const list = document.getElementById('goalsList');
  if (goals.length === 0) {
    list.innerHTML = '<div class="goals-empty">No group goals yet.</div>';
    return;
  }

  list.innerHTML = goals.map(g => {
    const contribHtml = g.contributions && g.contributions.length > 0
      ? `<div class="gg-contributions">${g.contributions.slice(-3).map(c =>
          `<div class="gg-contribution"><span class="contrib-name">${escapeHtml(c.agentName)}:</span> ${escapeHtml(c.content)}</div>`
        ).join('')}</div>`
      : '';

    const actionsHtml = g.status === 'active'
      ? `<div class="gg-actions"><button onclick="completeGroupGoal('${g.id}')">Complete</button></div>`
      : '';

    return `
      <div class="group-goal-item ${g.status}">
        <div class="gg-desc">${escapeHtml(g.description)}</div>
        <div class="gg-status">${g.status}</div>
        ${contribHtml}
        ${actionsHtml}
      </div>`;
  }).join('');
}

window.completeGroupGoal = async function(goalId) {
  try {
    await fetch(`/api/group-goals/${goalId}/complete`, { method: 'POST' });
    refreshGroupGoals();
  } catch (err) {
    console.error('Failed to complete group goal:', err);
  }
};

function animate() {
  requestAnimationFrame(animate);

  if (sceneCtx) {
    const { renderer, scene, camera, controls, particles } = sceneCtx;

    controls.update();

    // Animate particles
    const time = Date.now() * 0.001;
    const positions = particles.geometry.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 1] += Math.sin(time + positions[i] * 0.1) * 0.002;
    }
    particles.geometry.attributes.position.needsUpdate = true;

    // Update all agent meshes (animations)
    for (const [id, agent] of agents) {
      updateAgentMesh(id, agent.state, agent.position);
    }

    renderer.render(scene, camera);
  }
}
