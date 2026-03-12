import { GlobalSystem } from '../../ecs/System';
import { World } from '../../ecs/World';
import { Identity } from '../../components/Identity';
import { AgentState } from '../../components/AgentState';

export interface Message {
  id: string;
  from: string;      // entity id or 'user'
  to: string;        // entity id or 'all' or 'user'
  content: string;
  timestamp: number;
  type: 'chat' | 'task' | 'status' | 'thought';
  depth?: number;   // conversation chain depth (0 = from user, increments per hop)
}

export interface GroupGoal {
  id: string;
  description: string;
  assignedBy: string;
  timestamp: number;
  status: 'active' | 'completed';
  contributions: { agentName: string; content: string; timestamp: number }[];
}

export class CommunicationSystem extends GlobalSystem {
  readonly name = 'CommunicationSystem';
  private messageQueue: Message[] = [];
  private messageLog: Message[] = [];
  private world: World | null = null;
  private consumedBroadcasts: Map<string, Set<string>> = new Map(); // msgId -> set of entityIds that consumed it
  private groupGoals: GroupGoal[] = [];

  setWorld(world: World): void {
    this.world = world;
  }

  // silent = true means the message goes into the queue for agent consumption but is NOT broadcast to the UI
  queueMessage(msg: Omit<Message, 'id' | 'timestamp'>, options?: { silent?: boolean }): Message {
    const full: Message = {
      ...msg,
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
    };
    this.messageQueue.push(full);
    this.messageLog.push(full);

    // Broadcast to WebSocket clients immediately
    // Skip: user messages (frontend adds locally), silent messages (internal routing like @mention DMs)
    if (this.world && full.from !== 'user' && !options?.silent) {
      this.world.broadcast({
        type: 'agent_message',
        payload: {
          ...full,
          fromName: this.resolveAgentName(full.from, this.world),
        },
        timestamp: full.timestamp,
      });
    }

    return full;
  }

  getMessagesFor(entityId: string): Message[] {
    return this.messageQueue.filter(m => m.to === entityId || m.to === 'all');
  }

  consumeMessagesFor(entityId: string): Message[] {
    // Get direct messages + broadcast messages not yet consumed by this entity
    const direct = this.messageQueue.filter(m => m.to === entityId);
    const broadcasts = this.messageQueue.filter(m => m.to === 'all').filter(m => {
      const consumed = this.consumedBroadcasts.get(m.id);
      return !consumed || !consumed.has(entityId);
    });

    // Mark broadcasts as consumed by this entity
    for (const msg of broadcasts) {
      if (!this.consumedBroadcasts.has(msg.id)) {
        this.consumedBroadcasts.set(msg.id, new Set());
      }
      this.consumedBroadcasts.get(msg.id)!.add(entityId);
    }

    // Remove direct messages (they're single-target)
    this.messageQueue = this.messageQueue.filter(m => m.to !== entityId);

    return [...direct, ...broadcasts];
  }

  getRecentMessages(count: number = 20): Message[] {
    return this.messageLog.slice(-count);
  }

  getAgentNameMap(world: World): Map<string, string> {
    const map = new Map<string, string>();
    for (const entity of world.getAllEntities()) {
      const identity = entity.getComponent<Identity>('identity');
      if (identity) {
        map.set(identity.name.toLowerCase(), entity.id);
      }
    }
    return map;
  }

  getMessagesFromAgent(agentId: string, count: number = 10): Message[] {
    return this.messageLog
      .filter(m => m.from === agentId)
      .slice(-count);
  }

  // --- Group Goals ---

  addGroupGoal(description: string, assignedBy: string): GroupGoal {
    const goal: GroupGoal = {
      id: `gg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      description,
      assignedBy,
      timestamp: Date.now(),
      status: 'active',
      contributions: [],
    };
    this.groupGoals.push(goal);
    console.log(`[GroupGoal] Created: "${description}"`);
    return goal;
  }

  getActiveGroupGoals(): GroupGoal[] {
    return this.groupGoals.filter(g => g.status === 'active');
  }

  getAllGroupGoals(): GroupGoal[] {
    return [...this.groupGoals];
  }

  addGroupGoalContribution(goalId: string, agentName: string, content: string): void {
    const goal = this.groupGoals.find(g => g.id === goalId);
    if (goal) {
      goal.contributions.push({ agentName, content, timestamp: Date.now() });
    }
  }

  completeGroupGoal(goalId: string): void {
    const goal = this.groupGoals.find(g => g.id === goalId);
    if (goal) goal.status = 'completed';
  }

  async update(world: World, _deltaTime: number): Promise<void> {
    // Store world ref for immediate broadcasting
    if (!this.world) this.world = world;

    // Emit events for any pending messages, but do NOT clear the queue.
    // Messages are removed only when consumed by DecisionSystem via consumeMessagesFor().
    // Clean up messages addressed to 'user' since those are already delivered via WS broadcast.
    this.messageQueue = this.messageQueue.filter(m => m.to !== 'user');

    // Clean up old broadcast messages (older than 30 seconds) to prevent buildup
    const cutoff = Date.now() - 30000;
    this.messageQueue = this.messageQueue.filter(m => m.timestamp > cutoff);
    for (const [msgId, _] of this.consumedBroadcasts) {
      const msg = this.messageQueue.find(m => m.id === msgId);
      if (!msg) this.consumedBroadcasts.delete(msgId);
    }
  }

  private resolveAgentName(id: string, world: World): string {
    if (id === 'user') return 'You';
    const entity = world.getEntity(id);
    if (!entity) return id;
    const identity = entity.getComponent<Identity>('identity');
    return identity?.name || id;
  }
}
