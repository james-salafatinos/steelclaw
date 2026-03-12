import { GlobalSystem } from '../../ecs/System';
import { World } from '../../ecs/World';
import { Goals } from '../../components/Goals';
import { AgentState } from '../../components/AgentState';
import { Skills } from '../../components/Skills';
import { Identity } from '../../components/Identity';

export interface TaskRequest {
  description: string;
  priority: 'critical' | 'high' | 'medium' | 'low' | 'idle';
  requiredCategory?: string;
  assignTo?: string; // specific agent id, or undefined for auto-assign
}

export class TaskDistributionSystem extends GlobalSystem {
  readonly name = 'TaskDistributionSystem';
  private pendingTasks: TaskRequest[] = [];

  submitTask(task: TaskRequest): void {
    this.pendingTasks.push(task);
  }

  async update(world: World, _deltaTime: number): Promise<void> {
    if (this.pendingTasks.length === 0) return;

    const agents = world.getEntitiesWith('goals', 'agentState', 'skills', 'identity');

    for (const task of this.pendingTasks) {
      let assigned = false;

      if (task.assignTo) {
        // Direct assignment
        const agent = world.getEntity(task.assignTo);
        if (agent) {
          const goals = agent.getComponent<Goals>('goals')!;
          goals.addGoal({
            description: task.description,
            priority: task.priority,
            source: 'user',
          });
          assigned = true;

          const identity = agent.getComponent<Identity>('identity');
          console.log(`[TaskDistribution] Assigned to ${identity?.name}: "${task.description}"`);
        }
      }

      if (!assigned) {
        // Auto-assign: find the best idle or least busy agent
        const candidates = agents
          .map(agent => {
            const state = agent.getComponent<AgentState>('agentState')!;
            const skills = agent.getComponent<Skills>('skills')!;
            const goals = agent.getComponent<Goals>('goals')!;

            let score = 0;
            if (state.status === 'idle') score += 10;
            if (state.status === 'sleeping') score += 5;
            score -= goals.getPending().length * 2;

            if (task.requiredCategory) {
              const skill = skills.getBestSkill(task.requiredCategory);
              if (skill) score += skill.proficiency * 5;
            }

            return { agent, score };
          })
          .sort((a, b) => b.score - a.score);

        if (candidates.length > 0) {
          const best = candidates[0].agent;
          const goals = best.getComponent<Goals>('goals')!;
          goals.addGoal({
            description: task.description,
            priority: task.priority,
            source: 'user',
          });

          const identity = best.getComponent<Identity>('identity');
          console.log(`[TaskDistribution] Auto-assigned to ${identity?.name}: "${task.description}"`);
        }
      }
    }

    this.pendingTasks = [];
  }
}
