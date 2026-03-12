import { GlobalSystem } from '../../ecs/System';
import { World } from '../../ecs/World';
import { AgentState } from '../../components/AgentState';
import { Position } from '../../components/Position';
import { Identity } from '../../components/Identity';

export class AgentManagerSystem extends GlobalSystem {
  readonly name = 'AgentManagerSystem';

  async update(world: World, deltaTime: number): Promise<void> {
    const agents = world.getEntitiesWith('agentState', 'identity');

    for (const agent of agents) {
      const state = agent.getComponent<AgentState>('agentState')!;
      const position = agent.getComponent<Position>('position');

      // Update tick counter
      state.ticksSinceLastAction++;

      // Energy management
      if (state.status === 'idle' || state.status === 'sleeping') {
        state.energy = Math.min(1.0, state.energy + 0.05 * deltaTime);
      } else {
        state.energy = Math.max(0, state.energy - 0.02 * deltaTime);
      }

      // If energy is very low, force sleep
      if (state.energy < 0.1 && state.status !== 'sleeping') {
        state.setStatus('sleeping', 'Recharging...');
      }

      // Wake up from sleep when energy is restored
      if (state.status === 'sleeping' && state.energy > 0.8) {
        state.setStatus('idle');
      }

      // Move towards target position (smooth interpolation)
      if (position && !position.isAtTarget()) {
        const dx = position.targetX - position.x;
        const dy = position.targetY - position.y;
        const dz = position.targetZ - position.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const step = Math.min(position.moveSpeed * deltaTime, dist);
        const ratio = step / dist;

        position.x += dx * ratio;
        position.y += dy * ratio;
        position.z += dz * ratio;
      }

      // Broadcast state updates for visualization
      const identity = agent.getComponent<Identity>('identity');
      world.broadcast({
        type: 'agent_update',
        payload: {
          id: agent.id,
          name: identity?.name,
          state: state.serialize(),
          position: position?.serialize(),
        },
        timestamp: Date.now(),
      });
    }
  }
}
