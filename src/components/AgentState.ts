import { Component } from '../ecs/Component';

export type AgentStatus = 'idle' | 'thinking' | 'working' | 'chatting' | 'creating' | 'sleeping';

export class AgentState extends Component {
  static readonly type = 'agentState';

  status: AgentStatus = 'idle';
  currentAction: string = '';
  lastActiveAt: number = Date.now();
  ticksSinceLastAction: number = 0;
  energy: number = 1.0; // 0-1, depletes with work, recharges when idle

  constructor() {
    super();
  }

  setStatus(status: AgentStatus, action: string = ''): void {
    this.status = status;
    this.currentAction = action;
    if (status !== 'idle' && status !== 'sleeping') {
      this.lastActiveAt = Date.now();
      this.ticksSinceLastAction = 0;
    }
  }

  serialize() {
    return {
      status: this.status,
      currentAction: this.currentAction,
      lastActiveAt: this.lastActiveAt,
      ticksSinceLastAction: this.ticksSinceLastAction,
      energy: this.energy,
    };
  }

  deserialize(data: Record<string, any>) {
    this.status = data.status || 'idle';
    this.currentAction = data.currentAction || '';
    this.lastActiveAt = data.lastActiveAt || Date.now();
    this.ticksSinceLastAction = data.ticksSinceLastAction || 0;
    this.energy = data.energy ?? 1.0;
  }
}
