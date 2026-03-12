import { Entity } from './Entity';
import { World } from './World';

export abstract class LocalSystem {
  abstract readonly name: string;
  abstract readonly requiredComponents: string[];

  abstract update(entity: Entity, world: World, deltaTime: number): Promise<void>;

  canProcess(entity: Entity): boolean {
    return entity.hasComponents(...this.requiredComponents);
  }
}

export abstract class GlobalSystem {
  abstract readonly name: string;

  abstract update(world: World, deltaTime: number): Promise<void>;
}
