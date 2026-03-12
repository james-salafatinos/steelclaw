import { GlobalSystem } from '../../ecs/System';
import { World } from '../../ecs/World';

export interface GameEvent {
  type: string;
  payload: any;
  timestamp: number;
  source?: string; // entity id or 'system' or 'user'
}

type EventHandler = (event: GameEvent) => void;

export class EventBus {
  private handlers: Map<string, EventHandler[]> = new Map();
  private eventLog: GameEvent[] = [];
  private maxLogSize: number = 200;

  on(eventType: string, handler: EventHandler): void {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, []);
    }
    this.handlers.get(eventType)!.push(handler);
  }

  off(eventType: string, handler: EventHandler): void {
    const handlers = this.handlers.get(eventType);
    if (handlers) {
      const idx = handlers.indexOf(handler);
      if (idx >= 0) handlers.splice(idx, 1);
    }
  }

  emit(event: GameEvent): void {
    this.eventLog.push(event);
    if (this.eventLog.length > this.maxLogSize) {
      this.eventLog = this.eventLog.slice(-this.maxLogSize);
    }

    const handlers = this.handlers.get(event.type) || [];
    for (const handler of handlers) {
      try {
        handler(event);
      } catch (err) {
        console.error(`[EventBus] Handler error for ${event.type}:`, err);
      }
    }

    // Wildcard handlers
    const wildcardHandlers = this.handlers.get('*') || [];
    for (const handler of wildcardHandlers) {
      try {
        handler(event);
      } catch (err) {
        console.error(`[EventBus] Wildcard handler error:`, err);
      }
    }
  }

  getRecentEvents(count: number = 20): GameEvent[] {
    return this.eventLog.slice(-count);
  }
}

export class EventBusSystem extends GlobalSystem {
  readonly name = 'EventBusSystem';

  async update(world: World, _deltaTime: number): Promise<void> {
    // EventBus is tick-driven via world.eventBus
    // This system can be used for periodic event cleanup or aggregation
  }
}
