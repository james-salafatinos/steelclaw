import { Component } from '../ecs/Component';

export interface Goal {
  id: string;
  description: string;
  priority: 'critical' | 'high' | 'medium' | 'low' | 'idle';
  status: 'pending' | 'active' | 'completed' | 'failed' | 'abandoned';
  source: 'user' | 'self' | 'agent';  // who assigned it
  sourceId?: string;                    // which agent if source is 'agent'
  progress: number;                     // 0-1
  createdAt: number;
  completedAt?: number;
  subtasks?: string[];
  result?: string;
}

export class Goals extends Component {
  static readonly type = 'goals';

  queue: Goal[] = [];

  addGoal(goal: Omit<Goal, 'id' | 'createdAt' | 'status' | 'progress'>): Goal {
    const full: Goal = {
      ...goal,
      id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      status: 'pending',
      progress: 0,
      createdAt: Date.now(),
    };
    this.queue.push(full);
    return full;
  }

  getActive(): Goal | undefined {
    return this.queue.find(g => g.status === 'active');
  }

  getPending(): Goal[] {
    return this.queue
      .filter(g => g.status === 'pending')
      .sort((a, b) => {
        const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3, idle: 4 };
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      });
  }

  completeGoal(id: string, result?: string): void {
    const goal = this.queue.find(g => g.id === id);
    if (goal) {
      goal.status = 'completed';
      goal.progress = 1;
      goal.completedAt = Date.now();
      goal.result = result;
    }
  }

  serialize() {
    return { queue: this.queue };
  }

  deserialize(data: Record<string, any>) {
    this.queue = data.queue || [];
  }
}
