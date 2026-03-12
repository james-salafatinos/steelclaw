import { LocalSystem } from '../../ecs/System';
import { Entity } from '../../ecs/Entity';
import { World } from '../../ecs/World';
import { LLMClient } from '../../llm/LLMClient';
import { Identity } from '../../components/Identity';
import { Personality } from '../../components/Personality';
import { Memory, MemoryEntry } from '../../components/Memory';
import { Goals, Goal } from '../../components/Goals';
import { AgentState } from '../../components/AgentState';
import { Position } from '../../components/Position';
import { Skills } from '../../components/Skills';
import { CommunicationSystem, Message } from '../global/CommunicationSystem';

// Max depth for agent-to-agent conversation chains (prevents infinite loops)
const MAX_CONVERSATION_DEPTH = 2;

export class DecisionSystem extends LocalSystem {
  readonly name = 'DecisionSystem';
  readonly requiredComponents = ['identity', 'personality', 'memory', 'goals', 'agentState'];

  private llm: LLMClient;
  private commSystem: CommunicationSystem;

  constructor(llm: LLMClient, commSystem: CommunicationSystem) {
    super();
    this.llm = llm;
    this.commSystem = commSystem;
  }

  async update(entity: Entity, world: World, deltaTime: number): Promise<void> {
    const state = entity.getComponent<AgentState>('agentState')!;

    if (state.status === 'sleeping') return;
    if (state.status !== 'idle' && state.ticksSinceLastAction < 3) return;

    const identity = entity.getComponent<Identity>('identity')!;
    const personality = entity.getComponent<Personality>('personality')!;
    const memory = entity.getComponent<Memory>('memory')!;
    const goals = entity.getComponent<Goals>('goals')!;
    const position = entity.getComponent<Position>('position');

    // Consume all pending messages
    const allMessages = this.commSystem.consumeMessagesFor(entity.id);

    // Actionable: messages this agent should RESPOND to
    const actionableMessages = allMessages.filter(m => {
      if (m.from === entity.id) return false;
      if (m.from === 'user') {
        // Only respond if addressed to me specifically OR to everyone
        return m.to === entity.id || m.to === 'all';
      }
      // Direct agent DMs within depth limit
      if (m.to === entity.id && m.type !== 'thought' && (m.depth || 0) < MAX_CONVERSATION_DEPTH) return true;
      return false;
    });

    // Context-only: broadcasts, thoughts, deep chains, user messages to other agents
    const contextMessages = allMessages.filter(m =>
      !actionableMessages.includes(m) && m.from !== entity.id
    );

    // Store overheard messages in memory
    for (const msg of contextMessages) {
      const fromName = this.resolveAgentName(msg.from, world);
      memory.addMemory({
        content: `${fromName} said: "${msg.content}"`,
        type: 'episodic',
        importance: 0.3,
        tags: ['overheard'],
        source: msg.from,
      });
    }

    // Build context
    const recentMemories = memory.getRecent(5);
    const recentConversation = this.commSystem.getRecentMessages(20);
    const context = this.buildContext(entity, actionableMessages, recentMemories, recentConversation, world);

    // Decision: messages > active goal > pending goals > idle
    if (actionableMessages.length > 0) {
      await this.handleMessages(entity, world, actionableMessages, personality, memory, context);
    } else if (goals.getActive()) {
      await this.workOnGoal(entity, world, goals.getActive()!, personality, memory, context);
    } else if (goals.getPending().length > 0) {
      const nextGoal = goals.getPending()[0];
      nextGoal.status = 'active';
      state.setStatus('thinking', `Picking up: ${nextGoal.description}`);
      world.broadcast({
        type: 'agent_action',
        payload: { id: entity.id, name: identity.name, action: 'thinking', detail: nextGoal.description },
        timestamp: Date.now(),
      });
    } else {
      await this.idleBehavior(entity, world, personality, memory, context, position);
    }
  }

  private resolveAgentName(id: string, world: World): string {
    if (id === 'user') return 'The Boss';
    const e = world.getEntity(id);
    if (!e) return id;
    const ident = e.getComponent<Identity>('identity');
    return ident?.name || id;
  }

  private buildContext(
    entity: Entity,
    messages: Message[],
    recentMemories: MemoryEntry[],
    recentConversation: Message[],
    world: World
  ): string {
    const identity = entity.getComponent<Identity>('identity')!;
    const goals = entity.getComponent<Goals>('goals')!;
    const position = entity.getComponent<Position>('position');
    const state = entity.getComponent<AgentState>('agentState')!;
    const skills = entity.getComponent<Skills>('skills');

    let ctx = `You are ${identity.name} (${identity.title}).\n`;

    // Self-awareness: your own component state
    ctx += `\nYour current state:\n`;
    if (position) {
      ctx += `  Position: x=${position.x.toFixed(1)}, y=${position.y.toFixed(1)}, z=${position.z.toFixed(1)}\n`;
    }
    ctx += `  Status: ${state.status} | Energy: ${Math.round((state.energy || 1) * 100)}%\n`;
    if (skills && skills.available.length > 0) {
      ctx += `  Skills: ${skills.getSkillList()}\n`;
    }

    // Actions you can take
    ctx += `\nActions you can execute (include the tag in your response):\n`;
    ctx += `  [MOVE x y z] — Move to coordinates, e.g. [MOVE -5 0 3]\n`;
    ctx += `  [MOVE_BY dx dy dz] — Move relative, e.g. [MOVE_BY -1 0 0] = one unit left\n`;

    // Team roster
    const teammates: string[] = [];
    for (const e of world.getAllEntities()) {
      const ident = e.getComponent<Identity>('identity');
      if (ident && ident.name !== identity.name) {
        const st = e.getComponent<AgentState>('agentState');
        const pos = e.getComponent<Position>('position');
        let info = `${ident.name} (${ident.title}, ${st?.status || 'unknown'}`;
        if (pos) info += `, at x=${pos.x.toFixed(1)} z=${pos.z.toFixed(1)}`;
        info += ')';
        teammates.push(info);
      }
    }
    if (teammates.length > 0) {
      ctx += `\nTeammates: ${teammates.join(', ')}\n`;
    }

    // Group goals
    const groupGoals = this.commSystem.getActiveGroupGoals();
    if (groupGoals.length > 0) {
      ctx += `\nGroup goals (shared team objectives):\n`;
      for (const gg of groupGoals) {
        ctx += `  - ${gg.description}\n`;
        if (gg.contributions.length > 0) {
          for (const c of gg.contributions.slice(-5)) {
            ctx += `    ${c.agentName}: ${c.content}\n`;
          }
        }
      }
    }

    // Recent conversation with attribution
    if (recentConversation.length > 0) {
      ctx += `\nRecent conversation:\n`;
      for (const msg of recentConversation.slice(-15)) {
        const from = this.resolveAgentName(msg.from, world);
        const to = msg.to === 'all' ? 'everyone' : this.resolveAgentName(msg.to, world);
        const tag = msg.type === 'thought' ? ' (thought)' : '';
        ctx += `  ${from} → ${to}${tag}: ${msg.content}\n`;
      }
    }

    // Messages for this agent right now
    if (messages.length > 0) {
      ctx += `\nNew messages for you:\n`;
      for (const msg of messages) {
        const from = msg.from === 'user' ? 'The Boss' : this.resolveAgentName(msg.from, world);
        ctx += `  ${from}: ${msg.content}\n`;
      }
    }

    // Goals
    const active = goals.getActive();
    if (active) {
      ctx += `\nYour active goal: ${active.description} (${active.priority}, ${Math.round(active.progress * 100)}% done)\n`;
    }
    const pending = goals.getPending();
    if (pending.length > 0) {
      ctx += `Pending goals: ${pending.map(g => g.description).join(', ')}\n`;
    }

    // Memories
    if (recentMemories.length > 0) {
      ctx += `\nRecent memories:\n`;
      for (const mem of recentMemories) {
        ctx += `  - ${mem.content}\n`;
      }
    }

    return ctx;
  }

  /**
   * Parse and execute action tags from the LLM response.
   * Returns the response with action tags stripped (so they don't show in chat).
   */
  private parseAndExecuteActions(entity: Entity, response: string, world: World): string {
    let cleaned = response;
    const identity = entity.getComponent<Identity>('identity')!;
    const position = entity.getComponent<Position>('position');

    // [MOVE x y z]
    const moveMatch = cleaned.match(/\[MOVE\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\]/i);
    if (moveMatch && position) {
      const x = parseFloat(moveMatch[1]);
      const y = parseFloat(moveMatch[2]);
      const z = parseFloat(moveMatch[3]);
      position.moveTo(x, y, z);
      console.log(`[${identity.name}] ACTION: MOVE to (${x}, ${y}, ${z})`);
      world.broadcast({
        type: 'agent_update',
        payload: { id: entity.id, position: position.serialize() },
        timestamp: Date.now(),
      });
    }

    // [MOVE_BY dx dy dz]
    const moveByMatch = cleaned.match(/\[MOVE_BY\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\]/i);
    if (moveByMatch && position) {
      const dx = parseFloat(moveByMatch[1]);
      const dy = parseFloat(moveByMatch[2]);
      const dz = parseFloat(moveByMatch[3]);
      position.moveTo(position.x + dx, position.y + dy, position.z + dz);
      console.log(`[${identity.name}] ACTION: MOVE_BY (${dx}, ${dy}, ${dz}) → (${position.targetX}, ${position.targetY}, ${position.targetZ})`);
      world.broadcast({
        type: 'agent_update',
        payload: { id: entity.id, position: position.serialize() },
        timestamp: Date.now(),
      });
    }

    // Strip action tags from displayed message
    cleaned = cleaned
      .replace(/\[MOVE\s+[-\d.\s]+\]/gi, '')
      .replace(/\[MOVE_BY\s+[-\d.\s]+\]/gi, '')
      .trim();

    return cleaned || response;
  }

  /**
   * BATCHED message handler — all pending messages are combined into ONE LLM call.
   * This prevents the agent from sending 3-4 separate responses in the same tick.
   */
  private async handleMessages(
    entity: Entity,
    world: World,
    messages: Message[],
    personality: Personality,
    memory: Memory,
    context: string
  ): Promise<void> {
    const identity = entity.getComponent<Identity>('identity')!;
    const state = entity.getComponent<AgentState>('agentState')!;

    state.setStatus('chatting', 'Responding...');

    // Build a single combined prompt with all messages
    const senderSummaries: string[] = [];
    const primarySender = messages[0].from;
    const maxDepth = Math.max(...messages.map(m => m.depth || 0));

    for (const msg of messages) {
      const fromName = msg.from === 'user' ? 'The Boss' : this.resolveAgentName(msg.from, world);
      senderSummaries.push(`${fromName}: "${msg.content}"`);
    }

    const prompt = `${personality.systemPrompt}

${context}

${senderSummaries.length === 1 ? senderSummaries[0] : 'Messages:\n' + senderSummaries.map(s => '  ' + s).join('\n')}

Give ONE response. Keep it concise (1-3 sentences).
If you want to address a teammate, use @TheirName.
Read the conversation history — don't repeat what others said.
If you want to move, include an action tag like [MOVE x y z] or [MOVE_BY dx dy dz].
NEVER invent files, folders, tools, schedules, deadlines, data, or capabilities you don't have.
If you need information to help with a task, ASK The Boss for it.`;

    let response = await this.llm.generate(
      prompt,
      senderSummaries[senderSummaries.length - 1],
      0.7
    );

    // Parse and execute any action tags, strip them from displayed message
    const displayResponse = this.parseAndExecuteActions(entity, response, world);

    // Store in memory
    memory.addMemory({
      content: `Messages: ${senderSummaries.join('; ')} → I replied: "${displayResponse}"`,
      type: 'episodic',
      importance: primarySender === 'user' ? 0.9 : 0.6,
      tags: ['conversation'],
      source: primarySender,
    });

    // Send ONE response back to the primary sender (visible in UI)
    this.commSystem.queueMessage({
      from: entity.id,
      to: primarySender,
      content: displayResponse,
      type: 'chat',
      depth: maxDepth + 1,
    });

    // Route @mentions as SILENT internal messages
    this.routeAtMentions(entity.id, displayResponse, maxDepth + 1, world);

    console.log(`[${identity.name}] → ${displayResponse}`);

    state.setStatus('idle');
    state.ticksSinceLastAction = 0;
  }

  /**
   * Routes @mentions as silent internal messages — they go into the queue
   * for the mentioned agent to consume, but are NOT broadcast to the UI.
   */
  private routeAtMentions(fromId: string, content: string, depth: number, world: World): void {
    if (depth >= MAX_CONVERSATION_DEPTH) return;

    const nameMap = this.commSystem.getAgentNameMap(world);
    for (const [name, id] of nameMap) {
      if (id === fromId) continue;
      const regex = new RegExp(`@${name}\\b`, 'i');
      if (regex.test(content)) {
        this.commSystem.queueMessage({
          from: fromId,
          to: id,
          content: content,
          type: 'chat',
          depth: depth,
        }, { silent: true });
      }
    }
  }

  private async workOnGoal(
    entity: Entity,
    world: World,
    goal: Goal,
    personality: Personality,
    memory: Memory,
    context: string
  ): Promise<void> {
    const identity = entity.getComponent<Identity>('identity')!;
    const state = entity.getComponent<AgentState>('agentState')!;
    const goals = entity.getComponent<Goals>('goals')!;

    state.setStatus('working', goal.description);

    const prompt = `${personality.systemPrompt}

${context}

You're working on: "${goal.description}"
Progress: ${Math.round(goal.progress * 100)}%

Give a brief, honest progress update (1-2 sentences). Only reference the actual task.
If you think you're done, start with [COMPLETE].
If you need help from a teammate, use @TheirName.
You are an AI agent — you think and discuss, you don't create files or run scripts.
NEVER invent fake results, metrics, or data.`;

    let response = await this.llm.generate(prompt, `Working on: ${goal.description}`, 0.7);
    const displayResponse = this.parseAndExecuteActions(entity, response, world);

    goal.progress = Math.min(1.0, goal.progress + 0.3 + Math.random() * 0.2);

    if (displayResponse.startsWith('[COMPLETE]') || goal.progress >= 1.0) {
      const result = displayResponse.replace('[COMPLETE]', '').trim();
      goals.completeGoal(goal.id, result);
      state.setStatus('idle');

      memory.addMemory({
        content: `Completed goal: "${goal.description}" — ${result}`,
        type: 'episodic',
        importance: 0.8,
        tags: ['goal', 'completed'],
      });

      this.commSystem.queueMessage({
        from: entity.id,
        to: 'user',
        content: `Done: ${goal.description} — ${result}`,
        type: 'status',
      });

      console.log(`[${identity.name}] Completed: ${goal.description}`);
    } else {
      memory.addMemory({
        content: `Working on "${goal.description}": ${displayResponse}`,
        type: 'episodic',
        importance: 0.4,
        tags: ['goal', 'progress'],
      });

      this.routeAtMentions(entity.id, displayResponse, 1, world);
      console.log(`[${identity.name}] Working: ${displayResponse}`);
    }

    world.broadcast({
      type: 'agent_action',
      payload: { id: entity.id, name: identity.name, action: state.status, detail: displayResponse },
      timestamp: Date.now(),
    });
  }

  private async idleBehavior(
    entity: Entity,
    world: World,
    personality: Personality,
    memory: Memory,
    context: string,
    position: Position | undefined
  ): Promise<void> {
    const identity = entity.getComponent<Identity>('identity')!;
    const state = entity.getComponent<AgentState>('agentState')!;

    if (state.ticksSinceLastAction < 15) return;

    if (position) {
      position.wanderRandom(8);
    }

    // 12% chance to share a thought
    if (Math.random() < 0.12) {
      state.setStatus('thinking', 'Thinking...');

      const prompt = `${personality.systemPrompt}

${context}

You have nothing to do right now. Share a brief, genuine thought.

Rules:
- ONE sentence only. Be natural and human.
- Do NOT invent work, projects, files, metrics, schedules, or tools.
- Do NOT use sci-fi phrases like "digital lattice", "data streams", "neural pulses".
- Do NOT pretend to be doing things. You're just idle, that's fine.
- You can talk to teammates using @TheirName.
- Just be yourself — what would you actually think about right now?`;

      let response = await this.llm.generate(prompt, 'What comes to mind?', 0.85);
      const displayResponse = this.parseAndExecuteActions(entity, response, world);

      this.commSystem.queueMessage({
        from: entity.id,
        to: 'all',
        content: displayResponse,
        type: 'thought',
      });

      memory.addMemory({
        content: `Idle thought: ${displayResponse}`,
        type: 'episodic',
        importance: 0.2,
        tags: ['idle', 'thought'],
      });

      state.setStatus('idle');
      state.ticksSinceLastAction = 0;

      world.broadcast({
        type: 'agent_action',
        payload: { id: entity.id, name: identity.name, action: 'thought', detail: displayResponse },
        timestamp: Date.now(),
      });
    }
  }
}
