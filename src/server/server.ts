import express from 'express';
import * as http from 'http';
import * as path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { World } from '../ecs/World';
import { GameEvent } from '../systems/global/EventBusSystem';
import { CommunicationSystem, GroupGoal } from '../systems/global/CommunicationSystem';
import { TaskDistributionSystem } from '../systems/global/TaskDistributionSystem';
import { Identity } from '../components/Identity';
import { AgentState } from '../components/AgentState';
import { Position } from '../components/Position';
import { Goals } from '../components/Goals';
import { Memory } from '../components/Memory';
import { Personality } from '../components/Personality';
import { Skills } from '../components/Skills';

export function createServer(world: World, commSystem: CommunicationSystem, taskSystem: TaskDistributionSystem, port: number = 3000) {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });

  // Serve static files
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.use(express.json());

  // REST: Get all agents
  app.get('/api/agents', (_req, res) => {
    const agents = world.getEntitiesWith('identity', 'agentState');
    const data = agents.map(agent => {
      const identity = agent.getComponent<Identity>('identity')!;
      const state = agent.getComponent<AgentState>('agentState')!;
      const position = agent.getComponent<Position>('position');
      const goals = agent.getComponent<Goals>('goals');
      return {
        id: agent.id,
        identity: identity.serialize(),
        state: state.serialize(),
        position: position?.serialize(),
        goals: goals?.serialize(),
      };
    });
    res.json(data);
  });

  // REST: Get message history
  app.get('/api/messages', (_req, res) => {
    const messages = commSystem.getRecentMessages(50);
    const enriched = messages.map(msg => ({
      ...msg,
      fromName: resolveAgentName(msg.from, world),
    }));
    res.json(enriched);
  });

  // REST: Send message to agent or all
  app.post('/api/message', (req, res) => {
    const { content, to } = req.body;
    if (!content) {
      res.status(400).json({ error: 'content is required' });
      return;
    }

    // Smart routing: detect if user is addressing a specific agent by name
    const detectedTarget = detectTargetAgent(content, world, commSystem);
    const target = to || detectedTarget || 'all';

    // Detect "Group Goal:" prefix and create a group goal
    const groupGoalMatch = content.match(/^group\s*goal\s*:\s*(.+)/i);
    if (groupGoalMatch) {
      const goalDesc = groupGoalMatch[1].trim();
      commSystem.addGroupGoal(goalDesc, 'user');
    }

    commSystem.queueMessage({
      from: 'user',
      to: target,
      content,
      type: 'chat',
    });

    console.log(`[User] → ${target}: ${content}`);
    res.json({ ok: true });
  });

  // REST: Assign task
  app.post('/api/task', (req, res) => {
    const { description, priority, assignTo } = req.body;
    if (!description) {
      res.status(400).json({ error: 'description is required' });
      return;
    }

    taskSystem.submitTask({
      description,
      priority: priority || 'medium',
      assignTo,
    });

    console.log(`[User] Task submitted: "${description}"`);
    res.json({ ok: true });
  });

  // REST: Get single agent details (full)
  app.get('/api/agents/:id', (req, res) => {
    const entity = world.getEntity(req.params.id);
    if (!entity) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    const identity = entity.getComponent<Identity>('identity');
    const state = entity.getComponent<AgentState>('agentState');
    const position = entity.getComponent<Position>('position');
    const goals = entity.getComponent<Goals>('goals');
    const memory = entity.getComponent<Memory>('memory');
    const personality = entity.getComponent<Personality>('personality');
    const skills = entity.getComponent<Skills>('skills');

    res.json({
      id: entity.id,
      identity: identity?.serialize(),
      state: state?.serialize(),
      position: position?.serialize(),
      goals: goals?.serialize(),
      memory: {
        entries: memory?.entries.slice(-30) || [],
        workingMemory: memory?.workingMemory || [],
      },
      personality: personality ? {
        traits: personality.traits,
        tone: personality.tone,
        quirks: personality.quirks,
      } : null,
      skills: skills?.serialize(),
    });
  });

  // REST: Add goal to specific agent
  app.post('/api/agents/:id/goals', (req, res) => {
    const entity = world.getEntity(req.params.id);
    if (!entity) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    const goals = entity.getComponent<Goals>('goals');
    if (!goals) {
      res.status(400).json({ error: 'Agent has no goals component' });
      return;
    }
    const { description, priority, subtasks } = req.body;
    if (!description) {
      res.status(400).json({ error: 'description is required' });
      return;
    }
    const goal = goals.addGoal({
      description,
      priority: priority || 'medium',
      source: 'user',
      subtasks: subtasks || [],
    });
    const identity = entity.getComponent<Identity>('identity');
    console.log(`[Goal] Added to ${identity?.name}: "${description}" (${priority || 'medium'})`);
    res.json({ ok: true, goal });
  });

  // REST: Add goal to ALL agents
  app.post('/api/goals', (req, res) => {
    const { description, priority, assignTo } = req.body;
    if (!description) {
      res.status(400).json({ error: 'description is required' });
      return;
    }
    const results: any[] = [];
    const agents = assignTo
      ? [world.getEntity(assignTo)].filter(Boolean)
      : world.getEntitiesWith('goals');

    for (const agent of agents) {
      if (!agent) continue;
      const goals = agent.getComponent<Goals>('goals');
      if (!goals) continue;
      const goal = goals.addGoal({
        description,
        priority: priority || 'medium',
        source: 'user',
        subtasks: [],
      });
      const identity = agent.getComponent<Identity>('identity');
      results.push({ agentId: agent.id, agentName: identity?.name, goal });
    }
    console.log(`[Goal] Added to ${results.length} agents: "${description}"`);
    res.json({ ok: true, results });
  });

  // REST: Update a goal (priority, status)
  app.put('/api/agents/:id/goals/:goalId', (req, res) => {
    const entity = world.getEntity(req.params.id);
    if (!entity) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    const goals = entity.getComponent<Goals>('goals');
    if (!goals) {
      res.status(400).json({ error: 'Agent has no goals component' });
      return;
    }
    const goal = goals.queue.find(g => g.id === req.params.goalId);
    if (!goal) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    const { priority, status } = req.body;
    if (priority) goal.priority = priority;
    if (status) goal.status = status;
    res.json({ ok: true, goal });
  });

  // REST: Delete a goal
  app.delete('/api/agents/:id/goals/:goalId', (req, res) => {
    const entity = world.getEntity(req.params.id);
    if (!entity) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    const goals = entity.getComponent<Goals>('goals');
    if (!goals) {
      res.status(400).json({ error: 'Agent has no goals component' });
      return;
    }
    goals.queue = goals.queue.filter(g => g.id !== req.params.goalId);
    res.json({ ok: true });
  });

  // REST: Group Goals
  app.get('/api/group-goals', (_req, res) => {
    res.json(commSystem.getAllGroupGoals());
  });

  app.post('/api/group-goals', (req, res) => {
    const { description } = req.body;
    if (!description) {
      res.status(400).json({ error: 'description is required' });
      return;
    }
    const goal = commSystem.addGroupGoal(description, 'user');
    res.json({ ok: true, goal });
  });

  app.post('/api/group-goals/:id/complete', (req, res) => {
    commSystem.completeGroupGoal(req.params.id);
    res.json({ ok: true });
  });

  // REST: World state
  app.get('/api/world', (_req, res) => {
    res.json({
      running: world.isRunning(),
      entityCount: world.getAllEntities().length,
      events: world.eventBus.getRecentEvents(10),
    });
  });

  // WebSocket connections
  const clients: Set<WebSocket> = new Set();

  wss.on('connection', (ws) => {
    clients.add(ws);
    console.log(`[WS] Client connected (${clients.size} total)`);

    // Send initial state
    const agents = world.getEntitiesWith('identity', 'agentState');
    const initialState = agents.map(agent => {
      const identity = agent.getComponent<Identity>('identity')!;
      const state = agent.getComponent<AgentState>('agentState')!;
      const position = agent.getComponent<Position>('position');
      return {
        id: agent.id,
        identity: identity.serialize(),
        state: state.serialize(),
        position: position?.serialize(),
      };
    });

    ws.send(JSON.stringify({
      type: 'init',
      payload: { agents: initialState },
      timestamp: Date.now(),
    }));

    // Handle incoming messages from client
    ws.on('message', (raw) => {
      try {
        const data = JSON.parse(raw.toString());
        if (data.type === 'chat') {
          // Detect "Group Goal:" prefix from WebSocket messages too
          const groupGoalMatch = data.content?.match(/^group\s*goal\s*:\s*(.+)/i);
          if (groupGoalMatch) {
            const goalDesc = groupGoalMatch[1].trim();
            commSystem.addGroupGoal(goalDesc, 'user');
          }

          // Smart routing: detect if user is addressing a specific agent by name
          const detectedTarget = detectTargetAgent(data.content || '', world, commSystem);
          const target = data.to || detectedTarget || 'all';

          commSystem.queueMessage({
            from: 'user',
            to: target,
            content: data.content,
            type: 'chat',
          });
        } else if (data.type === 'task') {
          taskSystem.submitTask({
            description: data.description,
            priority: data.priority || 'medium',
            assignTo: data.assignTo,
          });
        }
      } catch (err) {
        console.error('[WS] Bad message:', err);
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      console.log(`[WS] Client disconnected (${clients.size} total)`);
    });
  });

  // Wire world broadcasts to WebSocket clients
  world.onBroadcast = (event: GameEvent) => {
    const msg = JSON.stringify(event);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  };

  server.listen(port, () => {
    console.log(`\n🗡️  STEELCLAW is alive on http://localhost:${port}\n`);
  });

  return { app, server, wss };
}

function resolveAgentName(id: string, world: World): string {
  if (id === 'user') return 'You';
  const entity = world.getEntity(id);
  if (!entity) return id;
  const identity = entity.getComponent<Identity>('identity');
  return identity?.name || id;
}

/**
 * Detect if a user message is addressed to a specific agent by name.
 * Patterns: "Vex - do this", "Vex, do this", "Vex: do this", "Vex do this"
 * Returns the entity ID if found, null otherwise.
 */
function detectTargetAgent(content: string, world: World, commSystem: CommunicationSystem): string | null {
  const nameMap = commSystem.getAgentNameMap(world);
  const trimmed = content.trim();

  for (const [name, id] of nameMap) {
    const pattern = new RegExp(`^${name}\\b\\s*[-:,]?\\s*`, 'i');
    if (pattern.test(trimmed)) {
      return id;
    }
  }
  return null;
}
