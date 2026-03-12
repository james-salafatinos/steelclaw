import { Entity } from './Entity';
import { LocalSystem, GlobalSystem } from './System';
import { EventBus, GameEvent } from '../systems/global/EventBusSystem';

export class World {
  private entities: Map<string, Entity> = new Map();
  private localSystems: LocalSystem[] = [];
  private globalSystems: GlobalSystem[] = [];
  readonly eventBus: EventBus = new EventBus();
  private running: boolean = false;
  private tickInterval: NodeJS.Timeout | null = null;
  private tickRate: number = 5000; // ms between ticks
  private lastTick: number = Date.now();

  // Broadcast callback for sending events to connected clients
  onBroadcast: ((event: GameEvent) => void) | null = null;

  addEntity(entity: Entity): this {
    this.entities.set(entity.id, entity);
    this.broadcast({
      type: 'entity_added',
      payload: entity.serialize(),
      timestamp: Date.now(),
    });
    return this;
  }

  removeEntity(id: string): this {
    this.entities.delete(id);
    this.broadcast({
      type: 'entity_removed',
      payload: { id },
      timestamp: Date.now(),
    });
    return this;
  }

  getEntity(id: string): Entity | undefined {
    return this.entities.get(id);
  }

  getAllEntities(): Entity[] {
    return Array.from(this.entities.values());
  }

  getEntitiesWith(...componentTypes: string[]): Entity[] {
    return this.getAllEntities().filter(e => e.hasComponents(...componentTypes));
  }

  addLocalSystem(system: LocalSystem): this {
    this.localSystems.push(system);
    return this;
  }

  addGlobalSystem(system: GlobalSystem): this {
    this.globalSystems.push(system);
    return this;
  }

  broadcast(event: GameEvent): void {
    if (this.onBroadcast) {
      this.onBroadcast(event);
    }
  }

  async tick(): Promise<void> {
    const now = Date.now();
    const deltaTime = (now - this.lastTick) / 1000;
    this.lastTick = now;

    // Run global systems first
    for (const system of this.globalSystems) {
      try {
        await system.update(this, deltaTime);
      } catch (err) {
        console.error(`[GlobalSystem:${system.name}] Error:`, err);
      }
    }

    // Run local systems on each entity
    for (const entity of this.getAllEntities()) {
      for (const system of this.localSystems) {
        if (system.canProcess(entity)) {
          try {
            await system.update(entity, this, deltaTime);
          } catch (err) {
            console.error(`[LocalSystem:${system.name}] Error on entity ${entity.id}:`, err);
          }
        }
      }
    }
  }

  start(tickRateMs?: number): void {
    if (this.running) return;
    if (tickRateMs) this.tickRate = tickRateMs;
    this.running = true;
    this.lastTick = Date.now();
    console.log(`[World] Starting tick loop (${this.tickRate}ms interval)`);

    const loop = async () => {
      if (!this.running) return;
      await this.tick();
      this.tickInterval = setTimeout(loop, this.tickRate);
    };
    loop();
  }

  stop(): void {
    this.running = false;
    if (this.tickInterval) {
      clearTimeout(this.tickInterval);
      this.tickInterval = null;
    }
    console.log('[World] Stopped tick loop');
  }

  isRunning(): boolean {
    return this.running;
  }

  serialize(): Record<string, any> {
    return {
      entities: this.getAllEntities().map(e => e.serialize()),
      running: this.running,
      tickRate: this.tickRate,
    };
  }
}
